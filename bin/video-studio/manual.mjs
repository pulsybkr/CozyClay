// The Video Studio manual: how to make a video with the video_* tools. The video_manual tool serves it on demand (agent:
// bin/agent/video-manual-tool.mjs; MCP: mcp/video-studio.mjs) instead of riding in every Studio turn's system prompt, and
// an MCP client, which never sees that prompt, reads it there. One text, two surfaces: each names only the tools its
// surface registers (the MCP server has no director and checks the stills on file; the agent has no motion_compile).
// The light rule follows director-light.mjs lightGuide; the pace figures come from length.mjs, the object floor from
// set-quality.mjs, so the manual cannot drift from what the planner and the checks measure.
import { lengthProfile, SPOKEN_WORDS_PER_SEC } from "./length.mjs";
import { MIN_SET_OBJECTS } from "./set-quality.mjs";

const SHORT = lengthProfile({ format: "short" });
const LONG = lengthProfile({ format: "long" });

const LIGHT = "Light: a readable picture first. In every set, night and concert included, stage lighting exposure 1.2 to 1.4 and ambient 0.7 to 0.9, as in an anime: mid-to-light walls and floors, every character's face well lit in every shot; a night is told with blues, neons and backlights, never with a dark picture. Interiors: 2 to 3 practical lights (point-light or spot-light, shadow: true), one warm and one cool, plus a soft front light where the characters play (a point-light 2-3 m away, range 0); glow on screens and lamps. Every light reaches what it lights: range at least 1.5 times its distance to its target, or 0 (no limit). A stage spot or a follow spot: a spot-light placed high (5 to 8 m in a big hall), aimed at the character or the area it lights, range 0, angle 15 to 25 degrees, intensity 10 to 20.";

const DECOR = `Decor: no void in any shot. Interiors are closed (floor, walls on every side a camera sees, a ceiling for low angles, doors and windows backed); exteriors have a sky and a horizon (buildings, trees, lamps), with "extérieur" in the set's environment. At least ${MIN_SET_OBJECTS} objects a set: furniture, props and lived-in details where the story needs them, in varied materials (wood, brick, stone, concrete, fabric, metal, glass, ceramic, foliage) and in the episode's palette, never a room of plain grey clay. Ground, floors, walls and any surface over about 3 m: material clay, finish matte, a plain colour (a pattern reads as stripes at that size). Recognizable props, furniture, vehicles, trees and buildings come from the asset library: asset_library_search (preview: true to look before importing, includeKits: true for a themed set) or asset_library_kit, then asset_library_import; ground, walls and platforms are primitives. A library model that looks wrong on screen (a fake facade, a wrong scale or style, in the way of a camera) is removed and replaced.`;

const LENGTH = `Length. Short (the default, 15-60 s): one set per place the story really visits (usually 2 to 4); the same room seen from another angle stays one set. Long (targetSec over 120 s, or format "long" alone = ${LONG.targetSec / 60} minutes): the script in acts on the seven-beat What If formula (about ${SPOKEN_WORDS_PER_SEC} spoken words a second, acts of 60-90 s), planned act by act with video_plan { merge: true, acts: [{ id, title, beat, fromShot }], sets, shots, edit }; a place revisited in a later act is the same set, built once (8 to 20 sets for a whole long video).
Pace: shots of 1.5-3.5 s; at least ${SHORT.openingMinCutsPerMin} cuts a minute over the first ${SHORT.openingSec} s of a short, ${LONG.openingMinCutsPerMin} over the first ${LONG.openingSec} s of a long one (then a median near ${LONG.medianTargetSec} s); a shot held past ${SHORT.holdWarnSec} s (short) or ${LONG.holdWarnSec} s (long) warns unless something visible happens in it. Never two consecutive segments with the same set, size and view. Read pace in video_plan's answer and fix its warnings.`;

const PLAN = `video_plan { slug, sets, shots, edit, fx, overlays, transitions, grades }: every scene shot has a subject (a cast name) and a visible physical action matched to its spoken cue (a verb with a hand, an object or a direction), never only "reacts"; a shot of kind "broll" (a place, a cutaway) or "insert" (an object close-up) takes a focus instead. The first 2 s are a visual hook (the strongest image of the story, tight and moving, an impact on the first word); no title card before 3 s. Vary sizes (wide master, over-the-shoulder, medium two-shot, close-up) and moves (push, orbit, handheld, pull); fx (impact, flash, shake), transitions and grades on purpose (a hit, a change of place or time, a power), never on every cut. The voice is one off-screen narrator: when the script holds a quoted line said by a character visible in a shot, write it in that shot's says: { "<cast name>": "the words of the line said during this shot" } (an array for several; a line cut between two shots goes half in each), copied as the voice says it, never the narrator's text; only those words move the figure's mouth, and a face that already opens or holds the mouth (happy, excited, sad, surprised, shocked, laughing) keeps it still.`;

const SOUND = `Sound: video_sfx_library first (reuse cached clips), then video_sfx { slug, sound, dry: true } to see what would be generated, then the same call without dry. sound = { clips: { <name>: { prompt, duration } }, events: [{ at: "w:<word index>", clip, gain }], ambiences: { <set id>: { clip, gain } }, music: { clip, gain } }. Music: one track over the whole video that follows the episode's tone, gain 0.05 to 0.08 (none only when the user asks for no music). Sound effects on the visible actions, 15 to 20 a minute, gain 0.1 to 0.25 each. One ambience bed per set, gain 0.03 to 0.1. Then video_mixcheck { slug, marginDb: 3 }: when it flags a spoken window, lower only the offending sound and run video_sfx and video_mixcheck again. video_mixcheck must answer ok: true before the master.`;

const EXPORT = "Export: video_render_clips { slug, resolution: \"1080p\" | \"2k\" | \"4k\" } (a long episode may need the call again: rendered shots come back from the cache), then video_subtitles { slug }, then video_master { slug } (cuts, fx, burned captions, -14 LUFS) into episodes/<slug>/out/<slug>-final.mp4.";

const AGENT = [
	"Video Studio manual (Studio agent). Read it once per conversation, before the first video_* call.",
	"1. Who drives. A whole video (\"fais la vidéo 1234\", a video from an idea, a Short, an episode): call video_direct { videoId } or video_direct { idea } once (targetSec over 120 for long form; resolution \"2k\" or \"4k\" when asked) and END YOUR TURN. The director then sends one focused step per turn, headed [Réalisateur · …]: do exactly that step, end it with video_save_project, and write \"Non réalisé : …\" for any gesture you could not make. Run the steps below by hand only when the user asks for one part (a set, a shot, the sound, the export) or for a video without the director.",
	`2. ${LENGTH}`,
	"3. Steps, in order.",
	"a) video_create_episode { slug, videoId | script, aspect: \"9:16\" | \"16:9\", targetSec | format }, then video_voice { slug } (it returns indexedWords for the cues).",
	`b) ${PLAN}`,
	"c) video_cast { slug } once after the plan: anime figures for the cast (browse, then one recipe per character, checked on its portrait); skip it when VRoid is unavailable.",
	"d) video_sync_scene { slug } builds episodes/<slug>/project.cclayproject (one scene set-<id> per set) and opens it live in the Studio. Then work live, set by set (run_action { action: \"scene.switch\", args: { sceneId: \"set-<id>\" } }), in this order: decor, characters, motion, cameras. While you work live, never call video_dress_set, video_sync_scene or video_animate_shot: they reopen the project under you (every later command answers STALE_SCENE). Without a live Studio (openedInStudio: false), video_dress_set, video_shot_scene, video_animate_shot and video_motion_grid work on the file instead.",
	`e) ${DECOR} Tools: arrange_objects, patch_elements (colour, material, character.tint, character.subject = the cast name). End the set's build with verify_result { visual: "plan" } and video_check_shots { slug, decor: true }, and furnish or light what it flags.`,
	`f) ${LIGHT} Set it with run_action stage.applyLighting { preset } first, then stage.set { lighting: { exposure, ambient } }; lights are objects (point-light, spot-light).`,
	"g) Characters: each at the place of its first action, facing what it looks at, at least 0.8 m from the others, never all lined up in the middle. Motion: one motion call over the set's whole duration (frameCount / 24 s) with precise physical gestures matched to the narration (who does what, with which hand, toward which object or person), then motion_result; in a long episode, one motion call per act for a set with many shots.",
	"h) Cameras: frame each scene shot on the animated action with frame_shot (shotId, subjectIds): the subject at its size, the face visible in tight shots, nothing between the camera and the subject, each cut changing angle, focal length or subject. Check with verify_result { visual: \"frame\" }, then video_check_shots { slug }, and fix what it reports until it passes.",
	"i) Review: video_save_project, video_stills, video_storyboard; look at storyboard.jpg across all cuts and fix what is wrong in the Studio before the clips.",
	`j) ${SOUND}`,
	`k) ${EXPORT} Call these three directly, one at a time, never inside script (it stops after 2 minutes).`,
	"4. Journal : à chaque choix important (décor retenu, plan abandonné ou simplifié, défaut laissé, contournement d'une erreur), écris video_note { slug, decision, why, about }. Ta réponse de fin de tour est déjà journalisée : dis-y ce que tu as fait et pourquoi. Hors réalisateur (il l'écrit lui-même à la fin), en fin d'épisode, video_journal { slug } écrit out/journal.md (temps, difficultés, décisions).",
];

const MCP = [
	"Video Studio manual (MCP). Read it once, before the first video_* call.",
	"1. Who drives. This surface has no automatic director: you run the steps below yourself, in order, on the episode's files (episodes/<slug>/). The video director (one checked step per turn) runs only in the CozyClay WebUI (Video Studio panel, \"Réaliser toute la vidéo\"): point the user there if they want it to drive.",
	`2. ${LENGTH}`,
	"3. Steps, in order.",
	"a) video_create_episode { slug, videoId | script, aspect: \"9:16\" | \"16:9\", targetSec | format }, then video_voice { slug } (it returns indexedWords for the cues).",
	`b) ${PLAN}`,
	"c) video_cast { slug } once after the plan: anime figures for the cast (browse, then one recipe per character, checked on its portrait); once the characters carry their cast name (video_dress_set characters with subject), video_cast { slug, apply: true } puts the figures on them. Skip it when VRoid is unavailable.",
	"d) video_sync_scene { slug } builds episodes/<slug>/project.cclayproject (one scene set-<id> per set) from the timeline, keeping what is already there. Work on that file set by set, in this order: decor, characters, motion, cameras. Two ways, never both on the same set at once: the file tools (video_dress_set, video_animate_shot), which edit the file; or a connected editor (open_project on that file, switch_scene, the scene tools, then save_project back to the same path with overwrite: true before any video_* call reads the file).",
	`e) ${DECOR} Tools: video_dress_set { slug, set, lighting, lights, primitives (material, finish, color), libraryAssets, characters }, or in a connected editor place_object, update_object, asset_library_import and studio_run.`,
	`f) ${LIGHT} Set it with video_dress_set lighting { preset, exposure, ambient } and lights [{ kind, x, y, z, color, intensity, range, angle, shadow, aim }]. End the set's build with video_stills, then video_check_shots { slug, set, decor: true }: furnish or light what it flags, and run both again until it passes.`,
	"g) Characters: each at the place of its first action, facing what it looks at, at least 0.8 m from the others, never all lined up in the middle. Motion, shot by shot: video_shot_scene { slug, shotId }, then video_animate_shot { slug, shotId, spec } with precise physical gestures matched to the narration (motion_manual has the spec language); look at the result with video_motion_grid. In a connected editor, motion_scene, motion_compile and motion_install do the same on the open scene.",
	"h) Cameras: video_sync_scene seeds one per shot from the plan (resetCameras: true seeds them again); in a connected editor, frame_shot per shot: the subject at its size, the face visible in tight shots, nothing between the camera and the subject, each cut changing angle, focal length or subject. Then video_stills and video_check_shots { slug, set }: fix what it reports (light with video_dress_set, framing with video_sync_scene { resetCameras: true } or frame_shot) and run both again until it passes.",
	"i) Review: video_stills, then video_storyboard { attachImage: true }; look at every cut (framing, headroom on close-ups, collisions, light, captions) and fix it before the clips. In a connected editor, capture_frame shows one shot.",
	`j) ${SOUND}`,
	`k) ${EXPORT}`,
	"4. Journal : à chaque choix important (décor retenu, plan abandonné ou simplifié, défaut laissé, contournement d'une erreur), écris video_note { slug, decision, why, about }. En fin d'épisode, video_journal { slug } écrit out/journal.md (temps, difficultés, décisions).",
];

/** The pointer each surface's entry tools carry in their description (video_create_episode; video_direct on the agent). */
export const READ_VIDEO_MANUAL_FIRST = "For any video or episode request, call video_manual first.";

/** The manual for one surface: "agent" (the Studio agent's tools) or "mcp" (the MCP server's). */
export function videoManual({ surface = "agent" } = {}) {
	if (surface !== "agent" && surface !== "mcp") throw new Error(`videoManual: unknown surface "${surface}" (agent or mcp).`);
	return (surface === "mcp" ? MCP : AGENT).join("\n");
}
