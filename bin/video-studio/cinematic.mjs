// One contract for the director, the file compiler and the two video_plan tools.
import { directEdit } from "./edit-direction.mjs";
import { directActing } from "./acting-direction.mjs";
import { directContinuity } from "./continuity-direction.mjs";
import { directScenes } from "./scene-direction.mjs";
import { directCameras } from "./camera-direction.mjs";

export const CINEMATIC_HELP = "Enable sequence direction for this episode. shots[].direction accepts sequence, goal, emotionIn, emotionOut, reveal, partner, cut, motivation, beat (setup/action/reveal/reaction/pause/transition) and focus (face/hands/object/pair/pov/space/shoulder). Give a motivation to keep a deliberate camera. shots[].blocking accepts kind (handshake/hug/handoff/approach/enter/exit), partner, frame (local), hand and partnerHand (L/R), prop and to [x,z].";

const beats = ["setup", "action", "reveal", "reaction", "pause", "transition"];
const focuses = ["face", "hands", "object", "pair", "pov", "space", "shoulder"];
const kinds = ["handshake", "hug", "handoff", "approach", "enter", "exit"];
const record = v => v && typeof v === "object" && !Array.isArray(v);

export function validateDirection(episode) {
	if (episode.cinematic === undefined || episode.cinematic === false) return;
	if (episode.cinematic !== true) throw Error("cinematic must be a boolean");
	for (const shot of episode.shots ?? []) {
		const { direction: d, blocking: b } = shot;
		const fail = field => { throw Error(`Invalid ${field} on shot ${shot.id}`); };
		if (d !== undefined) {
			if (!record(d)) fail("direction");
			for (const key of ["sequence", "goal", "emotionIn", "emotionOut", "reveal", "partner", "cut", "motivation"]) {
				if (d[key] !== undefined && typeof d[key] !== "string") fail("direction." + key);
			}
			if (d.beat !== undefined && !beats.includes(d.beat)) fail("direction.beat");
			if (d.focus !== undefined && !focuses.includes(d.focus)) fail("direction.focus");
		}
		if (b === undefined || b === false) continue;
		if (!record(b) || !kinds.includes(b.kind)) fail("blocking.kind");
		for (const k of ["hand", "partnerHand"]) if (b[k] !== undefined && !["L", "R"].includes(b[k])) fail("blocking." + k);
		for (const k of ["partner", "prop"]) if (b[k] !== undefined && typeof b[k] !== "string") fail("blocking." + k);
		if (b.frame !== undefined && (!Number.isInteger(b.frame) || b.frame < 1)) fail("blocking.frame");
		if (b.to !== undefined && !(Array.isArray(b.to) && b.to.length === 2 && b.to.every(Number.isFinite))) fail("blocking.to");
	}
}

export function directTimeline(timeline, episode, words = []) {
	validateDirection(episode);
	if (!episode.cinematic) return;
	timeline.cinematic = true;
	const source = new Map((episode.shots ?? []).map(s => [s.id, s]));
	for (const shot of timeline.shots) {
		const b = source.get(shot.id)?.blocking;
		if (b !== undefined) {
			if (b.frame >= shot.neededFrames) throw Error(`blocking.frame outside ${shot.id} (1..${shot.neededFrames - 1})`);
			shot.blocking = b === false ? false : { ...b };
		}
	}
	directScenes(timeline, episode);
	directCameras(timeline, episode);
	const rhythm = directEdit(timeline, episode, words);
	directActing(timeline, episode);
	timeline.directionNotes = [...rhythm, ...directContinuity(timeline, episode)];
}

export function directionSummary(timeline) {
	if (!timeline.cinematic) return {};
	const sequences = timeline.sequences.map(({ id, goal, shotIds, emotionIn, emotionOut, reveal }) =>
		({ id, goal, shotIds, emotionIn, emotionOut, reveal }));
	const notes = timeline.directionNotes ?? [];
	return { cinematic: true, directionNoteCount: notes.length, directionNotes: notes.slice(0, 12), sequenceCount: sequences.length, sequences: sequences.slice(0, 20) };
}

export function directionLine(shot) {
	const d = shot.direction;
	if (!d) return "";
	const b = shot.blocking;
	return " [" + [d.sequence, d.beat, d.focus, d.goal, d.reveal, d.cut, d.camera?.reason,
		b?.kind, b?.partner ?? d.partner, b?.prop, d.edit?.cue, d.acting?.cue,
		(b?.frame ?? d.edit?.frame) == null ? "" : `image locale ${b?.frame ?? d.edit.frame}`].filter(Boolean).join(" · ") + "]";
}

export function directionMarkdown(timeline) {
	if (!timeline.cinematic) return [];
	const byId = new Map(timeline.shots.map(s => [s.id, s]));
	return ["", "## Mise en scène", ...timeline.sequences.flatMap(seq => [
		"", `### ${seq.id} — ${seq.goal}`,
		[seq.emotionIn, seq.emotionOut].filter(Boolean).join(" → "),
		...seq.shotIds.map(id => `- ${id}${directionLine(byId.get(id))}`),
	]), ...notesMarkdown(timeline)];
}

function notesMarkdown(timeline) {
	const notes = timeline.directionNotes ?? [];
	if (!notes.length) return [];
	return ["", "## Rythme et raccords à vérifier", ...notes.map(n => `- ${n.shot} — ${n.message}`)];
}

export function cinematicFlag(flags) {
	const on = flags.cinematic, off = flags["no-cinematic"];
	if (on === undefined && off === undefined) return undefined;
	if (on === true && off === undefined) return true;
	if (on === undefined && off === true) return false;
	throw Error("Choose --cinematic or --no-cinematic");
}
