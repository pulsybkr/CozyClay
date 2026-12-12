// The prop layer's own keys (engine.js): where a move or tip key puts a free prop on a frame, and whether a prop is
// shown. A key starts from where the key that drove the prop on the frame before puts it on the key's own frame (it
// ended there or is cut into), as the upper layer's fields start from the key before (flow.js), so a prop keyed key
// after key never stands still for a frame between them; after a ride it starts from where the ride has the prop on
// the key's own frame (ride.js propKey); after anything else (a hold, a flight, the scene) from where the prop is.
// hide / show keys are kept apart from the motion keys: they say only whether the prop is drawn from their frame on;
// level keys too: they say only how lit the prop is (its lvl track: 0 dark, 1 as set, up to 4), 1 before the first.
import { qAxisAngle } from "../rig17.js";
import { EASE, add, clamp, len, mix, mixV, norm, qMul, qRotate, rad, sub } from "./math.js";

/** Verbs of the prop layer that only show or hide the prop. */
const SHOWN = new Set(["hide", "show"]);
/** Verbs of the prop layer that move nothing (hide, show, level). */
export const STILL = new Set([...SHOWN, "level"]);

const vec = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

/** A tip or move key that would place its prop nowhere (a pivot or to of two numbers, an axis of zero length) is
 *  refused by name: placeOf would otherwise give the prop NaN positions while the clip reports ok. */
function checkKey(id, k) {
	const bad = (why) => new Error(`engine-simple: ${id} ${k.verb} at frame ${k.f}: ${why}`);
	const turn = k.verb === "tip" || (k.verb === "move" && (k.axis !== undefined || k.deg !== undefined)); // ride checks its own (ride.js)
	if (k.verb === "tip" && !vec(k.pivot)) throw bad(`pivot wants the hinge as a world point [x, y, z], got ${JSON.stringify(k.pivot)}`);
	if (k.verb === "move" && k.to !== undefined && !vec(k.to)) throw bad(`to wants a world point [x, y, z], got ${JSON.stringify(k.to)}`);
	if (k.verb === "level" && !Number.isFinite(k.to)) throw bad(`level wants to: a number 0..4 (0 dark, 1 as set), got ${JSON.stringify(k.to)}`);
	if (k.verb === "level" && k.pulse && !(Number.isFinite(k.pulse.every) && k.pulse.every >= 1)) throw bad(`level pulse wants every: a number of frames of 1 or more, got ${JSON.stringify(k.pulse)}`);
	if (turn && !(vec(k.axis) && len(k.axis) > 1e-9 && Number.isFinite(k.deg))) throw bad(`axis wants [x, y, z] (not all 0) and deg a number, got axis ${JSON.stringify(k.axis)}, deg ${JSON.stringify(k.deg)}`);
	return k;
}

/** A prop's actions of the spec as { keys: its motion keys, shownKeys: its hide / show keys, levelKeys }, each by frame. */
export const propKeys = (acts, id = "prop") => ({
	levelKeys: acts.filter(a => a[1] === "level").map(([f, verb, o = {}]) => checkKey(id, { f, verb, ...o })).sort((a, b) => a.f - b.f),
	keys: acts.filter(a => !STILL.has(a[1])).map(([f, verb, o = {}]) => checkKey(id, { f, verb, ...o })).sort((a, b) => a.f - b.f),
	shownKeys: acts.filter(a => SHOWN.has(a[1])).map(([f, verb]) => ({ f, verb })).sort((a, b) => a.f - b.f),
});

/** How far key k of the prop layer (its over and ease) is through its change on frame f, 0..1, eased; from: the frame
 *  the change began (the key's own, or the frame a ride began: ride.js). over: 0 = there at once. */
export const eased = (k, f, from = k.f) => { const over = k.over ?? 12; return EASE[k.ease ?? "inout"](over > 0 ? (f - from) / over : 1); };

/** The place and turn { c, q } key k gives its prop on frame f (k.c0, k.q0: where it starts). */
function placeOf(k, f) {
	const u = eased(k, f), r = k.axis ? qAxisAngle(norm(k.axis), rad(k.deg) * u) : [0, 0, 0, 1];
	return { c: k.verb === "tip" ? add(k.pivot, qRotate(r, sub(k.c0, k.pivot))) : k.to ? mixV(k.c0, k.to, u) : k.c0, q: qMul(r, k.q0) };
}

/** The place and turn { c, q } that key k (one of p.keys, driving free prop p on frame f) gives p on frame f. */
export function keyPose(p, k, f) {
	if (!k.c0) {
		const prev = p.droveAt === f - 1 && p.drove !== k ? p.drove : null, from = prev ? placeOf(prev, f) : { c: p.c, q: p.q }; // prev: the key that drove it on the frame before
		k.c0 = from.c.slice(); k.q0 = from.q.slice();
	}
	p.drove = k; p.droveAt = f;
	return placeOf(k, f);
}

/** 1 when prop p (its hide / show keys in p.shownKeys, by frame) is drawn on frame f, else 0: shown until a hide key. */
export const shownAt = (p, f) => (p.shownKeys.findLast(k => k.f <= f)?.verb === "hide" ? 0 : 1);

const lv = v => clamp(v, 0, 4);

/** The level 0..4 prop keys (p.levelKeys, by frame) give on frame f: 1 before the first; from a key on, its `to` (over
 *  frames of its ease from what the keys before gave, 0 = at once); with pulse { every, low = 0 } it alternates between
 *  `to` and `low` every `every` frames from the key's own (over is not read), until the next key. */
export function levelAt(keys, f) {
	const i = keys.findLastIndex(k => k.f <= f), k = keys[i];
	if (!k) return 1;
	const to = lv(k.to), n = Math.floor((f - k.f) / (k.pulse?.every ?? 1));
	if (k.pulse) return n % 2 ? lv(k.pulse.low ?? 0) : to;
	const over = k.over ?? 0, from = over > 0 && f < k.f + over ? levelAt(keys.slice(0, i), k.f) : to;
	return mix(from, to, over > 0 ? EASE[k.ease ?? "inout"](Math.min(1, (f - k.f) / over)) : 1);
}
