#!/usr/bin/env node
// Video Studio planned moves on rail cameras that barely travel (bin/video-studio/move-restore.mjs): a rail of two close
// marks is a still camera, so a shot planned to push or creep gets keys that make its move, starting from the picture the
// rail gave (its mark, crane height, aim, hand angle and lens). A long rail, a follow camera, a shot planned still and a
// cast aim that walks are left as they are; the walls still hold the camera. No Studio, no render: the camera math only.
import assert from "node:assert/strict";
import { BROLL_REVIEW } from "../bin/video-studio/director-kinds.mjs";
import { shootMessage } from "../bin/video-studio/director-messages.mjs";
import { restorePlannedMoves } from "../bin/video-studio/move-restore.mjs";

const DEG = 180 / Math.PI;
const rail = (points, extra = {}) => ({ mode: "rail", followCam: { distance: 3, height: 1.6, railStartMode: "head" }, cameraRail: points, railFollow: null, craneHeight: { points: [{ t: 0, height: 1.65 }, { t: 1, height: 1.65 }] }, dollyTiming: null, focalMm: 16, ...extra });
const row = (id, camera, extra = {}) => ({ id, startFrame: 0, endFrame: 95, camera, cameraKeys: [], ...extra });
const point = { x: 0, y: 0.95, z: 0 };
// What the rail shows on its first frame, worked out here on its own: yaw = atan2(-dx, -dz), pitch = atan2(dy, floor), and
// the 16 mm lens on a full-frame sensor cropped to 9:16 (the used gate is the sensor's 24 mm height) as a vertical angle.
const lookAt = (pos, target) => ({ yaw: Math.atan2(-(target.x - pos.x), -(target.z - pos.z)), pitch: Math.atan2(target.y - pos.y, Math.hypot(target.x - pos.x, target.z - pos.z)) });
const fov16 = 2 * Math.atan(24 / (2 * 16)) * DEG;
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** A raw take (cozyclay.raw-track.v1) whose hips go from `from` to `to` on the floor over `frames`. */
const walkTake = (from, to, frames) => {
	const hips = new Float32Array(frames * 3);
	for (let f = 0; f < frames; f += 1) hips.set([from.x + ((to.x - from.x) * f) / (frames - 1), 1, from.z + ((to.z - from.z) * f) / (frames - 1)], f * 3);
	return { spec: { raw: { schema: "cozyclay.raw-track.v1", fps: 24, frames, hips: Buffer.from(hips.buffer).toString("base64") } } };
};

const shots = [
	row("P7", rail([{ x: 2.55, z: 1.65 }, { x: 2.5, z: 1.6 }], { aim: { point } })),
	row("C1", rail([{ x: 0, z: 2.4 }, { x: 0.01, z: 2.4 }], { aim: { ids: ["a"], height: 1.5 }, focalMm: 35 })),
	row("H", rail([{ x: -2, z: 2 }, { x: -1.98, z: 2 }], { aim: { point }, head: { yawDeg: 8, pitchDeg: -3 } })),
	row("L2", rail([{ x: -1, z: 3 }, { x: 1, z: 3 }], { aim: { point } })),
	row("F", { mode: "follow", followCam: { distance: 3, height: 1.6 } }),
	row("ST", rail([{ x: 2.55, z: 1.65 }, { x: 2.5, z: 1.6 }], { aim: { point } })),
	row("WK", rail([{ x: 0, z: 2.4 }, { x: 0.01, z: 2.4 }], { aim: { ids: ["b"], height: 1.5 } })),
	row("W", rail([{ x: 0, z: 2.5 }, { x: 0.05, z: 2.5 }], { aim: { point } })),
	// an insert seen from above: 2 cm off its object on the floor, 0.93 m over it (the Studio holds the tilt at 85°)
	row("O", rail([{ x: -0.3, z: 0.02 }, { x: -0.3, z: 0.01 }], { aim: { point: { x: -0.3, y: 0.87, z: 0 } }, craneHeight: { points: [{ t: 0, height: 1.8 }, { t: 1, height: 1.8 }] }, focalMm: 30 })),
];
const wall = { id: "wall", renderer: "cube", x: 0, y: 0, z: 3, scaleX: 6, scaleY: 2.5, scaleZ: 0.2 };
const stage = { sensorId: "fullFrame", shotAspect: "9:16", characters: [{ id: "a", x: 0, z: 0.2 }, { id: "b", x: 1, z: 0, motionTake: walkTake({ x: 1, z: 0 }, { x: 1, z: 1.2 }, 96) }] };
const project = { scenes: { scenes: [{ id: "set-a", objects: [wall], stage, shotDocument: { shots } }] } };
const timeline = { shots: [["P7", "push"], ["C1", "creep"], ["H", "orbit_l"], ["L2", "push"], ["F", "push"], ["ST", "static"], ["WK", "creep"], ["W", "pull"], ["O", "creep"]].map(([id, move]) => ({ id, move })) };

const before = structuredClone(project);
const { project: out, restored, skipped } = restorePlannedMoves(project, timeline);
const rows = Object.fromEntries(out.scenes.scenes[0].shotDocument.shots.map((s) => [s.id, s]));
const why = Object.fromEntries(skipped.map((s) => [s.id, s.why]));

// 1. the project given is not changed: the rail shots go to keys in the copy only
assert.deepEqual(project, before, "the project given is not changed");
assert.deepEqual(restored, ["P7", "C1", "H", "W", "O"], `restored ${restored}`);

// 2. a 7 cm rail aimed at a point, planned push: keys that open on the rail's picture and come closer
{
	const keys = rows.P7.cameraKeys, first = keys[0].framing, last = keys.at(-1).framing;
	assert.equal(rows.P7.camera.mode, "keys", "the shot plays keys now");
	assert.deepEqual({ ...rows.P7.camera, mode: "rail" }, shots[0].camera, "the camera's other fields are kept");
	assert.ok(keys.length >= 2 && keys[0].frame === 0 && keys.at(-1).frame === 95, "keys from the first frame to the last");
	assert.ok(new Set(keys.map((k) => JSON.stringify(k.framing))).size >= 2, "at least two different framings");
	const pos = { x: 2.55, y: 1.65, z: 1.65 }, look = lookAt(pos, point);
	assert.ok(dist3(first.pos, pos) < 1e-3, `the first key stands on the rail's first mark at the crane height (${JSON.stringify(first.pos)})`);
	assert.ok(turn(first.yaw, look.yaw) < 1e-3 && Math.abs(first.pitch - look.pitch) < 1e-3, `and looks where the rail looks (yaw ${(first.yaw * DEG).toFixed(2)}°, pitch ${(first.pitch * DEG).toFixed(2)}°)`);
	assert.ok(Math.abs(first.fovDeg - fov16) < 0.01, `through the rail's 16 mm lens: ${first.fovDeg.toFixed(2)}° (${fov16.toFixed(2)}° wanted)`);
	assert.ok(dist3(last.pos, point) < dist3(first.pos, point) * 0.85, `the push lands closer to the point (${dist3(first.pos, point).toFixed(2)} -> ${dist3(last.pos, point).toFixed(2)} m)`);
	const lastLook = lookAt(last.pos, point);
	assert.ok(turn(last.yaw, lastLook.yaw) < 1e-3 && Math.abs(last.pitch - lastLook.pitch) < 1e-3, "still aimed at the point");
}

// 3. a 1 cm rail aimed at a character, planned creep: restored, aimed at the character's mark at the aim's height
{
	const keys = rows.C1.cameraKeys, first = keys[0].framing, aim = { x: 0, y: 1.5, z: 0.2 }, look = lookAt({ x: 0, y: 1.65, z: 2.4 }, aim);
	assert.equal(rows.C1.camera.mode, "keys");
	assert.ok(turn(first.yaw, look.yaw) < 1e-3 && Math.abs(first.pitch - look.pitch) < 1e-3, "the creep opens looking at the character");
	assert.ok(dist3(keys.at(-1).framing.pos, aim) < dist3(first.pos, aim) - 0.05, "and creeps toward it");
}

// 4. a hand angle on the rail's head rides every key of the move (an orbit passes through the rail's picture halfway)
{
	const keys = rows.H.cameraKeys, mid = keys[1].framing, look = lookAt({ x: -2, y: 1.65, z: 2 }, point);
	assert.equal(keys.length, 3, "an orbit: start, middle, end");
	assert.ok(turn(mid.yaw, look.yaw + 8 / DEG) < 1e-3 && Math.abs(mid.pitch - (look.pitch - 3 / DEG)) < 1e-3, "the middle key is the rail's picture, hand angle and all");
	for (const { framing: f } of keys) {
		const own = lookAt(f.pos, point);
		assert.ok(Math.abs(turn(f.yaw, own.yaw) - 8 / DEG) < 1e-3 && Math.abs(f.pitch - own.pitch + 3 / DEG) < 1e-3, `every key keeps the 8° / -3° hand angle (${(f.yaw * DEG).toFixed(2)}°)`);
	}
	assert.ok(dist3(keys[0].framing.pos, keys[2].framing.pos) > 0.5, "round the point");
}

// 5. seen from above: the rail's picture holds the Studio's 85° tilt, and the creep comes down its line of sight
{
	const keys = rows.O.cameraKeys, first = keys[0].framing, last = keys.at(-1).framing, aim = { x: -0.3, y: 0.87, z: 0 };
	assert.ok(dist3(first.pos, { x: -0.3, y: 1.8, z: 0.02 }) < 1e-3 && Math.abs(first.pitch * DEG + 85) < 1e-3 && turn(first.yaw, 0) < 1e-3, `the first key is the rail's (pitch ${(first.pitch * DEG).toFixed(2)}°)`);
	assert.ok(last.pos.y < first.pos.y - 0.04 && dist3(last.pos, aim) < dist3(first.pos, aim) - 0.04, `the creep comes down toward the object (${first.pos.y} -> ${last.pos.y} m high)`);
	assert.ok(Math.abs(last.pitch * DEG + 85) < 0.2, `at the same tilt (${(last.pitch * DEG).toFixed(2)}°)`);
}

// 6. left alone: a 2 m rail, a follow camera, a short rail planned still, a cast aim that walks 1.2 m
for (const id of ["L2", "F", "ST", "WK"]) assert.deepEqual(rows[id], shots.find((s) => s.id === id), `${id} unchanged`);
assert.match(why.L2, /rail.*2\.00 m/, `L2: ${why.L2}`);
assert.match(why.F, /follow/, `F: ${why.F}`);
assert.ok(!("ST" in why), "a shot planned still is not listed");
assert.match(why.WK, /b.*moves 1\.20 m/, `WK: ${why.WK}`);

// 7. the walls: a pull before a wall stays WALL_GAP (0.25 m) in front of it, with a wider lens; without it, it goes past
{
	const last = rows.W.cameraKeys.at(-1).framing;
	assert.ok(last.pos.z > 2.5 + 0.05 && last.pos.z <= wall.z - 0.1 - 0.25 + 1e-3, `the pull goes back to z ${last.pos.z}, before the wall at ${wall.z - 0.1}`);
	assert.ok(last.fovDeg > rows.W.cameraKeys[0].framing.fovDeg, "with a wider lens");
	const open = structuredClone(before);
	open.scenes.scenes[0].objects = [];
	const free = restorePlannedMoves(open, timeline).project.scenes.scenes[0].shotDocument.shots.find((s) => s.id === "W").cameraKeys.at(-1).framing;
	assert.ok(free.pos.z > wall.z, `without the wall the same pull lands at z ${free.pos.z}`);
}

// 8. the director asks for keys that make the planned move, and keeps the rail for a travelling of more than a metre
{
	const set = { name: "Salle", sceneId: "set-a" };
	const acting = shootMessage({ slug: "x", set, k: 1, n: 1, frameCount: 96, shots: [{ id: "S1", start: 0, end: 47, subject: "Lina", action: "prend le sac", move: "creep" }, { id: "S2", start: 48, end: 95, kind: "insert", focus: "le sac", move: "push" }] });
	const still = shootMessage({ slug: "x", set, k: 1, n: 1, frameCount: 48, shots: [{ id: "S1", start: 0, end: 47, kind: "broll", focus: "la rue", move: "push" }] });
	for (const text of [acting, still]) {
		assert.ok(text.includes("keyAtFrame") && text.includes("patch_elements shot.cameraKeys") && text.includes("plus d'un mètre"), "keys for the planned move, a rail only for a real travelling");
		assert.ok(!text.includes("un seul rail par plan") && !text.includes("ou shot.setCameraRail (plans de coupe)"), "no rail asked for every moved shot");
	}
	assert.ok(acting.includes("S1 (creep) : poussée très lente"), "the lively moves are still listed");
	// a shot without a character is corrected with keys too: the director used to ask for a rail of "two close marks", which left the shot still
	for (const text of [acting, still]) assert.ok(!text.includes("une caméra tenue ou un lent travelling") && text.includes("jamais deux marques proches"), "a B-roll shot is corrected with keys, not a short rail");
	assert.ok(!BROLL_REVIEW.includes("shot.setCameraRail") && BROLL_REVIEW.includes("shot.cameraKeys"), "the review reframes a B-roll shot with keys");
}

console.log("PASS verify-video-studio-p19 (still rails get their planned move from the rail's own picture, hand angle kept; long rails, follow, still plans and walking aims left; walls kept; input unchanged; the director asks for keys, a rail only past a metre)");
