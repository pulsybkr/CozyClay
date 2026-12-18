// What a shot leaves of the objects it put down or put on a body, for the shots after it in the same set (the file motion
// path, motion-shots.mjs). A hand keeps what it holds from shot to shot (motion-carry.mjs); this keeps the other two
// endings of a prop. Each shot is compiled alone over the set's scene, where every prop stands at the set's place: a
// ventouse put on a desk in one shot would stand on the floor again in the next, in the way of a walk or in front of a body
// that wore it. So, before a shot is compiled, the shot before it in the edit of the same set that has an installed motion
// (motions/<id>.json and motions/<id>/clip.json) is read, and for each prop of its clip that no hand holds on its last frame
// and that is shown there:
//   - it rides a joint of a body (ride {joint, of}) on that frame: [0, "ride", { joint, of, at, axis?, deg?, over: 0 }] is
//     added first in the prop's own actions, its place on the joint as the clip had it, when the new spec does not name the
//     prop (a key of its own, a hold, a carry, a release, a place or a give of it);
//   - else it stands elsewhere than the set's place (put down, moved, thrown, riding another prop): the shot's scene has
//     it there (props[].at), so a hand reaches it where it is and the gate measures it where it stands.
// A shot may always move it again. A prop a presence list says is gone in the shot, or a carrier not in it, is left out.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { heldOn } from "../../src/lowvis/pi/inside-held.mjs";
import { qConj, qMul, qRotate } from "../../src/lowvis/rig17.js";
import { expandGrips } from "../../src/lowvis/engine-simple/grips.js";
import { castKey } from "./cast.mjs";
import { characterInSet, resolveSetPresence } from "./presence.mjs";

const HANDLES = new Set(["hold", "carry", "release", "place", "give", "take"]);
const round = (v) => Math.round(v * 1000) / 1000;
const rounded = (v) => v.map(round);
const actsOf = (spec, id) => (Array.isArray(spec?.[id]) ? spec[id] : []).filter((a) => Array.isArray(a) && Number.isFinite(Number(a[0])));
const named = (spec, prop) => Object.hasOwn(spec, prop) || Object.keys(spec).some((id) => actsOf(spec, id).some(([, verb, o]) => HANDLES.has(verb) && o?.prop === prop));
const last = (a, size, f) => Array.from(a).slice(f * size, f * size + size);
const worn = (spec, scene) => { try { return expandGrips(spec, scene).spec; } catch { return spec; } }; // a bag.shoulder grip is a ride (grips.js)

/** A rotation as { axis, deg } (null: none worth writing). */
function axisDeg(q) {
	const s = Math.hypot(q[0], q[1], q[2]), deg = (2 * Math.atan2(s, Math.abs(q[3])) * 180) / Math.PI;
	return deg < 0.5 || s < 1e-9 ? null : { axis: rounded(q.slice(0, 3).map((v) => (v / s) * Math.sign(q[3] || 1))), deg: round(deg) };
}

/** The place on the joint of a ride a clip ends with: { at, axis?, deg? } in the joint's frame, or null. */
function rideAt(clip, prop, ride, f) {
	const c = clip.characters.find((x) => x.id === ride.of), j = clip.joints.indexOf(ride.joint), n = clip.joints.length;
	if (!c || j < 0) return null;
	const jq = last(c.quat, 4, f * n + j), jp = last(c.pos, 3, f * n + j), at = prop.pos.length === 3 ? 0 : f;
	const p = last(prop.pos, 3, at), q = last(prop.quat, 4, prop.quat.length === 4 ? 0 : f);
	const rel = qRotate(qConj(jq), p.map((v, i) => v - jp[i])), turn = axisDeg(qMul(qConj(jq), q));
	return { at: rounded(rel), ...(turn ?? {}) };
}

/** The prop `scene` (a lowvis scene) with each put-down prop of `kept` that still stands at the set's place moved to where it was left. */
export function applyKept(scene, kept = []) {
	const places = new Map(kept.filter((k) => k.kind === "place").map((k) => [k.prop, k]));
	if (!places.size || !Array.isArray(scene?.props)) return scene;
	const same = (a, b) => Array.isArray(a) && a.every((v, i) => Math.abs(v - b[i]) < 0.01);
	return { ...scene, props: scene.props.map((p) => (places.has(p.id) && same(p.at, places.get(p.id).rest) ? { ...p, at: places.get(p.id).at } : p)) };
}

/**
 * keptFromBefore({ timeline, shotId, motionsDir, scene }) -> { scene, keptFromBefore?: [{ prop, kind: "place" | "ride", from, ... }], keptText? }:
 * `scene` (the set's lowvis scene, props at the set's place) with the put-down props where the shot before left them;
 * keptFromBefore lists them (place: { rest, at }; ride: { joint, of, at, axis?, deg? }).
 */
export function keptFromBefore({ timeline, shotId, motionsDir, scene }) {
	const shots = timeline?.shots ?? [], k = shots.findIndex((s) => s.id === shotId);
	const before = k < 0 ? null : shots.slice(0, k).reverse().find((s) => s.set === shots[k].set && existsSync(join(motionsDir, `${s.id}.json`)) && existsSync(join(motionsDir, s.id, "clip.json")));
	if (!before) return { scene };
	const st = resolveSetPresence(timeline, shots[k].set).byShot.get(shotId), here = new Map((scene.characters ?? []).map((c) => [c.id, c]));
	const spec = JSON.parse(readFileSync(join(motionsDir, `${before.id}.json`), "utf8")).spec ?? {}, held = heldOn(spec);
	const clip = JSON.parse(readFileSync(join(motionsDir, before.id, "clip.json"), "utf8")), end = clip.frameCount - 1, list = [];
	const present = (who) => !st?.explicit || characterInSet(here.get(who) ?? { id: who, name: who }, st.presentKeys);
	for (const prop of clip.props ?? []) {
		const sp = (scene.props ?? []).find((p) => p.id === prop.id), shown = !prop.shown || prop.shown[Math.min(end, prop.shown.length - 1)] !== 0;
		if (!sp || !shown || held.has(prop.id) || st?.objectVis?.get(castKey(prop.id)) === 0 || !prop.pos?.length) continue;
		const at = rounded(last(prop.pos, 3, prop.pos.length === 3 ? 0 : end)), key = actsOf(worn(spec, scene), prop.id).filter(([, verb]) => verb === "ride").at(-1)?.[2];
		const by = Array.isArray(prop.by) ? prop.by[Math.min(end, prop.by.length - 1)] ?? [] : [];
		const ride = key?.joint !== undefined && by.includes(key.of) && here.has(key.of) && present(key.of) ? rideAt(clip, prop, key, end) : null;
		if (ride) list.push({ prop: prop.id, kind: "ride", from: before.id, joint: key.joint, of: key.of, ...ride });
		else if (!sp.at.every((v, i) => Math.abs(v - at[i]) < 0.01)) list.push({ prop: prop.id, kind: "place", from: before.id, rest: sp.at, at });
	}
	if (!list.length) return { scene };
	const say = (e) => (e.kind === "ride" ? `${e.prop} on ${e.of}'s ${e.joint} (at ${JSON.stringify(e.at)} on the joint)` : `${e.prop} at ${JSON.stringify(e.at)}`);
	return {
		scene: applyKept(scene, list), keptFromBefore: list,
		keptText: `Left by the shot before (${before.id}): ${list.map(say).join("; ")}. The scene above has each put-down prop where that shot left it; a worn prop is put on its joint again from frame 0 (video_animate_shot adds [0, "ride", {joint, of, at, over: 0}] first in the prop's own actions) unless the spec names the prop. Move, hold or place it again in this shot to change that.`,
	};
}

/** carryRides(spec, kept) -> { spec, worn?: [{ prop, joint, of }] }: spec with each ride of kept (keptFromBefore) the spec does not name put on again from frame 0. */
export function carryRides(spec, kept = []) {
	const out = { ...spec }, worn = [];
	for (const e of kept) {
		if (e.kind !== "ride" || named(spec, e.prop)) continue;
		const { joint, of, at, axis, deg } = e;
		out[e.prop] = [[0, "ride", { joint, of, at, ...(axis ? { axis, deg } : {}), over: 0 }], ...actsOf(spec, e.prop)];
		worn.push({ prop: e.prop, joint, of, from: e.from });
	}
	return worn.length ? { spec: out, worn } : { spec };
}
