#!/usr/bin/env node
// The figures' soft chains (hair, hoods, coat flaps: VRMC_springBone 1.0), without a browser:
//   (a) vrm-springs.js readVrmSprings / bindSprings: a real cast figure's chains, joints and colliders (the JSON of a .vrm
//       of episodes/vroid-e2e when it is here, else a figure built below), bound by name on a figure of its nodes.
//   (b) spring-step.js: each bone keeps its length; a push dies away back to rest; gravity makes a chain hang; a tail
//       stays out of a sphere and a capsule by their radius and its hit radius; the world scale scales lengths and radii.
//   (c) spring-clock.js: the same frames in order, or between the playhead's (N, P, N+1, P…), give the same chains to
//       the bit; a frame asked twice never steps twice; a shot's first frame is the same whether the frame before was
//       seen; a jump starts afresh without blowing up; a replay from the shot's start when any frame can be posed;
//       poseSprings turns a figure's bones, and a figure built again starts without error.
//   (d) a tip the artist set inside a collider stays where it is at rest and is pushed back only if it goes deeper.
//   (e) render-clips.mjs: the clip's hash follows the render version.
//   (f) the set's breath of air (spring-clock.js wind): the same to the bit run after run and in any order of frames,
//       none at 0, alive and bounded on a still body (20 s), a figure's own seed, a shot opening already in the air,
//       only on hair and loose clothes (not a breast); stage.lighting.wind from the set tool to the clock and the hash.
//   (g) a still figure's hairdo holds its shape whatever the head's bow (pitched either way, rolled, 0 to 90 deg): each bone
//       within 6 deg of its rest, each tip within 3.5 cm of the stiff pose, a collider the bow brings over the hair's
//       own place included (the figure built here, and a real .vrm when it is here); the breath sways it within bounds;
//       a body in motion still swings it.
//   (h) a brusque gesture does not throw a hairdo up: a lunge keeps each hair bone within 40 deg of its rest (the files'
//       springs alone throw it over 50); a root faster than 2 m/s is felt at 2 m/s; a walk with a nodding, turning head
//       in a strong breath is the same to the bit with or without these bounds; the lunge is the same in any order.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as THREE from "three";
import { bindSprings, poseSprings, readVrmSprings } from "../src/vrm-springs.js";
import { jointPositions, restPose, springStep } from "../src/spring-step.js";
import { createSpringClock } from "../src/spring-clock.js";
import { CLIP_RENDER_VERSION, clipHash } from "../bin/video-studio/render-clips.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { createSceneDocument, createSceneStage } from "../src/scenes.js";

let failures = 0;
const expect = (name, condition, detail = "") => { console.log(`${condition ? "PASS" : "FAIL"} ${name}${condition ? "" : ` — ${detail}`}`); if (!condition) failures += 1; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const DT = 1 / 72;

/** A figure of a glTF's nodes (names, translations, rotations, scales), as the mesh cache's clone holds them. */
function figureOf(json) {
	const objects = json.nodes.map(n => {
		const o = new THREE.Object3D();
		o.name = n.name ?? "";
		if (n.translation) o.position.fromArray(n.translation);
		if (n.rotation) o.quaternion.fromArray(n.rotation);
		if (n.scale) o.scale.fromArray(n.scale);
		return o;
	});
	const tops = objects.map((_, i) => i).filter(i => !json.nodes.some(n => (n.children ?? []).includes(i)));
	json.nodes.forEach((n, i) => (n.children ?? []).forEach(c => objects[i].add(objects[c])));
	const root = new THREE.Group();
	for (const i of tops) root.add(objects[i]);
	root.updateMatrixWorld(true);
	return root;
}

/** A glTF JSON: nodes [[name, translation, children]], springs, colliders, groups. */
function gltf(nodes, springs, colliders = [], groups = []) {
	return {
		nodes: nodes.map(([name, translation, children]) => ({ name, translation, ...(children ? { children } : {}) })),
		extensions: { VRMC_vrm: {}, VRMC_springBone: { specVersion: "1.0", colliders, colliderGroups: groups, springs } },
	};
}

/** The drivers (spring-step.js) of `bound` as its figure stands. */
function driversOf(bound) {
	const out = new Float64Array(bound.drivers.length * 8), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
	bound.drivers.forEach((o, i) => { o.matrixWorld.decompose(p, q, s); out.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x], i * 8); });
	return out;
}

// --- (a) reading and binding -------------------------------------------------------------------------------------------
const glbJson = path => { const b = readFileSync(path); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")); };
// a VRoid-like figure: two hair locks from the head, a coat flap from the hips, a head sphere and a leg capsule in two groups
const builtFigure = () => gltf([
	["Root", [0, 0, 0], [1]], ["Hips", [0, 0.9, 0], [2, 9, 11]], ["Head", [0, 0.6, 0], [3, 6]],
	["Hair_L1", [0.05, 0.05, -0.05], [4]], ["Hair_L2", [0, -0.08, 0], [5]], ["Hair_L2_end", [0, -0.08, 0]],
	["Hair_R1", [-0.05, 0.05, -0.05], [7]], ["Hair_R1_end", [0, -0.1, 0]], ["unused", [0, 0, 0]],
	["Flap", [0.1, 0, 0.1], [10]], ["Flap_end", [0, -0.15, 0]], ["Leg", [0.1, -0.05, 0]],
], [
	{ name: "Hair", joints: [{ node: 3, stiffness: 0.8, gravityPower: 0.2 }, { node: 4, stiffness: 0.7 }, { node: 5 }], colliderGroups: [0, 1] },
	{ name: "Hair", joints: [{ node: 6 }, { node: 7 }], colliderGroups: [0] },
	{ name: "Coat", joints: [{ node: 9, dragForce: 0.4 }, { node: 10 }], colliderGroups: [1] },
], [
	{ node: 2, shape: { sphere: { offset: [0, 0.075, -0.01], radius: 0.068 } } },
	{ node: 11, shape: { capsule: { offset: [0, -0.06, 0], tail: [0, -0.32, 0], radius: 0.058 } } },
], [{ colliders: [0] }, { colliders: [1] }]);
const realVrm = ["claire", "noe"].map(name => `episodes/vroid-e2e/cast/${name}.vrm`).filter(existsSync);
const cases = realVrm.length
	? realVrm.map(path => ({ label: path, json: glbJson(path), want: path.includes("claire") ? { springs: 14, joints: 38, colliders: 10, segments: 24 } : { springs: 9, joints: 26, colliders: 10, segments: 17 } }))
	: [{ label: "built figure", json: builtFigure(), want: { springs: 3, joints: 7, colliders: 2, segments: 4 } }];
for (const { label, json, want } of cases) {
	const read = readVrmSprings(json), bound = bindSprings(figureOf(json), read);
	const got = { springs: read?.springs.length, joints: read?.springs.reduce((n, s) => n + s.joints.length, 0), colliders: read?.colliders.filter(Boolean).length, segments: bound?.rig.segments };
	expect(`read ${label}: springs, joints, colliders; bound: a turning bone per joint but each chain's last`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
	const shapes = read.colliders.filter(Boolean).map(c => (c.tail ? "capsule" : "sphere"));
	expect(`read ${label}: spheres and capsules, the spec's defaults`, shapes.includes("sphere") && shapes.includes("capsule") && read.springs.every(s => s.joints.every(j => j.gravityDir.length === 3 && j.dragForce >= 0 && j.dragForce <= 1)));
	if (label.endsWith(".vrm")) {
		// the side locks' tips stand 4.5 to 5.5 cm inside the chest's sphere at rest: its reach there is their rest depth
		const depths = bound.rig.chains.filter(c => /Hair_Side/.test(bound.roots[bound.rig.chains.indexOf(c)].name)).map(c => {
			const seg = c.segments.at(-1), hit = seg.hits.find(h => bound.drivers[bound.rig.colliders[h.collider].driver].name === "J_Bip_C_UpperChest");
			return bound.rig.colliders[hit.collider].radius + seg.hitRadius - hit.reach;
		});
		expect(`${label}: the side locks' reach into the chest is lowered to where they stand (4.5 to 5.5 cm in)`, depths.length === 2 && depths.every(d => d > 0.04 && d < 0.06), JSON.stringify(depths));
	}
	const drivers = driversOf(bound), made = restPose(bound.rig, drivers);
	for (let n = 0; n < 72; n++) springStep(bound.rig, drivers, made.state, made.quats, DT);
	expect(`${label}: a second of steps at rest stays finite`, made.state.every(Number.isFinite) && made.quats.every(Number.isFinite));
}
expect("no VRMC_springBone, or no chain of two joints: nothing to read", readVrmSprings({ nodes: [] }) === null && readVrmSprings(gltf([["A", [0, 0, 0]]], [{ joints: [{ node: 0 }] }])) === null);
{
	const json = builtFigure();
	const figure = figureOf(json);
	figure.getObjectByName("Hair_L2_end").name = "elsewhere"; // the first lock's tip is missing: it keeps its first bone
	const bound = bindSprings(figure, readVrmSprings(json));
	expect("a chain whose bone is missing is cut there (the first lock keeps one segment)", bound.rig.chains[0].segments.length === 1 && bound.rig.segments === 3, bound.rig.segments);
}

// --- (b) one step --------------------------------------------------------------------------------------------------------
// a chain of two bones held out level from a body, a ball beside it on the body
const levelChain = ({ stiffness = 0.2, gravityPower = 1, dragForce = 0.4, hitRadius = 0.01, collider = null } = {}) => {
	const json = gltf([["Root", [0, 0, 0], [1]], ["Body", [0, 1, 0], [2, 5]], ["J0", [0.1, 0, 0], [3]], ["J1", [0.1, 0, 0], [4]], ["J1_end", [0.1, 0, 0]], ["Ball", [0.22, -0.12, 0]]],
		[{ joints: [0, 1, 2].map(k => ({ node: 2 + k, stiffness, gravityPower, dragForce, hitRadius })), colliderGroups: collider ? [0] : [] }],
		collider ? [{ node: 5, shape: collider }] : [], collider ? [{ colliders: [0] }] : []);
	const figure = figureOf(json), bound = bindSprings(figure, readVrmSprings(json));
	return { figure, bound, json };
};
const run = (bound, drivers, steps, each = () => {}, made = restPose(bound.rig, drivers)) => {
	for (let n = 0; n < steps; n++) { springStep(bound.rig, drivers, made.state, made.quats, DT); each(made, n); }
	return made;
};
{
	const { figure, bound } = levelChain();
	const body = figure.getObjectByName("Body");
	let worst = 0, made = null;
	const lengths = [0.1, 0.1];
	for (let f = 0; f < 240; f++) {
		body.position.set(0.3 * Math.sin(f / 7), 1, 0);
		body.rotation.set(0, 0.5 * Math.sin(f / 9), 0.4 * Math.sin(f / 5));
		figure.updateMatrixWorld(true);
		const drivers = driversOf(bound);
		made ??= restPose(bound.rig, drivers);
		springStep(bound.rig, drivers, made.state, made.quats, DT);
		const { joints, tails } = jointPositions(bound.rig, drivers, made.quats);
		tails.forEach((tail, i) => { worst = Math.max(worst, Math.abs(dist(tail, joints[i]) - lengths[i]), i ? dist(joints[i], tails[i - 1]) : 0, dist(tail, made.state.slice(i * 6, i * 6 + 3))); });
	}
	expect("each bone keeps its length through a shaken body (1e-6), each joint at its parent's tail", worst < 1e-6, worst);
}
{
	const { bound } = levelChain({ gravityPower: 0, stiffness: 1, dragForce: 0.3 });
	const drivers = driversOf(bound), rest = restPose(bound.rig, drivers), tip = made => made.state.slice(6, 9);
	const made = restPose(bound.rig, drivers);
	made.state[4] += 0.02; // the tip's step before was 2 cm lower: it moves up at 2 cm per step
	const dev = [];
	run(bound, drivers, 480, m => dev.push(dist(tip(m), tip(rest))), made);
	const early = Math.max(...dev.slice(0, 24)), late = Math.max(...dev.slice(-24));
	expect("a push dies away back to rest", early > 0.01 && late < 0.02 * early && late < 1e-3, `${early} -> ${late}`);
	// the drag sets how soon: the same push under a light and a heavy drag
	const after = dragForce => {
		const chain = levelChain({ gravityPower: 0, stiffness: 1, dragForce }).bound, d = driversOf(chain), m = restPose(chain.rig, d), r = restPose(chain.rig, d);
		m.state[4] += 0.02;
		let most = 0;
		run(chain, d, 48, (x, n) => { if (n >= 24) most = Math.max(most, dist(tip(x), tip(r))); }, m);
		return most;
	};
	const light = after(0.05), heavy = after(0.6);
	expect("a heavier drag stills a push sooner", heavy < 0.5 * light, `${light} ${heavy}`);
}
{
	const { bound } = levelChain({ gravityPower: 1, stiffness: 0.2 });
	const drivers = driversOf(bound), made = run(bound, drivers, 300), rest = restPose(bound.rig, drivers);
	const drop = rest.state[7] - made.state[7];
	expect("gravity makes a level chain hang", drop > 0.05, drop);
}
const keepsOut = (collider, reach, scale) => {
	const { figure, bound } = levelChain({ gravityPower: 2, stiffness: 0.1, collider });
	figure.scale.setScalar(scale);
	figure.updateMatrixWorld(true);
	const drivers = driversOf(bound), ball = figure.getObjectByName("Ball");
	const centre = new THREE.Vector3().fromArray(collider.sphere?.offset ?? [0, 0, 0]).applyMatrix4(ball.matrixWorld).toArray();
	const axis = collider.capsule && [centre, new THREE.Vector3().fromArray(collider.capsule.tail).applyMatrix4(ball.matrixWorld).toArray()];
	const gapOf = p => {
		if (!axis) return dist(p, centre);
		const [a, b] = axis, ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
		return dist(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]);
	};
	let least = Infinity, lengthErr = 0;
	run(bound, drivers, 300, made => {
		const { joints, tails } = jointPositions(bound.rig, drivers, made.quats);
		tails.forEach((tail, i) => { least = Math.min(least, gapOf(tail)); lengthErr = Math.max(lengthErr, Math.abs(dist(tail, joints[i]) - 0.1 * scale)); });
	});
	// the same fall without the collider goes through it
	const free = levelChain({ gravityPower: 2, stiffness: 0.1 });
	free.figure.scale.setScalar(scale);
	free.figure.updateMatrixWorld(true);
	const freeDrivers = driversOf(free.bound);
	let freeLeast = Infinity;
	run(free.bound, freeDrivers, 300, made => { for (const tail of jointPositions(free.bound.rig, freeDrivers, made.quats).tails) freeLeast = Math.min(freeLeast, gapOf(tail)); });
	return { least, lengthErr, freeLeast, reach: reach * scale };
};
for (const [label, collider, reach] of [["sphere", { sphere: { offset: [0, 0, 0], radius: 0.04 } }, 0.05], ["capsule", { capsule: { offset: [0, 0, -0.1], tail: [0, 0, 0.1], radius: 0.03 } }, 0.04]]) {
	for (const scale of [1, 1.07]) {
		const r = keepsOut(collider, reach, scale);
		expect(`a falling chain stays out of a ${label} by radius + hit radius at scale ${scale} (it would go through)`, r.freeLeast < r.reach - 0.005 && r.least >= r.reach - 1e-9 && r.lengthErr < 1e-6, JSON.stringify(r));
	}
}
{
	const { figure, bound } = levelChain({ gravityPower: 0 });
	figure.scale.setScalar(2);
	figure.updateMatrixWorld(true);
	const drivers = driversOf(bound), { joints, tails } = jointPositions(bound.rig, drivers, restPose(bound.rig, drivers).quats);
	expect("the world scale scales the bones' lengths", Math.abs(dist(tails[0], joints[0]) - 0.2) < 1e-9 && Math.abs(dist(tails[1], joints[1]) - 0.2) < 1e-9);
}

// --- (c) the clock -----------------------------------------------------------------------------------------------------
const shots = [{ startFrame: 0, endFrame: 29 }, { startFrame: 30, endFrame: 59 }];
const startOf = f => shots.find(s => f >= s.startFrame && f <= s.endFrame)?.startFrame ?? null;
const swinging = (jumpAt = Infinity) => {
	const { figure, bound } = levelChain({ gravityPower: 0.5, stiffness: 0.5, collider: { sphere: { offset: [0, 0, 0], radius: 0.04 } } });
	const body = figure.getObjectByName("Body");
	const at = f => {
		body.position.set(0.3 * Math.sin(f / 7) + (f >= jumpAt ? 2 : 0), 1, 0);
		body.rotation.set(0, 0, 0.4 * Math.sin(f / 5));
		figure.updateMatrixWorld(true);
		return driversOf(bound);
	};
	return { bound, figure, at };
};
const { bound: clockBound, at: poseAt } = swinging();
const frames = Array.from({ length: 60 }, (_, f) => poseAt(f));
const inOrder = (clock = createSpringClock(clockBound.rig)) => frames.map((d, f) => clock(f, startOf(f), d).slice());
const ascending = inOrder();
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
{
	const clock = createSpringClock(clockBound.rig), P = 45, got = [];
	frames.forEach((d, f) => { got.push(clock(f, startOf(f), d).slice()); clock(P, startOf(P), frames[P]); });
	expect("the frames between the playhead's (N, P, N+1, P…) are the frames in order, to the bit", got.every((q, f) => same(q, ascending[f])));
	expect("the chains swing (not the rest pose throughout)", ascending.some(q => !same(q, ascending[0])));
}
{
	// a frame is three steps of 1/72 s, the body a third and two thirds of the way from the frame before at the first two
	const d0 = poseAt(0), d1 = poseAt(1).map((v, i) => (i % 8 === 0 ? v + 0.3 : v)), made = restPose(clockBound.rig, d0);
	for (let n = 0; n < 72; n++) springStep(clockBound.rig, d0, made.state, made.quats, DT);
	const between = t => d0.map((v, i) => {
		const o = i - (i % 8), k = i % 8;
		if (k < 3 || k === 7) return v + (d1[i] - v) * t;
		const q = new THREE.Quaternion(...d0.slice(o + 3, o + 7)).slerp(new THREE.Quaternion(...d1.slice(o + 3, o + 7)), t);
		return [q.x, q.y, q.z, q.w][k - 3];
	});
	for (const t of [1 / 3, 2 / 3, 1]) springStep(clockBound.rig, between(t), made.state, made.quats, DT);
	const clock = createSpringClock(clockBound.rig);
	clock(0, 0, d0);
	const got = clock(1, 0, d1), gap = Math.max(...got.map((v, i) => Math.abs(v - made.quats[i])));
	expect("a frame's three steps see the body on its way from the frame before", gap < 1e-9, gap);
}
{
	const clock = createSpringClock(clockBound.rig);
	for (let f = 0; f <= 10; f++) clock(f, 0, frames[f]);
	const again = clock(10, 0, frames[10]).slice(), next = clock(11, 0, frames[11]).slice();
	expect("a frame asked twice does not step: the same, and the next frame as in order", same(again, ascending[10]) && same(next, ascending[11]));
}
{
	const cold = createSpringClock(clockBound.rig)(30, 30, frames[30]);
	expect("a shot's first frame is the same whether the frame before was seen or not", same(cold, ascending[30]));
	const late = createSpringClock(clockBound.rig), first = late(40, 30, frames[40]).slice();
	for (let f = 0; f < 40; f++) late(f, startOf(f), frames[f]);
	expect("a cold frame mid-shot starts afresh at its pose, and is made again once the frame before comes in order", !same(first, ascending[40]) && same(late(40, 30, frames[40]), ascending[40]));
	const replayed = createSpringClock(clockBound.rig, { driversAt: f => frames[f] })(40, 30, frames[40]);
	expect("with every frame's pose at hand, a cold frame is replayed from its shot's start exactly", same(replayed, ascending[40]));
}
{
	const { bound, at } = swinging(15), clock = createSpringClock(bound.rig);
	const quats = Array.from({ length: 30 }, (_, f) => clock(f, 0, at(f)).slice());
	const fresh = createSpringClock(bound.rig)(15, 15, at(15));
	const tails = quats.map((q, f) => jointPositions(bound.rig, at(f), q).tails.at(-1)), bodyAt = f => at(f).slice(0, 3);
	const reach = Math.max(...tails.map((t, f) => dist(t, bodyAt(f))));
	expect("a jump of the body inside a shot starts the chains afresh at the new pose", same(quats[15], fresh));
	expect("no blow-up on the jump: finite, the tips within the chain's reach of the body", quats.every(q => q.every(Number.isFinite)) && reach < 0.31, reach);
}
{
	const twice = [inOrder(), inOrder()];
	expect("two runs are identical to the bit", twice[0].every((q, f) => same(q, twice[1][f]) && same(q, ascending[f])));
}
{
	const { figure, bound, at } = swinging(), json = levelChain({ collider: { sphere: { offset: [0, 0, 0], radius: 0.04 } } }).json;
	const joints = [...bound.joints];
	for (let f = 0; f <= 3; f++) { at(f); poseSprings(bound, f, 0); }
	const want = jointPositions(bound.rig, at(3), ascending[3]).tails;
	const drawn = joints.map(j => j.children[0].getWorldPosition(new THREE.Vector3()).toArray());
	expect("poseSprings turns the figure's bones as the clock says", drawn.every((p, i) => dist(p, want[i]) < 1e-9), JSON.stringify(drawn));
	expect("poseSprings leaves the body's bones alone", figure.getObjectByName("Body").quaternion.equals(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.4 * Math.sin(3 / 5)))));
	const again = bindSprings(figureOf(json), readVrmSprings(json));
	let thrown = null;
	try { poseSprings(again, 20, 0); poseSprings(again, 21, 0); poseSprings(null, 5, 0); } catch (error) { thrown = error; }
	expect("a figure built again starts mid-shot without error", thrown === null && again !== null, thrown?.message);
}

// --- (d) a tip set inside a collider -----------------------------------------------------------------------------------
{
	// a lock from the head whose tip stands 7 cm from the chest's centre, its reach 11 cm (radius 10, hit radius 1)
	const json = gltf([["Root", [0, 0, 0], [1, 4]], ["Head", [0, 0.25, 0], [2]], ["Lock", [0.05, 0, 0], [3]], ["Lock_end", [0, -0.2, 0]], ["Chest", [0, 0, 0]]],
		[{ joints: [{ node: 2, stiffness: 1, gravityPower: 0, hitRadius: 0.01 }, { node: 3 }], colliderGroups: [0] }],
		[{ node: 4, shape: { sphere: { offset: [0, 0, 0], radius: 0.1 } } }], [{ colliders: [0] }]);
	const bound = bindSprings(figureOf(json), readVrmSprings(json)), drivers = driversOf(bound);
	const tip = createSpringClock(bound.rig), restTip = [0.05, 0.05, 0];
	const settled = jointPositions(bound.rig, drivers, tip(0, 0, drivers)).tails[0];
	expect("a tip set inside a collider stays where the artist put it at rest", dist(settled, restTip) < 1e-9, JSON.stringify(settled));
	const made = restPose(bound.rig, drivers);
	for (let n = 0; n < 200; n++) springStep(bound.rig, drivers, made.state, made.quats, DT, [-4, -4, 0]);
	const pushed = jointPositions(bound.rig, drivers, made.quats).tails[0], restGap = dist(restTip, [0, 0, 0]);
	const free = { ...bound.rig, chains: bound.rig.chains.map(c => ({ ...c, segments: c.segments.map(s => ({ ...s, hits: [] })) })) }, loose = restPose(free, drivers);
	let sunk = Infinity;
	for (let n = 0; n < 200; n++) { springStep(free, drivers, loose.state, loose.quats, DT, [-4, -4, 0]); sunk = Math.min(sunk, dist(jointPositions(free, drivers, loose.quats).tails[0], [0, 0, 0])); }
	expect("pulled deeper, it is held at its rest depth (it would sink further)", sunk < restGap - 0.01 && Math.abs(dist(pushed, [0, 0, 0]) - restGap) < 1e-9, `${sunk} ${dist(pushed, [0, 0, 0])} ${restGap}`);
}

// --- (e) the clip cache --------------------------------------------------------------------------------------------------
{
	const scene = { objects: [], stage: {} }, row = { startFrame: 0, endFrame: 23, cameraKeys: [] }, output = { width: 270, height: 480 };
	const now = clipHash(scene, row, output, 24, false);
	expect("a clip's hash follows the render version", now === clipHash(scene, row, output, 24, false, CLIP_RENDER_VERSION) && now !== clipHash(scene, row, output, 24, false, CLIP_RENDER_VERSION - 1));
}

// --- (f) the breath of air ------------------------------------------------------------------------------------------------
{
	// a still body: a hair lock hanging from the head (VRoid's hair numbers) and a breast (stiff, weightless, light drag)
	const json = gltf([["Root", [0, 0, 0], [1]], ["Head", [0, 1.5, 0], [2, 5]], ["Hair_Back1", [0, -0.05, -0.08], [3]], ["Hair_Back2", [0, -0.12, 0], [4]], ["Hair_Back2_end", [0, -0.12, 0]],
		["J_Sec_L_Bust1", [0.05, -0.3, 0.08], [6]], ["J_Sec_L_Bust1_end", [0, 0, 0.06]]],
	[{ name: "HairBack", joints: [{ node: 2, stiffness: 0.85, gravityPower: 0.18, dragForce: 0.5 }, { node: 3, stiffness: 0.73, gravityPower: 0.18, dragForce: 0.5 }, { node: 4 }] },
		{ name: "Bust", joints: [{ node: 5, stiffness: 0.75, gravityPower: 0, dragForce: 0.05 }, { node: 6 }] }]);
	const bound = bindSprings(figureOf(json), readVrmSprings(json)), still = driversOf(bound), rig = bound.rig;
	const run = (options, order = null, count = 480) => {
		const clock = createSpringClock(rig, options), got = [];
		for (let f = 0; f < count; f++) { got.push(clock(f, 0, still).slice()); if (order !== null) clock(order, 0, still); }
		return got;
	};
	const tipOf = (quats, chain) => jointPositions(rig, still, quats).tails[rig.chains[chain].at + rig.chains[chain].segments.length - 1];
	const windy = run({ wind: 0.1, seed: "char-a" });
	const again = run({ wind: 0.1, seed: "char-a" });
	expect("the breath is the same to the bit run after run", windy.every((q, f) => same(q, again[f])));
	const interleaved = run({ wind: 0.1, seed: "char-a" }, 45, 60);
	expect("the breath depends on the frame alone: in order, or between the playhead's, to the bit", interleaved.every((q, f) => same(q, windy[f])));
	const calm = run({}), none = run({ wind: 0, seed: "char-a" });
	expect("wind 0 is exactly no breath", none.every((q, f) => same(q, calm[f])));
	const off = windy.map((q, f) => dist(tipOf(q, 0), tipOf(calm[f], 0)));
	const half = k => Math.max(...off.slice(k * 240, k * 240 + 240));
	expect("on a still body the hair lives in the breath, and stays near (20 s: no drift, all finite)", Math.min(...off) >= 0 && half(0) > 0.005 && half(1) < 0.06 && half(1) < 1.5 * half(0) && windy.every(q => q.every(Number.isFinite)), JSON.stringify([half(0), half(1)]));
	const bust = windy.every((q, f) => dist(tipOf(q, 1), tipOf(calm[f], 1)) === 0);
	expect("a breast (not hair, a hood, a string or a flap) feels no breath", bust);
	const other = run({ wind: 0.1, seed: "char-b" }, null, 120);
	const apart = Math.max(...other.map((q, f) => dist(tipOf(q, 0), tipOf(windy[f], 0))));
	expect("two seeds sway apart", apart > 0.002, apart);
	// a shot opening at 96 has felt the breath of the frames before it: it is in the air at its first frame, already moving
	const opening = createSpringClock(rig, { wind: 0.1, seed: "char-a" }), first = opening(96, 96, still).slice(), next = opening(97, 96, still);
	const calmFirst = createSpringClock(rig)(96, 96, still);
	expect("a shot's first frame is already in the breath, and moving", dist(tipOf(first, 0), tipOf(calmFirst, 0)) > 0.002 && dist(tipOf(next, 0), tipOf(first, 0)) > 1e-5, `${dist(tipOf(first, 0), tipOf(calmFirst, 0))} ${dist(tipOf(next, 0), tipOf(first, 0))}`);
}
{
	// the set tool writes stage.lighting.wind (a recipe keeps it), the project keeps it, the Studio hands it to the clock
	const root = mkdtempSync(join(tmpdir(), "p24-wind-")), dir = join(root, "episodes", "ep");
	mkdirSync(dir, { recursive: true });
	const scenesDocument = createSceneDocument(), set = scenesDocument.scenes[0].id;
	writeFileSync(join(dir, "episode.json"), JSON.stringify({ slug: "ep", title: "Vent" }));
	writeFileSync(join(dir, "project.cclayproject"), JSON.stringify(createProjectDocument({ scenesDocument, name: "Vent", assets: [], savedAt: 0 })));
	const windOf = () => readProjectDocument(readFileSync(join(dir, "project.cclayproject"), "utf8")).project.scenesDocument.scenes[0].stage.lighting.wind;
	const before = windOf();
	await dressEpisodeSet({ slug: "ep", set, lighting: { preset: "interior", wind: 0 }, rootDir: root });
	const closed = windOf();
	await dressEpisodeSet({ slug: "ep", set, lighting: "day", rootDir: root });
	expect("a set's wind: 0.3 unless said, written by the set tool, kept by a recipe", before === 0.3 && closed === 0 && windOf() === 0 && createSceneStage({ lighting: { wind: 0.3 } }).lighting.wind === 0.3, JSON.stringify([before, closed, windOf()]));
	const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8"), skin = readFileSync(new URL("../src/vroid-skin.jsx", import.meta.url), "utf8");
	expect("the Studio hands the set's wind to each skin, and the skin to its clock", /<VroidSkin [^>]*wind=\{lighting\.wind\}/.test(app) && /createSpringClock\(bound\.rig, \{ wind, seed \}\)/.test(skin));
	const row = { startFrame: 0, endFrame: 23, cameraKeys: [] }, output = { width: 270, height: 480 }, at = wind => ({ objects: [], stage: createSceneStage({ lighting: { wind } }) });
	expect("a clip's hash follows the set's wind", clipHash(at(0.1), row, output, 24, false) !== clipHash(at(0.3), row, output, 24, false) && clipHash(at(0.1), row, output, 24, false) === clipHash(at(0.1), row, output, 24, false));
}

// --- (g) a hairdo holds its shape --------------------------------------------------------------------------------------------
{
	// a head on a neck, a back lock of three bones (VRoid's hair numbers), a ball on the upper back behind it that the
	// head's pitch +30 brings over the lock's own place (5 cm deep)
	const built = gltf([["Root", [0, 0, 0], [1]], ["Chest", [0, 1.3, 0], [2, 8]], ["J_Bip_C_Neck", [0, 0.15, 0], [3]], ["Head", [0, 0.1, 0], [4]],
		["Hair_Back1", [0, 0.1, -0.09], [5]], ["Hair_Back2", [0, -0.13, -0.02], [6]], ["Hair_Back3", [0, -0.15, 0], [7]], ["Hair_Back3_end", [0, -0.14, 0]], ["Back", [0, 0, -0.25]]],
	[{ name: "HairBack", joints: [{ node: 4, stiffness: 0.85, gravityPower: 0.18, dragForce: 0.5, hitRadius: 0.02 }, { node: 5, stiffness: 0.73, gravityPower: 0.18, dragForce: 0.5, hitRadius: 0.02 }, { node: 6, stiffness: 0.61, gravityPower: 0.18, dragForce: 0.5, hitRadius: 0.02 }, { node: 7 }], colliderGroups: [0] }],
	[{ node: 8, shape: { sphere: { offset: [0, 0, 0], radius: 0.08 } } }], [{ colliders: [0] }]);
	const bows = [["upright", [0, 0, 0]], ["pitch +30", [30, 0, 0]], ["pitch +60", [60, 0, 0]], ["pitch +90", [90, 0, 0]], ["pitch -30", [-30, 0, 0]], ["pitch -60", [-60, 0, 0]], ["pitch -90", [-90, 0, 0]], ["roll 60", [0, 0, 60]], ["roll 90", [0, 0, 90]]];
	/** Each bone's largest angle off its rest direction (deg) and each tip's distance from the stiff pose (m), over frames `from`..`to` of a still figure bowed by `euler` (deg). */
	const hold = (json, euler, { wind = 0, from = 47, to = 47, only = /Hair/ } = {}) => {
		const figure = figureOf(json), bound = bindSprings(figure, readVrmSprings(json));
		figure.getObjectByName("J_Bip_C_Neck").quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler.map(d => (d * Math.PI) / 180))));
		figure.updateMatrixWorld(true);
		const drivers = driversOf(bound), clock = createSpringClock(bound.rig, { wind, seed: "char-a" }), rigid = jointPositions(bound.rig, drivers, restPose(bound.rig, drivers).quats);
		let bone = 0, tip = 0;
		for (let f = 0; f <= to; f++) {
			const quats = clock(f, 0, drivers);
			if (f < from) continue;
			const { joints, tails } = jointPositions(bound.rig, drivers, quats);
			bound.rig.chains.forEach((chain, c) => {
				if (!only.test(bound.roots[c].name)) return;
				chain.segments.forEach((seg, k) => {
					// the bone's rest direction under its parent as it stands (the parent's swing off its own rest carried on; these
					// chains do not twist), against its direction now
					const i = chain.at + k, along = (from, to, n) => new THREE.Vector3(...to[n]).sub(new THREE.Vector3(...from[n])).normalize();
					const parentTurn = k ? new THREE.Quaternion().setFromUnitVectors(along(rigid.joints, rigid.tails, i - 1), along(joints, tails, i - 1)) : new THREE.Quaternion();
					bone = Math.max(bone, (along(rigid.joints, rigid.tails, i).applyQuaternion(parentTurn).angleTo(along(joints, tails, i)) * 180) / Math.PI);
				});
				const last = chain.at + chain.segments.length - 1;
				tip = Math.max(tip, dist(tails[last], rigid.tails[last]));
			});
		}
		return { bone, tip };
	};
	const vrm = ["noe", "claire"].map(name => `episodes/vroid-e2e/cast/${name}.vrm`).find(existsSync);
	for (const [label, json] of [["the built figure", built], ...(vrm ? [[vrm, glbJson(vrm)]] : [])]) {
		const still = bows.map(([bow, euler]) => [bow, hold(json, euler)]);
		const worst = still.reduce((w, [, r]) => ({ bone: Math.max(w.bone, r.bone), tip: Math.max(w.tip, r.tip) }), { bone: 0, tip: 0 });
		expect(`${label}, still, no breath: the hairdo holds its shape however the head bows (each bone within 6 deg, each tip within 3.5 cm)`, worst.bone <= 6 && worst.tip <= 0.035, still.map(([bow, r]) => `${bow} ${r.bone.toFixed(1)} deg ${(100 * r.tip).toFixed(1)} cm`).join(", "));
		const breezy = bows.map(([bow, euler]) => [bow, hold(json, euler, { wind: 0.3, from: 24, to: 239 })]);
		const most = breezy.reduce((w, [, r]) => ({ bone: Math.max(w.bone, r.bone), tip: Math.max(w.tip, r.tip) }), { bone: 0, tip: 0 });
		expect(`${label}, still, a strong breath (0.3, 10 s): it sways the locks without lifting them off the head (each bone within 10 deg, each tip within 8 cm)`, most.bone <= 10 && most.tip <= 0.08, breezy.map(([bow, r]) => `${bow} ${r.bone.toFixed(1)} deg ${(100 * r.tip).toFixed(1)} cm`).join(", "));
	}
	if (!vrm) console.log("SKIP the real figure's hairdo: no .vrm under episodes/vroid-e2e/cast");
	const strung = gltf([["Root", [0, 0, 0], [1, 3]], ["Hair_Lock", [0, 1, 0], [2]], ["Hair_Lock_end", [0, -0.1, 0]], ["HoodString", [0.1, 1, 0], [4]], ["HoodString_end", [0, -0.1, 0]]],
		[{ name: "HairBack", joints: [{ node: 1, gravityPower: 0.2 }, { node: 2 }] }, { name: "HoodString", joints: [{ node: 3, gravityPower: 0.2 }, { node: 4 }] }]);
	const sag = bindSprings(figureOf(strung), readVrmSprings(strung)).rig.chains.map(chain => chain.segments[0].gravityPower);
	expect("a hair chain keeps a share of the file's gravity, a hood's string all of it (it hangs)", Math.abs(sag[0] - 0.03) < 1e-12 && sag[1] === 0.2, JSON.stringify(sag));
	// in motion, the lock still swings: a head nodding and turning (2.5 deg a frame at most) throws its tip well off the stiff pose
	const figure = figureOf(built), bound = bindSprings(figure, readVrmSprings(built)), neck = figure.getObjectByName("J_Bip_C_Neck"), clock = createSpringClock(bound.rig);
	let swing = 0;
	for (let f = 0; f < 96; f++) {
		neck.rotation.set(0.5 * Math.sin(f / 6), 0.6 * Math.sin(f / 9), 0);
		figure.updateMatrixWorld(true);
		const drivers = driversOf(bound), last = bound.rig.segments - 1;
		swing = Math.max(swing, dist(jointPositions(bound.rig, drivers, clock(f, 0, drivers)).tails[last], jointPositions(bound.rig, drivers, restPose(bound.rig, drivers).quats).tails[last]));
	}
	expect("a lock on a head in motion still swings (its tip over 8 cm off the stiff pose)", swing > 0.08, swing);
}

// --- (h) a brusque gesture -------------------------------------------------------------------------------------------------
{
	// a body bowing at the hips under a level head, a back lock of three bones (VRoid's hair numbers), no collider
	const json = gltf([["Root", [0, 0, 0], [1]], ["Hips", [0, 1, 0], [2]], ["Chest", [0, 0.35, 0], [3]], ["Neck", [0, 0.15, 0], [4]], ["Head", [0, 0.1, 0], [5]],
		["Hair_Back1", [0, 0.1, -0.09], [6]], ["Hair_Back2", [0, -0.13, -0.02], [7]], ["Hair_Back3", [0, -0.15, 0], [8]], ["Hair_Back3_end", [0, -0.14, 0]]],
	[{ name: "HairBack", joints: [{ node: 5, stiffness: 0.85, gravityPower: 0.18, dragForce: 0.5 }, { node: 6, stiffness: 0.73, gravityPower: 0.18, dragForce: 0.5 }, { node: 7, stiffness: 0.61, gravityPower: 0.18, dragForce: 0.5 }, { node: 8 }] }]);
	// the same rig without the bounds a hair chain gets (the files' springs alone)
	const loose = rig => ({ ...rig, chains: rig.chains.map(({ speed, ...chain }) => ({ ...chain, segments: chain.segments.map(({ bend, ...seg }) => seg) })) });
	/** The frames of a figure moved by `move(parts, f)`: { rigs: [bounded, loose], frames: [drivers per frame] }. */
	const take = (move, count) => {
		const figure = figureOf(json), bound = bindSprings(figure, readVrmSprings(json)), parts = Object.fromEntries(["Root", "Hips", "Neck", "Head"].map(n => [n, figure.getObjectByName(n)]));
		const frames = Array.from({ length: count }, (_, f) => { move(parts, f); figure.updateMatrixWorld(true); return driversOf(bound); });
		return { rigs: [bound.rig, loose(bound.rig)], frames };
	};
	/** Each frame's joint rotations in order (clock options `options`), and the largest bone angle off its rest (deg) and tip distance from the stiff pose (m). */
	const play = (rig, frames, options = {}) => {
		const clock = createSpringClock(rig, options);
		let bone = 0, tip = 0;
		const quats = frames.map((drivers, f) => {
			const got = clock(f, 0, drivers).slice(), { joints, tails } = jointPositions(rig, drivers, got), rigid = jointPositions(rig, drivers, restPose(rig, drivers).quats);
			const along = (from, to, n) => new THREE.Vector3(...to[n]).sub(new THREE.Vector3(...from[n])).normalize();
			rig.chains[0].segments.forEach((_, k) => {
				const parentTurn = k ? new THREE.Quaternion().setFromUnitVectors(along(rigid.joints, rigid.tails, k - 1), along(joints, tails, k - 1)) : new THREE.Quaternion();
				bone = Math.max(bone, (along(rigid.joints, rigid.tails, k).applyQuaternion(parentTurn).angleTo(along(joints, tails, k)) * 180) / Math.PI);
			});
			tip = Math.max(tip, dist(tails.at(-1), rigid.tails.at(-1)));
			return got;
		});
		return { quats, bone, tip };
	};
	// the lunge: the body bows 20 deg and steps 10 cm forward in 3 frames, the head kept level (3.5 m/s at the head)
	const lunge = take(({ Hips, Head }, f) => {
		const t = Math.min(1, Math.max(0, (f - 12) / 3)), ease = t * t * (3 - 2 * t), bow = (20 * Math.PI * ease) / 180;
		Hips.position.set(0, 1, 0.1 * ease);
		Hips.rotation.set(bow, 0, 0);
		Head.rotation.set(-bow, 0, 0);
	}, 48);
	const [held, thrown] = lunge.rigs.map(rig => play(rig, lunge.frames));
	expect("a lunge throws the files' springs alone over 50 deg; a hair chain's bones stay within 40 deg of their rest, its tip 5 cm nearer the stiff pose", thrown.bone > 50 && held.bone <= 40 + 1e-6 && held.tip < thrown.tip - 0.05, `${thrown.bone.toFixed(1)} -> ${held.bone.toFixed(1)} deg, ${(100 * thrown.tip).toFixed(1)} -> ${(100 * held.tip).toFixed(1)} cm`);
	const interleaved = createSpringClock(lunge.rigs[0]), P = 30, got = [];
	lunge.frames.forEach((d, f) => { got.push(interleaved(f, 0, d).slice()); interleaved(P, 0, lunge.frames[P]); });
	const replayed = createSpringClock(lunge.rigs[0], { driversAt: f => lunge.frames[f] })(14, 0, lunge.frames[14]);
	expect("the lunge is the same to the bit in order, between the playhead's, or replayed from the shot's start", got.every((q, f) => same(q, held.quats[f])) && same(replayed, held.quats[14]));
	// a body gliding at 5 m/s from rest throws a hair chain as one gliding at 2 m/s does; the files' springs alone do not
	const glide = speed => take(({ Root }, f) => Root.position.set(0, 0, (speed * Math.max(0, f - 2)) / 24), 24);
	const shape = (rig, frames) => play(rig, frames).quats.at(-1);
	const fast = glide(5), slow = glide(2), gap = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
	expect("a root faster than 2 m/s is felt at 2 m/s (the chain's shape at 5 m/s is its shape at 2 m/s, 1e-9); not so without the bound", gap(shape(fast.rigs[0], fast.frames), shape(slow.rigs[0], slow.frames)) < 1e-9 && gap(shape(fast.rigs[1], fast.frames), shape(slow.rigs[1], slow.frames)) > 1e-3);
	// a walk at 1 m/s, bobbing, the head nodding and turning (3 deg a frame at most), in a strong breath: untouched (it
	// sweeps the lock up to 34 deg off its rest: the drag holds the tails back against the body's own speed)
	const walk = take(({ Hips, Neck }, f) => {
		Hips.position.set(0.03 * Math.sin(f / 8), 1 + 0.02 * Math.sin(f / 4), f / 24);
		Neck.rotation.set(0.3 * Math.sin(f / 8), 0.5 * Math.sin(f / 12), 0);
	}, 96);
	const [walked, free] = walk.rigs.map(rig => play(rig, walk.frames, { wind: 0.3, seed: "char-a" }));
	expect("a walk with a nodding, turning head in a strong breath is the same to the bit with or without the bounds (and it swings)", walked.quats.every((q, f) => same(q, free.quats[f])) && walked.tip > 0.08, `${free.bone.toFixed(1)} deg ${(100 * free.tip).toFixed(1)} cm`);
	// a skinned hairdo: VRoid chains are 40 cm long even for a bowl cut whose vertices sit 15 cm from the crown and 20 cm
	// above the last bone's joint; the carried vertices' reach and lever bound the hair off its stiff pose under 6 cm on a lunge
	const skinnedLunge = (vertexYFromRoot, dropHeld = false) => {
		const figure = figureOf(json), b1 = figure.getObjectByName("Hair_Back1"), b2 = figure.getObjectByName("Hair_Back2"), b3 = figure.getObjectByName("Hair_Back3");
		figure.updateMatrixWorld(true);
		const rootPos = b1.getWorldPosition(new THREE.Vector3());
		// vertices carried by Hair_Back3: for a short cut, 15 cm below the crown = 13 cm ABOVE Hair_Back3's joint
		const vPos = new THREE.Vector3(rootPos.x, rootPos.y - vertexYFromRoot, rootPos.z - 0.02);
		const g = new THREE.BufferGeometry();
		g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([vPos.x, vPos.y, vPos.z]), 3));
		g.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint16Array([2, 0, 0, 0]), 4));
		g.setAttribute("skinWeight", new THREE.BufferAttribute(new Float32Array([1, 0, 0, 0]), 4));
		const bones = [b1, b2, b3], inverses = bones.map(b => b.matrixWorld.clone().invert());
		const mesh = new THREE.SkinnedMesh(g);
		mesh.bind(new THREE.Skeleton(bones, inverses));
		figure.add(mesh);
		const bound = bindSprings(figure, readVrmSprings(json));
		if (dropHeld) for (const c of bound.rig.chains) for (const s of c.segments) delete s.heldBend;
		const Hips = figure.getObjectByName("Hips"), Head = figure.getObjectByName("Head"), restQ = bound.joints.map(j => j.quaternion.clone());
		const v = new THREE.Vector3();
		let maxDisp = 0;
		for (let f = 0; f < 36; f++) {
			const t = Math.min(1, Math.max(0, (f - 10) / 3)), ease = t * t * (3 - 2 * t), bow = (20 * Math.PI * ease) / 180;
			Hips.position.set(0, 1, 0.1 * ease); Hips.rotation.set(bow, 0, 0); Head.rotation.set(-bow, 0, 0);
			bound.joints.forEach((j, i) => j.quaternion.copy(restQ[i]));
			figure.updateMatrixWorld(true); mesh.skeleton.update();
			const stiff = mesh.applyBoneTransform(0, v.copy(vPos)).applyMatrix4(mesh.matrixWorld).clone();
			poseSprings(bound, f, 0);
			figure.updateMatrixWorld(true); mesh.skeleton.update();
			const moved = mesh.applyBoneTransform(0, v.copy(vPos)).applyMatrix4(mesh.matrixWorld);
			maxDisp = Math.max(maxDisp, moved.distanceTo(stiff));
		}
		return maxDisp;
	};
	const shortBound = skinnedLunge(0.14, false), shortLoose = skinnedLunge(0.14, true), longBound = skinnedLunge(0.36, false);
	expect("a short skinned cut whose vertices sit above the last bone stays under 6 cm off the stiff pose on a lunge (15+ cm without the skin bound), while a long lock swings more",
		shortBound < 0.06 && shortLoose > 0.12 && longBound > shortBound + 0.03,
		`short ${(shortBound * 100).toFixed(1)} cm (loose ${(shortLoose * 100).toFixed(1)} cm), long ${(longBound * 100).toFixed(1)} cm`);
}

console.log(failures ? `FAIL ${failures}` : "PASS all");
process.exit(failures ? 1 : 0);
