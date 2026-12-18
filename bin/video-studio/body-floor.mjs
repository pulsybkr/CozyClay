// Two traversals the gate of video_animate_shot (motion-gate.mjs) refuses, measured on the compiled clip with the
// body's drawn solids (the look's, as the inside measure takes them: src/lowvis/looks/solids.js; the hands left out):
// - floor: a part of a body under the floor (y 0) by more than FLOOR_MM: knees, shins or thighs on any frame, the feet
//   on a frame where the body is low (a kneel, a crouch, a pick-up: its hips under LOW of their standing height). A
//   standing foot's drawn sole may dip a little as a step ends (the inside measure's note, under 21 mm): video_check_shots
//   notes those (feet-check.mjs), they are not refused here. Nor a lie (from the lie to the end of the change that leaves
//   it): the engine's lying pose has its feet and shins in the floor, a defect of its own left to another lot.
// - seat: a body inside the prop it sits on (the inside rows leave that pair out, src/lowvis/pi/inside.mjs) by more than
//   the gate's body limit, from the sit to the end of the posture change that leaves it: shins and feet in the seat's
//   front, thighs in its back. Measured against the prop's drawn parts, or its box when the sit names no height (the box
//   is then the seat); a sit with a height on a prop with no parts is not measured (its shape is not known).
// Each told on a tenth of a second's worth of frames or more (prompt.mjs seenFrames), or on the clip's first or last
// frame, with what to change. The depth of a solid: the deepest of its corners (under the floor; inside a box, the least
// distance out of it). Pure: nothing is read.
import { INDEX as J, JOINTS, JOINT_COUNT, REST, qConj, qRotate } from "../../src/lowvis/rig17.js";
import { LOOK_SOLIDS } from "../../src/lowvis/looks/solids.js";
import { partBoxes } from "../../src/lowvis/engine-simple/parts.js";
import { seenFrames } from "../../src/lowvis/pi/prompt.mjs";

/** A part of a body further under the floor than this (mm) goes through it. */
export const FLOOR_MM = 20;
/** A body is low (kneels, crouches, picks up) with its hips under this share of their standing height. */
const LOW = 0.7;
const HANDS = new Set([J.LeftHand, J.RightHand]), FEET = new Set([J.LeftFoot, J.RightFoot]);
const WORD = { Hips: "hips", Spine: "back", Spine2: "chest", LeftUpLeg: "left thigh", RightUpLeg: "right thigh", LeftLeg: "left knee and shin", RightLeg: "right knee and shin", LeftFoot: "left foot", RightFoot: "right foot" };
const POSTURE = new Set(["sit", "stand", "kneel", "lie"]), BODY = new Set(["idle", "walk", "run", "push", "turn", "launch", ...POSTURE]);
const DEG = Math.PI / 180;

const solidsOf = look => (LOOK_SOLIDS[look] ?? LOOK_SOLIDS.block)().filter(o => !HANDS.has(o.joint));
/** The world corners of each solid of character c on frame f: [{ joint, pts }]. */
function corners(c, f, solids) {
	const s = c.scale ?? 1;
	return solids.map(o => {
		const i = f * JOINT_COUNT + o.joint, q = Array.from(c.quat.slice(i * 4, i * 4 + 4)), P = [c.pos[i * 3], c.pos[i * 3 + 1], c.pos[i * 3 + 2]];
		return { joint: o.joint, pts: o.v.map(v => { const d = qRotate(q, v); return [P[0] + d[0] * s, P[1] + d[1] * s, P[2] + d[2] * s]; }) };
	});
}
/** A case's worst frame and its frames past the limit, kept when they are told (seen frames, or the clip's ends). */
function keep(byF, F, fps) {
	if (!byF.size) return null;
	const frames = [...byF.keys()].sort((a, b) => a - b), [frame, w] = [...byF.entries()].reduce((a, b) => (b[1].mm > a[1].mm ? b : a));
	return frames.length >= seenFrames(fps) || frames[0] === 0 || frames.at(-1) === F - 1 ? { frame, ...w, frames: frames.length, first: frames[0], last: frames.at(-1) } : null;
}
const span = w => `${w.frames} frame${w.frames === 1 ? "" : "s"} from f${w.first} to f${w.last}`;

/** The body actions of `who` in the spec, by frame: [{ f, verb, o }]. */
const bodyActs = (spec, who) => (Array.isArray(spec?.[who]) ? spec[who] : []).filter(a => Array.isArray(a) && BODY.has(a[1]) && Number.isFinite(Number(a[0]))).map(([f, verb, o]) => ({ f: Number(f), verb, o: o && typeof o === "object" ? o : {} })).sort((a, b) => a.f - b.f);

function floorCases(clip, spec, solids) {
	const F = clip.frameCount, out = [];
	for (const c of clip.characters ?? []) {
		const standing = REST[J.Hips][1] * (c.scale ?? 1), byF = new Map(), acts = bodyActs(spec, c.id), lies = postureSpans(acts, F, "lie");
		for (let f = 0; f < F; f++) {
			if (lies.some(l => f >= l.a && f < l.b)) continue; // a lie is the engine's own pose, not measured here (its feet and shins lie in the floor: a later lot)
			const low = c.pos[(f * JOINT_COUNT + J.Hips) * 3 + 1] < LOW * standing;
			for (const { joint, pts } of corners(c, f, solids)) {
				if (FEET.has(joint) && !low) continue;
				const mm = -Math.min(...pts.map(p => p[1])) * 1000;
				if (mm > FLOOR_MM && mm > (byF.get(f)?.mm ?? 0)) byF.set(f, { mm, part: JOINTS[joint] });
			}
		}
		const w = keep(byF, F, clip.fps);
		if (!w) continue;
		const kneel = acts.find(a => a.verb === "kneel" && a.f <= w.frame), mm = Math.round(w.mm);
		const hip = (Array.isArray(spec?.[c.id]) ? spec[c.id] : []).some(a => Array.isArray(a) && a[1] === "pose" && Array.isArray(a[2]?.hip) && Number(a[2].hip[1]) < 0 && Number(a[0]) <= w.frame);
		out.push({ kind: "floor", who: c.id, part: w.part, mm, frame: w.frame,
			text: `${c.id}'s ${WORD[w.part] ?? w.part} goes ${mm} mm under the floor (worst at f${w.frame}, ${span(w)}). ${kneel ? `A kneel puts the knees on the floor by itself: ` : ""}${hip ? "take out the pose's hip key that lowers the hips (hip: [x, <negative>, z]), " : ""}to pick something up from the floor, kneel ([<frame>, "kneel"]) and give the hold after the kneel has ended (its frame plus its over), or hold it from standing within arm's reach (the engine bends the knees itself); do not lower a kneel or a crouch further.` });
	}
	return out;
}

/** The spans [a, b) of each `verb` posture (sit, lie) of acts: from it through the idles after it to the end of the
 *  posture change that leaves it; on: the prop it is on, height: a seat height written. */
function postureSpans(acts, F, verb) {
	const out = [];
	acts.forEach((a, i) => {
		if (a.verb !== verb) return;
		let k = i + 1;
		while (acts[k]?.verb === "idle") k++;
		const n = acts[k], N = (acts[k + 1]?.f ?? F) - (n?.f ?? F);
		out.push({ a: a.f, b: !n ? F : n.f + (POSTURE.has(n.verb) ? (n.o.over == null ? N : Math.min(N, Math.round(n.o.over))) : 0), on: a.o.on, height: Number.isFinite(a.o.height) });
	});
	return out;
}

function seatCases(clip, spec, scene, solids, limit) {
	const F = clip.frameCount, out = [], props = new Map((scene?.props ?? []).map(p => [p.id, p]));
	for (const c of clip.characters ?? []) for (const s of postureSpans(bodyActs(spec, c.id), F, "sit").filter(x => typeof x.on === "string")) {
		const p = props.get(s.on), cp = (clip.props ?? []).find(q => q.id === s.on);
		if (!p || !cp || !Array.isArray(p.size) || p.shape === "sphere" || (s.height && !p.parts?.length)) continue;
		const boxes = partBoxes(p) ?? [{ c: [0, 0, 0], q: [0, 0, 0, 1], h: p.size.map(v => v / 2), name: null }], byF = new Map();
		for (let f = s.a; f < Math.min(F, s.b); f++) {
			const i = cp.pos.length === 3 ? 0 : f, at = Array.from(cp.pos.slice(i * 3, i * 3 + 3)), q = cp.quat?.length ? Array.from(cp.quat.slice(i * 4, i * 4 + 4)) : [0, Math.sin((p.turn ?? 0) * DEG / 2), 0, Math.cos((p.turn ?? 0) * DEG / 2)];
			for (const { joint, pts } of corners(c, f, solids)) for (const v of pts) {
				const l = qRotate(qConj(q), [v[0] - at[0], v[1] - at[1], v[2] - at[2]]);
				for (const b of boxes) {
					const m = qRotate(qConj(b.q), [l[0] - b.c[0], l[1] - b.c[1], l[2] - b.c[2]]), mm = Math.min(...m.map((x, k) => b.h[k] - Math.abs(x))) * 1000;
					if (mm > limit && mm > (byF.get(f)?.mm ?? 0)) byF.set(f, { mm, part: JOINTS[joint], box: b.name });
				}
			}
		}
		const w = keep(byF, F, clip.fps);
		if (!w) continue;
		const mm = Math.round(w.mm), legs = /Leg|Foot/.test(w.part) && !/UpLeg/.test(w.part);
		out.push({ kind: "seat", who: c.id, prop: s.on, part: w.part, mm, frame: w.frame,
			text: `${c.id}'s ${WORD[w.part] ?? w.part} is ${mm} mm inside ${s.on}${w.box ? ` (its part ${w.box})` : ""} while sitting on it (worst at f${w.frame}, ${span(w)}). ${legs ? `Stand ${c.id} in front of the seat's front edge before the sit, facing away from it (its at in the scene, or a walk there), or write the sit's feet ({feet: {L: [0, <forward>], R: [0, <forward>]}}) out of the seat.` : `Give the sit the seat to sit on: {on: "${s.on}", part: <the seat part>} or height: <the seat's height, m>; stand ${c.id} with its back to the seat, its feet in front of it.`}` });
	}
	return out;
}

/** The floor and seat refusals of a compiled clip: [{ kind: "floor" | "seat", who, part, mm, frame, prop?, text }].
 *  limit: the depth (mm) past which a body inside its seat is refused (motion-gate.mjs BODY_INSIDE_MM). */
export function floorSeatRefusals({ clip, spec = {}, scene = {}, look, limit }) {
	if (!clip?.characters?.length) return [];
	const solids = solidsOf(look);
	return [...floorCases(clip, spec, solids), ...seatCases(clip, spec, scene, solids, limit)];
}
