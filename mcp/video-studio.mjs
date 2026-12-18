// CozyClay 3D Video Studio MCP tools (Phase 1: episode/voice/plan + Phase 2: sync/stills/storyboard).
import { readFileSync } from "node:fs";
import { z } from "zod";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { CINEMATIC_HELP, directionSummary } from "../bin/video-studio/cinematic.mjs";
import { applyPlanFields, hasPlanFields } from "../bin/video-studio/plan-merge.mjs";
import { HOOK_TYPES } from "../bin/video-studio/hook-catalogue.mjs";
import { generateEpisodeVoice, voiceAnswer, importProposalFromNouveau } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { renderEpisodeStills } from "../bin/video-studio/stills.mjs";
import { buildEpisodeStoryboard } from "../bin/video-studio/board.mjs";
import { remindingTool } from "../bin/video-studio/reminders.mjs";
import { READ_VIDEO_MANUAL_FIRST, videoManual } from "../bin/video-studio/manual.mjs";
import { VIDEO_MOTION_TOOL_ANNOTATIONS, videoMotionTools } from "./video-studio-motion.mjs";
import { VIDEO_AUDIO_TOOL_ANNOTATIONS, videoAudioTools } from "./video-studio-audio.mjs";
import { VIDEO_RENDER_TOOL_ANNOTATIONS, videoRenderTools } from "./video-studio-render.mjs";
import { VIDEO_CHECK_TOOL_ANNOTATIONS, videoCheckTools } from "./video-studio-check.mjs";
import { VIDEO_JOURNAL_TOOL_ANNOTATIONS, videoJournalTools } from "./journal-hook.mjs";

export const VIDEO_STUDIO_TOOL_ANNOTATIONS = Object.freeze({
	video_create_episode: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
	video_voice: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	video_plan: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_sync_scene: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_stills: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	video_storyboard: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	...VIDEO_MOTION_TOOL_ANNOTATIONS,
	...VIDEO_AUDIO_TOOL_ANNOTATIONS,
	...VIDEO_RENDER_TOOL_ANNOTATIONS,
	...VIDEO_CHECK_TOOL_ANNOTATIONS,
	video_manual: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	...VIDEO_JOURNAL_TOOL_ANNOTATIONS,
});

export const VIDEO_STUDIO_LIVE_TOOLS = [];

const errResult = (name, error) => ({ content: [{ type: "text", text: `${name} failed${error.code ? ` (${error.code})` : ""}: ${error.message}` }], isError: true });

export function videoStudioTools({ tool: rawTool, text }) {
	const tool = remindingTool(rawTool);
	return [
		tool(
			"video_create_episode",
			{
				title: "Create a CozyClay 3D video episode",
				description:
					"Create episodes/<slug>/episode.json for a 3D animated short or episode (9:16 or 16:9, default 24 fps). " +
					`Pass videoId to import the narration script, title, and language from the local :8005 server, or pass script beats directly. ${READ_VIDEO_MANUAL_FIRST}`,
				inputSchema: {
					slug: z.string().min(1).max(64).describe("Episode folder slug (lowercase letters, digits, - or _)"),
					title: z.string().optional(),
					topic: z.string().optional(),
					lang: z.enum(["fr", "en"]).optional(),
					aspect: z.enum(["9:16", "16:9"]).optional(),
					fps: z.number().int().min(12).max(60).optional(),
					videoId: z.string().min(1).optional().describe("Optional :8005 video ID to import narration script and link TTS"),
					voice: z.string().optional().describe("Voice preset ('hugo', 'lea') or ElevenLabs voiceId"),
					tempo: z.union([z.number().min(0.7).max(2.0), z.enum(["normal", "dynamique", "rapide", "tres-rapide"])]).optional().describe("The narration's speed, only when the user asks for one; none by default"),
					targetWpm: z.number().min(60).max(400).optional().describe("Words a minute instead of tempo"),
					script: z.union([z.string(), z.array(z.string())]).optional(),
					defaultSet: z.string().optional(),
					targetSec: z.number().min(5).max(1800).optional().describe("Target length in seconds; over 120 s the episode is long form (acts, many sets and cuts). Omit for a short"),
					format: z.enum(["short", "long"]).optional().describe("'long' alone means a 6-minute target"),
					overwrite: z.boolean().optional().describe("Default false: an existing episode is refused (EPISODE_EXISTS) and left as it is. true: start the existing episode again from nothing (its episode.json is emptied: sets, shots, edit)"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, title, topic, lang, aspect, fps, videoId, voice, tempo, targetWpm, script, defaultSet, targetSec, format, overwrite, rootDir }) => {
				try {
					let resolvedTitle = title || "", resolvedLang = lang || "fr", resolvedScript = script ?? [], dialogue = null;
					if (videoId && (!script || (Array.isArray(script) && !script.length))) {
						const imported = await importProposalFromNouveau({ videoId });
						resolvedTitle = resolvedTitle || imported.title;
						resolvedLang = lang || imported.lang;
						resolvedScript = imported.script; dialogue = imported.dialogue ?? null;
					}
					const { episode, paths } = createEpisode({
						rootDir, slug, title: resolvedTitle, topic: topic || resolvedTitle, lang: resolvedLang,
						aspect: aspect || "9:16", fps: fps ?? 24, videoId: videoId ?? null, defaultSet: defaultSet || "main", targetSec, format,
						voice: { voiceId: voice || undefined, tempo, targetWpm }, script: resolvedScript, dialogue, overwrite: overwrite === true,
					});
					return text(JSON.stringify({ ok: true, slug: episode.slug, episodeFile: paths.episodeFile, title: episode.title, lang: episode.lang, aspect: episode.aspect, format: episode.format, targetSec: episode.targetSec, fps: episode.fps, videoId: episode.source?.videoId ?? null, beatCount: episode.script.length }, null, 2));
				} catch (error) { return errResult("video_create_episode", error); }
			},
		),

		tool(
			"video_voice",
			{
				title: "Synthesize episode narration and word timestamps",
				description:
					"Generate episodes/<slug>/audio/voice.wav and word-level words.json via the local :8005 TTS/ASR server (ElevenLabs v4 Hugo/Léa + Deepgram) when the episode has a videoId, " +
					"else straight from ElevenLabs with the server's own key (timed by its alignment), or pass mock: true for an offline deterministic dry-run. Returns the indexed word list for cut cueing. " +
					"If it fails, stop and tell the user: never read .env or call a TTS API yourself." +
					" No speed by default: tempo only when the user asks for one (\"normal\" 1, \"dynamique\" 1.1, \"rapide\" 1.2, \"tres-rapide\" 1.3, or a number 0.7-2), or targetWpm (words a minute, tempo chosen from the take); a new speed reuses the take, never paying again. An audio imported into :8005 (voice \"upload\") is used as it is whatever the text's length; only force: true pays for a new take.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					videoId: z.string().min(1).optional(),
					voice: z.string().optional().describe("Voice preset ('hugo', 'lea'), ElevenLabs voiceId, or 'upload' for the audio imported into :8005"),
					tempo: z.union([z.number().min(0.7).max(2.0), z.enum(["normal", "dynamique", "rapide", "tres-rapide"])]).optional().describe("Only when the user asks for a speed; none by default"),
					targetWpm: z.number().min(60).max(400).optional().describe("Words a minute instead of tempo; not both"),
					force: z.boolean().optional(),
					mock: z.boolean().optional(),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, videoId, voice, tempo, targetWpm, force, mock, rootDir }) => {
				try {
					const res = await generateEpisodeVoice({ slug, rootDir, videoId: videoId ?? null, voice: voice ?? null, tempo: tempo ?? null, targetWpm: targetWpm ?? null, force: force === true, mock: mock === true });
					return text(JSON.stringify(voiceAnswer(slug, res), null, 2));
				} catch (error) { return errResult("video_voice", error); }
			},
		),

		tool(
			"video_plan",
			{
				title: "Compile word-cued episode timeline and shotlist",
				description:
					"Optionally update sets (sets.<id>.extras: [\"Élève 1\"] for background extras always shown), shots (shots[].present: [\"Name\"] lists who is present in that shot — inherited from the previous shot of the same set, absent characters auto-masked by vis track; shots[].appears / shots[].gone for props entering/leaving and for a change of state: the after object (puddle, broken, open) appears on the shot that shows it, never dressed before its cause, the before one is gone; shots[].changes: [{ object, becomes, at? }] does both for two objects of the set (the object is shown and becomes hidden before at, the reverse from at: \"S3+6\", a word, \"f:96\"; the start of the shot by default; inserts too; an unknown name is an error once the set is built); kind \"broll\" or \"insert\" with focus instead of subject; shots[].props: [\"phone\"] for held props), edit cues (unnumbered word cues pick the first occurrence after the previous shot; use word#N for an explicit occurrence), fx, transitions, grades (colour looks, or layers over the picture: viewfinder | live | cctv | phone_frame, see video_manual), finish (film grain + default base grade eq saturation 1.22 / contrast 1.06, no vignette: false for none, or { grain: 0..1, grade: 0..1|false }) or overlays in episodes/<slug>/episode.json, Every change the narration tells has an object that changes on screen (held, put down, handed over, launch, tip, hide/show); an insert on a screen carries a screen overlay; a worn accessory rides the body (ride { joint }) in the following shots. Then resolve all word/time/frame cues against words.json to write timeline.json and out/shotlist.md with pace and anti-monotony audit. The answer's advice (never a refusal) names a hook type the folder's last episodes already opened on and a set that no wide shot (EWS/WS/MWS) shows: vary the hook, and give such a set a wide master, a location B-roll (facade, detail, exterior) or a high/low angle.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					sets: z.record(z.string(), z.unknown()).optional(),
					shots: z.array(z.record(z.string(), z.unknown())).optional(),
					edit: z.array(z.record(z.string(), z.unknown())).optional(),
					fx: z.array(z.record(z.string(), z.unknown())).optional(),
					acts: z.array(z.record(z.string(), z.unknown())).optional().describe("Long form: [{ id, title, beat?, fromShot }], fromShot = the shot id the act opens on"),
					merge: z.boolean().optional().describe("Add to what the episode holds instead of replacing it (plan a long episode act by act)"),
					cinematic: z.boolean().optional().describe(CINEMATIC_HELP),
					hook: z.union([z.enum(HOOK_TYPES), z.object({ type: z.enum(HOOK_TYPES), note: z.string().optional() })]).optional().describe(`The opening hook chosen for this story (video_manual lists what each shows): ${HOOK_TYPES.join(" | ")}; or { type, note }. Recorded in timeline.json; the answer's advice notes a hook type the folder's last episodes already opened on`),
					overlays: z.array(z.record(z.string(), z.unknown())).optional().describe("On-screen elements cued like edit cues: { type: title|chip|dial|gauge|tag|float|marquee|toast|rings|schematic|screen|paper, at, until?, dur?, position?, ...props } (dial: a suffix such as \" jours\" makes it a count, \"41 jours\", not a clock; screen: phone|laptop|monitor|tv|tablet, style?: messaging|video-feed|profile|game-page|search|email, on?: the name or id of a screen object of the set (a tv, a laptop, a held phone) to show it on that object in the 3D shot instead of flat over the picture, lit by its level, an unknown name is an error once the set is built; paper: note|letter|card|sign|grade|poster; real brands allowed; min reading duration max(1.5, words/3)s)"),
					transitions: z.array(z.record(z.string(), z.unknown())).optional(),
					grades: z.array(z.record(z.string(), z.unknown())).optional(),
					finish: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
					lead: z.number().int().min(0).max(24).optional(),
					tail: z.number().min(0).max(5).optional(),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, merge, rootDir, ...fields }) => {
				try {
					if (hasPlanFields(fields)) {
						const { episode } = readEpisode(slug, { rootDir });
						writeEpisode(slug, applyPlanFields(episode, fields, merge === true), { rootDir });
					}
					const { episode: held } = readEpisode(slug, { rootDir });
					if (merge === true && !held.edit?.length && !held.shots?.length) return text(JSON.stringify({ ok: true, slug, saved: true, note: "Plan saved: add shots and edit cues to compile the timeline." }));
					const { timeline, paths } = planEpisode({ slug, rootDir });
					return text(JSON.stringify({
						ok: true, slug: timeline.slug, timelineFile: paths.timelineFile, shotlistFile: paths.shotlistFile,
						aspect: timeline.aspect, fps: timeline.fps, durationSec: timeline.durationSec, totalFrames: timeline.totalFrames,
						shotCount: timeline.shots.length, segmentCount: timeline.segments.length, fxCount: timeline.fx.length, overlayCount: timeline.overlays.length, ...directionSummary(timeline), pace: timeline.pace, hook: timeline.hook, advice: timeline.advice,
						acts: timeline.acts.map(({ id, title, startSec, endSec, segmentCount, cutsPerMin, sets: actSets }) => ({ id, title, startSec, endSec, segmentCount, cutsPerMin, sets: actSets })),
						// a long episode has hundreds of segments: the list stays in shotlist.md past 60
						segments: timeline.segments.length > 60 ? undefined : timeline.segments.map((s) => ({ id: s.id, shot: s.shot, set: s.set, startSec: s.startSec, endSec: s.endSec, durationSec: s.durationSec, size: s.size, view: s.view, move: s.move, reverse: s.reverse, cue: s.cue })),
					}, null, 2));
				} catch (error) { return errResult("video_plan", error); }
			},
		),

		tool(
			"video_sync_scene",
			{
				title: "Sync episode timeline sets and shots to CozyClay .cclayproject",
				description:
					"Create or non-destructively update episodes/<slug>/project.cclayproject from timeline.json: maps each set to a CozyClay scene with the episode's 9:16 or 16:9 shotAspect, builds per-shot cameraKeys from film vocabulary, and preserves existing 3D props, cast, and manual camera edits.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					resetCameras: z.boolean().optional().describe("true overwrites existing shot cameraKeys from timeline size/view/move"),
					seedCast: z.boolean().optional().describe("true (default) seeds a starter character on newly created empty sets"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, resetCameras, seedCast, rootDir }) => {
				try {
					const res = syncEpisodeScene({ slug, rootDir, resetCameras: resetCameras === true, seedCast: seedCast !== false });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_sync_scene", error); }
			},
		),

		tool(
			"video_stills",
			{
				title: "Render keyframe PNG stills for every episode shot",
				description:
					"Capture clean per-shot PNG keyframes into episodes/<slug>/out/stills/<shotId>.png via headless CozyClay 3D Toon (or mock: true offline) with content-hash caching so unchanged shots are skipped.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					shots: z.array(z.string()).optional().describe("Optional subset of shot IDs to render"),
					autoFix: z.boolean().optional().describe("Run visual review (no separate visualReview call needed first), re-render up to three camera alternatives per flagged shot and save improvements to the episode project with backup. Cinematic plans only. Run it before any manual video_frame_shot: a manually framed or locked camera is skipped (listed in skipped with its reason), and when no selected shot can be reframed it answers at once without capturing."),
					visualReview: z.boolean().optional().describe("Instead of cached stills, inspect multiple frames per take locally and write HTML and JSON reports. Requires Studio and FFmpeg."),
					scale: z.number().min(0.25).max(1).optional().describe("Resolution scale vs full aspect (default 0.5)"),
					sample: z.number().min(0).max(1).optional().describe("Normalized frame position inside each shot (default 0.35)"),
					force: z.boolean().optional(),
					mock: z.boolean().optional(),
					occlusion: z.boolean().optional().describe("Opt-in contact occlusion (toonVideo look, default false)"), line: z.enum(["color", "classic"]).optional().describe("Line style: color (default: ink a dark shade of each surface, three light steps) or classic (black ink, two steps); else episode.line"),
					studioUrl: z.string().url().optional(),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, shots, autoFix, visualReview, scale, sample, force, mock, occlusion, line, studioUrl, rootDir }, extra) => {
				const token = extra?._meta?.progressToken;
				const onProgress = token !== undefined && typeof extra?.sendNotification === "function"
					? ({ progress, total, message }) => { void Promise.resolve(extra.sendNotification({ method: "notifications/progress", params: { progressToken: token, progress, total, message } })).catch(() => {}); }
					: null;
				try {
					const res = await renderEpisodeStills({ slug, autoFix, visualReview, rootDir, shots: shots ?? null, scale: scale ?? 0.5, sample: sample ?? 0.35, force: force === true, mock: mock === true, occlusion: occlusion ?? null, line: line ?? null, studioUrl: studioUrl ?? null, signal: extra?.signal ?? null, onProgress });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_stills", error); }
			},
		),

		tool(
			"video_storyboard",
			{
				title: "Compose captioned storyboard contact sheet (storyboard.jpg)",
				description:
					"Assemble episodes/<slug>/out/storyboard.jpg from rendered shot stills and timeline.json with segment badges, timings, framing notes, FX flags, and spoken captions. A long episode is cut into pages of 40 tiles (page 1/N is attached by default, pass page to see another one; the answer says \"page N/M\"). Graphics shots show the overlay text. Pass attachImage: true to return the JPEG inline for visual review.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					mode: z.enum(["segments", "shots"]).optional().describe("segments (default: full cut order) or shots (unique 3D shots)"),
					cols: z.number().int().min(1).max(8).optional(),
					page: z.number().int().min(1).optional().describe("Page of the sheet to attach (default 1; the answer gives pageCount)"),
					attachImage: z.boolean().optional().describe("true attaches the asked page of the storyboard inline as an MCP image"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, mode, cols, page, attachImage, rootDir }) => {
				try {
					const res = buildEpisodeStoryboard({ slug, rootDir, mode: mode ?? "segments", cols: cols ?? null, page: page ?? 1 });
					const content = [{ type: "text", text: JSON.stringify(res, null, 2) }];
					if (attachImage === true) {
						content.push({ type: "image", data: readFileSync(res.pageFile).toString("base64"), mimeType: "image/jpeg" });
					}
					return { content };
				} catch (error) { return errResult("video_storyboard", error); }
			},
		),
		...videoMotionTools({ tool, text }),
		...videoAudioTools({ tool, text }),
		...videoRenderTools({ tool, text }),

		tool(
			"video_manual",
			{
				title: "Video Studio manual",
				description:
					"Read the Video Studio manual: call it first, once, for any video, Short or episode request, before any other video_* tool. " +
					"It gives the steps of this server's video tools and their order, set dressing, light, motion, cameras, the checks, sound levels and export. " +
					"Pass step (plan | cast | set | motion | checks | sound | render) to read again only the part for the step you are at.",
				inputSchema: { step: z.string().optional().describe("One step of the manual: plan, cast, set, motion, checks, sound or render. Omit for the whole manual") },
			},
			async ({ step } = {}) => text(videoManual({ surface: "mcp", step })),
		),
		...videoCheckTools({ tool, text }),
		...videoJournalTools({ tool, text }),
	];
}
