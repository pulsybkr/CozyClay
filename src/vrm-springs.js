// A VRM figure's soft chains (VRMC_springBone 1.0): hair, a hood and its strings, a coat's flaps. readVrmSprings keeps
// what the file defines, by node name, when the mesh cache parses it (scene-mesh-cache.js), as vrm-face.js keeps the
// face; bindSprings finds those bones in a figure built from it (each character has its own clone) and makes the plain
// rig spring-step.js moves and its clock (spring-clock.js); poseSprings turns the bones at a drawn frame, once the body
// is posed and its world matrices are fresh (vroid-skin.jsx).
// A chain hanging from a bone another chain turns, or whose joints are not each other's children, is left at rest.
// A tip the artist set inside a collider (a VRoid figure's side locks sit 4.5 to 5.5 cm inside the chest's sphere) is
// not pushed out at rest: that collider reaches that tip only as far as it stands at rest, so it is pushed back only
// when it goes deeper.
// The set's breath of air (spring-clock.js) moves only what hangs loose: hair, a hood and its strings, a coat's flaps (by
// the spring's or its first bone's name); a breast, stiff and weightless, would only tremble in it.
import * as THREE from "three";
import { jointPositions, nearestOnCollider, restPose } from "./spring-step.js";
import { createSpringClock } from "./spring-clock.js";

const num = (value, fallback) => (Number.isFinite(value) ? value : fallback);
const vec = (value, fallback) => (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) ? [...value] : [...fallback]);
const unit = v => { const n = Math.hypot(...v); return n > 0 ? v.map(x => x / n) : [0, -1, 0]; };

/**
 * { springs: [{ name, joints: [{ node, stiffness, gravityPower, gravityDir, dragForce, hitRadius }], colliders:
 * [indices] }], colliders: [{ node, offset, radius, tail (a capsule's, else null) } | null] } of a glTF's JSON, or null.
 * nodeName(i): the parsed object's name of node i. The spec's defaults stand in for missing numbers.
 */
export function readVrmSprings(json, nodeName = i => json?.nodes?.[i]?.name ?? "") {
	const defined = json?.extensions?.VRMC_springBone;
	if (!Array.isArray(defined?.springs) || !defined.springs.length) return null;
	const colliders = (defined.colliders ?? []).map(c => {
		const shape = c?.shape?.sphere ?? c?.shape?.capsule;
		if (!shape || !Number.isInteger(c.node)) return null;
		return { node: nodeName(c.node), offset: vec(shape.offset, [0, 0, 0]), radius: Math.max(0, num(shape.radius, 0)), tail: c.shape.sphere ? null : vec(shape.tail, [0, 0, 0]) };
	});
	const groups = (defined.colliderGroups ?? []).map(g => (Array.isArray(g?.colliders) ? g.colliders.filter(i => colliders[i]) : []));
	const springs = defined.springs.map(s => ({
		name: String(s?.name ?? ""),
		joints: (s?.joints ?? []).filter(j => Number.isInteger(j?.node)).map(j => ({
			node: nodeName(j.node), stiffness: Math.max(0, num(j.stiffness, 1)), gravityPower: Math.max(0, num(j.gravityPower, 0)),
			gravityDir: unit(vec(j.gravityDir, [0, -1, 0])), dragForce: Math.min(1, Math.max(0, num(j.dragForce, 0.5))), hitRadius: Math.max(0, num(j.hitRadius, 0)),
		})),
		colliders: [...new Set((Array.isArray(s?.colliderGroups) ? s.colliderGroups : []).flatMap(g => groups[g] ?? []))],
	})).filter(s => s.joints.length > 1);
	return springs.length ? { springs, colliders } : null;
}

const SWAYS = /hair|hood|string|coat|skirt/i;
// A hairdo holds its styled shape: the files' gravity (VRoid's hair 0.14 to 0.18, against a stiffness of 0.6 to 0.95)
// lets a bowed head's locks sag 6 to 17 deg per bone, 10 to 19 cm at the tips, off the head and its ears (the reference
// VRM 1.0 equilibrium); a hair chain keeps this share of it (2.5 deg, 3 cm at most). Its swing in motion is its inertia's.
// The drag holds a tail back against the head's own speed as against a wind (a walk at 1.4 m/s sweeps a VRoid lock 37 deg
// back): a lunge whose head goes from rest to 3 m/s in a frame left a bowl cut standing out behind, its first bones 62 deg
// off their rest. A hair chain feels its root no faster than HAIR_SPEED (a quickly turning head's crown
// reaches 2.3 m/s) and none of its bones turns over HAIR_BEND off its rest (a head in motion swings the first bones of a
// hairdo to 32 deg, a lock's last bone or a tuft to 48 to 53: these are held at 40); a collider may still push it further.
const HAIR = /hair/i, HAIR_GRAVITY = 0.15, HAIR_SPEED = 2, HAIR_BEND = (40 * Math.PI) / 180;
const plain = o => Math.abs(o.scale.x - 1) < 1e-6 && Math.abs(o.scale.y - 1) < 1e-6 && Math.abs(o.scale.z - 1) < 1e-6;
const at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), seen = new THREE.Matrix4();

/** Each object's world transform into `out` (spring-step.js drivers), seen from `from` (a matrix) when given; null when
 * one is not a usable frame (no scale, or not finite). */
function readDrivers(objects, out, from = null) {
	for (let i = 0; i < objects.length; i++) {
		(from ? seen.multiplyMatrices(from, objects[i].matrixWorld) : objects[i].matrixWorld).decompose(at, turn, size);
		out.set([at.x, at.y, at.z, turn.x, turn.y, turn.z, turn.w, size.x], i * 8);
	}
	return out.every(Number.isFinite) && objects.every((_, i) => out[i * 8 + 7] > 0) ? out : null;
}

/** Lowers each tip's reach into a collider it already stands in at rest (`rest`: the drivers at the bind pose). */
function settleRest(rig, rest) {
	const { tails, colliders } = jointPositions(rig, rest, restPose(rig, rest).quats);
	for (const chain of rig.chains) chain.segments.forEach((seg, k) => {
		const tail = tails[chain.at + k];
		for (const hit of seg.hits) {
			const placed = colliders[hit.collider], near = nearestOnCollider(placed, tail);
			hit.reach = Math.min(hit.reach, Math.hypot(tail[0] - near[0], tail[1] - near[1], tail[2] - near[2]) / placed.scale);
		}
	});
}

/** The chains of `springs` (readVrmSprings) on `figure`, standing at its bind pose: { rig, drivers, joints, roots, at,
 * buffer }, or null when none binds. */
export function bindSprings(figure, springs) {
	if (!figure || !springs?.springs?.length) return null;
	const byName = new Map();
	figure.traverse(o => { if (o.name && !byName.has(o.name)) byName.set(o.name, o); });
	// each spring's bones up to the first missing, scaled or not the previous one's child; the last one is a tail only
	const found = springs.springs.map(spring => {
		const bones = [];
		for (const joint of spring.joints) {
			const bone = byName.get(joint.node);
			if (!bone || !plain(bone) || (bones.length ? bone.parent !== bones.at(-1) || bone.position.length() < 1e-9 : !bone.parent)) break;
			bones.push(bone);
		}
		return bones;
	});
	const turning = new Set();
	const kept = found.map(bones => {
		const own = bones.slice(0, -1);
		if (bones.length < 2 || turning.has(bones[0].parent) || own.some(b => turning.has(b))) return null;
		own.forEach(b => turning.add(b));
		return bones;
	});
	const drivers = [], driverOf = o => (drivers.includes(o) ? drivers.indexOf(o) : drivers.push(o) - 1), colliderAt = new Map();
	const rig = { chains: [], colliders: [], segments: 0 }, joints = [], roots = [];
	springs.springs.forEach((spring, s) => {
		const bones = kept[s];
		if (!bones || turning.has(bones[0].parent)) return;
		const sway = SWAYS.test(spring.name) || SWAYS.test(bones[0].name) ? 1 : 0, hair = HAIR.test(spring.name) || HAIR.test(bones[0].name);
		const segments = bones.slice(0, -1).map((bone, k) => {
			const child = bones[k + 1].position.toArray(), length = Math.hypot(...child), joint = spring.joints[k];
			const hits = spring.colliders.map(c => {
				const def = springs.colliders[c], node = def && byName.get(def.node);
				if (!node) return null;
				if (!colliderAt.has(c)) colliderAt.set(c, rig.colliders.push({ driver: driverOf(node), offset: def.offset, tail: def.tail, radius: def.radius }) - 1);
				return { collider: colliderAt.get(c), reach: def.radius + joint.hitRadius };
			}).filter(Boolean);
			joints.push(bone);
			return { pos: bone.position.toArray(), rot: bone.quaternion.toArray(), dir: child.map(v => v / length), length, ...joint, gravityPower: joint.gravityPower * (hair ? HAIR_GRAVITY : 1), hits, sway, ...(hair ? { bend: HAIR_BEND } : {}) };
		});
		rig.chains.push({ driver: driverOf(bones[0].parent), at: rig.segments, segments, ...(hair ? { speed: HAIR_SPEED } : {}) });
		rig.segments += segments.length;
		roots.push(bones[0]);
	});
	if (!rig.chains.length) return null;
	figure.updateMatrixWorld(true);
	const rest = readDrivers(drivers, new Float64Array(drivers.length * 8), figure.matrixWorld.clone().invert());
	if (rest) settleRest(rig, rest);
	return { rig, drivers, joints, roots, at: createSpringClock(rig), buffer: new Float64Array(drivers.length * 8) };
}

/** Turns the chains of `bound` (bindSprings) to `frame` of the shot starting at `start` (null: no shot); the body's
 * world matrices must be fresh. */
export function poseSprings(bound, frame, start) {
	const drivers = bound && Number.isFinite(frame) ? readDrivers(bound.drivers, bound.buffer) : null;
	if (!drivers) return;
	const quats = bound.at(Math.round(frame), start, drivers);
	bound.joints.forEach((joint, i) => joint.quaternion.fromArray(quats, i * 4));
	for (const root of bound.roots) root.updateMatrixWorld(true);
}
