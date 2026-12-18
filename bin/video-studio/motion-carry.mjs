// What a hand holds from one shot to the next of the same set, on the file motion path (motion-shots.mjs). Each shot is
// compiled alone over the set's scene, where every object stands at the set's place: a bouquet held at the end of one
// shot would stand there again in the next, in front of the body that held it, and the gate (motion-gate.mjs) would find
// that body inside it. So, before a shot is compiled, the shot before it in the edit (timeline.json's order) of the same
// set that has an installed motion (motions/<id>.json) is read: the objects its spec leaves in a hand at its last frame
// (its last hold or carry of each, with no release or place after it) are held again from frame 0 by the same hand,
// [0, "hold", { prop, hand, over: 0 }] first in the holder's actions, when the new spec does not name the object at all
// and the holder acts in it; the hand also starts where that shot's last pose of it left it ([0, "pose", { <hand>: that
// point, over: 0 }], a point of the body frame), unless the new spec poses that hand at once on frame 0 itself, so the
// object does not start at a hand at rest, along the thigh. A spec that names the object (a key of its own, a hold, a
// release, a place, a carry of it) is compiled as written. Not done again: shots after one that is animated again later
// keep what they were compiled with.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { heldOn } from "../../src/lowvis/pi/inside-held.mjs";
import { castKey } from "./cast.mjs";
import { characterInSet, resolveSetPresence } from "./presence.mjs";

const HANDLES = new Set(["hold", "carry", "release", "place", "give", "take"]);
const SIDES = { L: ["L"], R: ["R"], both: ["L", "R"] };
const point = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const actsOf = (spec, id) => (Array.isArray(spec?.[id]) ? spec[id] : []).filter(a => Array.isArray(a) && Number.isFinite(Number(a[0])));

/** The point of the body frame the last pose of `who`'s hand `side` in a spec sends it to (null: none, or a target). */
function lastHandPoint(spec, who, side) {
	for (const [, verb, o] of actsOf(spec, who).sort((a, b) => Number(b[0]) - Number(a[0]))) {
		if (verb !== "pose" || !o) continue;
		const v = o[side] ?? (side === "R" && point(o.hands) ? [-o.hands[0], o.hands[1], o.hands[2]] : o.hands);
		if (v !== undefined) return point(v) ? v : null;
	}
	return null;
}

/**
 * heldFromBefore({ timeline, shotId, motionsDir, characters }) -> { heldFromBefore: [{ prop, who, hand, from, grip?, at? }],
 * heldText } or {}: the objects in a hand at the end of the shot before shotId in the edit of the same set that has an
 * installed motion (from: its id; grip: its hold's grip, held again with it; at: { <side>: the point of the body frame its last pose sent that hand to }), for the
 * holders among characters (the ids of the shot's scene).
 */
export function heldFromBefore({ timeline, shotId, motionsDir, characters = [] }) {
	const shots = timeline?.shots ?? [], k = shots.findIndex(s => s.id === shotId), here = new Set(characters.map(c => c.id));
	const before = k < 0 ? null : shots.slice(0, k).reverse().find(s => s.set === shots[k].set && existsSync(join(motionsDir, `${s.id}.json`)));
	if (!before) return {};
	const presence = resolveSetPresence(timeline, shots[k].set), st = presence.byShot.get(shotId);
	const byId = new Map(characters.map(c => [c.id, c]));
	const holderPresent = who => !st?.explicit || characterInSet(byId.get(who) ?? { id: who, name: who }, st.presentKeys);
	const propGone = prop => st?.objectVis?.get(castKey(prop)) === 0;
	const spec = JSON.parse(readFileSync(join(motionsDir, `${before.id}.json`), "utf8")).spec ?? {};
	const list = [...heldOn(spec)].filter(([prop, h]) => here.has(h.who) && holderPresent(h.who) && !propGone(prop)).map(([prop, { who, hand, grip }]) => {
		const at = grip ? {} : Object.fromEntries(SIDES[hand].map(side => [side, lastHandPoint(spec, who, side)]).filter(([, v]) => v)); // a grip puts the hand where it holds (grips.js)
		return { prop, who, hand, from: before.id, ...(grip ? { grip } : {}), ...(Object.keys(at).length ? { at } : {}) };
	});
	if (!list.length) return {};
	return { heldFromBefore: list, heldText: `In hand from the shot before: ${list.map(h => `${h.prop} in ${h.who}'s ${handWord(h.hand)} at the end of ${h.from}`).join("; ")}. A spec that does not name it keeps it there from frame 0 without repeating the hold (video_animate_shot adds it, the hand starting where that shot left it); [<frame>, "release", {prop}] lets go.` };
}
const handWord = hand => (hand === "both" ? "two hands" : `${hand} hand`);

/** Whether a spec names prop: a key of its own, or a hold, a carry, a release, a place, a give of it by anyone. */
const names = (spec, prop) => Object.hasOwn(spec, prop) || Object.keys(spec).some(id => actsOf(spec, id).some(([, verb, o]) => HANDLES.has(verb) && o?.prop === prop));
/** Whether who's spec poses hand side at once on frame 0 (a pose there with over 0). */
const posedAtOnce = (acts, side) => acts.some(([f, verb, o]) => Number(f) === 0 && verb === "pose" && o && (o[side] !== undefined || o.hands !== undefined) && Number(o.over) === 0);

/**
 * carryHolds(spec, held, scene) -> { spec, carried?, carriedText? }: spec with each object of held (heldFromBefore) that
 * it does not name held again from frame 0 by its holder (a character of scene that acts in spec), the hand first
 * posed where it was (held's at) unless the spec poses it at once on frame 0. carried: [{ prop, who, hand, from, pose }].
 */
export function carryHolds(spec, held = [], scene = {}) {
	const here = new Set((scene.characters ?? []).map(c => c.id)), out = { ...spec }, carried = [];
	for (const h of held) {
		if (!here.has(h.who) || !actsOf(spec, h.who).length || names(spec, h.prop)) continue;
		const acts = actsOf(spec, h.who), pose = Object.fromEntries(Object.entries(h.at ?? {}).filter(([side]) => !posedAtOnce(acts, side)));
		const posed = Object.keys(pose).length > 0;
		out[h.who] = [[0, "hold", { prop: h.prop, hand: h.hand, over: 0, ...(h.grip ? { grip: h.grip } : {}) }], ...(posed ? [[0, "pose", { ...pose, over: 0 }]] : []), ...out[h.who]];
		carried.push({ prop: h.prop, who: h.who, hand: h.hand, from: h.from, pose: posed });
	}
	if (!carried.length) return { spec };
	return { spec: out, carried, carriedText: `Kept in hand from the shot before: ${carried.map(c => `${c.prop} in ${c.who}'s ${handWord(c.hand)} (from ${c.from}${c.pose ? ", the hand starting where it was" : ""})`).join("; ")}: [0, "hold", {prop, hand, over: 0}] was added first in the holder's actions. Release it to let go.` };
}
