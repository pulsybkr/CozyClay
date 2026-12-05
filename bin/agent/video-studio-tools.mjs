// Studio WebUI Agent tools for the full CozyClay 3D Video Studio workflow (videoId -> voice -> plan -> 3D sets -> animate -> SFX -> MP4).
import { existsSync, readFileSync } from "node:fs";
import { createEpisode, readEpisode, writeEpisode } from "../video-studio/episode.mjs";
import { formatIndexedWords, generateEpisodeVoice, importProposalFromNouveau } from "../video-studio/nouveau-voice.mjs";
import { planEpisode } from "../video-studio/plan.mjs";
import { syncEpisodeScene } from "../video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../video-studio/dress-set.mjs";
import { emitVideoStudioEvent } from "./video-studio-routes.mjs";
import { renderEpisodeStills } from "../video-studio/stills.mjs";
import { buildEpisodeStoryboard } from "../video-studio/board.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../video-studio/motion-shots.mjs";
import { renderMotionGrid } from "../video-studio/motiongrid.mjs";
import { buildEpisodeSfx, listSfxLibrary } from "../video-studio/sfx.mjs";
import { runEpisodeMixcheck } from "../video-studio/mixcheck.mjs";
import { renderEpisodeClips } from "../video-studio/render-clips.mjs";
import { buildEpisodeSubtitles } from "../video-studio/subtitles.mjs";
import { masterEpisode } from "../video-studio/master.mjs";

const fn = (name, description, properties, required, handler) => ({
	type: "function",
	name,
	description,
	parameters: { type: "object", properties, ...(required?.length ? { required } : { required: [] }), additionalProperties: false },
	handler,
});

export function createVideoStudioAgentTools({ rootDir } = {}) {
	return [
		fn(
			"video_create_episode",
			"Create a 3D animated video episode (9:16 Short or 16:9). Pass videoId to import the narration script, title, and language from the local :8005 server, or pass script beats directly.",
			{
				slug: { type: "string", description: "Episode folder slug (lowercase letters, digits, - or _)" },
				videoId: { type: "string", description: "Optional :8005 video ID to import script/title/lang and link TTS" },
				title: { type: "string" },
				lang: { type: "string", enum: ["fr", "en"] },
				aspect: { type: "string", enum: ["9:16", "16:9"] },
				voice: { type: "string", description: "'hugo' (default) or 'lea' or ElevenLabs voiceId" },
				script: { type: "array", items: { type: "string" }, description: "Narration beat lines (optional when videoId is given)" },
			},
			[],
			async ({ slug, videoId, title, lang, aspect, voice, script }) => {
				let t = title || "", l = lang || "fr", s = script ?? [];
				if (videoId && (!Array.isArray(s) || !s.length)) {
					const imp = await importProposalFromNouveau({ videoId });
					t = t || imp.title; l = lang || imp.lang; s = imp.script;
				}
				const resolvedSlug = slug || (videoId ? String(videoId).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-") : "");
				const { episode, paths } = createEpisode({
					rootDir, slug: resolvedSlug, title: t, topic: t, lang: l, aspect: aspect || "9:16",
					videoId: videoId ?? null, voice: voice ? { voiceId: voice } : null, script: s,
				});
				return { ok: true, slug: episode.slug, title: episode.title, lang: episode.lang, aspect: episode.aspect, videoId: episode.source?.videoId ?? null, beatCount: episode.script.length, script: episode.script, episodeFile: paths.episodeFile };
			},
		),

		fn(
			"video_voice",
			"Synthesize episode voiceover via :8005 (ElevenLabs v4 Hugo/Léa + Deepgram word alignment + ffmpeg atempo) or mock: true offline. Returns indexedWords for word-cued cut planning.",
			{
				slug: { type: "string" },
				videoId: { type: "string" },
				voice: { type: "string" },
				tempo: { type: "number" },
				force: { type: "boolean" },
				mock: { type: "boolean" },
			},
			["slug"],
			async ({ slug, videoId, voice, tempo, force, mock }) => {
				const res = await generateEpisodeVoice({ slug, rootDir, videoId: videoId ?? null, voice: voice ?? null, tempo: tempo ?? null, force: force === true, mock: mock === true });
				return { ok: true, slug, cached: res.cached, provider: res.provider, durationSec: res.durationSec, wordCount: res.wordCount, indexedWords: formatIndexedWords(res.words) };
			},
		),

		fn(
			"video_plan",
			"Update sets, shots, edit cues, or fx in episode.json and compile word-cued timeline.json + shotlist.md with pace & anti-monotony audit.",
			{
				slug: { type: "string" },
				sets: { type: "object" },
				shots: { type: "array", items: { type: "object" } },
				edit: { type: "array", items: { type: "object" } },
				fx: { type: "array", items: { type: "object" } },
				lead: { type: "integer" },
				tail: { type: "number" },
			},
			["slug"],
			async ({ slug, sets, shots, edit, fx, lead, tail }) => {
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
				const { timeline } = planEpisode({ slug, rootDir });
				return { ok: true, slug, aspect: timeline.aspect, durationSec: timeline.durationSec, shotCount: timeline.shots.length, segmentCount: timeline.segments.length, pace: timeline.pace };
			},
		),

		fn(
			"video_sync_scene",
			"Sync timeline sets & shots into episodes/<slug>/project.cclayproject (9:16 or 16:9) and push a live preview update to the Studio viewport. Dress each set directly with video_dress_set.",
			{
				slug: { type: "string" },
				resetCameras: { type: "boolean" },
			},
			["slug"],
			async ({ slug, resetCameras }) => {
				const res = syncEpisodeScene({ slug, rootDir, resetCameras: resetCameras === true });
				emitVideoStudioEvent({ type: "project.updated", slug, sceneId: res.sets?.[0]?.sceneId ?? null, step: "sync" });
				return { ...res, nextStep: "Dress each set directly inside project.cclayproject using video_dress_set (lighting, lights, textures, cast, primitives, and Polyfork/Poly Pizza libraryAssets), then render stills & storyboard." };
			},
		),

		fn(
			"video_dress_set",
			"Dress a 3D set inside episodes/<slug>/project.cclayproject and live-update the Studio viewport onto that set: atmosphere lighting preset or object { preset, sky, skyTop, ambient, fill, fog, exposure, keyLight }, practical lights (point-light/spot-light/directional-light), cast characters, textured primitives (material: wood/brick/stone/concrete/fabric/metal/glass/ceramic/plastic/rubber/paper/foliage/straw/clay, finish: matte/satin/gloss, glow), and Polyfork/Poly Pizza GLB libraryAssets.",
			{
				slug: { type: "string" },
				set: { type: "string", description: "Set id or name from timeline" },
				lighting: { description: "Preset string ('day','overcast','golden','dusk','night','interior','stage') OR object { preset, sky, skyTop, ambient, fill, fog, exposure, keyLight }" },
				characters: { type: "array", items: { type: "object" }, description: "[{ id, x, y, z, rot, scale, tint, model, subject }]" },
				primitives: { type: "array", items: { type: "object" }, description: "[{ kind, name, x, y, z, rot, scaleX, scaleY, scaleZ, color, material, finish, glow }]" },
				lights: { type: "array", items: { type: "object" }, description: "[{ kind: 'point-light'|'spot-light'|'directional-light', name, x, y, z, color, intensity, range, angle, shadow, aim }]" },
				libraryAssets: { type: "array", items: { type: "object" }, description: "[{ source: 'polyfork'|'polypizza', id, glbUrl?, params?, want?, name?, x, y, z, rot, height?, clay? }]" },
				removeIds: { type: "array", items: { type: "string" } },
				clearObjects: { type: "boolean" },
				refitCameras: { type: "boolean" },
			},
			["slug", "set"],
			async ({ slug, set, lighting, characters, primitives, lights, libraryAssets, removeIds, clearObjects, refitCameras }) => {
				const res = await dressEpisodeSet({
					slug, set, lighting: lighting ?? null, characters: characters ?? null, primitives: primitives ?? null,
					lights: lights ?? null, libraryAssets: libraryAssets ?? null, removeIds: removeIds ?? null,
					clearObjects: clearObjects === true, refitCameras: refitCameras !== false, rootDir,
				});
				emitVideoStudioEvent({ type: "project.updated", slug, sceneId: res.sceneId, step: "dress" });
				return res;
			},
		),

		fn(
			"video_stills",
			"Render per-shot PNG keyframes (episodes/<slug>/out/stills/<shotId>.png) via headless CozyClay 3D Toon with hash caching.",
			{ slug: { type: "string" }, shots: { type: "array", items: { type: "string" } }, scale: { type: "number" }, force: { type: "boolean" }, mock: { type: "boolean" } },
			["slug"],
			async ({ slug, shots, scale, force, mock }) => renderEpisodeStills({ slug, rootDir, shots: shots ?? null, scale: scale ?? 0.5, force: force === true, mock: mock === true }),
		),

		fn(
			"video_storyboard",
			"Compose captioned out/storyboard.jpg contact sheet and attach it inline for visual review.",
			{ slug: { type: "string" }, mode: { type: "string", enum: ["segments", "shots"] }, cols: { type: "integer" } },
			["slug"],
			async ({ slug, mode, cols }) => {
				const res = buildEpisodeStoryboard({ slug, rootDir, mode: mode ?? "segments", cols: cols ?? null });
				const dataUrl = `data:image/jpeg;base64,${readFileSync(res.storyboardFile).toString("base64")}`;
				return { ...res, dataUrls: [dataUrl] };
			},
		),

		fn(
			"video_shot_scene",
			"Read one shot's lowvis scene JSON (characters, props, Studio IDs, frameCount) before animating it with video_animate_shot.",
			{ slug: { type: "string" }, shotId: { type: "string" } },
			["slug", "shotId"],
			async ({ slug, shotId }) => lowvisSceneForShot({ slug, shotId, rootDir }),
		),

		fn(
			"video_animate_shot",
			"Compile an independent short (1.5-3.5s) lowvis motion spec for one shot and stitch its raw bone track into project.cclayproject (live-updating the Studio viewport). Use expressive verbs: walk { to: [x,z] }, turn { to: deg }, sit { on: propId }, pose { L: [x,y,z], R: [x,y,z], lean: deg, twist: deg, look: [x,y,z], nod: true, bow: deg }, hold/place.",
			{ slug: { type: "string" }, shotId: { type: "string" }, spec: { type: "object" }, scene: { type: "object" } },
			["slug", "shotId", "spec"],
			async ({ slug, shotId, spec, scene }) => {
				const res = await animateEpisodeShot({ slug, shotId, spec, scene: scene ?? null, rootDir });
				if (res.ok) emitVideoStudioEvent({ type: "project.updated", slug, sceneId: res.sceneId, step: "animate" });
				return res;
			},
		),

		fn(
			"video_motion_grid",
			"Render 6-9 frame flipbook contact sheets (out/grids/<shotId>.jpg) and attach the first grid inline for motion QC.",
			{ slug: { type: "string" }, shots: { type: "array", items: { type: "string" } }, count: { type: "integer" }, mock: { type: "boolean" } },
			["slug"],
			async ({ slug, shots, count, mock }) => {
				const res = await renderMotionGrid({ slug, shots: shots ?? null, count: count ?? 6, mock: mock === true, rootDir });
				const first = res.grids[0]?.gridFile;
				return { ...res, ...(first && existsSync(first) ? { dataUrls: [`data:image/jpeg;base64,${readFileSync(first).toString("base64")}`] } : {}) };
			},
		),

		fn(
			"video_sfx_library",
			"List cached/local SFX clips before generating new ElevenLabs sound effects.",
			{ query: { type: "string" } },
			[],
			async ({ query }) => {
				const items = listSfxLibrary({ query: query ?? "", rootDir: rootDir ?? null });
				return { ok: true, count: items.length, items: items.slice(0, 60) };
			},
		),

		fn(
			"video_sfx",
			"Update episode.json sound (clips/events/ambiences/music), generate missing SFX via ElevenLabs (dry: true to check cost first), and mix audio/sfx.wav.",
			{ slug: { type: "string" }, sound: { type: "object" }, dry: { type: "boolean" }, mock: { type: "boolean" } },
			["slug"],
			async ({ slug, sound, dry, mock }) => {
				if (sound) {
					const { episode } = readEpisode(slug, { rootDir });
					episode.sound = sound;
					writeEpisode(slug, episode, { rootDir });
				}
				return buildEpisodeSfx({ slug, rootDir, dry: dry === true, mock: mock === true });
			},
		),

		fn(
			"video_mixcheck",
			"Check voice-vs-SFX/music masking margin (default 3 dB in 0.4s windows) before mastering.",
			{ slug: { type: "string" }, marginDb: { type: "number" } },
			["slug"],
			async ({ slug, marginDb }) => runEpisodeMixcheck({ slug, marginDb: marginDb ?? 3.0, rootDir }),
		),

		fn(
			"video_render_clips",
			"Render per-shot 3D Toon MP4 clips (out/clips/<shotId>.mp4) with content-hash caching.",
			{ slug: { type: "string" }, shots: { type: "array", items: { type: "string" } }, scale: { type: "number" }, force: { type: "boolean" }, mock: { type: "boolean" } },
			["slug"],
			async ({ slug, shots, scale, force, mock }) => renderEpisodeClips({ slug, rootDir, shots: shots ?? null, scale: scale ?? 1.0, force: force === true, mock: mock === true }),
		),

		fn(
			"video_subtitles",
			"Generate word-synced ASS subtitles (out/subtitles.ass) with active-word highlight.",
			{ slug: { type: "string" }, maxWords: { type: "integer" } },
			["slug"],
			async ({ slug, maxWords }) => buildEpisodeSubtitles({ slug, rootDir, maxWords: maxWords ?? null }),
		),

		fn(
			"video_master",
			"Assemble final MP4 with cuts, FX, burned ASS captions, and two-pass EBU R128 -14 LUFS mastering into out/<slug>-final.mp4.",
			{ slug: { type: "string" }, subtitles: { type: "boolean" }, targetLufs: { type: "number" } },
			["slug"],
			async ({ slug, subtitles, targetLufs }) => masterEpisode({ slug, rootDir, subtitles: subtitles !== false, targetLufs: targetLufs ?? -14 }),
		),
	];
}
