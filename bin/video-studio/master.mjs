// Post-production assembly (cuts, reverse, flash/shake/freeze/look FX, ASS captions) and -14 LUFS mastering.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aspectDimensions, ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { buildEpisodeSubtitles } from "./subtitles.mjs";
import { graphicSegmentInput, isGraphicSegment, loadOverlayFrames, overlayEditArgs } from "./overlay-composite.mjs";

const LOOK_FILTERS = Object.freeze({
	flash_warm: "eq=saturation=1.18:contrast=1.06,colorbalance=rs=0.06:gs=0.02:bs=-0.05",
	noir: "hue=s=0,eq=contrast=1.22:brightness=-0.03",
	cool_tint: "colorbalance=rs=-0.05:gs=0.01:bs=0.08",
	vignette: "vignette=PI/4",
});

function buildSegmentFilters(seg, segFx, { width, height, fps }) {
	const vf = [
		`trim=start=${Number(seg.fromSec || 0).toFixed(4)}:duration=${Number(seg.durationSec).toFixed(4)}`,
		"setpts=PTS-STARTPTS",
		`fps=${fps}`,
		`scale=${width}:${height}:force_original_aspect_ratio=decrease`,
		`pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`,
		"setsar=1",
	];
	if (seg.reverse) vf.push("reverse", "setpts=PTS-STARTPTS");
	if (seg.look && LOOK_FILTERS[seg.look]) vf.push(LOOK_FILTERS[seg.look]);

	for (const fx of segFx) {
		const lf = Math.max(0, fx.frame - seg.startFrame);
		const dur = Math.max(1, fx.durationFrames || 2);
		const t0 = (lf / fps).toFixed(4);
		const t1 = ((lf + dur) / fps).toFixed(4);
		if (fx.type === "flash") {
			vf.push(`eq=brightness=0.72:enable='between(t,${t0},${t1})'`);
		} else if (fx.type === "shake") {
			const amp = Math.max(4, Math.min(36, Math.round(fx.strength ?? 14)));
			const w2 = width + amp * 2;
			const h2 = height + amp * 2;
			vf.push(`scale=${w2}:${h2}`, `crop=${width}:${height}:'${amp}+if(between(t,${t0},${t1}),${amp}*sin(n*1.9),0)':'${amp}+if(between(t,${t0},${t1}),${amp}*cos(n*2.3),0)'`);
		} else if (fx.type === "zoom_punch") {
			const w2 = Math.round((width * 1.08) / 2) * 2;
			const h2 = Math.round((height * 1.08) / 2) * 2;
			vf.push(`scale=${w2}:${h2}:enable='between(t,${t0},${t1})'`, `crop=${width}:${height}:(iw-${width})/2:(ih-${height})/2`);
		} else if (fx.type === "freeze") {
			vf.push(`tpad=stop_mode=clone:stop_duration=${(dur / fps).toFixed(4)}`, `trim=duration=${Number(seg.durationSec).toFixed(4)}`, "setpts=PTS-STARTPTS");
		}
	}
	return vf.join(",");
}

function escapeFfmpegPath(p) {
	return String(p).replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

function parseLoudnormJson(stderrText) {
	const matches = stderrText.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/g);
	if (!matches?.length) return null;
	try { return JSON.parse(matches[matches.length - 1]); } catch { return null; }
}

function masterAudioMix(stems, durationSec, outWav, { targetI = -14, targetTp = -1.5, targetLra = 11 } = {}) {
	const inputs = [];
	const chains = [];
	stems.forEach((st, idx) => {
		inputs.push("-i", st.path);
		chains.push(`[${idx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${st.vol.toFixed(4)},apad=whole_dur=${durationSec.toFixed(3)}[a${idx}]`);
	});
	const mixLabels = stems.map((_, i) => `[a${i}]`).join("");
	const filterMix = `${chains.join(";")};${mixLabels}amix=inputs=${stems.length}:duration=first:normalize=0,atrim=0:${durationSec.toFixed(3)}[pre]`;

	const preWav = `${outWav}.pre.wav`;
	execFileSync("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", filterMix, "-map", "[pre]", "-c:a", "pcm_s16le", preWav], { stdio: "pipe" });

	// Pass 1: EBU R128 loudness analysis (capture ffmpeg stderr cleanly)
	const probe = execFileSync("python3", ["-c", `
import subprocess, sys
p = subprocess.run(["ffmpeg", "-y", "-i", sys.argv[1], "-af", sys.argv[2], "-f", "null", "-"], capture_output=True, text=True)
sys.stdout.write(p.stderr)
`, preWav, `loudnorm=I=${targetI}:TP=${targetTp}:LRA=${targetLra}:print_format=json`], { encoding: "utf8" });
	const measured = parseLoudnormJson(probe);

	const inputI = Number(measured?.input_i);
	const isSilent = !measured || !Number.isFinite(inputI) || inputI <= -65;
	if (isSilent) {
		execFileSync("ffmpeg", ["-y", "-v", "error", "-i", preWav, "-c:a", "pcm_s16le", outWav], { stdio: "pipe" });
		return { integratedLufs: Number.isFinite(inputI) ? inputI : -70, truePeakDbtp: Number(measured?.input_tp) || -70, normalized: false };
	}

	const afPass2 = `loudnorm=I=${targetI}:TP=${targetTp}:LRA=${targetLra}:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true:print_format=json`;
	const pass2Stderr = execFileSync("python3", ["-c", `
import subprocess, sys
p = subprocess.run(["ffmpeg", "-y", "-i", sys.argv[1], "-af", sys.argv[2], "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", sys.argv[3]], capture_output=True, text=True, check=True)
sys.stdout.write(p.stderr)
`, preWav, afPass2, outWav], { encoding: "utf8" });
	const finalStats = parseLoudnormJson(pass2Stderr);
	return {
		integratedLufs: Number(finalStats?.output_i ?? targetI),
		truePeakDbtp: Number(finalStats?.output_tp ?? targetTp),
		lra: Number(finalStats?.output_lra ?? targetLra),
		normalized: true,
	};
}

function probeMp4(filePath) {
	const raw = execFileSync("ffprobe", [
		"-v", "error", "-print_format", "json", "-show_format", "-show_streams", filePath,
	], { encoding: "utf8" });
	const parsed = JSON.parse(raw);
	const v = (parsed.streams ?? []).find((s) => s.codec_type === "video") ?? {};
	const a = (parsed.streams ?? []).find((s) => s.codec_type === "audio") ?? {};
	return {
		width: Number(v.width) || 0,
		height: Number(v.height) || 0,
		videoCodec: v.codec_name || null,
		audioCodec: a.codec_name || null,
		durationSec: Number(Number(parsed.format?.duration || 0).toFixed(3)),
		fileBytes: statSync(filePath).size,
	};
}

export function masterEpisode({
	slug,
	rootDir,
	subtitles = true,
	targetLufs = -14,
	truePeak = -1.5,
} = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);

	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const fps = Number(timeline.fps || 24);
	const segments = timeline.segments ?? [];
	if (!segments.length) throw new Error(`Timeline for "${paths.slug}" has no segments.`);

	for (const seg of segments) {
		if (isGraphicSegment(seg)) continue; // drawn by the overlay layer over a plain base
		const clipPath = join(paths.clipsDir, `${seg.shot}.mp4`);
		if (!existsSync(clipPath)) throw new Error(`Rendered clip missing for shot "${seg.shot}" (${clipPath}). Run render first.`);
	}
	// the master keeps the clips' resolution (render-clips.mjs: 1080p, 2k or 4k), at least the format's own size
	let { width, height } = aspectDimensions(timeline.aspect || "9:16");
	for (const shot of new Set(segments.filter((seg) => !isGraphicSegment(seg)).map((seg) => seg.shot))) {
		const clip = probeMp4(join(paths.clipsDir, `${shot}.mp4`));
		if (clip.width * clip.height > width * height) ({ width, height } = clip);
	}

	let subtitlesBurned = false;
	if (subtitles && existsSync(paths.wordsFile)) {
		if (!existsSync(paths.subtitlesFile)) buildEpisodeSubtitles({ slug, rootDir });
		subtitlesBurned = existsSync(paths.subtitlesFile);
	}

	const overlayFrames = loadOverlayFrames(paths, timeline); // the on-screen layer, drawn by video_render_clips / video_overlays
	const scratch = join(tmpdir(), `cozyclay-master-${paths.slug}-${Date.now()}`);
	mkdirSync(scratch, { recursive: true });
	try {
		const segFiles = [];
		for (const seg of segments) {
			const clipPath = join(paths.clipsDir, `${seg.shot}.mp4`);
			const segFx = (timeline.fx ?? []).filter((f) => f.frame >= seg.startFrame && f.frame < seg.endFrame);
			const vf = buildSegmentFilters(seg, segFx, { width, height, fps });
			const outSeg = join(scratch, `${seg.id}.mp4`);
			execFileSync("ffmpeg", [
				"-y", "-v", "error", ...(isGraphicSegment(seg) ? graphicSegmentInput(seg, { width, height, fps }) : ["-i", clipPath]),
				"-vf", vf,
				"-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p",
				outSeg,
			], { stdio: "pipe" });
			segFiles.push(outSeg);
		}

		const concatList = join(scratch, "concat.txt");
		writeFileSync(concatList, `${segFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n")}\n`, "utf8");
		const videoEdit = join(scratch, "video_edit.mp4");
		const assFilter = `ass='${escapeFfmpegPath(paths.subtitlesFile)}'`;
		execFileSync("ffmpeg", [
			"-y", "-v", "error",
			...(overlayFrames
				? [...overlayEditArgs({ concatList, manifest: overlayFrames, width, height, fps, finalFilter: subtitlesBurned ? assFilter : "null" }), "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p"]
				: ["-f", "concat", "-safe", "0", "-i", concatList]),
			...(overlayFrames ? [] : subtitlesBurned ? ["-vf", assFilter, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"] : ["-c:v", "copy"]),
			videoEdit,
		], { stdio: "pipe" });

		const audio = timeline.audio ?? {};
		const stems = [];
		if (existsSync(paths.voiceWav)) stems.push({ name: "voice", path: paths.voiceWav, vol: Number.isFinite(Number(audio.voiceVol)) ? Number(audio.voiceVol) : 1.0 });
		if (existsSync(paths.sfxWav)) stems.push({ name: "sfx", path: paths.sfxWav, vol: Number.isFinite(Number(audio.sfxVol)) ? Number(audio.sfxVol) : 1.0 });
		const musicWav = join(paths.audioDir, "music.wav");
		if (existsSync(musicWav)) stems.push({ name: "music", path: musicWav, vol: Number.isFinite(Number(audio.musicVol)) ? Number(audio.musicVol) : 1.0 });

		let loudness = { integratedLufs: null, truePeakDbtp: null, normalized: false };
		const masterWav = join(scratch, "master.wav");
		if (stems.length) {
			loudness = masterAudioMix(stems, timeline.durationSec, masterWav, { targetI: targetLufs, targetTp: truePeak });
			execFileSync("ffmpeg", [
				"-y", "-v", "error",
				"-i", videoEdit, "-i", masterWav,
				"-map", "0:v:0", "-map", "1:a:0",
				"-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "44100",
				"-movflags", "+faststart", "-shortest",
				paths.finalMp4,
			], { stdio: "pipe" });
		} else {
			execFileSync("ffmpeg", ["-y", "-v", "error", "-i", videoEdit, "-c:v", "copy", "-movflags", "+faststart", paths.finalMp4], { stdio: "pipe" });
		}

		const probe = probeMp4(paths.finalMp4);
		const report = {
			schema: "cozyclay.render-report.v1",
			slug: paths.slug,
			title: timeline.title,
			aspect: timeline.aspect,
			fps,
			finalMp4: paths.finalMp4,
			...probe,
			subtitlesBurned,
			stems: stems.map((s) => s.name),
			loudness,
			segmentCount: segments.length,
			fxCount: (timeline.fx ?? []).length,
			overlayCount: (timeline.overlays ?? []).length,
			paceWarnings: timeline.pace?.warnings ?? [],
			builtAt: new Date().toISOString(),
		};
		writeFileSync(paths.reportFile, `${JSON.stringify(report, null, 2)}\n`, "utf8");
		return { ok: true, ...report, reportFile: paths.reportFile };
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}
