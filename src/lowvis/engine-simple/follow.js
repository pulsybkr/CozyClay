// The follow layer: a gesture is not a slide of every joint at once, and a quick one does not stop dead on its mark. On the
// finished clip of a character (after the whole build, so the solve, the holds and every row of the checks are as they
// were), it adds two things to the gestures of a body that stands or sits still and is free to move:
//   Succession. A free hand's gesture (a key of L or R whose target is "rest" or a body-frame point on nothing, nothing in
//   the hand) is played with the shoulder ahead, the elbow a little behind it and the hand's own turn last: each joint's
//   turn over the key's frames is read ahead (or behind) by a smooth warp of time that is the identity, with the same speed,
//   on the key's first and last frame. So every joint is where it was on the frames the key starts and ends (the hand ends on
//   its target on the same frame), and between them the shoulder's fastest turn comes about LAG.gap x d frames
//   before the elbow's and the hand's (its turn in the world) the same after it. d grows with the gesture (a quarter of its frames, at most LAG.most; none under
//   LAG.min frames: a flick has no time to follow through).
//   Overshoot. A quick free gesture of an arm, of the chest (lean, twist) or of the head (a look) goes a little past where it
//   ends and comes back: a bump of the turn it made (a few per cent of it, capped in degrees, more for a quicker turn) that
//   rises from zero on the key's last frame and is gone OVER.window frames later. Never on a hand that holds, touches or
//   goes to a thing (the chest's: only with both hands free), never on legs or feet, never on a body that moves along
//   the floor, never where it would put a wrist or an elbow into a prop that the clip had it out of.
// Same scene and spec, same clip. Off: still: true on the scene's character (none of it) or on an action (from that frame to
// a still: false), or LOWVIS_FOLLOW=0 in the environment (the clip of before, byte for byte).
import { INDEX as J, PARENT, qAxisAngle } from "../rig17.js";
import { clamp, qConj, qMul, qSlerp, smooth } from "./math.js";
import { closePoses, inProp, keep, localOf, openPoses, refit, unwind } from "./follow-fk.js";

/** Every size of the layer (frames at 24 fps, degrees, shares of a gesture). */
const LAG = Object.freeze({ min: 6, share: 0.25, most: 4, gap: 0.45, limit: 0.3 }); // gap: the frames (times d) between the fastest turn of the shoulder and the elbow's, and of the elbow's and the hand's; limit: the most a warp may bend time (of the gesture's frames)
const OVER = Object.freeze({ window: 9, frac: 0.1, rate: [1.5, 4], least: 3, settle: 5, minDeg: 0.3, peak: 0.8, deg: { arm: 5, fore: 5, hand: 4, torso: 2, head: 3 } }); // rate: degrees per frame (a turn this quick has the share's all of it, under the first none); least: the shortest key (frames); settle: the fewest frames a bump may have to settle in; peak: the bump's shape exponent (below 1: it rises fast, comes back slow)
const ARM = [[J.LeftArm, J.LeftForeArm, J.LeftHand], [J.RightArm, J.RightForeArm, J.RightHand]];
const TORSO = [J.Spine, J.Spine2], HEAD = [J.Neck, J.Head], UPPER = [J.Spine, J.Spine2, J.Neck, J.Head, ...ARM[0], ...ARM[1]];
const deg = r => r * 180 / Math.PI, PI = Math.PI;
/** Degrees between two turns. */
const ang = (a, b) => { const r = qMul(qConj(a), b); return deg(2 * Math.atan2(Math.hypot(r[0], r[1], r[2]), Math.abs(r[3]))); };

/** Records on c which of its hands are free on frame f (nothing in them, no contact, no elbow target, a rest or a body-frame target
 *  settled), once the frame's upper layer U is made (engine.js, after alive). */
export function markFree(c, f, U, props, free) { (c.freeH ??= [])[f] = U.hands.map((h, i) => free(c, i, f, h, props) > 0.999); }

/** Whether the body layer moves between body states a and b of a body of scale s (alive.js moved, a flight counts). */
const moved = (a, b, s) => { const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-5 * s; return !a || !b || !!a.air || !!b.air || far(a.p, b.p) || Math.abs(a.yaw - b.yaw) > 1e-5 || a.feet.some((ft, i) => far(ft.a, b.feet[i].a)); };

/** Per frame: the body holds (it and its neighbours: no step, no flight) and no still is on. */
function quietOf(c, F, still, acts) {
	const keys = acts.filter(a => typeof a?.[2]?.still === "boolean").sort((a, b) => a[0] - b[0]), s = c.s ?? 1;
	return Array.from({ length: F }, (_, f) => {
		const k = keys.findLast(q => q[0] <= f);
		return !(still || k?.[2].still) && !moved(c.body[f], c.body[Math.max(0, f - 1)], s) && !moved(c.body[f], c.body[Math.min(F - 1, f + 1)], s);
	});
}

/** The keys of one field that are gestures that end before the key after starts: [{ f0, f1 }] (spans of 3+ frames, ending inside the clip). */
const spans = (list, F, more = () => true) => (list ?? []).flatMap((k, n) => {
	const next = list[n + 1], f1 = k.f + k.over, win = Math.min(OVER.window, F - 1 - f1, next ? next.f - f1 : Infinity); // win: the frames after it before the key after starts
	return Number.isInteger(k.over) && Number.isInteger(k.f) && k.over >= OVER.least && f1 < F && k.f >= 0 && !(next && next.f < f1) && more(k) ? [{ f0: k.f, f1, win }] : [];
});
/** The units of both lists, a gesture that two fields share counted once (its window as short as the shorter's). */
const once = list => list.filter((u, n) => list.findIndex(v => v.f0 === u.f0 && v.f1 === u.f1) === n).map(u => ({ ...u, win: Math.min(...list.filter(v => v.f0 === u.f0 && v.f1 === u.f1).map(v => v.win)) }));
const handKey = k => !k.pair && !k.touch && !(k.auto && k.prop) && (k.to === "rest" || Array.isArray(k.to));

/** The units of c: warps (an arm's succession) and bumps (an overshoot of some joints), each with the frames that must be free. */
function unitsOf(c, F, quiet) {
	const free = (f, hands) => !!quiet[f] && hands.every(i => c.freeH?.[f]?.[i]), all = (f0, f1, hands) => { for (let f = Math.max(0, f0); f <= Math.min(F - 1, f1); f++) if (!free(f, hands)) return false; return true; };
	const out = [], armUnits = [0, 1].flatMap(i => spans(c.keys[i ? "R" : "L"], F, handKey).map(u => ({ ...u, i })));
	for (const u of armUnits) {
		if (all(u.f0 - 1, u.f1 + 1, [u.i]) && u.f1 - u.f0 >= LAG.min) out.push({ ...u, kind: "warp", chain: ARM[u.i] });
		if (u.win >= OVER.settle && all(u.f0 - 1, u.f1 + u.win, [u.i])) out.push({ ...u, kind: "bump", joints: ARM[u.i], caps: [OVER.deg.arm, OVER.deg.fore, OVER.deg.hand], chain: ARM[u.i] });
	}
	for (const u of once([...spans(c.keys.lean, F), ...spans(c.keys.twist, F)])) if (u.win >= OVER.settle && all(u.f0 - 1, u.f1 + u.win, [0, 1])) out.push({ ...u, kind: "bump", joints: TORSO, caps: [OVER.deg.torso, OVER.deg.torso], chain: UPPER });
	for (const u of spans(c.keys.look, F, k => !k.nod && !k.shake)) if (u.win >= OVER.settle && all(u.f0 - 1, u.f1 + u.win, [])) out.push({ ...u, kind: "bump", joints: HEAD, caps: [OVER.deg.head, OVER.deg.head], chain: HEAD });
	return out.sort((a, b) => (a.kind === "warp" ? 0 : 1) - (b.kind === "warp" ? 0 : 1) || a.f0 - b.f0);
}

/** The frame (a fraction) of the fastest turn of each joint of the arm of unit u as the clip has it: the shoulder's and the elbow's turn against
 *  their parents, the hand's in the world; null where it never turns. */
function peaks(S, u) {
	return u.chain.map((j, n) => {
		const turn = f => (n < 2 ? ang(S.L0[f - 1][j], S.L0[f][j]) : ang(S.Q0[f - 1][j], S.Q0[f][j])), v = [];
		for (let f = u.f0 + 1; f <= u.f1; f++) v.push(turn(f));
		const k = v.indexOf(Math.max(...v)), l = v[k - 1] ?? v[k], r = v[k + 1] ?? v[k], den = l - 2 * v[k] + r;
		return v[k] > 1e-6 ? u.f0 + 1 + k + (den < -1e-9 ? 0.5 * (l - r) / den : 0) : null;
	});
}

/** One arm's succession: the shoulder's and the elbow's turns on the frames inside the gesture read at the warped time; the hand's
 *  turn in the world (the palm's way) the same, put against the forearm as it then is (S.pend: frame -> the hand's turn in the world).
 *  Each joint's fastest turn is moved to where the order wants it: round the mean of the three, the shoulder's d x LAG.gap before it and the hand's the same after. */
function warp(S, u) {
	const T = u.f1 - u.f0, d = Math.min(LAG.most, LAG.share * T), p = peaks(S, u);
	if (p.some(v => v == null)) return;
	const mid = (p[0] + p[1] + p[2]) / 3, at = [mid - LAG.gap * d, mid, mid + LAG.gap * d];
	for (let f = u.f0 + 1; f < u.f1; f++) {
		const x = (f - u.f0) / T;
		u.chain.forEach((j, n) => {
			const xp = (p[n] - u.f0) / T, a = clamp((p[n] - at[n]) / (T * Math.max(0.05, 16 * (xp * (1 - xp)) ** 2)), -LAG.limit, LAG.limit), t = u.f0 + T * (x + a * 16 * (x * (1 - x)) ** 2), i = Math.min(u.f1 - 1, Math.floor(t)), from = n < 2 ? S.L0 : S.Q0;
			const q = qSlerp(from[i][j], from[i + 1][j], t - i);
			if (n < 2) S.cur[f][j] = q; else S.pend.set(f, [j, q]);
		});
	}
}

/** One overshoot: each joint of the unit turns on past what it turned over the gesture, a bump that comes back by `window` frames. */
function bump(S, u) {
	const T = u.f1 - u.f0;
	u.joints.forEach((j, n) => {
		const r = qMul(qConj(S.L0[u.f0][j]), S.L0[u.f1][j]), flip = r[3] < 0 ? -1 : 1, s = Math.hypot(r[0], r[1], r[2]), th = 2 * Math.atan2(s, Math.abs(r[3]));
		if (!(deg(th) >= 2 * OVER.minDeg / OVER.frac)) return; // a turn too small to be seen go past
		const rate = smooth((deg(th) / T - OVER.rate[0]) / (OVER.rate[1] - OVER.rate[0])), eps = Math.min(OVER.frac * rate, u.caps[n] * PI / 180 / th);
		if (!(deg(eps * th) >= OVER.minDeg)) return;
		const axis = [r[0] * flip / s, r[1] * flip / s, r[2] * flip / s];
		for (let f = u.f1 + 1; f <= u.f1 + u.win; f++) S.cur[f][j] = qMul(S.cur[f][j], qAxisAngle(axis, eps * th * Math.sin(PI * ((f - u.f1) / (u.win + 1)) ** OVER.peak) ** 2));
	});
}

/** Plays unit u on S (cur: the turns now, L0: as the clip had them) on frames from..to of it; a wrist or elbow it puts in a prop that the clip had out is undone. */
function apply(S, u) {
	const from = u.kind === "warp" ? u.f0 + 1 : u.f1 + 1, to = u.kind === "warp" ? u.f1 - 1 : u.f1 + u.win, was = new Map(), mark = [];
	for (let f = from; f <= to; f++) { was.set(f, [keep(S.W, f, UPPER), S.cur[f].slice(), [J.LeftForeArm, J.LeftHand, J.RightForeArm, J.RightHand].map(j => inProp(S.clip, f, S.W.p[f][j]))]); }
	S.pend.clear(); (u.kind === "warp" ? warp : bump)(S, u);
	for (let f = from; f <= to; f++) {
		const hand = S.pend.get(f);
		refit(S.W, f, hand ? u.chain.slice(0, 2) : u.chain, S.cur[f], S.s);
		if (hand) { S.cur[f][hand[0]] = qMul(qConj(S.W.q[f][PARENT[hand[0]]]), hand[1]); refit(S.W, f, [hand[0]], S.cur[f], S.s); }
	}
	for (let f = from; f <= to && !mark.length; f++) if ([J.LeftForeArm, J.LeftHand, J.RightForeArm, J.RightHand].some((j, n) => !was.get(f)[2][n] && inProp(S.clip, f, S.W.p[f][j]))) mark.push(f);
	if (mark.length) for (const [f, [saved, cur]] of was) { unwind(S.W, f, saved); S.cur[f] = cur; }
}

/** Adds the follow layer to every character of the clip (engine.js, once the build is done). def: the scene; spec: the actions. */
export function follow(chars, clip, def, spec) {
	if (globalThis.process?.env?.LOWVIS_FOLLOW === "0") return;
	const F = clip.frameCount;
	for (const c of chars) {
		const quiet = quietOf(c, F, def.characters.find(d => d.id === c.id)?.still === true, spec[c.id] ?? []), units = unitsOf(c, F, quiet);

		if (!units.length) continue;
		const W = openPoses(c.out, F), L0 = W.q.map((_, f) => Array.from({ length: 17 }, (__, j) => (j ? localOf(W, f, j) : null)));
		const S = { F, W, L0, Q0: W.q.map(a => a.slice()), cur: L0.map(a => a.slice()), pend: new Map(), clip, s: c.s ?? 1 };
		for (const u of units) apply(S, u);
		closePoses(W, c.out);
	}
}
