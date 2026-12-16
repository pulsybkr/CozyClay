#!/usr/bin/env node
// CLI entrypoint for CozyClay 3D Video Studio (Phase 1: create, voice, plan, status, list).
import { existsSync, readFileSync } from "node:fs";
import { createEpisode, episodePaths, listEpisodes, readEpisode } from "./episode.mjs";
import { generateEpisodeVoice, voiceAnswer, importProposalFromNouveau } from "./nouveau-voice.mjs";
import { cinematicFlag, directionSummary } from "./cinematic.mjs";
import { planEpisode } from "./plan.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";
import { renderEpisodeStills } from "./stills.mjs";
import { buildEpisodeStoryboard } from "./board.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "./motion-shots.mjs";
import { remoteRender } from "./render-remote.mjs";
import { renderMotionGrid } from "./motiongrid.mjs";
import { buildEpisodeSfx, listSfxLibrary } from "./sfx.mjs";
import { runEpisodeMixcheck } from "./mixcheck.mjs";
import { renderGate } from "./render-gate.mjs";
import { renderEpisodeClips } from "./render-clips.mjs";
import { buildEpisodeSubtitles } from "./subtitles.mjs";
import { masterEpisodeAuto } from "./modal-master.mjs";
import { logEvent, summarizeResult, timed } from "./journal.mjs";

const CLI_TOOLS = {
	create: "video_create_episode", voice: "video_voice", plan: "video_plan", sync: "video_sync_scene",
	stills: "video_stills", board: "video_storyboard", "motion-scene": "video_shot_scene",
	animate: "video_animate_shot", motiongrid: "video_motion_grid", sfx: "video_sfx",
	mixcheck: "video_mixcheck", render: "video_render_clips", subtitles: "video_subtitles", master: "video_master",
};
const CLI_JOURNAL = { surface: "cli" };

function parseFlags(argv) {
	const positional = [];
	const flags = {};
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (!arg.startsWith("--")) { positional.push(arg); continue; }
		const key = arg.slice(2);
		const next = argv[i + 1];
		if (next === undefined || next.startsWith("--")) {
			flags[key] = true;
		} else {
			flags[key] = next;
			i += 1;
		}
	}
	return { positional, flags };
}

export async function runVideoCli(argv = process.argv.slice(2), { rootDir } = {}) {
	const { positional, flags } = parseFlags(argv);
	const cmd = positional[0] || "help";
	const toolName = CLI_TOOLS[cmd];
	const run = () => dispatchVideoCli(cmd, positional, flags, rootDir);
	if (!toolName) return run();
	const slug = positional[1] || flags.slug || null;
	const args = { ...(slug ? { slug } : {}), ...flags };
	if (slug) return timed({ rootDir, slug, surface: "cli", actor: "cli", name: toolName, args }, run);
	const start = Date.now();
	const res = await run();
	if (res?.slug) logEvent({ rootDir, slug: res.slug, surface: "cli", actor: "cli", kind: "tool", name: toolName, args, ms: Date.now() - start, ok: res.ok !== false, result: summarizeResult(res) });
	return res;
}

async function dispatchVideoCli(cmd, positional, flags, rootDir) {

	if (cmd === "list") {
		return { ok: true, episodes: listEpisodes({ rootDir }) };
	}

	if (cmd === "create") {
		const slug = positional[1] || flags.slug;
		let title = flags.title || "";
		let lang = flags.lang || "fr";
		let script = flags.script ? String(flags.script) : [], dialogue = null;
		if (flags["script-file"]) script = readFileSync(String(flags["script-file"]), "utf8");
		const videoId = flags["video-id"] || null;
		if (videoId && (!script || (Array.isArray(script) && !script.length))) {
			const imported = await importProposalFromNouveau({ videoId });
			title = title || imported.title;
			lang = flags.lang || imported.lang;
			script = imported.script; dialogue = imported.dialogue ?? null;
		}
		const { episode, paths } = createEpisode({
			rootDir,
			slug,
			title,
			topic: flags.topic || title,
			lang,
			aspect: flags.aspect || "9:16",
			fps: flags.fps ? Number(flags.fps) : 24,
			videoId,
			voice: { voiceId: flags.voice || undefined, tempo: flags.tempo ?? null, targetWpm: flags["target-wpm"] ?? null },
			script, dialogue,
			targetSec: flags["target-sec"] ? Number(flags["target-sec"]) : null,
			format: flags.format || null,
			overwrite: flags.overwrite === true,
		});
		return { ok: true, slug: episode.slug, episodeFile: paths.episodeFile, beatCount: episode.script.length, aspect: episode.aspect, format: episode.format, targetSec: episode.targetSec, lang: episode.lang };
	}

	if (cmd === "voice") {
		const slug = positional[1] || flags.slug;
		const res = await generateEpisodeVoice({
			slug,
			rootDir,
			videoId: flags["video-id"] || null,
			voice: flags.voice || null,
			tempo: flags.tempo ?? null,
			targetWpm: flags["target-wpm"] ?? null,
			force: flags.force === true,
			mock: flags.mock === true,
		});
		return voiceAnswer(slug, res);
	}

	if (cmd === "plan") {
		const slug = positional[1] || flags.slug;
		const cinematic = cinematicFlag(flags);
		const { timeline, paths } = planEpisode({ slug, rootDir, cinematic });
		return {
			ok: true,
			slug: timeline.slug, timelineFile: paths.timelineFile, shotlistFile: paths.shotlistFile,
			durationSec: timeline.durationSec,
			segmentCount: timeline.segments.length,
			shotCount: timeline.shots.length,
			pace: timeline.pace, ...directionSummary(timeline),
		};
	}

	if (cmd === "sync") {
		const slug = positional[1] || flags.slug;
		return syncEpisodeScene({
			slug,
			rootDir,
			resetCameras: flags["reset-cameras"] === true,
			seedCast: flags["no-cast"] !== true,
		});
	}

	if (cmd === "stills") {
		const slug = positional[1] || flags.slug;
		const shots = flags.shots ? String(flags.shots).split(",").map((s) => s.trim()).filter(Boolean) : null;
		return renderEpisodeStills({ visualReview: flags["visual-review"] === true, autoFix: flags["auto-fix"] === true,
			slug,
			rootDir,
			shots,
			scale: flags.scale ? Number(flags.scale) : 0.5,
			sample: flags.sample ? Number(flags.sample) : 0.35,
			force: flags.force === true,
			mock: flags.mock === true,
			studioUrl: flags["studio-url"] || null,
		});
	}

	if (cmd === "board") {
		const slug = positional[1] || flags.slug;
		return buildEpisodeStoryboard({
			slug,
			rootDir,
			mode: flags.mode === "shots" ? "shots" : "segments",
			cols: flags.cols ? Number(flags.cols) : null,
		});
	}

	if (cmd === "motion-scene") {
		const slug = positional[1] || flags.slug;
		const shotId = positional[2] || flags.shot;
		return lowvisSceneForShot({ slug, shotId, rootDir });
	}

	if (cmd === "animate") {
		const slug = positional[1] || flags.slug;
		const shotId = positional[2] || flags.shot;
		const spec = flags["spec-file"] ? JSON.parse(readFileSync(String(flags["spec-file"]), "utf8")) : JSON.parse(String(flags.spec || "{}"));
		const scene = flags["scene-file"] ? JSON.parse(readFileSync(String(flags["scene-file"]), "utf8")) : null;
		return animateEpisodeShot({ slug, shotId, spec, scene, install: flags["no-install"] !== true, accept: flags.accept === true, rootDir, remote: remoteRender() });
	}

	if (cmd === "motiongrid") {
		const slug = positional[1] || flags.slug;
		const shots = flags.shots ? String(flags.shots).split(",").map((s) => s.trim()).filter(Boolean) : null;
		return renderMotionGrid({
			slug, shots, count: flags.count ? Number(flags.count) : 6,
			mock: flags.mock === true, studioUrl: flags["studio-url"] || null, rootDir,
		});
	}

	if (cmd === "sfx-lib") {
		return { ok: true, items: listSfxLibrary({ query: positional[1] || flags.query || "", rootDir }) };
	}

	if (cmd === "sfx") {
		const slug = positional[1] || flags.slug;
		return buildEpisodeSfx({ slug, rootDir, dry: flags.dry === true, mock: flags.mock === true });
	}

	if (cmd === "mixcheck") {
		const slug = positional[1] || flags.slug;
		return runEpisodeMixcheck({ slug, marginDb: flags.margin ? Number(flags.margin) : 3.0, rootDir });
	}

	if (cmd === "render") {
		const slug = positional[1] || flags.slug;
		const shots = flags.shots ? String(flags.shots).split(",").map((s) => s.trim()).filter(Boolean) : null;
		return renderGate({ slug, rootDir, skipChecks: flags["skip-checks"] === true, reason: flags.reason, surface: "cli" }) ?? renderEpisodeClips({ slug, rootDir, shots, scale: flags.scale ? Number(flags.scale) : 1.0, resolution: flags.resolution || null, force: flags.force === true, mock: flags.mock === true, studioUrl: flags["studio-url"] || null, journal: CLI_JOURNAL });
	}

	if (cmd === "subtitles") {
		const slug = positional[1] || flags.slug;
		return buildEpisodeSubtitles({ slug, rootDir, maxWords: flags["max-words"] ? Number(flags["max-words"]) : null });
	}

	if (cmd === "master") {
		const slug = positional[1] || flags.slug;
		return masterEpisodeAuto({ slug, rootDir, subtitles: flags["no-subtitles"] !== true, targetLufs: flags.lufs ? Number(flags.lufs) : -14, journal: CLI_JOURNAL });
	}

	if (cmd === "status") {
		const slug = positional[1] || flags.slug;
		const { episode, paths } = readEpisode(slug, { rootDir });
		const voiceMeta = existsSync(paths.voiceMetaFile) ? JSON.parse(readFileSync(paths.voiceMetaFile, "utf8")) : null;
		const timeline = existsSync(paths.timelineFile) ? JSON.parse(readFileSync(paths.timelineFile, "utf8")) : null;
		return {
			ok: true,
			slug: episode.slug,
			title: episode.title,
			aspect: episode.aspect,
			lang: episode.lang,
			videoId: episode.source?.videoId ?? null,
			scriptBeats: episode.script?.length ?? 0,
			voice: voiceMeta ? { provider: voiceMeta.provider, durationSec: voiceMeta.durationSec, tempo: voiceMeta.tempo } : null,
			timeline: timeline ? { durationSec: timeline.durationSec, segments: timeline.segments.length, shots: timeline.shots.length, warnings: timeline.pace?.warnings ?? [] } : null,
			files: {
				episode: existsSync(paths.episodeFile),
				voice: existsSync(paths.voiceWav),
				words: existsSync(paths.wordsFile),
				timeline: existsSync(paths.timelineFile),
				shotlist: existsSync(paths.shotlistFile),
				storyboard: existsSync(paths.storyboardFile),
				finalMp4: existsSync(paths.finalMp4),
			},
			dir: episodePaths(episode.slug, { rootDir }).dir,
		};
	}

	return {
		ok: true,
		usage: [
			"node bin/video-studio/cli.mjs create <slug> [--title ...] [--lang fr|en] [--aspect 9:16|16:9] [--target-sec N|--format long] [--video-id <id>] [--script ...|--script-file ...] [--overwrite]",
			"node bin/video-studio/cli.mjs voice <slug> [--video-id <id>] [--voice hugo|lea|upload] [--tempo normal|dynamique|rapide|tres-rapide|<0.7-2> | --target-wpm <n>] [--mock] [--force]   (no speed by default)",
			"node bin/video-studio/cli.mjs plan <slug> [--cinematic | --no-cinematic]",
			"node bin/video-studio/cli.mjs sync <slug> [--reset-cameras] [--no-cast]",
			"node bin/video-studio/cli.mjs stills <slug> [--visual-review | --auto-fix] [--shots S1,S2] [--scale 0.5] [--mock] [--force] [--studio-url ...]",
			"node bin/video-studio/cli.mjs board <slug> [--mode segments|shots] [--cols 5]",
			"node bin/video-studio/cli.mjs motion-scene <slug> <shotId>",
			"node bin/video-studio/cli.mjs animate <slug> <shotId> --spec-file <spec.json> [--no-install] [--accept]",
			"node bin/video-studio/cli.mjs motiongrid <slug> [--shots S1,S2] [--count 6] [--mock]",
			"node bin/video-studio/cli.mjs sfx-lib [query]",
			"node bin/video-studio/cli.mjs sfx <slug> [--dry] [--mock]",
			"node bin/video-studio/cli.mjs mixcheck <slug> [--margin 3]",
			"node bin/video-studio/cli.mjs render <slug> [--shots S1,S2] [--scale 1.0] [--resolution 1080p|2k|4k] [--mock] [--force] [--skip-checks --reason <text>]",
			"node bin/video-studio/cli.mjs subtitles <slug> [--max-words 3]",
			"node bin/video-studio/cli.mjs master <slug> [--no-subtitles] [--lufs -14]",
			"node bin/video-studio/cli.mjs status <slug>",
			"node bin/video-studio/cli.mjs list",
		],
	};
}

if (import.meta.url === `file://${process.argv[1]}`) {
	runVideoCli().then(
		(result) => { console.log(JSON.stringify(result, null, 2)); },
		(error) => { console.error(error?.message || error); process.exitCode = 1; },
	);
}
