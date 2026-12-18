// Gestures between two bodies, each written as one action of the one who does it and written out before the build as
// verbs the engine already has (walk, turn, idle, pose with a target on the other body), for both bodies, as grips.js
// does for give: a spec with none of them is built as it was, to the byte.
//  - touch {to, where: "shoulder"|"arm"|"hand"|"back", hand?, over?}: the hand (default R; for "back" the one on the
//    side of the other) goes to the other's shoulder or upper arm (a place on that body's joint: the palm lies on its
//    drawn part), to the other's hand (the two hands meet between them, palm to the back of the hand) or to the back
//    (the actor first stands at the other's side, facing as the other faces). It stays `over` frames (36), then rest.
//  - hug {to, over?}: both walk to each other (hips WRAP apart, each OFFSET to its own left so the heads pass side by
//    side and the feet miss each other), lean in a little, the right arm over the other's left shoulder and the left under the right arm, palms on the
//    other's back; over frames (40), then the arms let go and the actor steps back.
//  - handshake {to, over?}: the right hands meet at the point between the two, palm to palm, and shake three times.
//  - push {to, strength?: "light"|"hard", over?}: both palms go fast to the other's chest; the other steps back (light:
//    two steps, 0.35 m; hard: three, 0.75 m, leaning back, arms out and turning as it staggers, then steadies).
//    push with a character id as `to` is this; push with a place as `to` stays the gait.
//  - A body too far for the gesture first walks to its place (and turns to face the other); not when it sits, kneels or
//    lies, or when a body action of its own starts before the walk would end: then it reaches from where it is.
//  - release {to}: ends a touch, hug or handshake of that character early (the hand or hands go back to rest).
// Where a body stands on a frame is read from the spec (the scene's at and heading, then each body action's to,
// heading, facing): a walk is taken as done by the time of the gesture.
import { BODY } from "./spec-layers.js";

const VERBS = new Set(["touch", "hug", "handshake"]), WHERE = ["shoulder", "arm", "hand", "back"];
const DOWN = new Set(["sit", "kneel", "lie"]);
const NEAR = { shoulder: 0.45, arm: 0.45, hand: 0.55, handshake: 0.78, push: 0.5 }; // hips apart for the gesture (m, scale 1)
const WRAP = 0.32, OFFSET = 0.12, BACK = 0.56; // hug: hips apart, each to its own left; touch back: beside the other
const HOLD = { touch: 36, hug: 40, handshake: 24 }, REACH = 10, SPEED = 0.85 / 24; // m a frame of an approach walk
const DEG = 180 / Math.PI;

const isAct = a => Array.isArray(a) && Number.isFinite(a[0]) && typeof a[1] === "string";
const isPair = (a, chars) => isAct(a) && (VERBS.has(a[1]) || ((a[1] === "push" || a[1] === "release") && typeof a[2]?.to === "string" && chars.has(a[2].to) && a[2]?.prop === undefined));
/** Whether a spec writes a gesture between two bodies (touch, hug, handshake, push {to: character}). */
export const usesPairs = (spec, def) => {
	const chars = new Set((def?.characters ?? []).map(c => c.id));
	return Object.values(spec ?? {}).some(acts => Array.isArray(acts) && acts.some(a => isAct(a) && (VERBS.has(a[1]) || (a[1] === "push" && isPair(a, chars)))));
};

const left = h => [Math.cos(h / DEG), -Math.sin(h / DEG)];
const headingOf = d => Math.round(Math.atan2(d[0], d[1]) * DEG);
const r3 = v => Math.round(v * 1000) / 1000;
const xz = (p, d, k) => [r3(p[0] + d[0] * k), r3(p[1] + d[1] * k)];

/** Where c stands at frame f by its spec: { at, heading, down, next (the first body action after f, or null), busy }. */
function standAt(c, acts, f) {
	let at = c.at.slice(), heading = c.heading ?? 0, down = false, busy = false;
	for (const [g, verb, o = {}] of acts) {
		if (g > f || !BODY.has(verb)) continue;
		if (verb !== "idle" && verb !== "turn") down = DOWN.has(verb);
		if (g === f && verb !== "idle") busy = true;
		if (Array.isArray(o?.to) && o.to.length >= 2) { if (!Number.isFinite(o.facing) && !Number.isFinite(o.heading)) heading = headingOf([o.to[0] - at[0], o.to[1] - at[1]]); at = o.to.slice(0, 2); }
		if (Number.isFinite(o?.facing)) heading = o.facing; else if (Number.isFinite(o?.heading)) heading = o.heading;
	}
	return { at, heading, down, busy, next: acts.find(a => a[0] > f && BODY.has(a[1]))?.[0] ?? null };
}

/** The body actions that take c from where it stands at f to `to` facing `heading`: { acts, end } (end: the frame it
 *  stands there; acts empty and end f when it is there or cannot go). */
function goTo(st, f, to, heading) {
	const d = Math.hypot(to[0] - st.at[0], to[1] - st.at[1]), turn = Math.abs(((heading - st.heading + 540) % 360) - 180);
	if (st.down || st.busy || (d < 0.06 && turn < 30)) return { acts: [], end: f, at: st.at, heading: st.heading };
	const n = d < 0.06 ? 12 : Math.max(12, Math.min(60, Math.ceil(d / SPEED)));
	if (st.next != null && st.next <= f + n) return { acts: [], end: f, at: st.at, heading: st.heading };
	const move = d < 0.06 ? [f, "turn", { heading }] : [f, "walk", { to, heading, facing: heading }];
	return { acts: [move, [f + n, "idle", {}]], end: f + n, at: to, heading };
}

/** A place on the other body for a touch: the target of the actor's hand (a joint of `of` with an offset in its frame). */
function touchTarget(where, side, of) {
	const k = side === "L" ? 1 : -1, j = `${side === "L" ? "Left" : "Right"}Arm`;
	if (where === "shoulder") return { joint: j, of, at: [k * 0.03, 0.03, 0], with: "palm" };
	if (where === "arm") return { joint: j, of, at: [k * 0.14, 0.02, 0], with: "palm" };
	return { on: of, part: "Spine2", at: [k * 0.09, 0.07, -0.12], with: "palm" }; // back: the upper back on that side
}

/** The wrist places of two hands that meet palm to palm (or palm to back) at M (world, y height): the hand of the body at
 *  A (heading u to the other) lies on its own right of M, the other's on its left; fingers along u and -u. */
function clasp(M, y, u, l, s) {
	const w = (side, along) => ({ world: [r3(M[0] - l[0] * 0.019 * side * s - u[0] * along * 0.0575 * s), r3(y), r3(M[1] - l[1] * 0.019 * side * s - u[1] * along * 0.0575 * s)] });
	return [w(1, 1), w(-1, -1)];
}

/**
 * expandPairs(spec, def) -> { spec, spans }: the spec with every touch, hug, handshake and push {to: character} written
 * out (a spec with none comes back as it is). spans: [{ verb, who, to, from, contact, end, where?, strength? }].
 */
export function expandPairs(spec, def) {
	if (!usesPairs(spec, def)) return { spec, spans: [] };
	const chars = new Map((def.characters ?? []).map(c => [c.id, c])), out = { ...spec }, spans = [];
	const sorted = id => (Array.isArray(out[id]) ? out[id] : []).filter(isAct).slice().sort((a, b) => a[0] - b[0]);
	for (const c of def.characters ?? []) {
		const mine = Array.isArray(spec[c.id]) ? spec[c.id] : null;
		if (!mine?.some(a => isPair(a, chars))) continue;
		for (const a of mine.filter(a => isPair(a, chars) && a[1] !== "release").sort((x, y) => x[0] - y[0])) {
			const [f, verb, o = {}] = a, where = `engine-simple: ${c.id} ${verb} at frame ${f}`, other = chars.get(o?.to);
			if (!other || other === c) throw new Error(`${where}: ${verb} wants to: <the other character's id> (characters: ${[...chars.keys()].filter(k => k !== c.id).join(", ") || "none"})`);
			if (verb === "touch" && !WHERE.includes(o.where)) throw new Error(`${where}: touch wants where: one of ${WHERE.join(", ")}; got ${JSON.stringify(o.where)}`);
			if (verb === "push" && o.strength !== undefined && o.strength !== "light" && o.strength !== "hard") throw new Error(`${where}: push wants strength: "light" or "hard"; got ${JSON.stringify(o.strength)}`);
			const list = sorted(c.id).filter(b => b !== a && !isPair(b, chars)), olist = sorted(other.id);
			const stop = mine.find(b => isAct(b) && b[1] === "release" && b[2]?.to === other.id && b[0] > f)?.[0] ?? null;
			const made = pair(verb, c, other, f, o, list, olist.filter(b => !isPair(b, chars)), stop); // where the other stands: not by a gesture of its own still to write out
			out[c.id] = [...list, ...made.mine].sort((x, y) => x[0] - y[0]);
			out[other.id] = [...olist, ...made.theirs].sort((x, y) => x[0] - y[0]);
			spans.push({ verb, who: c.id, to: other.id, ...made.span });
		}
		out[c.id] = (out[c.id] ?? []).filter(b => !(isAct(b) && b[1] === "release" && typeof b[2]?.to === "string" && chars.has(b[2].to) && b[2]?.prop === undefined));
	}
	return { spec: out, spans };
}

/** One gesture written out: { mine, theirs, span }. */
function pair(verb, c, o, f, opt, list, olist, stop) {
	const s = c.scale ?? 1, so = o.scale ?? 1, sm = (s + so) / 2, A = standAt(c, list, f), B = standAt(o, olist, f);
	const dx = B.at[0] - A.at[0], dz = B.at[1] - A.at[1], D = Math.hypot(dx, dz) || 1e-6, u = [dx / D, dz / D], hu = headingOf(u), mine = [], theirs = [];
	const finish = (contact, hold) => Math.max(contact + 4, stop ?? contact + hold);
	if (verb === "touch") {
		const back = opt.where === "back", lb = left(B.heading), onLeft = (A.at[0] - B.at[0]) * lb[0] + (A.at[1] - B.at[1]) * lb[1] >= 0;
		// back: stand at the other's side (the side it is on), facing as the other faces; the hand on the other's side
		const go = back ? goTo(A, f, xz(B.at, lb, (onLeft ? 1 : -1) * BACK * sm), B.heading) : goTo(A, f, xz(B.at, u, -NEAR[opt.where] * sm), hu);
		const hand = opt.hand ?? (back ? (onLeft ? "R" : "L") : "R");
		const ah = go.heading, al = left(ah), handSide = hand === "L" ? 1 : -1; // the actor's hand side, as a world way
		const bl = left(B.heading), side = back ? (onLeft ? "L" : "R") : (al[0] * handSide * bl[0] + al[1] * handSide * bl[1] >= 0 ? "L" : "R");
		const start = Math.max(f, go.end - 4), contact = start + REACH, end = finish(contact, opt.over ?? HOLD.touch);
		mine.push(...go.acts);
		if (opt.where === "hand") {
			const M = [(go.at[0] + B.at[0]) / 2, (go.at[1] + B.at[1]) / 2], v = [B.at[0] - go.at[0], B.at[1] - go.at[1]], n = Math.hypot(v[0], v[1]) || 1, uu = [v[0] / n, v[1] / n];
			const [mineW, theirW] = clasp(M, 0.95 * sm, uu, left(headingOf(uu)), sm), oside = hand === "R" ? "L" : "R";
			mine.push([start, "pose", { [hand]: { ...mineW, fingers: [0, 0, 1] }, over: REACH }], [end, "pose", { [hand]: "rest", over: 12 }]);
			theirs.push([start, "pose", { [oside]: { ...theirW, fingers: [0, 0, 1] }, over: REACH }], [end, "pose", { [oside]: "rest", over: 12 }]);
		} else mine.push([start, "pose", { [hand]: touchTarget(opt.where, side, o.id), over: REACH }], [end, "pose", { [hand]: "rest", over: 12 }]);
		return { mine, theirs, span: { from: f, contact, end, where: opt.where, hand, part: side } };
	}
	if (verb === "hug") {
		const M = [(A.at[0] + B.at[0]) / 2, (A.at[1] + B.at[1]) / 2], l = left(hu), off = OFFSET * sm;
		const both = !B.down && !B.busy, aTo = both ? [M[0] - u[0] * WRAP * sm / 2 + l[0] * off, M[1] - u[1] * WRAP * sm / 2 + l[1] * off] : [B.at[0] - u[0] * WRAP * sm + l[0] * 2 * off, B.at[1] - u[1] * WRAP * sm + l[1] * 2 * off];
		const ga = goTo(A, f, aTo.map(r3), hu), gb = both ? goTo(B, f, [M[0] + u[0] * WRAP * sm / 2 - l[0] * off, M[1] + u[1] * WRAP * sm / 2 - l[1] * off].map(r3), (hu + 180) % 360) : { acts: [], end: f };
		const start = Math.max(f, ga.end - 6, gb.end - 6), contact = start + 14, end = finish(contact, opt.over ?? HOLD.hug);
		const arms = of => ({ R: { on: of, part: "Spine2", at: [0.21, 0.09, -0.12], with: "palm" }, L: { on: of, part: "Spine2", at: [-0.21, -0.06, -0.12], with: "palm" } });
		const wrap = of => [[start, "pose", { ...arms(of), bow: 2, over: 14 }], [end, "pose", { L: "rest", R: "rest", bow: 0, over: 12 }]];
		mine.push(...ga.acts, ...wrap(o.id));
		theirs.push(...gb.acts, ...wrap(c.id));
		const back = xz(ga.at, u, -0.3 * s), last = list.find(b => b[0] > end && BODY.has(b[1]));
		if (!A.down && (last == null || last[0] > end + 24)) mine.push([end + 4, "walk", { to: back, facing: hu, steps: 2 }], [end + 22, "idle", {}]);
		return { mine, theirs, span: { from: f, contact, end } };
	}
	if (verb === "handshake") {
		const ga = goTo(A, f, xz(B.at, u, -NEAR.handshake * sm), hu), M = [(ga.at[0] + B.at[0]) / 2, (ga.at[1] + B.at[1]) / 2];
		const turnB = goTo(B, f, B.at, (hu + 180) % 360), start = Math.max(f, ga.end - 4, turnB.end - 4), contact = start + 12, end = finish(contact, opt.over ?? HOLD.handshake);
		const [wa, wb] = clasp(M, 1.0 * sm, u, left(hu), sm), y0 = 1.0 * sm, shake = [];
		for (let k = 0; k < 6 && contact + 4 * (k + 1) < end; k++) shake.push(contact + 4 * k, (k % 2 ? -1 : 1) * 0.03 * sm);
		const keys = w => { const ks = [[start, "pose", { R: { ...w, fingers: [0, 0, 1] }, over: 12 }]]; for (let k = 0; k < shake.length; k += 2) ks.push([shake[k], "pose", { R: { world: [w.world[0], r3(y0 + shake[k + 1]), w.world[2]], fingers: [0, 0, 1] }, over: 4, fast: true }]); ks.push([end - 4, "pose", { R: { ...w, fingers: [0, 0, 1] }, over: 4 }], [end, "pose", { R: "rest", over: 12 }]); return ks; };
		mine.push(...ga.acts, ...keys(wa));
		theirs.push(...turnB.acts, ...keys(wb));
		return { mine, theirs, span: { from: f, contact, end } };
	}
	// push: palms on the chest fast, the other steps back (and staggers when hard)
	const hard = opt.strength === "hard", go = goTo(A, f, xz(B.at, u, -NEAR.push * sm), hu), start = Math.max(f, go.end - 2), contact = start + 6;
	mine.push(...go.acts, [start, "pose", { L: { chest: o.id }, R: { chest: o.id }, lean: hard ? 12 : 6, over: 6, fast: true }], [contact + (hard ? 2 : 6), "pose", { L: "rest", R: "rest", lean: 0, over: 12 }]);
	const dist = (hard ? 0.75 : 0.35) * so, n = hard ? 22 : 16, onext = B.next;
	if (!B.down && !(onext != null && onext <= contact + n)) {
		theirs.push([contact, "walk", { to: xz(B.at, u, dist), facing: B.heading, steps: hard ? 3 : 2 }], [contact + n, "idle", {}]);
		if (hard) theirs.push([contact, "pose", { lean: -22, twist: 12, tilt: [-9, 6], about: "feet", L: [0.42 * so, 0.2 * so, 0.08 * so], R: [-0.42 * so, 0.16 * so, 0.05 * so], over: 5, fast: true }],
			[contact + 9, "pose", { lean: -8, twist: -10, tilt: [3, -4], over: 7 }], [contact + n, "pose", { lean: 0, twist: 0, tilt: [0, 0], L: "rest", R: "rest", over: 12 }]);
	}
	return { mine, theirs, span: { from: f, contact, end: contact + n, strength: hard ? "hard" : "light", back: dist } };
}

/** buildClip's pairs (grips.js withGrips): the spec with its gestures between two bodies written out (none: as it is). */
export const withPairs = (written, def) => (usesPairs(written, def) ? expandPairs(written, def).spec : written);
