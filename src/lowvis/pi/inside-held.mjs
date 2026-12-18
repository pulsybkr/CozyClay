// A prop in a body's hands, as the inside measure (inside.mjs) reads it from the engine's own state (aux.holders,
// aux.grips): which forearms hold it on a frame, and which parts of that body are not told with it. A hand that holds,
// carries, pushes or places a prop has it at its forearm (the engine moves the prop with the hand); a body that holds a
// bouquet, a book or a sign against itself (kneeling with it, hugging it) has it against the chest, the neck, the head
// or the other arm as well. So on the frames a body holds a prop, its holding forearms are not told with that prop, and
// its other parts above the hips (spine, chest, neck, head, arms) are not told with it up to HELD_DEEPEST deep: deeper,
// the prop goes through the trunk and the part is told as any other. The hips and the legs of that body, every other
// body and every other prop are measured as ever.
import { INDEX as J } from "../rig17.js";

/** How deep (m) a held prop may sit in the upper body of the body that holds it before that part is told. */
export const HELD_DEEPEST = 0.2;
const FOREARM = [J.LeftForeArm, J.RightForeArm];
const UPPER = new Set(["Spine", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand"].map(n => J[n]));

/** The forearms of character c's hands that hold prop id on frame f (null: none). Who holds a prop on a frame: a
 *  character id, or "<id>:<side>" joined by "+" for hands of several (share.js); a prop in one hand alone names its hand
 *  in aux.grips; any other hold of c's (a carry, a push, a place) is both hands. */
export function holdingArms(aux, id, f, c) {
	const own = String(aux.holders?.[id]?.[f] ?? "").split("+").filter(h => h === c || h.startsWith(`${c}:`));
	if (!own.length) return null;
	const grip = aux.grips?.[id]?.[f], sides = own.flatMap(h => (h === c ? (grip?.c === c ? [grip.hand] : [0, 1]) : [h.endsWith(":L") ? 0 : 1]));
	return new Set(sides.map(i => FOREARM[i]));
}

/** Whether the part on joint `joint` of a body is not told with a prop it holds on that frame (arms: holdingArms, null
 *  when it does not hold it): another part above the hips than its holding forearms, as deep as depth() (m, worked out
 *  only for such a part) or less than HELD_DEEPEST. */
export const heldOff = (arms, joint, depth) => !!arms && UPPER.has(joint) && depth() <= HELD_DEEPEST;

/** The objects a spec has in a hand on frame f: Map(prop -> { who, hand: "L" | "R" | "both", from: the hold's frame,
 *  grip? }), from each object's last hold, carry or give (its receiver, from the take) at or before f with no release of it (of its one hand, from two) or let-go of
 *  a place of it (its frame plus its over, 12 when none is written: spec-layers.js) in between. */
export function heldOn(spec, f = Infinity) {
	const events = [], frame = a => Number(a[0]);
	for (const who of Object.keys(spec ?? {})) for (const a of Array.isArray(spec[who]) ? spec[who] : []) {
		const [, verb, o] = Array.isArray(a) ? a : [], at = Array.isArray(a) ? frame(a) : NaN;
		if (!Number.isFinite(at) || typeof o?.prop !== "string") continue;
		if ((verb === "hold" || verb === "carry") && o.grip === "bag.shoulder") events.push({ f: at, prop: o.prop, lets: null }); // on the shoulder: no hand (grips.js)
		else if (verb === "hold" || verb === "carry") events.push({ f: at, prop: o.prop, who, hand: verb === "carry" && o.grip === undefined ? "both" : o.hand === "L" || o.hand === "both" ? o.hand : o.grip === "paper.two_hands" || o.grip === "phone.film" ? "both" : "R", ...(o.grip !== undefined ? { grip: o.grip } : {}) });
		else if (verb === "give" && typeof o.to === "string") events.push({ f: at + (Number.isFinite(Number(o.over)) ? Math.max(4, Math.round(Number(o.over))) : 16) + 4, prop: o.prop, who: o.to, hand: o.toHand === "L" ? "L" : "R" }); // the receiver's take (grips.js give)
		else if (verb === "release") events.push({ f: at, prop: o.prop, lets: o.hand === "L" || o.hand === "R" ? o.hand : null });
		else if (verb === "place") events.push({ f: at + (Number.isFinite(Number(o.over)) ? Number(o.over) : 12), prop: o.prop, lets: null });
	}
	const held = new Map();
	for (const e of events.filter(e => e.f <= f).sort((x, y) => x.f - y.f)) {
		const was = held.get(e.prop);
		if (e.who) held.set(e.prop, { who: e.who, hand: e.hand, from: e.f, ...(e.grip ? { grip: e.grip } : {}) });
		else if (was && e.lets && was.hand === "both") held.set(e.prop, { ...was, hand: e.lets === "L" ? "R" : "L" });
		else held.delete(e.prop);
	}
	return held;
}

/** What to change when a body is deep inside a prop it holds (the gate's refusal on the file motion path,
 *  bin/video-studio/motion-gate.mjs): the held object goes through its hips or legs (a hand that starts at rest, along
 *  the thigh, and rises over a pose's blend) or deeper than HELD_DEEPEST through its trunk. Sitting on it is no answer:
 *  the hand is posed clear of the body at once from the hold's frame (the point its first pose after the hold sends
 *  it to, when it has one), or the object is held further out. row: the inside row; hold: heldOn's entry. */
export function heldInsideText(row, hold, spec) {
	const runs = row.inst?.length ? row.inst : [{ a: row.frame, b: row.frame }], first = Math.min(...runs.map(r => r.a)), last = Math.max(...runs.map(r => r.b));
	const sides = hold.hand === "both" ? ["L", "R"] : [hold.hand], acts = (Array.isArray(spec?.[row.who]) ? spec[row.who] : []).filter(a => Array.isArray(a) && a[1] === "pose" && Number(a[0]) >= hold.from).sort((x, y) => x[0] - y[0]);
	const later = sides.map(s => acts.find(a => Array.isArray(a[2]?.[s]))).filter(Boolean), where = later.length === sides.length ? Object.fromEntries(sides.map((s, i) => [s, later[i][2][s]])) : null;
	const pose = `[${hold.from}, "pose", {${sides.map(s => `${s}: ${where ? JSON.stringify(where[s]) : "[x, y, z]"}`).join(", ")}, over: 0}]`;
	return `${row.who}'s body is ${Math.round(row.value)} mm inside ${row.prop}, which ${row.who} holds in its ${hold.hand === "both" ? "two hands" : `${hold.hand} hand`} on those frames (${row.note ?? `f${first} to f${last}`}): the held object goes through the body. Pose the holding hand clear of the body at once from the hold's frame, ${pose}${where ? ` (where the pose at f${later[0][0]} sends it${Number(later[0][2].over) > 0 ? ` over ${later[0][2].over} frames, from a hand at rest along the thigh` : ""})` : " (a point of the body frame in front of the chest, away from the hips and legs)"}, before any pose that moves it, or hold it further from the body on f${first} to f${last}.`;
}
