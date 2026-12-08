// One step of a figure's soft chains (VRMC_springBone 1.0: hair, a hood, its strings, a coat's flaps), on plain arrays:
// vrm-springs.js reads the chains and binds them to a figure, spring-clock.js says which steps a drawn frame needs.
// Each chain hangs from a bone the body moves (its driver); each joint but the last turns to aim at its tail, the next
// joint, which is a point mass: it keeps its speed less the drag, is pulled back toward the joint's rest axis by the
// stiffness and down by the gravity, stays at the bone's length, and is pushed out of the chain's colliders (spheres and
// capsules on body bones). Everything is in world space (the files have no center node), lengths, radii and collider
// offsets at the world scale of their bone (the character's scale); the gravity is not scaled.
//
// A chain may bound what a gesture throws (vrm-springs.js sets it on hair): its root moving faster than chain.speed (m/s)
// carries its tails along by the rest, as if stiff, so they feel no faster a body; a bone turns no further than seg.bend
// (radians) off its direction in the stiff pose (the whole chain at rest under its driver: its bones' turns add up).
//
// drivers: Float64Array, 8 numbers per driver bone in world space: position x y z, rotation quaternion x y z w, scale.
// state: Float64Array, 6 per segment: the tail now (x y z), the tail a step before; then 3 per chain: its first joint a
// step before. quats: 4 per segment, each joint's local rotation. A rig ({ chains, colliders, segments }) is built by
// vrm-springs.js bindSprings.
const ZERO = [0, 0, 0];
// The breath of air (spring-clock.js) fades as a bone turns off its rest direction, to nothing at WIND_REACH (radians):
// a strong wind sways a lock without lifting it off the head; a bone the body's motion swings further feels none.
const WIND_REACH = (6 * Math.PI) / 180;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = a => Math.sqrt(dot(a, a));

/** v turned by the unit quaternion q (x, y, z, w). */
function turn(q, v) {
	const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
	return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
const unturn = (q, v) => turn([-q[0], -q[1], -q[2], q[3]], v);
const qmul = (a, b) => [
	a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
	a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
	a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
	a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

/** The shortest turn from unit vector a to unit vector b (three's Quaternion.setFromUnitVectors). */
function between(a, b) {
	const r = dot(a, b) + 1;
	const q = r < 1e-8 ? (Math.abs(a[0]) > Math.abs(a[2]) ? [-a[1], a[0], 0, 0] : [0, -a[2], a[1], 0]) : [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], r];
	const n = Math.hypot(q[0], q[1], q[2], q[3]);
	return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

/** Driver i of `drivers`: { p, q, s }. */
function driver(drivers, i) {
	const o = i * 8;
	return { p: [drivers[o], drivers[o + 1], drivers[o + 2]], q: [drivers[o + 3], drivers[o + 4], drivers[o + 5], drivers[o + 6]], s: drivers[o + 7] };
}

/** Each collider in world space: { centre, tail (a capsule's other end, else null), scale }. */
function placeColliders(rig, drivers) {
	return rig.colliders.map(c => {
		const { p, q, s } = driver(drivers, c.driver), at = v => add(p, times(turn(q, v), s));
		return { centre: at(c.offset), tail: c.tail ? at(c.tail) : null, scale: s };
	});
}

/** The point of collider `placed` nearest `point` (its centre, or the nearest on a capsule's axis). */
export function nearestOnCollider(placed, point) {
	if (!placed.tail) return placed.centre;
	const axis = sub(placed.tail, placed.centre), span = dot(axis, axis);
	const t = span > 0 ? Math.max(0, Math.min(1, dot(sub(point, placed.centre), axis) / span)) : 0;
	return add(placed.centre, times(axis, t));
}

/** `point` back at `length` from `from` along their line (`fallback`: the direction when they meet). */
function atLength(from, point, length, fallback) {
	const d = sub(point, from), n = size(d);
	return add(from, times(n > 1e-12 ? d : fallback, length / (n > 1e-12 ? n : 1)));
}

/**
 * A tail `point` (at `length` from `joint`) out of collider `placed` to `reach`: pushed out from its nearest point and
 * brought back to the bone's length (VRM's way); when that lands it inside again, set on the circle where the bone's
 * reach meets the collider's, nearest the point, but never across the collider from `from` (the tail a step before: a
 * fast tail is not let through). A capsule's nearest point moves with the tail: a few passes.
 */
function pushOut(joint, length, point, placed, reach, fallback, from) {
	for (let pass = 0; pass < 3; pass++) {
		const near = nearestOnCollider(placed, point), out = sub(point, near), gap = size(out);
		if (gap >= reach || gap < 1e-12) return point;
		point = atLength(joint, add(near, times(out, reach / gap)), length, fallback);
		if (size(sub(point, near)) >= reach) continue;
		const toNear = sub(near, joint), d = size(toNear);
		if (d < 1e-12 || d < Math.abs(length - reach) || d > length + reach) return point; // no such circle: as pushed
		const u = times(toNear, 1 / d), a = (d * d + length * length - reach * reach) / (2 * d), h = Math.sqrt(Math.max(0, length * length - a * a));
		const acrossOf = p => { const rel = sub(p, joint); return sub(rel, times(u, dot(rel, u))); };
		let across = acrossOf(point);
		const before = acrossOf(from);
		if (dot(across, before) < 0) across = before;
		const n = size(across), side = n > 1e-12 ? times(across, 1 / n) : unitAcross(u);
		point = add(joint, add(times(u, a), times(side, h)));
	}
	return point;
}

/** A unit vector square to unit vector u. */
function unitAcross(u) {
	const v = Math.abs(u[0]) < 0.9 ? [0, -u[2], u[1]] : [-u[1], u[0], 0];
	return times(v, 1 / size(v));
}

/** `point` (at `length` from `joint`) turned back toward unit `axis` to `most` radians off it, when it is further. */
function within(joint, point, axis, length, most) {
	const dir = times(sub(point, joint), 1 / length), c = dot(dir, axis);
	if (c >= Math.cos(most)) return point;
	const off = sub(dir, times(axis, c)), n = size(off), side = n > 1e-12 ? times(off, 1 / n) : unitAcross(axis);
	return add(joint, times(add(times(axis, Math.cos(most)), times(side, Math.sin(most))), length));
}

/** The world position of `chain`'s first joint under `drivers`. */
function rootOf(chain, drivers) {
	const { p, q, s } = driver(drivers, chain.driver);
	return add(p, times(turn(q, chain.segments[0].pos), s));
}

/**
 * Each chain's first joint into `state` (after its tails); a chain with a speed (m/s) whose first joint moved faster since
 * the step before (`dt` seconds) has its tails, now and a step before, carried along by the rest: they feel it no faster.
 */
function carryFast(rig, drivers, state, dt) {
	rig.chains.forEach((chain, c) => {
		const o = rig.segments * 6 + c * 3, root = rootOf(chain, drivers), move = sub(root, [state[o], state[o + 1], state[o + 2]]), n = size(move);
		const most = (chain.speed ?? Infinity) * dt;
		state.set(root, o);
		if (!(n > most)) return;
		const carry = times(move, 1 - most / n);
		for (let i = chain.at * 6; i < (chain.at + chain.segments.length) * 6; i++) state[i] += carry[i % 3];
	});
}

/**
 * Walks every chain from its driver to its tip: `visit(segment, i, { joint, restRot, axis, held, length })` for each
 * segment i (joint: the joint's world position; restRot: its world rotation were it at rest under its parent as it stands
 * now; axis: the unit direction to its tail at rest from there; held: that direction were the whole chain at rest under
 * its driver; length: the bone's world length) answers the joint's local rotation, which places the next joint.
 */
function walk(rig, drivers, visit) {
	for (const chain of rig.chains) {
		let { p, q, s } = driver(drivers, chain.driver), stiff = q;
		chain.segments.forEach((seg, k) => {
			const i = chain.at + k, joint = add(p, times(turn(q, seg.pos), s)), restRot = qmul(q, seg.rot);
			stiff = qmul(stiff, seg.rot);
			const local = visit(seg, i, { joint, restRot, axis: turn(restRot, seg.dir), held: turn(stiff, seg.dir), length: s * seg.length });
			p = joint;
			q = qmul(q, local);
		});
	}
}

/** Every chain at rest under `drivers`: { state (tails at rest, still), quats (rest rotations) }. */
export function restPose(rig, drivers) {
	const state = new Float64Array(rig.segments * 6 + rig.chains.length * 3), quats = new Float64Array(rig.segments * 4);
	rig.chains.forEach((chain, c) => state.set(rootOf(chain, drivers), rig.segments * 6 + c * 3));
	walk(rig, drivers, (seg, i, { joint, axis, length }) => {
		const tail = add(joint, times(axis, length));
		state.set(tail, i * 6);
		state.set(tail, i * 6 + 3);
		quats.set(seg.rot, i * 4);
		return seg.rot;
	});
	return { state, quats };
}

/**
 * One step of `dt` seconds: moves `state` and writes each joint's local rotation into `quats`. force: an outside
 * acceleration on every tail (m/s², world), none by default. wind: the breath of air (spring-clock.js), on the tails of
 * the segments that feel it (seg.sway, vrm-springs.js: hair, a hood, its strings, a coat's flaps), as much as they do.
 */
export function springStep(rig, drivers, state, quats, dt, force = ZERO, wind = null) {
	carryFast(rig, drivers, state, dt);
	const colliders = placeColliders(rig, drivers), still = rig.colliders.length ? restPose(rig, drivers).state : null;
	walk(rig, drivers, (seg, i, { joint, restRot, axis, held, length }) => {
		const o = i * 6, now = [state[o], state[o + 1], state[o + 2]], before = [state[o + 3], state[o + 4], state[o + 5]];
		let next = add(now, times(sub(now, before), 1 - seg.dragForce));
		next = add(next, add(times(axis, seg.stiffness * dt), add(times(seg.gravityDir, seg.gravityPower * dt), times(force, dt))));
		if (wind && seg.sway) {
			const off = Math.acos(Math.max(-1, Math.min(1, dot(sub(now, joint), axis) / length)));
			if (off < WIND_REACH) next = add(next, times(wind, seg.sway * (1 - off / WIND_REACH) * dt));
		}
		next = atLength(joint, next, length, axis);
		if (seg.bend !== undefined) next = within(joint, next, axis, length, seg.bend);
		if (seg.heldBend !== undefined) next = within(joint, next, held, length, seg.heldBend);
		// a collider reaches a tail no deeper than the chain at rest on this body stands in it (vrm-springs.js settleRest,
		// at each step): a body bowed or turned so that a chest's sphere takes in the hair's own place does not shove the
		// hair off the head; it still keeps a lock from sinking further
		const rest = seg.hits.length ? [still[o], still[o + 1], still[o + 2]] : null;
		for (const hit of seg.hits) {
			const placed = colliders[hit.collider], reach = Math.min(hit.reach * placed.scale, size(sub(rest, nearestOnCollider(placed, rest))));
			next = pushOut(joint, length, next, placed, reach, axis, now);
		}
		state.set(now, o + 3);
		state.set(next, o);
		const local = qmul(seg.rot, between(seg.dir, unturn(restRot, times(sub(next, joint), 1 / length))));
		quats.set(local, i * 4);
		return local;
	});
}

/** Each joint's world position after a pose `quats` under `drivers`, and each tail's: [[x, y, z] per segment] twice. */
export function jointPositions(rig, drivers, quats) {
	const joints = [], tails = [];
	walk(rig, drivers, (seg, i, { joint, restRot, length }) => {
		const local = [quats[i * 4], quats[i * 4 + 1], quats[i * 4 + 2], quats[i * 4 + 3]];
		joints.push(joint);
		tails.push(add(joint, times(turn(qmul(restRot, qmul([-seg.rot[0], -seg.rot[1], -seg.rot[2], seg.rot[3]], local)), seg.dir), length)));
		return local;
	});
	return { joints, tails, colliders: placeColliders(rig, drivers) };
}
