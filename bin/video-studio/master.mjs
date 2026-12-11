// Post-production assembly (cuts, reverse, flash/shake/freeze/look FX, ASS captions) and -14 LUFS mastering.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeSlugTmpDir, writeJsonAtomic } from "./episode-io.mjs";
import { aspectDimensions, ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { fingerprintsMatch, stemFingerprints } from "./mix-fingerprint.mjs";
import { buildEpisodeSubtitles } from "./subtitles.mjs";
import { buildSegmentFilters, finishOf, joinPass } from "./master-fx.mjs";
import { BT709_ENCODE_ARGS } from "./bt709.mjs";
import { graphicSegmentInput, isGraphicSegment, loadOverlayFrames } from "./overlay-composite.mjs";
import { shotLifts } from "./exposure-lift.mjs";
import { finalLight } from "./master-luma.mjs";
import { writeEpisodeTiming } from "./timing.mjs";
import { requireFfmpegFilters, requirePython } from "./preflight.mjs";
import { execTimeoutMs } from "./process-guard.mjs";
import { phaseJournal } from "../agent/video-journal.mjs";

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
	execFileSync("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", filterMix, "-map", "[pre]", "-c:a", "pcm_s16le", preWav], { stdio: "pipe", timeout: execTimeoutMs(300_000) });

	// Pass 1: EBU R128 loudness analysis (capture ffmpeg stderr cleanly)
	requirePython([], { step: "master (loudness)" });
	const probe = execFileSync("python3", ["-c", `
import subprocess, sys
p = subprocess.run(["ffmpeg", "-y", "-i", sys.argv[1], "-af", sys.argv[2], "-f", "null", "-"], capture_output=True, text=True)
sys.stdout.write(p.stderr)
`, preWav, `loudnorm=I=${targetI}:TP=${targetTp}:LRA=${targetLra}:print_format=json`], { encoding: "utf8", timeout: execTimeoutMs(300_000) });
	const measured = parseLoudnormJson(probe);

	const inputI = Number(measured?.input_i);
	const isSilent = !measured || !Number.isFinite(inputI) || inputI <= -65;
	if (isSilent) {
		execFileSync("ffmpeg", ["-y", "-v", "error", "-i", preWav, "-c:a", "pcm_s16le", outWav], { stdio: "pipe", timeout: execTimeoutMs(180_000) });
		return { integratedLufs: Number.isFinite(inputI) ? inputI : -70, truePeakDbtp: Number(measured?.input_tp) || -70, normalized: false };
	}

	const afPass2 = `loudnorm=I=${targetI}:TP=${targetTp}:LRA=${targetLra}:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true:print_format=json`;
	const pass2Stderr = execFileSync("python3", ["-c", `
import subprocess, sys
p = subprocess.run(["ffmpeg", "-y", "-i", sys.argv[1], "-af", sys.argv[2], "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", sys.argv[3]], capture_output=True, text=True, check=True)
sys.stdout.write(p.stderr)
`, preWav, afPass2, outWav], { encoding: "utf8", timeout: execTimeoutMs(300_000) });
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
	], { encoding: "utf8", timeout: execTimeoutMs(30_000) });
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

const comma = (n) => String(n).replace(".", ",");

/**
 * What out/mixcheck.json (mixcheck.mjs) says of the mix as it stands: { state, flags, where }. state: "ok", "missing" (never
 * run), "stale" (older than a stem it measures: the voice, audio/sfx.wav or audio/music.wav was mixed again since) or
 * "failed" (ok: false). where: the flagged moments as « sfx : S3 à 2,4 s, 2,8 s ; music : S7 à 10 s », for the agent.
 */
export function mixStatus(paths) {
	const file = join(paths.outDir, "mixcheck.json");
	if (!existsSync(file)) return { state: "missing", flags: [], where: "" };
	const report = JSON.parse(readFileSync(file, "utf8"));
	const stems = { voice: paths.voiceWav, sfx: paths.sfxWav, music: join(paths.audioDir, "music.wav") };
	// Content fingerprints when the report has them (a copy to Modal changes dates, not content); dates for older reports.
	const stale = report.stemFingerprints ? !fingerprintsMatch(report.stemFingerprints, stemFingerprints(stems)) : Object.values(stems).some((stem) => existsSync(stem) && statSync(stem).mtimeMs > statSync(file).mtimeMs);
	if (stale) return { state: "stale", flags: [], where: "" };
	if (report.ok !== false) return { state: "ok", flags: [], where: "" };
	const flags = report.flags ?? [], byStem = new Map();
	for (const flag of flags) {
		const shots = byStem.get(flag.stem) ?? byStem.set(flag.stem, new Map()).get(flag.stem);
		(shots.get(flag.shot) ?? shots.set(flag.shot, []).get(flag.shot)).push(`${comma(flag.timeSec)} s`);
	}
	const where = [...byStem].map(([stem, shots]) => `${stem} : ${[...shots].map(([shot, times]) => `${shot} à ${times.slice(0, 4).join(", ")}${times.length > 4 ? "…" : ""}`).join(", ")}`).join(" ; ");
	return { state: "failed", flags, where };
}

/** The master's warning when its sound was not checked or covers the voice (the MP4 is made all the same). */
function mixWarning(paths, stems) {
	if (!stems.some((s) => s.name !== "voice")) return null;
	const mix = mixStatus(paths);
	if (mix.state === "ok") return null;
	if (mix.state === "failed") return `Attention : le contrôle de mixage est en échec (${mix.flags.length} passages où un son couvre la voix : ${mix.where}). Baisse le gain des sons placés à ces moments, relance video_sfx puis video_mixcheck jusqu'à ok, puis refais video_master.`;
	return `Attention : ce son n'a pas été contrôlé (${mix.state === "missing" ? "video_mixcheck n'a jamais été lancé" : "video_mixcheck date d'avant le dernier mixage"}). Lance video_mixcheck { marginDb: 3 } ; s'il répond ok: false, corrige puis refais video_master.`;
}

export function masterEpisode({
	slug,
	rootDir,
	subtitles = true,
	targetLufs = -14,
	truePeak = -1.5,
	journal = null,
} = {}) {
	// journal: { surface } of the caller for the episode journal's phases (default: the agent's scope, else "mcp")
	let mark = Date.now();
	const lap = () => { const at = Date.now(), ms = at - mark; mark = at; return ms; };
	const { paths } = readEpisode(slug, { rootDir });
	const phase = phaseJournal({ rootDir, slug: paths.slug, tool: "video_master", surface: journal?.surface });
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
	phase("contrôle des clips", lap());

	let subtitlesBurned = false;
	if (subtitles && existsSync(paths.wordsFile)) {
		if (!existsSync(paths.subtitlesFile)) buildEpisodeSubtitles({ slug, rootDir });
		subtitlesBurned = existsSync(paths.subtitlesFile);
		if (subtitlesBurned) requireFfmpegFilters(["ass"], { step: "master (sous-titres)" });
		phase("sous-titres", lap());
	}

	const overlayFrames = loadOverlayFrames(paths, timeline); // the on-screen layer, drawn by video_render_clips
	const scratch = makeSlugTmpDir(paths.slug, "master-");
	try {
		const segFiles = [];
		const lifts = shotLifts(timeline, (shot) => join(paths.clipsDir, `${shot}.mp4`));
		for (const seg of segments) {
			const clipPath = join(paths.clipsDir, `${seg.shot}.mp4`);
			const lift = isGraphicSegment(seg) ? null : lifts.get(seg.shot);
			const vf = [lift, buildSegmentFilters(seg, timeline, { width, height, fps })].filter(Boolean).join(",");
			const outSeg = join(scratch, `${seg.id}.mp4`);
			execFileSync("ffmpeg", [
				"-y", "-v", "error", ...(isGraphicSegment(seg) ? graphicSegmentInput(seg, { width, height, fps }) : ["-i", clipPath]),
				"-vf", vf,
				"-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", ...BT709_ENCODE_ARGS,
				outSeg,
			], { stdio: "pipe", timeout: execTimeoutMs(300_000) });
			segFiles.push(outSeg);
		}
		phase("segments (effets, étalonnage, encodage)", lap());

		const concatList = join(scratch, "concat.txt");
		writeFileSync(concatList, `${segFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n")}\n`, "utf8");
		const videoEdit = join(scratch, "video_edit.mp4");
		const pass = joinPass(timeline, { width, height, fps, durationSec: timeline.durationSec, subtitlesFile: subtitlesBurned ? paths.subtitlesFile : null, overlays: overlayFrames });
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", concatList, ...pass.input, ...pass.output, videoEdit], { stdio: "pipe", timeout: execTimeoutMs(600_000) });
		phase("assemblage (raccords, transitions, sous-titres et calques incrustés)", lap());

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
			phase("mixage et normalisation du son", lap());
			execFileSync("ffmpeg", [
				"-y", "-v", "error",
				"-i", videoEdit, "-i", masterWav,
				"-map", "0:v:0", "-map", "1:a:0",
				"-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "44100",
				"-movflags", "+faststart", "-shortest",
				paths.finalMp4,
			], { stdio: "pipe", timeout: execTimeoutMs(300_000) });
		} else {
			execFileSync("ffmpeg", ["-y", "-v", "error", "-i", videoEdit, "-c:v", "copy", "-movflags", "+faststart", paths.finalMp4], { stdio: "pipe", timeout: execTimeoutMs(300_000) });
		}
		phase("multiplexage du MP4 final", lap());

		const light = finalLight(paths.finalMp4, timeline); // the final video's light, shot by shot (never throws)
		phase("luminosité de la vidéo finale", lap());
		const probe = probeMp4(paths.finalMp4);
		const warning = mixWarning(paths, stems);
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
			transitionCount: (timeline.transitions ?? []).length,
			gradeCount: (timeline.grades ?? []).length,
			finish: finishOf(timeline),
			paceWarnings: timeline.pace?.warnings ?? [],
			...(warning ? { mixWarning: warning } : {}),
			...light,
			builtAt: new Date().toISOString(),
		};
		writeJsonAtomic(paths.reportFile, report);
		phase("contrôle du MP4 et rapport", lap());
		let timing = null;
		try { timing = writeEpisodeTiming({ slug: paths.slug, rootDir }); } catch { /* the timing never fails the master */ }
		return { ok: true, ...report, reportFile: paths.reportFile, ...(timing ? { timing } : {}) };
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}
