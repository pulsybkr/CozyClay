// The alive layer: a body that stands or sits still is never perfectly still. On top of what the keys ask, while the
// body layer holds and no fast key plays, it adds a breath (the chest rises and settles), a slow weight shift (standing:
// the pelvis over the planted feet, the chest turning and rolling a little against it; seated or kneeling: the chest
// only), a drift of each free hand (one with no target on a thing and nothing in it) and of the head (with no look
// target). Every part is a sum of slow periodic curves whose periods and phases come from the character id, so the same
// scene and spec give the same clip and two bodies do not breathe together. It changes U (the upper layer of one frame)
// only, before the solve: the feet, the held and touching hands and a look target keep what the solve gives them.
// Off: still: true on the scene's character (none of it), on an action (from that frame, fading over RAMP.still; still:
// false brings it back), while another body holds a prop this one holds (a handoff: none of it, fading over RAMP.body around), or LOWVIS_ALIVE=0 in the environment (the clip of before, byte for byte).
import { add, clamp, mul, qRotate, qY, rad, smooth } from "./math.js";
import { STAND_Y } from "./gait.js";
import { idleShare, sharedHolds, stillCurve } from "./alive-shared.js";

/** Every amplitude and period of the layer (radians, metres at scale 1, seconds). */
const ALIVE = Object.freeze({
	breath: { lean: rad(1.2), period: 4 },                                        // the chest's rise and settle
	sway: { x: 0.009, z: 0.004, turn: rad(1.3), roll: rad(1.0), period: 6.5 },     // standing weight shift: pelvis x, z; chest twist, roll
	seated: 0.6,                                                                   // the share of the chest's twist and roll kept seated or kneeling (no pelvis shift)
	hand: { r: 0.011, y: 0.005, period: 5.2, periodY: 3.4 },                      // a free hand's slow loop (body frame) and its rise
	head: { yaw: rad(1.8), pitch: rad(1.2), period: 5.0 },                       // a head with no look target: a slow loop
	jitter: 0.12,                                                                  // each period is +- this share, per character
});
const RAMP = { body: 12, fast: 8, still: 12 }; // frames the layer takes to fade in after the body layer moves, around a fast key, after a still key
const FAST = 9; // a key that blends over fewer frames than this (and more than 0), or says fast, shake or nod, is a gesture: the layer fades around it
const FIELDS = ["L", "R", "elbowL", "elbowR", "lean", "twist", "hipTurn", "bow", "hip", "look", "aim", "tilt", "footL", "footR"];
const TAU = 2 * Math.PI, FPS = 24;

/** A small deterministic generator seeded by a string (FNV-1a, then mulberry32). */
function seeded(id) {
	let h = 2166136261;
	for (const ch of String(id)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
	return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Per frame, 0..1 by how far (in frames) it is from a frame marked off, ramp frames to come back in full. */
function rampFrom(off, ramp) {
	const F = off.length, d = new Array(F).fill(Infinity);
	for (let f = 0, last = -Infinity; f < F; f++) { if (off[f]) last = f; d[f] = f - last; }
	for (let f = F - 1, next = Infinity; f >= 0; f--) { if (off[f]) next = f; d[f] = Math.min(d[f], next - f); }
	return d.map(v => smooth(v / ramp));
}

/** Whether the body layer moves between body states a and b of a body of scale s (over 0.01 mm, x s, or 0.0006 deg). */
const moved = (a, b, s) => { const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-5 * s; return !a || !b || far(a.p, b.p) || Math.abs(a.yaw - b.yaw) > 1e-5 || a.feet.some((ft, i) => far(ft.a, b.feet[i].a)); };

/** The layer's weights per frame for character c (null: none of it): all of it, up (the part standing, 0..1), and its curves' periods and phases. */
function planOf(c, still, acts, spec) {
	if (still || globalThis.process?.env?.LOWVIS_ALIVE === "0") return null;
	const body = c.body, F = body.length, s = c.s ?? 1;
	// the body layer holds: the frame and its neighbours the same, on the floor, not lying, no foot keyed off the floor (a balance)
	const shared = spec ? sharedHolds(spec, c.id, F) : [], off = body.map((B, f) => shared[f] || !!B.air || qRotate(B.q, [0, 1, 0])[1] < 0.6 || (f > 0 && moved(B, body[f - 1], s)) || (f < F - 1 && moved(B, body[f + 1], s)));
	const busy = new Array(F).fill(false), lifted = new Array(F).fill(false);
	for (const name of FIELDS) for (const k of c.keys?.[name] ?? []) {
		const over = k.over ?? 0, fast = k.fast || k.shake || k.nod || (over > 0 && over < FAST);
		if (fast) for (let f = Math.max(0, k.f); f <= Math.min(F - 1, k.f + Math.max(1, over)); f++) busy[f] = true;
	}
	for (const name of ["footL", "footR"]) {
		const list = c.keys?.[name] ?? [];
		for (let f = 0; f < F; f++) { const k = list.findLast(q => q.f <= f); if (k && !(k.to === "plant" && f >= k.f + (k.over ?? 0))) lifted[f] = true; }
	}
	const stand = body.map(B => B.feet.every(ft => ft.planted) && B.on == null && B.p[1] - Math.max(...B.feet.map(ft => ft.floor ?? 0)) > 0.85 * STAND_Y * s);
	const on = stillCurve(F, acts, RAMP.still);
	const calm = rampFrom(off.map((v, f) => v || lifted[f]), RAMP.body), quiet = rampFrom(busy, RAMP.fast), up = rampFrom(stand.map(v => !v), RAMP.body);
	const all = calm.map((v, f) => v * quiet[f] * on[f]), rnd = seeded(c.id), j = () => 1 + ALIVE.jitter * (2 * rnd() - 1), ph = () => TAU * rnd();
	const period = { breath: ALIVE.breath.period * j(), sway: ALIVE.sway.period * j(), hand: [0, 1].map(() => [ALIVE.hand.period * j(), ALIVE.hand.periodY * j()]), head: ALIVE.head.period * j() };
	const phase = { breath: ph(), sway: ph(), z: ph(), hand: [0, 1].map(() => [ph(), ph()]), head: [ph(), ph()] };
	return all.some(v => v > 0) ? { all, up, period, phase, s } : null;
}

/** How much of a key's field is free at frame f: by the blend from the key before's target to this one's (free: a test of a key). */
function freeShare(list, f, free) {
	const k = list.findLast(q => q.f <= f);
	if (!k) return 1;
	const prev = list[list.indexOf(k) - 1], w = smooth(k.over > 0 ? (f - k.f) / k.over : 1);
	return (!prev || free(prev) ? 1 - w : 0) + (free(k) ? w : 0);
}

/** 0..1: how free hand i of c is at frame f (h: its part of U): nothing in it, no elbow target, its target "rest" or a
 *  body-frame point on nothing, and nothing the solve puts on a surface or a place. */
export function handFree(c, i, f, h, props) {
	if (!h || h.palm || h.lift || h.touch || h.self || h.line || h.swing) return 0;
	for (const p of Object.values(props)) {
		if (!p?.size) continue;
		if (p.grips?.length ? p.grips.some(g => g.c === c && g.i === i) : p.holder === c.id && (p.hand == null || p.hand === i)) return 0;
	}
	const e = (c.keys[i ? "elbowR" : "elbowL"] ?? []).findLast(q => q.f <= f);
	if (e && (e.to !== "rest" || f < e.f + e.over)) return 0;
	return freeShare(c.keys[i ? "R" : "L"] ?? [], f, k => !k.touch && !k.pair && (k.to === "rest" || Array.isArray(k.to)));
}

/** Marks each character of the clip with what its alive layer leaves to a player's own idling (alive-shared.js idleShare; engine.js, once the build is done). */
export function markIdle(chars, def, spec) {
	for (const c of chars) { const idle = idleShare(c, c.body.length, def.characters.find(d => d.id === c.id)?.still === true, spec[c.id] ?? [], RAMP.still); if (idle) c.out.idle = idle; }
}

/** Adds the alive layer of frame f to U, the upper layer of character c (engine.js, before the solve). ctx: { props,
 *  still: the scene's still flag of c, acts: c's actions as written }. */
export function alive(c, f, U, ctx) {
	if (c.alive === undefined) c.alive = planOf(c, ctx.still, ctx.acts ?? [], ctx.spec);
	const P = c.alive, g = P?.all[f] ?? 0;
	if (!(g > 0)) return;
	const t = f / FPS, wave = (period, phase) => Math.sin(TAU * t / period + phase), s = P.s, B = c.body[f];
	const breath = wave(P.period.breath, P.phase.breath), sway = wave(P.period.sway, P.phase.sway), swayQ = wave(P.period.sway, P.phase.sway + Math.PI / 2);
	const up = c.tilt ? 0 : P.up[f], chest = g * (ALIVE.seated + (1 - ALIVE.seated) * up); // up: the part of it standing
	U.lean = (U.lean ?? 0) - g * ALIVE.breath.lean * (breath + 0.25 * Math.sin(2 * (TAU * t / P.period.breath + P.phase.breath))) / 1.25; // a faster rise than settle
	U.twist = (U.twist ?? 0) + chest * ALIVE.sway.turn * swayQ;
	U.roll = (U.roll ?? 0) - chest * ALIVE.sway.roll * sway;
	if (up > 0) U.hip = add(U.hip ?? [0, 0, 0], mul([ALIVE.sway.x * sway, 0, ALIVE.sway.z * wave(P.period.sway / 1.7, P.phase.z)], g * up * s));
	U.hands?.forEach((h, i) => {
		const w = g * handFree(c, i, f, h, ctx.props);
		if (!(w > 0)) return;
		const [T, Ty] = P.period.hand[i], [a, b] = P.phase.hand[i], th = TAU * t / T + a;
		const d = [ALIVE.hand.r * Math.sin(th), ALIVE.hand.y * wave(Ty, b), ALIVE.hand.r * Math.cos(th)]; // a loop in the horizontal plane: never still
		h.offset = add(h.offset ?? [0, 0, 0], qRotate(qY(B.yaw), mul(d, w * s)));
	});
	const head = g * freeShare(c.keys.look ?? [], f, k => k.to === "fwd" && !k.nod);
	if (head > 0 && U.look) U.look = [U.look[0] + head * ALIVE.head.yaw * wave(P.period.head, P.phase.head[0]), clamp(U.look[1] + head * ALIVE.head.pitch * wave(P.period.head, P.phase.head[0] + Math.PI / 2), -0.7, 0.7)];
}
