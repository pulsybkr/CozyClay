import { correctFromStudio } from "./video-studio-correction.mjs";
// Studio WebUI Agent tools for the full CozyClay 3D Video Studio workflow (videoId -> voice -> plan -> 3D sets -> animate -> SFX -> MP4).
import { existsSync, readFileSync } from "node:fs";
import { createEpisode, readEpisode, writeEpisode } from "../video-studio/episode.mjs";
import { CINEMATIC_HELP, directionSummary } from "../video-studio/cinematic.mjs";
import { applyPlanFields, hasPlanFields } from "../video-studio/plan-merge.mjs";
import { HOOK_TYPES } from "../video-studio/hook-catalogue.mjs";
import { generateEpisodeVoice, voiceAnswer, importProposalFromNouveau } from "../video-studio/nouveau-voice.mjs";
import { planEpisode } from "../video-studio/plan.mjs";
import { syncEpisodeScene } from "../video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../video-studio/dress-set.mjs";
import { keepStudioWork, openEpisodeInLiveStudio, saveEpisodeFromLiveStudio } from "./video-studio-live-bridge.mjs";
import { renderEpisodeStills } from "../video-studio/stills.mjs";
import { buildEpisodeStoryboard } from "../video-studio/board.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../video-studio/motion-shots.mjs";
import { remoteRender } from "../video-studio/render-remote.mjs";
import { renderMotionGrid } from "../video-studio/motiongrid.mjs";
import { createVideoStudioFinishTools } from "./video-studio-finish-tools.mjs";
import { createVideoDirectorTool } from "./video-director-tool.mjs";
import { createVideoCheckTool } from "./video-check-tool.mjs";
import { createVideoFrameTool } from "./video-frame-tool.mjs";
import { createVideoCastTool } from "./video-cast-tool.mjs";
import { createVideoManualTool, remindingAgentTools } from "./video-manual-tool.mjs";
import { createVideoJournalTools } from "./video-journal-tools.mjs";
import { journalScoped } from "./video-journal.mjs";
import { READ_VIDEO_MANUAL_FIRST } from "../video-studio/manual.mjs";
import { SURFACE_HELP } from "../video-studio/surface-advice.mjs";
import { MARKS_HELP } from "../video-studio/set-marks.mjs";
import { BREAKS_HELP } from "../video-studio/set-breaks.mjs";
import { AFTERS_HELP } from "../video-studio/set-afters.mjs";

// Each handler runs in the Studio agent's journal scope (video-journal.mjs): the phases of a render or a master it starts are the Studio's.
const fn = (name, description, properties, required, handler) => ({
	type: "function", name, description,
	parameters: { type: "object", properties, ...(required?.length ? { required } : { required: [] }), additionalProperties: false },
	handler: journalScoped(handler),
});

export function createVideoStudioAgentTools({ rootDir, liveHub = null, workspaceHandle = null, admission = null, studioIdentity = null } = {}) {
	const live = { liveHub, workspaceHandle, admission, studioIdentity };
	const syncFromStudio = async (slug, mock) => mock || !liveHub?.command || !workspaceHandle
		? null : saveEpisodeFromLiveStudio({ slug, rootDir, ...live });
	// A tool that edits the episode file and then reopens it in the Studio first takes what the Studio holds (motion takes,
	// sculpts, cameras made live): otherwise that reopening would replace the live work with the older file (keepStudioWork).
	const keepLiveWork = (slug, replace = null) => (liveHub?.command && workspaceHandle ? keepStudioWork({ slug, rootDir, ...live, replace }) : null);
	return remindingAgentTools([
		fn(
			"video_create_episode",
			`Create a 3D animated video episode (9:16 Short or 16:9). Pass videoId to import the narration script, title, and language from the local :8005 server, or pass script beats directly. ${READ_VIDEO_MANUAL_FIRST}`,
			{
				slug: { type: "string", description: "Episode folder slug (lowercase letters, digits, - or _)" },
				videoId: { type: "string", description: "Optional :8005 video ID to import script/title/lang and link TTS" },
				title: { type: "string" },
				lang: { type: "string", enum: ["fr", "en"] },
				aspect: { type: "string", enum: ["9:16", "16:9"] },
				voice: { type: "string", description: "'hugo' (default) or 'lea' or ElevenLabs voiceId" },
				tempo: { type: "string", description: "A name or a number as text (\"1.15\"). The narration's speed, only when the user asks for one: \"normal\", \"dynamique\", \"rapide\", \"tres-rapide\" or 0.7-2; none by default" }, targetWpm: { type: "number", description: "Words a minute instead of tempo" },
				script: { type: "array", items: { type: "string" }, description: "Narration beat lines (optional when videoId is given)" },
				targetSec: { type: "number", description: "Target length in seconds. Over 120 s the episode is long form (acts, many sets and cuts); omit for a short" },
				format: { type: "string", enum: ["short", "long"], description: "'long' alone means a 6-minute target" },
				overwrite: { type: "boolean", description: "Default false: an existing episode is refused (code EPISODE_EXISTS) and left as it is. true: start the existing episode again from nothing (its episode.json is emptied: sets, shots, edit)" },
			},
			[],
			async ({ slug, videoId, title, lang, aspect, voice, tempo, targetWpm, script, targetSec, format, overwrite }) => {
				let t = title || "", l = lang || "fr", s = script ?? [], dialogue = null;
				if (videoId && (!Array.isArray(s) || !s.length)) {
					const imp = await importProposalFromNouveau({ videoId });
					t = t || imp.title; l = lang || imp.lang; s = imp.script; dialogue = imp.dialogue ?? null;
				}
				const resolvedSlug = slug || (videoId ? String(videoId).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-") : "");
				let created;
				try {
					created = createEpisode({
						rootDir, slug: resolvedSlug, title: t, topic: t, lang: l, aspect: aspect || "9:16",
						videoId: videoId ?? null, voice: { voiceId: voice || undefined, tempo, targetWpm }, script: s, dialogue, targetSec, format, overwrite: overwrite === true,
					});
				} catch (error) { if (error?.code !== "EPISODE_EXISTS") throw error; return { ok: false, code: error.code, slug: error.slug, error: error.message }; }
				const { episode, paths } = created;
				return { ok: true, slug: episode.slug, title: episode.title, lang: episode.lang, aspect: episode.aspect, format: episode.format, targetSec: episode.targetSec, videoId: episode.source?.videoId ?? null, beatCount: episode.script.length, script: episode.script, episodeFile: paths.episodeFile };
			},
		),

		fn(
			"video_voice",
			"Synthesize episode voiceover via :8005 (ElevenLabs v4 Hugo/Léa + Deepgram word alignment) when the episode has a videoId, else straight from ElevenLabs with the server's key, or mock: true offline. Returns indexedWords for word-cued cut planning. If it fails, stop and tell the user: never read .env or call a TTS API yourself. No speed by default: tempo only when the user asks for one (\"normal\" 1, \"dynamique\" 1.1, \"rapide\" 1.2, \"tres-rapide\" 1.3, or a number 0.7-2), or targetWpm (words a minute, tempo chosen from the take); a new speed reuses the take, never paying again. An audio imported into :8005 (voice \"upload\") is used as it is whatever the text's length; only force: true pays for a new take.",
			{
				slug: { type: "string" },
				videoId: { type: "string" },
				voice: { type: "string", description: "'hugo', 'lea', an ElevenLabs voiceId, or 'upload' for the audio imported into :8005" },
				tempo: { type: "string", description: "A name or a number as text (\"1.15\"). Only when the user asks for a speed: \"normal\", \"dynamique\", \"rapide\", \"tres-rapide\" or 0.7-2; none by default" }, targetWpm: { type: "number", description: "Words a minute instead of tempo; not both" },
				force: { type: "boolean" },
				mock: { type: "boolean" },
			},
			["slug"],
			async ({ slug, videoId, voice, tempo, targetWpm, force, mock }) => {
				const res = await generateEpisodeVoice({ slug, rootDir, videoId: videoId ?? null, voice: voice ?? null, tempo: tempo ?? null, targetWpm: targetWpm ?? null, force: force === true, mock: mock === true });
				return voiceAnswer(slug, res);
			},
		),

		fn(
			"video_plan",
			"Update sets (sets.<id>.extras for background extras always shown), shots (shots[].present: [\"Name\"] per-shot presence inherited across the set, absent cast auto-hidden via vis track; shots[].appears / shots[].gone for props entering or leaving and for a change of state: the after object (puddle, broken, open) appears on the shot that shows it, never dressed before its cause, the before one is gone; shots[].changes: [{ object, becomes, at? }] does both for two objects of the set (the object is shown and becomes hidden before at, the reverse from at: \"S3+6\", a word, \"f:96\"; the start of the shot by default; inserts too; an unknown name is an error once the set is built)), edit cues (unnumbered word cues pick the first occurrence after the previous shot; use word#N for an explicit occurrence), fx, transitions, grades, finish, or on-screen overlays (title, chip, dial, gauge, tag, float, marquee, toast, rings, schematic, screen, paper: see the cozyclay-video skill) in episode.json and compile word-cued timeline.json + shotlist.md with pace & anti-monotony audit. A shot is a character shot (subject + action, the default) or B-roll: kind \"broll\" (a place, an exterior, a cutaway, a transition) or kind \"insert\" (big close-up of an object) with focus = what the camera frames, no subject needed. shots[].props: [\"phone\"] = the props the action's hand takes or carries (short names), which the set must hold under that name. Every change the narration tells has an object that changes on screen (held, put down, handed over, launch, tip, hide/show); an insert on a screen carries a screen overlay (with on: the name or id of the screen object of the set, it is drawn on that object in the 3D shot, lit by its level); a worn accessory (badge, number, tie, bag) rides the body (ride { joint }) in the following shots. A kind \"schematic\", \"screen\" or \"page\" shot is a pure graphic plate (overlays only, no set built). fx: [{ at, type: flash|impact|shake|zoom_punch|crash_zoom|push_in|handheld|slowmo|speed_ramp|freeze|glitch|vhs, durationFrames?, strength?, rate? }]; transitions: [{ at: \"S4\", kind: whip|dip_black|dip_white|flash|smash_zoom|glitch|vhs, frames?, dir? }] (a hard cut is the default); grades: [{ look: power|turn|night|flashback|dread|warm|cold|noir|neon, shots: [ids] or from/to cues, strength? }]; finish: false switches the film grain and base grade off; shots[].effects: [{ preset, at: frames into the shot, durationFrames?, target?, pos? }] particle cues. hook = the opening hook chosen for this story; the answer's advice (never a refusal) names a hook type the last episodes already opened on and a set no wide shot (EWS/WS/MWS) shows.",
			{
				slug: { type: "string" },
				sets: { type: "object" },
				shots: { type: "array", items: { type: "object" } },
				edit: { type: "array", items: { type: "object" } },
				fx: { type: "array", items: { type: "object" } },
				acts: { type: "array", items: { type: "object" }, description: "Long form: [{ id, title, beat?, fromShot }], fromShot = the shot id the act opens on, in edit order" },
				merge: { type: "boolean", description: "Add to what the episode already holds (sets by id, shots and acts by id, edit and fx appended) instead of replacing: plan a long episode act by act" },
				overlays: { type: "array", items: { type: "object" } },
				transitions: { type: "array", items: { type: "object" } },
				grades: { type: "array", items: { type: "object" } },
				finish: { description: "the film grain: false for none, or { grain: 0..1 }" },
				lead: { type: "integer" }, tail: { type: "number" },
				cinematic: { type: "boolean", description: CINEMATIC_HELP },
				hook: { type: "string", enum: [...HOOK_TYPES], description: "The opening hook chosen for this story (video_manual lists what each shows); recorded in timeline.json, the answer's advice notes a type the last episodes already opened on" },
			},
			["slug"],
			async ({ slug, merge, ...fields }) => {
				if (hasPlanFields(fields)) {
					const { episode } = readEpisode(slug, { rootDir });
					writeEpisode(slug, applyPlanFields(episode, fields, merge === true), { rootDir });
				}
				const { episode: planned } = readEpisode(slug, { rootDir });
				if (merge === true && !planned.edit?.length && !planned.shots?.length) return { ok: true, slug, saved: true, note: "Plan saved: add shots and edit cues to compile the timeline." };
				const { timeline } = planEpisode({ slug, rootDir });
				return { ok: true, slug, aspect: timeline.aspect, durationSec: timeline.durationSec, shotCount: timeline.shots.length, overlayCount: timeline.overlays.length, segmentCount: timeline.segments.length, ...directionSummary(timeline), pace: timeline.pace, hook: timeline.hook, advice: timeline.advice };
			},
		),

		fn(
			"video_sync_scene",
			"Sync timeline sets & shots into episodes/<slug>/project.cclayproject (9:16 or 16:9) AND load the multi-scene project directly into the live Studio viewport so you can build, light, verify (2D plan + frame), switch scenes (run_action scene.switch), and animate with the native motion tool.",
			{
				slug: { type: "string" },
				resetCameras: { type: "boolean" },
				replaceOpenProject: { type: "boolean", description: "Default false: when the Studio holds another project than this episode (objects or characters in a scene), nothing is synced and the call is refused (code OTHER_PROJECT_OPEN), so its unsaved work is not lost. true: replace that project anyway. The Studio's work on this same episode is always saved into the episode first" },
			},
			["slug"],
			async ({ slug, resetCameras, replaceOpenProject }) => {
				await keepLiveWork(slug, replaceOpenProject === true);
				const res = syncEpisodeScene({ slug, rootDir, resetCameras: resetCameras === true });
				const studio = await openEpisodeInLiveStudio({ slug, rootDir, activeSceneId: res.sets?.[0]?.sceneId ?? null, ...live });
				return {
					...res,
					openedInStudio: studio.openedInStudio,
					activeSceneId: studio.activeSceneId ?? res.sets?.[0]?.sceneId ?? null,
					nextStep: studio.openedInStudio
						? "Project is now LIVE in Studio. Dress, light, verify (verify_result visual:'plan' + 'frame'), and animate (native motion tool) each set directly in Studio; switch sets with run_action scene.switch; then call video_save_project (or video_stills/video_render_clips which auto-save)."
						: "Dress each set inside project.cclayproject using video_dress_set, then render stills & storyboard.",
				};
			},
		),

		fn(
			"video_save_project",
			"Save the live multi-scene Studio project (all dressed sets, lights, embedded assets, native motion takes, and refined shot cameras) directly into episodes/<slug>/project.cclayproject.",
			{ slug: { type: "string" } },
			["slug"],
			async ({ slug }) => saveEpisodeFromLiveStudio({ slug, rootDir, ...live }),
		),

		fn(
			"video_dress_set",
			"Dress a 3D set inside episodes/<slug>/project.cclayproject and live-update the Studio viewport onto that set: atmosphere lighting preset or object { preset, sky, skyTop, ambient, fill, fog, exposure, wind, keyLight } (wind: 0..1, a light breath of air on hair and loose clothes; 0 for a closed room without air; default 0.3), practical lights (point-light/spot-light/directional-light), cast characters, textured primitives (material: wood/brick/stone/concrete/fabric/metal/glass/ceramic/plastic/rubber/paper/foliage/straw/clay or a room material, finish: matte/satin/gloss, glow), and Polyfork/Poly Pizza GLB libraryAssets. " + SURFACE_HELP + " " + MARKS_HELP + " " + BREAKS_HELP + " " + AFTERS_HELP,
			{
				slug: { type: "string" },
				set: { type: "string", description: "Set id or name from timeline" },
				lighting: { description: "Preset string ('day','overcast','golden','dusk','night','interior','stage') OR object { preset, sky, skyTop, ambient, fill, fog, exposure, wind, keyLight }" },
				characters: { type: "array", items: { type: "object" }, description: "[{ id, x, y, z, rot, scale, tint, model, subject }]" },
				primitives: { type: "array", items: { type: "object" }, description: "[{ kind, name, x, y, z, rot, scaleX, scaleY, scaleZ, color, material, finish, glow }]" },
				lights: { type: "array", items: { type: "object" }, description: "[{ kind: 'point-light'|'spot-light'|'directional-light', name, x, y, z, color, intensity, range, angle, shadow, aim }]" },
				libraryAssets: { type: "array", items: { type: "object" }, description: "[{ source: 'polyfork'|'polypizza', id, glbUrl?, params?, want?, name?, x, y, z, rot, height?, clay? }]" },
				removeIds: { type: "array", items: { type: "string" } },
				clearObjects: { type: "boolean" },
				refitCameras: { type: "boolean" },
				updates: { type: "array", items: { type: "object" }, description: "[{ id, material, finish, color, x, y, z, rot }]: restyle or move objects already in the set" },
				baseboards: { description: "true | { height, depth, color, material, finish, walls }: a baseboard along the inner foot of every wall" },
				rugs: { type: "array", items: { type: "object" }, description: "[{ id, x, z, width, depth, rot, color, material }]: rugs (carpet by default) at the floor's height" },
				marks: { type: "array", items: { type: "object" }, description: "[{ id, shape, x, y, z, normal, size, color, seed, turn, grow: { from, over } }]: flat puddle/stain/trace/scratch/splash on a surface" },
				breaks: { type: "array", items: { type: "object" }, description: "[{ id, into, seed, name, tear, floor }]: the object's broken (or torn) after state, for shots[].changes" },
				afters: { type: "array", items: { type: "object" }, description: "[{ id, state: tipped|open|full|empty, name, dir, hinge, swing, part, liquid }]: the object's after state, for shots[].changes" },
			},
			["slug", "set"],
			async ({ slug, set, lighting, characters, primitives, lights, libraryAssets, removeIds, clearObjects, refitCameras, updates, baseboards, rugs, marks, breaks, afters }) => {
				await keepLiveWork(slug);
				const res = await dressEpisodeSet({
					slug, set, lighting: lighting ?? null, characters: characters ?? null, primitives: primitives ?? null,
					lights: lights ?? null, libraryAssets: libraryAssets ?? null, removeIds: removeIds ?? null,
					clearObjects: clearObjects === true, refitCameras: refitCameras !== false, rootDir,
					updates: updates ?? null, baseboards: baseboards ?? null, rugs: rugs ?? null, marks: marks ?? null, breaks: breaks ?? null, afters: afters ?? null,
				});
				if (liveHub?.command && workspaceHandle) await openEpisodeInLiveStudio({ slug, rootDir, activeSceneId: res.sceneId, ...live });
				return res;
			},
		),

		fn(
			"video_stills",
			"Render per-shot PNG keyframes (episodes/<slug>/out/stills/<shotId>.png) via headless CozyClay 3D Toon with hash caching.",
			{ slug: { type: "string" }, shots: { type: "array", items: { type: "string" } }, autoFix: { type: "boolean", description: "Run visual review (no separate visualReview call needed first) and save verified camera improvements with a project backup, then reopen the updated project. Cinematic plans only. Run it before any manual framing: a locked or manually framed camera is skipped (listed in skipped), and it answers at once when no selected shot can be reframed." }, visualReview: { type: "boolean", description: "Instead of cached stills, inspect several frames per take locally and write an HTML contact sheet and JSON alerts. Requires built Studio and FFmpeg." }, scale: { type: "number" }, force: { type: "boolean" }, mock: { type: "boolean" }, occlusion: { type: "boolean", description: "Opt-in contact occlusion (toonVideo look, default false)" }, line: { type: "string", enum: ["color", "classic"], description: "Line style: color (default) or classic (black ink, two light steps); else episode.line" } },
			["slug"],
			async ({ slug, shots, autoFix, visualReview, scale, force, mock, occlusion, line }) => {
				const options = { slug, rootDir, shots, autoFix, visualReview, scale: scale ?? 0.5, force: force === true, mock: mock === true, occlusion: occlusion ?? null, line: line ?? null };
				if (autoFix === true && !mock && liveHub?.command && workspaceHandle) return correctFromStudio(options, live);
				await syncFromStudio(slug, mock === true);
				return renderEpisodeStills(options);
			},
		),

		fn(
			"video_storyboard",
			"Compose captioned out/storyboard.jpg contact sheet and attach a page of it inline for visual review (40 tiles per page: page 1 by default; the answer says \"page N/M\", pass page to see the others). Graphics shots show their overlay text.",
			{ slug: { type: "string" }, mode: { type: "string", enum: ["segments", "shots"] }, cols: { type: "integer" }, page: { type: "integer", description: "page of the sheet to attach (default 1)" } },
			["slug"],
			async ({ slug, mode, cols, page }) => {
				const res = buildEpisodeStoryboard({ slug, rootDir, mode: mode ?? "segments", cols: cols ?? null, page: page ?? 1 });
				const dataUrl = `data:image/jpeg;base64,${readFileSync(res.pageFile).toString("base64")}`;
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
			{ slug: { type: "string" }, shotId: { type: "string" }, spec: { type: "object" }, scene: { type: "object" }, accept: { type: "boolean", description: "Install a take the gate refuses (a hand far from the object it aims at, the body inside a piece of furniture, a trunk bent over 45 deg by the reach assist, a missing prop): only for a case you mean." } },
			["slug", "shotId", "spec"],
			async ({ slug, shotId, spec, scene, accept }) => {
				await keepLiveWork(slug);
				const res = await animateEpisodeShot({ slug, shotId, spec, scene: scene ?? null, accept: accept === true, rootDir, remote: remoteRender() });
				if (res.ok && liveHub?.command && workspaceHandle) await openEpisodeInLiveStudio({ slug, rootDir, activeSceneId: res.sceneId, ...live });
				return res;
			},
		),

		fn(
			"video_motion_grid",
			"Render 6-9 frame flipbook contact sheets (out/grids/<shotId>.jpg) and attach the first grid inline for motion QC.",
			{ slug: { type: "string" }, shots: { type: "array", items: { type: "string" } }, count: { type: "integer" }, mock: { type: "boolean" } },
			["slug"],
			async ({ slug, shots, count, mock }) => {
				await syncFromStudio(slug, mock === true);
				const res = await renderMotionGrid({ slug, shots: shots ?? null, count: count ?? 6, mock: mock === true, rootDir });
				const first = res.grids[0]?.gridFile;
				return { ...res, ...(first && existsSync(first) ? { dataUrls: [`data:image/jpeg;base64,${readFileSync(first).toString("base64")}`] } : {}) };
			},
		),
		createVideoFrameTool({ fn, rootDir, live }),
		...createVideoStudioFinishTools({ fn, rootDir, syncFromStudio }),
		createVideoDirectorTool({ fn, rootDir }),
		createVideoCheckTool({ fn, rootDir, live }),
		createVideoCastTool({ fn, rootDir }),
		createVideoManualTool({ fn }),
		...createVideoJournalTools({ fn, rootDir }),
	]);
}
