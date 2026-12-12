// Automatic step before a gesture whose hand target would force the reach assist to hinge the trunk past 30 deg (G4).
// Inserts a short walk into a preceding plain standing idle span toward a clear stand point within arm's reach, so the
// character steps instead of folding in half. Never moves a seated/kneeling/lying character, never overrides an explicit
// body placement or movement, never alters a spec that asks to bow, and never walks through furniture.
// Browser-safe and node-safe: no three.js, no node:* imports.
import { BODY } from "./spec-layers.js";
import { solveSized } from "./size.js";
import { standB, home } from "./gait.js";
import { rad } from "./math.js";
import { STILL } from "./prop-keys.js";

/** Trunk hinge angle (deg) from the reach assist above which a standing character steps closer instead of bending. */
export const STEP_INSTEAD_DEG = 30;
const MIN_STEP_FRAMES = 12, MAX_STEP_FRAMES = 24;
const STAND_DIST = 0.25, BODY_RADIUS = 0.18, PERSON_RADIUS = 0.28, FARTHEST = 1.2, PALM_REACH = 0.095;
const MIN_OBSTACLE_H = 0.08, MAX_OBSTACLE_Y = 1.8;
const DEG = 180 / Math.PI, DOWN = new Set(["sit", "kneel", "lie"]);
const r2 = v => Math.round(v * 100) / 100;

/** Local coordinates of world point `w` in prop `p`'s frame (turn in degrees). */
const toLocal = (p, w) => {
	const a = (p.turn ?? 0) / DEG, cs = Math.cos(a), sn = Math.sin(a);
	const dx = w[0] - p.at[0], dy = w[1] - p.at[1], dz = w[2] - p.at[2];
	return [dx * cs - dz * sn, dy, dx * sn + dz * cs];
};
const toWorld = (p, v) => {
	const a = (p.turn ?? 0) / DEG, cs = Math.cos(a), sn = Math.sin(a);
	return [p.at[0] + v[0] * cs + v[2] * sn, p.at[1] + v[1], p.at[2] - v[0] * sn + v[2] * cs];
};
const halfOf = p => (p.shape === "sphere" ? [p.size[0], p.size[0], p.size[0]] : p.size).map(v => v / 2);

/** Nearest point on prop `p`'s box to world point `w`. */
function nearestOnProp(p, w) {
	const l = toLocal(p, w), h = halfOf(p);
	return toWorld(p, l.map((v, k) => Math.max(-h[k], Math.min(h[k], v))));
}

/** Floor-plane distance from `[x, z]` to prop `p`'s footprint (0 inside). */
function offFootprint(p, x, z) {
	const l = toLocal(p, [x, p.at[1], z]), h = halfOf(p);
	return Math.hypot(Math.max(0, Math.abs(l[0]) - h[0]), Math.max(0, Math.abs(l[2]) - h[2]));
}

/** Solid props that obstruct walking on the floor (excludes hollow props and low rugs/mats < 8 cm). */
const obstaclesOf = (props, s) => props.filter(p => Array.isArray(p.size) && Array.isArray(p.at) && !p.hollow && !p.line
	&& p.at[1] + halfOf(p)[1] >= MIN_OBSTACLE_H && p.at[1] - halfOf(p)[1] <= MAX_OBSTACLE_Y * s);

/** Floor obstacle discs `{ at: [x, z], r }` representing all other characters over `[fromFrame, toFrame]`. */
function characterObstacles(def, specNow, selfId, fromFrame, toFrame, totalFrames) {
	const discs = [];
	const a0 = Math.max(0, fromFrame), a1 = Math.max(a0, toFrame);
	for (const other of def.characters ?? []) {
		if (!other || other.id === selfId || !Array.isArray(other.at)) continue;
		const os = other.scale ?? 1;
		const acts = (Array.isArray(specNow?.[other.id]) ? specNow[other.id] : [])
			.filter(a => Array.isArray(a) && BODY.has(a[1]))
			.slice().sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0));
		const segs = [];
		let cur = other.at.slice();
		for (let i = 0; i < acts.length; i++) {
			const [af, verb, o = {}] = acts[i];
			const nextF = i + 1 < acts.length ? acts[i + 1][0] : Math.max(totalFrames, a1 + 1);
			const endPos = Array.isArray(o.to) ? o.to.slice() : cur.slice();
			if (i === 0 && af > 0) segs.push({ t0: 0, t1: af, p0: cur.slice(), p1: cur.slice(), r: PERSON_RADIUS * os });
			const r = (verb === "sit" || verb === "kneel" || verb === "lie" ? 0.34 : PERSON_RADIUS) * os;
			segs.push({ t0: af, t1: Math.max(af + 1, nextF), p0: cur.slice(), p1: endPos, r });
			cur = endPos;
		}
		if (!segs.length) segs.push({ t0: 0, t1: Math.max(totalFrames, a1 + 1), p0: cur.slice(), p1: cur.slice(), r: PERSON_RADIUS * os });
		const atFrame = f => {
			for (const g of segs) if (f >= g.t0 && f <= g.t1) {
				const u = Math.max(0, Math.min(1, (f - g.t0) / Math.max(1, g.t1 - g.t0)));
				return { at: [g.p0[0] + (g.p1[0] - g.p0[0]) * u, g.p0[1] + (g.p1[1] - g.p0[1]) * u], r: g.r };
			}
			const last = segs[segs.length - 1];
			return { at: last.p1.slice(), r: last.r };
		};
		const samples = Math.max(2, Math.ceil((a1 - a0) / 4));
		for (let k = 0; k <= samples; k++) discs.push(atFrame(a0 + ((a1 - a0) * k) / samples));
		// Also guard other's resting destination right after arrival so we don't park in their way.
		discs.push(atFrame(Math.min(Math.max(totalFrames - 1, a1), a1 + 12)));
	}
	return discs;
}

/** True when `[x, z]` clears all static props and other-character discs. */
function pointClear(x, z, obs, margin, people, s) {
	for (const p of obs) if (offFootprint(p, x, z) < margin) return false;
	for (const o of people) if (Math.hypot(x - o.at[0], z - o.at[1]) < PERSON_RADIUS * s + o.r) return false;
	return true;
}

/** True when the straight floor path from `from` to `to` clears every prop and other-character obstacle. */
export function pathClear(from, to, props, s = 1, people = []) {
	const obs = obstaclesOf(props, s), margin = BODY_RADIUS * s;
	if (!pointClear(to[0], to[1], obs, margin, people, s)) return false;
	const dx = to[0] - from[0], dz = to[1] - from[1], dist = Math.hypot(dx, dz);
	const steps = Math.max(2, Math.ceil(dist / 0.05));
	for (let k = 1; k <= steps; k++) {
		const t = k / steps, x = from[0] + dx * t, z = from[1] + dz * t;
		for (const p of obs) if (offFootprint(p, x, z) < margin) return false;
		for (const o of people) {
			const lim = PERSON_RADIUS * s + o.r;
			const d = Math.hypot(x - o.at[0], z - o.at[1]);
			if (d < lim) {
				const d0 = Math.hypot(from[0] - o.at[0], from[1] - o.at[1]);
				if (d0 >= lim || d <= d0 + 1e-4) return false;
			}
		}
	}
	return true;
}

/** A clear floor point within arm's reach of world `target`, toward `fromXZ`, clear of props and other characters. */
function standPoint(target, fromXZ, props, s, people = []) {
	let dx = fromXZ[0] - target[0], dz = fromXZ[1] - target[2];
	const l = Math.hypot(dx, dz);
	if (l < 1e-6) { dx = 0; dz = -1; } else { dx /= l; dz /= l; }
	const obs = obstaclesOf(props, s), margin = BODY_RADIUS * s;
	for (const ang of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
		const cs = Math.cos(ang), sn = Math.sin(ang);
		const rx = dx * cs - dz * sn, rz = dx * sn + dz * cs;
		for (let r = STAND_DIST * s; r <= FARTHEST * s; r += 0.05) {
			const x = target[0] + rx * r, z = target[2] + rz * r;
			const at = [r2(x), r2(z)];
			if (pointClear(at[0], at[1], obs, margin, people, s) && pathClear(fromXZ, at, props, s, people)) {
				return { at, heading: Math.round(Math.atan2(target[0] - at[0], target[2] - at[1]) * DEG) };
			}
		}
	}
	return null;
}

/** Exact reach-assist trunk hinge (deg) the real solver would ask for a standing body at `at`/`headingDeg` reaching `targets`. */
function reachHingeDeg(at, headingDeg, targets, s) {
	const yaw = rad(headingDeg), st = { p: at.slice(), yaw, feet: [1, -1].map(k => ({ g: home(at, yaw, k), yaw })) };
	const B = standB(st);
	const hands = [0, 1].map(i => (targets[i] ? { from: targets[i], to: targets[i], w: 1, done: true } : { from: null, to: null, w: 1 }));
	const solved = solveSized(B, { lean: 0, twist: 0, hipTurn: 0, bow: 0, hip: [0, 0, 0], hands }, s);
	return (solved.assist?.bend ?? 0) * DEG;
}

/** True when another character (or prop keys) moves `propId` at or before `frame` so its static `p.at` is stale. */
function movedBefore(spec, def, propId, frame, selfId) {
	if (Array.isArray(spec[propId]) && spec[propId].some(a => a[0] <= frame && !STILL.has(a[1]))) return true;
	return def.characters.some(other => other.id !== selfId && Array.isArray(spec[other.id])
		&& spec[other.id].some(a => a[0] <= frame && (a[1] === "carry" || a[1] === "hold" || a[1] === "place") && a[2]?.prop === propId));
}

/** Pull a palm-surface target back toward the character's shoulder by palm length so `reachHingeDeg` sees the wrist. */
function wristFor(pt, curAt, s, isWrist) {
	if (isWrist) return pt;
	const dx = curAt[0] - pt[0], dy = 1.4 * s - pt[1], dz = curAt[1] - pt[2], l = Math.hypot(dx, dy, dz);
	if (l < 1e-6) return pt;
	const pull = Math.min(PALM_REACH * s, l * 0.5);
	return [pt[0] + (dx / l) * pull, pt[1] + (dy / l) * pull, pt[2] + (dz / l) * pull];
}

/** Resolve world targets `[L, R]` of an upper-body action when targeting an object or world point, else null. */
function actionTargets(verb, o, propMap, curAt, s, staleProp) {
	const resolve = t => {
		if (!t || typeof t !== "object" || Array.isArray(t)) return null;
		if (Array.isArray(t.world) && t.world.length === 3) return t.world.slice();
		const id = t.on ?? t.prop, p = propMap.get(id);
		if (!p || staleProp(id)) return null;
		const surface = t.on != null && Array.isArray(t.at) && t.at.length === 3 ? toWorld(p, t.at) : nearestOnProp(p, [curAt[0], 0.94 * s, curAt[1]]);
		return wristFor(surface, curAt, s, t.with === "wrist");
	};
	if (verb === "pose") {
		const L = resolve(o.L ?? o.hands), R = resolve(o.R ?? o.hands);
		return L || R ? [L, R] : null;
	}
	if (verb === "hold" || verb === "carry") {
		const p = propMap.get(o.prop);
		if (!p || staleProp(o.prop)) return null;
		const surface = Array.isArray(o.at) && o.at.length === 3 ? toWorld(p, o.at) : nearestOnProp(p, [curAt[0], 0.94 * s, curAt[1]]);
		const pt = wristFor(surface, curAt, s, o.with === "wrist");
		if (verb === "hold" && o.hand === "L") return [pt, null];
		if (verb === "hold" && o.hand === "R") return [null, pt];
		return [pt, pt];
	}
	return null;
}

/** True when any pose action at or active at `frame` asks to bow forward (`bow > 0`). */
function bowAskedAt(acts, frame) {
	let bow = 0;
	for (const a of acts) {
		if (!Array.isArray(a) || a[1] !== "pose" || a[0] > frame) continue;
		if (Number.isFinite(a[2]?.bow)) bow = a[2].bow;
	}
	return bow > 0;
}

/**
 * Returns a copy of `spec` with automatic steps inserted before out-of-reach gestures that would otherwise force
 * the reach assist past `STEP_INSTEAD_DEG` (30 deg). Leaves all unaffected specs unchanged.
 */
export function withAutoSteps(spec, def) {
	if (!spec || !def?.characters?.length || def.assist === false) return spec;
	const props = def.props ?? [];
	const propMap = new Map(props.filter(p => Array.isArray(p.size) && Array.isArray(p.at) && !p.line).map(p => [p.id, p]));
	let changed = false;
	const next = { ...spec };

	for (const c of def.characters) {
		const rawActs = spec[c.id];
		if (!Array.isArray(rawActs) || !rawActs.length) continue;
		const s = c.scale ?? 1;
		const sorted = rawActs.slice().sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
		const bodyActs = sorted.filter(a => BODY.has(a[1]));
		const added = [];
		let curAt = c.at.slice(), curHead = c.heading ?? 0, down = false; // down: sat, knelt or lying (an idle holds it)

		for (const act of sorted) {
			const [f, verb, o = {}] = act;
			if (BODY.has(verb)) {
				if (verb !== "idle") down = DOWN.has(verb);
				if (Array.isArray(o.to)) curAt = o.to.slice();
				if (Number.isFinite(o.facing)) curHead = o.facing;
				else if (Number.isFinite(o.heading)) curHead = o.heading;
				continue;
			}
			const targets = actionTargets(verb, o, propMap, curAt, s, id => movedBefore(spec, def, id, f, c.id));
			if (!targets || down || bowAskedAt(sorted, f)) continue;

			// Determine the active body action covering `f`: only step during an explicit plain standing idle span!
			const prevBody = bodyActs.findLast(b => b[0] <= f);
			const nextBody = bodyActs.find(b => b[0] > f);
			if (!prevBody || prevBody[1] !== "idle" || prevBody[2]?.feet || prevBody[2]?.on != null) continue;
			if (bodyActs.some(b => b[0] === f && b[1] !== "idle")) continue;
			const idleStart = prevBody ? prevBody[0] : 0;
			// Do not collide with any previously inserted step
			const lastAddedEnd = added.length ? added.at(-1)[0] : 0;
			const availStart = Math.max(idleStart, lastAddedEnd);
			if (f - availStart < MIN_STEP_FRAMES) continue;

			const needDeg = reachHingeDeg(curAt, curHead, targets, s);
			if (needDeg <= STEP_INSTEAD_DEG) continue;

			const midTarget = targets[0] && targets[1] ? targets[0].map((v, k) => (v + targets[1][k]) / 2) : (targets[0] ?? targets[1]);
			const people = characterObstacles(def, next, c.id, availStart, f, def.frames ?? 120);
			const stand = standPoint(midTarget, curAt, props, s, people);
			if (!stand) continue;
			const walkDist = Math.hypot(stand.at[0] - curAt[0], stand.at[1] - curAt[1]);
			if (walkDist < 0.12) continue;
			if (!pathClear(curAt, stand.at, props, s, people)) continue;

			const afterDeg = reachHingeDeg(stand.at, stand.heading, targets, s);
			if (afterDeg >= needDeg - 10) continue;

			const avail = f - availStart;
			const idealFrames = Math.max(MIN_STEP_FRAMES, Math.min(MAX_STEP_FRAMES, Math.ceil((walkDist / (0.85 * s)) * 24)));
			const stepFrames = Math.min(avail, idealFrames);
			if (stepFrames < MIN_STEP_FRAMES || walkDist / (stepFrames / 24) > 1.6 * s) continue;
			const stepStart = f - stepFrames;
			// Make sure no body action starts inside [stepStart, f]
			if (nextBody && nextBody[0] <= f) continue;

			added.push([stepStart, "walk", { to: stand.at, heading: stand.heading, facing: stand.heading }]);
			if (!bodyActs.some(b => b[0] === f)) added.push([f, "idle", {}]);
			curAt = stand.at;
			curHead = stand.heading;
		}
		if (added.length) {
			const replacedStarts = new Set(added.filter(a => a[1] === "walk").map(a => a[0]));
			const base = rawActs.filter(a => !(a[1] === "idle" && !a[2]?.feet && a[2]?.on == null && replacedStarts.has(a[0])));
			next[c.id] = [...base, ...added].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
			changed = true;
		}
	}
	return changed ? next : spec;
}
