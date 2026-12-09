// A prop that rides a joint of a body that is no hand (a backpack on Spine2, a sign on the back, a badge) keeps a fixed
// place in that joint's frame and nothing holds it: when it does not touch the body it floats in front of or beside it
// (a pile of books 28 cm in front of the chest, the arms down). The gate of video_animate_shot (motion-gate.mjs) refuses
// such a ride: on most of the frames it rides (or on its first, once the ride has brought it there), the object's
// surface (its box, or its drawn parts) is further than RIDE_GAP_MM from the surface of the body around that joint
// (body-gap.mjs: the body's solids as the inside measure takes them, of that joint and the joints joined to it), with the carry or the two-hand hold to write instead, or an at
// that touches. A ride on a prop ({on}) or on a hand (refused on its own) is not this case. Pure: nothing is read.
import { INDEX, JOINTS, JOINT_COUNT, qConj, qMul, qRotate } from "../../src/lowvis/rig17.js";
import { partBoxes } from "../../src/lowvis/engine-simple/parts.js";
import { heldOn } from "../../src/lowvis/pi/inside-held.mjs";
import { bodyGap, carrierSolids, placeSolids, surfaceSolids, touchingAt } from "../../src/lowvis/pi/body-gap.mjs";

/** An object riding a body further than this from its surface (mm) floats. */
export const RIDE_GAP_MM = 50;
const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const MOST = 40; // frames measured per ride at most, spread over it
const r2 = v => Math.round(v * 100) / 100;

/** The rides of a spec on a joint of a body that is no hand: [{ prop, of, joint, frame, at, over, next (the prop's next
 *  key, Infinity when none) }], in the spec's frames. */
export function bodyRides(spec) {
	return Object.entries(spec ?? {}).flatMap(([prop, acts]) => {
		const keys = (Array.isArray(acts) ? acts : []).filter(a => Array.isArray(a) && Number.isFinite(Number(a[0]))).sort((x, y) => Number(x[0]) - Number(y[0]));
		return keys.flatMap(([f, verb, o], i) => verb === "ride" && typeof o?.of === "string" && Object.hasOwn(INDEX, o.joint ?? "") && !/Hand/.test(o.joint)
			? [{ prop, of: o.of, joint: o.joint, frame: Number(f), at: Array.isArray(o.at) ? o.at : null, over: Number.isFinite(Number(o.over)) ? Number(o.over) : null, next: keys[i + 1] ? Number(keys[i + 1][0]) : Infinity }]
			: []);
	});
}

/** An object's boxes in its own frame, from its centre ({ c, ax, h }): its drawn parts, else its box. */
export function objectBoxes(sceneProp, size) {
	const parts = partBoxes(sceneProp);
	if (parts) return parts.map(x => ({ c: x.c, ax: AXES.map(a => qRotate(x.q, a)), h: x.h }));
	const h = sceneProp?.shape === "sphere" ? [size[0], size[0], size[0]].map(v => v / 2) : size.map(v => v / 2);
	return [{ c: [0, 0, 0], ax: AXES, h }];
}

/** The boxes in the world for an object whose centre is at c turned by `turn` (v -> v). */
export const placeBoxes = (boxes, c, turn) => boxes.map(b => { const o = turn(b.c); return { c: [c[0] + o[0], c[1] + o[1], c[2] + o[2]], ax: b.ax.map(turn), h: b.h }; });

/** The text of what to write instead, in the spec's words (frame: the ride's; at: one that touches, or null). */
const rideAdvice = (r, at) => `Hold it in the arms instead of the ride: [${r.frame}, "carry", {prop: "${r.prop}"}] or [${r.frame}, "hold", {prop: "${r.prop}", hand: "both"}] in ${r.of}'s actions${at ? `; or keep the ride with an at that touches the body: [${r.frame}, "ride", {joint: "${r.joint}", of: "${r.of}", at: [${at.map(r2).join(", ")}]}]` : "; or bring its at closer so that it touches the body"}.`;

/**
 * bodyRideRefusals({ spec, scene, clip, look }) -> [{ kind: "ride", prop, who, joint, frame, mm, at, text }]: the rides
 * of spec on a body joint that is no hand whose object floats off that body in the compiled clip. scene: as compiled
 * (its props' drawn parts); look: the look the bodies are drawn in (their solids).
 */
export function bodyRideRefusals({ spec, scene, clip, look }) {
	if (!clip?.characters || !clip.props) return [];
	const solids = surfaceSolids(look), F = clip.frameCount, out = [];
	for (const r of bodyRides(spec)) {
		const body = clip.characters.find(c => c.id === r.of), prop = clip.props.find(p => p.id === r.prop);
		if (!body || !prop) continue;
		let end = Math.min(F, r.next);
		for (let f = r.frame; f < end; f++) if (heldOn(spec, f).has(r.prop)) { end = f; break; } // a hand takes it off: the ride is over
		const settle = r.at && r.frame > 0 ? r.over ?? Math.min(12, end - r.frame) : 0, from = Math.min(end - 1, r.frame + (settle > 1 ? settle : 0));
		const step = Math.max(1, Math.ceil((end - from) / MOST)), boxes = objectBoxes((scene?.props ?? []).find(p => p.id === r.prop), prop.size), s = body.scale ?? 1;
		const jointAt = f => j => { const i = f * JOINT_COUNT + j, q = Array.from(body.quat.slice(i * 4, i * 4 + 4)); return { c: Array.from(body.pos.slice(i * 3, i * 3 + 3)), q, turn: v => qRotate(q, v) }; };
		const propAt = f => { const i = prop.pos.length === 3 ? 0 : f; return { c: Array.from(prop.pos.slice(i * 3, i * 3 + 3)), q: Array.from(prop.quat.slice(i * 4, i * 4 + 4)) }; };
		const carrier = carrierSolids(solids, INDEX[r.joint]), measured = [];
		for (let f = from; f >= 0 && f < end; f += step) {
			if (prop.shown?.[f] === 0) continue;
			const p = propAt(f);
			measured.push({ f, d: bodyGap(placeSolids(carrier, jointAt(f), s), placeBoxes(boxes, p.c, v => qRotate(p.q, v))).d });
		}
		const far = measured.filter(m => m.d * 1000 > RIDE_GAP_MM);
		if (!far.length || !(far.length * 2 > measured.length || far[0] === measured[0])) continue;
		const first = far[0], J = jointAt(first.f)(INDEX[r.joint]), p = propAt(first.f), back = qConj(J.q), turn = qMul(back, p.q);
		const rel = { c: qRotate(back, p.c.map((v, k) => v - J.c[k])), ax: AXES.map(a => qRotate(turn, a)) };
		const at = touchingAt(solids, INDEX[r.joint], rel, boxes, s), mm = Math.round(first.d * 1000);
		out.push({ kind: "ride", prop: r.prop, who: r.of, joint: r.joint, frame: r.frame, mm, ...(at ? { at: at.map(r2) } : {}),
			text: `${r.prop} rides ${r.of}'s ${JOINTS[INDEX[r.joint]]} (the ride at f${r.frame}) ${mm} mm off ${r.of}'s body around that joint (further than ${RIDE_GAP_MM} mm on ${far.length} of the ${measured.length} frames measured from f${from}): a ride keeps the object at a fixed place in that joint's frame and nothing holds it, so it floats in the air beside the body. ${rideAdvice(r, at)} A ride that touches the body (a backpack, a sign on the back) stays allowed.` });
	}
	return out;
}
