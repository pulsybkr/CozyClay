// CozyClay 3D Video Studio MCP tools (Phase 1: episode creation, :8005 voice/ASR, word-cued timeline plan).
import { z } from "zod";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { formatIndexedWords, generateEpisodeVoice, importProposalFromNouveau } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";

export const VIDEO_STUDIO_TOOL_ANNOTATIONS = Object.freeze({
	video_create_episode: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
	video_voice: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	video_plan: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
});

export const VIDEO_STUDIO_LIVE_TOOLS = [];

export function videoStudioTools({ tool, text }) {
	return [
		tool(
			"video_create_episode",
			{
				title: "Create a CozyClay 3D video episode",
				description:
					"Create episodes/<slug>/episode.json for a 3D animated short or episode (9:16 or 16:9, default 24 fps). " +
					"Pass videoId to import the narration script, title, and language directly from the local :8005 server, or pass script beats directly.",
				inputSchema: {
					slug: z.string().min(1).max(64).describe("Episode folder slug (lowercase letters, digits, - or _)"),
					title: z.string().optional().describe("Episode title"),
					topic: z.string().optional().describe("Short topic/hook description"),
					lang: z.enum(["fr", "en"]).optional().describe("Spoken language: fr (default) or en"),
					aspect: z.enum(["9:16", "16:9"]).optional().describe("Video aspect ratio: 9:16 (default Shorts) or 16:9"),
					fps: z.number().int().min(12).max(60).optional().describe("Frames per second (default 24)"),
					videoId: z.string().min(1).optional().describe("Optional :8005 video ID to import narration script and link TTS"),
					voice: z.string().optional().describe("Voice preset or ElevenLabs voiceId (default 'hugo', or 'lea')"),
					script: z.union([z.string(), z.array(z.string())]).optional().describe("Narration script text or array of beat lines"),
					defaultSet: z.string().optional().describe("Default 3D set id (default 'main')"),
					rootDir: z.string().optional().describe("Optional workspace root override (for tests)"),
				},
			},
			async ({ slug, title, topic, lang, aspect, fps, videoId, voice, script, defaultSet, rootDir }) => {
				try {
					let resolvedTitle = title || "";
					let resolvedLang = lang || "fr";
					let resolvedScript = script ?? [];
					if (videoId && (!script || (Array.isArray(script) && !script.length))) {
						const imported = await importProposalFromNouveau({ videoId });
						resolvedTitle = resolvedTitle || imported.title;
						resolvedLang = lang || imported.lang;
						resolvedScript = imported.script;
					}
					const { episode, paths } = createEpisode({
						rootDir,
						slug,
						title: resolvedTitle,
						topic: topic || resolvedTitle,
						lang: resolvedLang,
						aspect: aspect || "9:16",
						fps: fps ?? 24,
						videoId: videoId ?? null,
						defaultSet: defaultSet || "main",
						voice: voice ? { voiceId: voice } : null,
						script: resolvedScript,
					});
					return text(JSON.stringify({
						ok: true,
						slug: episode.slug,
						episodeFile: paths.episodeFile,
						title: episode.title,
						lang: episode.lang,
						aspect: episode.aspect,
						fps: episode.fps,
						videoId: episode.source?.videoId ?? null,
						beatCount: episode.script.length,
					}, null, 2));
				} catch (error) {
					return { content: [{ type: "text", text: `video_create_episode failed: ${error.message}` }], isError: true };
				}
			},
		),

		tool(
			"video_voice",
			{
				title: "Synthesize episode narration and word timestamps",
				description:
					"Generate episodes/<slug>/audio/voice.wav and word-level words.json via the local :8005 TTS/ASR server (ElevenLabs v4 Hugo/Léa + Deepgram, accelerated with ffmpeg atempo), " +
					"or pass mock: true for an offline deterministic dry-run. Returns the indexed word list for cut cueing.",
				inputSchema: {
					slug: z.string().min(1).max(64).describe("Episode slug"),
					videoId: z.string().min(1).optional().describe("Optional :8005 videoId override"),
					voice: z.string().optional().describe("Voice preset ('hugo', 'lea') or ElevenLabs voiceId"),
					tempo: z.number().min(0.7).max(2.0).optional().describe("ffmpeg atempo multiplier (default 1.3)"),
					force: z.boolean().optional().describe("Ignore cached voice/words and regenerate"),
					mock: z.boolean().optional().describe("true generates silent WAV + synthetic word timestamps offline"),
					rootDir: z.string().optional().describe("Optional workspace root override (for tests)"),
				},
			},
			async ({ slug, videoId, voice, tempo, force, mock, rootDir }) => {
				try {
					const res = await generateEpisodeVoice({
						slug,
						rootDir,
						videoId: videoId ?? null,
						voice: voice ?? null,
						tempo: tempo ?? null,
						force: force === true,
						mock: mock === true,
					});
					return text(JSON.stringify({
						ok: true,
						slug,
						cached: res.cached,
						provider: res.provider,
						reused: res.reused,
						voiceId: res.voiceId,
						tempo: res.tempo,
						durationSec: res.durationSec,
						wordCount: res.wordCount,
						indexedWords: formatIndexedWords(res.words),
					}, null, 2));
				} catch (error) {
					return { content: [{ type: "text", text: `video_voice failed: ${error.message}` }], isError: true };
				}
			},
		),

		tool(
			"video_plan",
			{
				title: "Compile word-cued episode timeline and shotlist",
				description:
					"Optionally update sets, shots, edit cues, or fx in episodes/<slug>/episode.json, then resolve all word/time/frame cues against words.json to write timeline.json and out/shotlist.md with pace and anti-monotony audit.",
				inputSchema: {
					slug: z.string().min(1).max(64).describe("Episode slug"),
					sets: z.record(z.string(), z.unknown()).optional().describe("Optional 3D set definitions keyed by set id"),
					shots: z.array(z.record(z.string(), z.unknown())).optional().describe("Optional shot definitions [{ id, set, size, view, move, subject, action }]"),
					edit: z.array(z.record(z.string(), z.unknown())).optional().describe("Optional cut list [{ at, shot, lead, from, to, reverse, look, set, size, view, move }]"),
					fx: z.array(z.record(z.string(), z.unknown())).optional().describe("Optional post-FX cues [{ at, type, durationFrames, strength, color }]"),
					lead: z.number().int().min(0).max(24).optional().describe("Default frame lead before word cues (default 2)"),
					tail: z.number().min(0).max(5).optional().describe("Trailing seconds after final word (default 0.8)"),
					rootDir: z.string().optional().describe("Optional workspace root override (for tests)"),
				},
			},
			async ({ slug, sets, shots, edit, fx, lead, tail, rootDir }) => {
				try {
					if (sets || shots || edit || fx || lead !== undefined || tail !== undefined) {
						const { episode } = readEpisode(slug, { rootDir });
						if (sets) episode.sets = sets;
						if (shots) episode.shots = shots;
						if (edit) episode.edit = edit;
						if (fx) episode.fx = fx;
						if (lead !== undefined) episode.lead = lead;
						if (tail !== undefined) episode.tail = tail;
						writeEpisode(slug, episode, { rootDir });
					}
					const { timeline, paths } = planEpisode({ slug, rootDir });
					return text(JSON.stringify({
						ok: true,
						slug: timeline.slug,
						timelineFile: paths.timelineFile,
						shotlistFile: paths.shotlistFile,
						aspect: timeline.aspect,
						fps: timeline.fps,
						durationSec: timeline.durationSec,
						totalFrames: timeline.totalFrames,
						shotCount: timeline.shots.length,
						segmentCount: timeline.segments.length,
						fxCount: timeline.fx.length,
						pace: timeline.pace,
						segments: timeline.segments.map((s) => ({
							id: s.id, shot: s.shot, set: s.set, startSec: s.startSec, endSec: s.endSec, durationSec: s.durationSec,
							size: s.size, view: s.view, move: s.move, reverse: s.reverse, cue: s.cue,
						})),
					}, null, 2));
				} catch (error) {
					return { content: [{ type: "text", text: `video_plan failed: ${error.message}` }], isError: true };
				}
			},
		),
	];
}
