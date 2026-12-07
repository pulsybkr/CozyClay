#!/usr/bin/env node
// Video Studio camera moves at render time: the keys sampled the short way round, a smooth path through three keys or
// more, the keys' ease, wider planned moves and a handheld that shows, the walls still kept, and the planned moves given
// back to shots a reframe left still (bin/video-studio/move-restore.mjs). No Studio, no render: the camera math only.
import assert from "node:assert/strict";
import { sampleFraming } from "../bin/video-studio/clip-frames.mjs";
import { CAMERA_MOVE_TUNING } from "../bin/video-studio/camera-moves.mjs";
import { computeShotFraming } from "../bin/video-studio/framing.mjs";
import { restorePlannedMoves } from "../bin/video-studio/move-restore.mjs";

const framing = (x, y, z, yaw = 0, extra = {}) => ({ pos: { x, y, z }, yaw, pitch: -0.05, fovDeg: 40, ...extra });
const row = (...keys) => ({ cameraKeys: keys.map(([frame, f, ease]) => ({ frame, framing: f, ...(ease ? { ease } : {}) })) });
const lerp = (a, b, t) => a + (b - a) * t;
const step = (r, f) => {
	const a = sampleFraming(r, f).pos, b = sampleFraming(r, f + 1).pos;
	return { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
};
const len = (v) => Math.hypot(v.x, v.y, v.z);
const turn = (u, v) => Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y + u.z * v.z) / (len(u) * len(v)))));
const dist = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);

// 1. the yaw takes the short way round (3.0 -> -3.0 crosses ±π, not 0), with two keys and with more
{
	const two = row([0, framing(0, 1, 0, 3.0)], [10, framing(1, 1, 0, -3.0)]);
	assert.ok(Math.abs(Math.abs(sampleFraming(two, 5).yaw) - Math.PI) < 0.01, `two keys: ${sampleFraming(two, 5).yaw} is near ±π`);
	const three = row([0, framing(0, 1, 0, 3.0)], [10, framing(1, 1, 0, -3.0)], [20, framing(2, 1, 0, -2.9)]);
	for (let f = 0; f <= 20; f += 1) {
		const yaw = sampleFraming(three, f).yaw;
		assert.ok(Math.abs(Math.cos(yaw) - -1) < 0.06, `three keys, frame ${f}: yaw ${yaw.toFixed(3)} stays by ±π`);
	}
	const roll = row([0, framing(0, 1, 0, 0, { rollDeg: 170 })], [10, framing(1, 1, 0, 0, { rollDeg: -170 })]);
	assert.ok(Math.abs(Math.abs(sampleFraming(roll, 5).rollDeg) - 180) < 0.5, "the roll too");
}

// 2. two keys without an ease: the straight blend of before, to 1e-9
{
	const a = framing(0.3, 1.2, 2.5, 0.4, { rollDeg: 3 }), b = framing(-1.1, 1.6, 1.9, -0.7, { pitch: 0.1, fovDeg: 31 });
	const r = row([4, a], [16, b]);
	for (let f = 0; f <= 20; f += 1) {
		const t = Math.min(1, Math.max(0, (f - 4) / 12)), got = sampleFraming(r, f);
		for (const [have, want] of [[got.pos.x, lerp(a.pos.x, b.pos.x, t)], [got.pos.y, lerp(a.pos.y, b.pos.y, t)], [got.pos.z, lerp(a.pos.z, b.pos.z, t)], [got.yaw, lerp(a.yaw, b.yaw, t)], [got.pitch, lerp(a.pitch, b.pitch, t)], [got.fovDeg, lerp(a.fovDeg, b.fovDeg, t)], [got.rollDeg ?? 0, lerp(3, 0, t)]]) {
			assert.ok(Math.abs(have - want) < 1e-9, `frame ${f}: ${have} vs ${want}`);
		}
	}
}

// 3. four keys round a corner: through every key, no sharp turn there, no visible overshoot
{
	const keys = [[0, framing(0, 1, 0)], [12, framing(1.2, 1, 0)], [24, framing(1.2, 1, 1.2)], [36, framing(2.4, 1, 1.2)]];
	const r = row(...keys);
	for (const [frame, f] of keys) assert.deepEqual(sampleFraming(r, frame).pos, f.pos, `key ${frame} is on the path`);
	const broken = Math.PI / 2;
	let sharpest = 0;
	for (let f = 1; f < 35; f += 1) sharpest = Math.max(sharpest, turn(step(r, f - 1), step(r, f)));
	assert.ok(sharpest < broken * 0.3, `the path turns at most ${(sharpest * 180 / Math.PI).toFixed(1)}° a frame (a broken line: 90°)`);
	for (let f = 0; f <= 36; f += 1) {
		const p = sampleFraming(r, f).pos;
		assert.ok(p.x > -0.12 && p.x < 2.52 && p.z > -0.12 && p.z < 1.32, `frame ${f} stays by the keys (${p.x.toFixed(3)}, ${p.z.toFixed(3)})`);
	}
	// a dolly that slows into its last key never runs past it and back
	const slow = row([0, framing(0, 1, 0)], [10, framing(0, 1, -1)], [20, framing(0, 1, -1.1)]);
	let prev = 0;
	for (let f = 0; f <= 20; f += 1) {
		const z = sampleFraming(slow, f).pos.z;
		assert.ok(z <= prev + 1e-12 && z >= -1.1 - 1e-9, `frame ${f}: z ${z} keeps going one way and stops at the key`);
		prev = z;
	}
}

// 4. the ease of the key a segment leaves: easeInOut starts and lands at rest, linear runs even
{
	const eased = row([0, framing(0, 1, 0), "easeInOut"], [20, framing(2, 1, 0)]);
	const mean = 2 / 20;
	assert.ok(len(step(eased, 0)) < mean * 0.05 && len(step(eased, 19)) < mean * 0.05, "easeInOut: still at both ends");
	assert.ok(len(step(eased, 10)) > mean * 1.2, "and faster in the middle");
	const linear = row([0, framing(0, 1, 0), "linear"], [20, framing(2, 1, 0)]);
	for (let f = 0; f < 20; f += 1) assert.ok(Math.abs(len(step(linear, f)) - mean) < 1e-9, `linear: even pace at ${f}`);
	const inSpline = row([0, framing(0, 1, 0)], [10, framing(1, 1, 0), "easeInOut"], [20, framing(2, 1, 0.5)]);
	assert.ok(len(step(inSpline, 10)) < 0.005 && len(step(inSpline, 19)) < 0.005, "an eased segment between other keys rests at its ends too");
	assert.ok(len(step(inSpline, 0)) > 0.05, "the even segment before it does not");
}

// 5. wider planned moves, a handheld that shows, the same for the same shot
{
	const shot = (move, seed = "S1", extra = {}) => computeShotFraming({ size: "MS", view: "front", move, frames: 60, seed, ...extra });
	const subject = { x: 0, z: 0 };
	const base = dist(shot("static").start.pos, subject);
	const gain = CAMERA_MOVE_TUNING.gain;
	assert.ok(gain >= 1.25, "the moves are wider than the old camera's");
	assert.ok(Math.abs(dist(shot("push").end.pos, subject) / base - (1 - 0.18 * gain)) < 0.01, "a push comes ~23 % closer");
	assert.ok(Math.abs(dist(shot("pull").end.pos, subject) / base - (1 + 0.22 * gain)) < 0.01, "a pull goes ~29 % back");
	const orbit = shot("orbit_r").end.pos;
	assert.ok(Math.abs((Math.atan2(orbit.x, orbit.z) * 180) / Math.PI - 18 * gain) < 0.3, "an orbit turns ~23°");
	const hand = shot("handheld");
	assert.deepEqual(hand, shot("handheld"), "same shot, same shake");
	assert.notDeepEqual(hand.mid, shot("handheld", "S2").mid, "another shot, another shake");
	let pos = 0, aim = 0;
	for (const { t, framing: f } of hand.mid) {
		pos = Math.max(pos, Math.abs(f.pos.x - lerp(hand.start.pos.x, hand.end.pos.x, t)), Math.abs(f.pos.z - lerp(hand.start.pos.z, hand.end.pos.z, t)));
		aim = Math.max(aim, Math.abs(f.yaw - lerp(hand.start.yaw, hand.end.yaw, t)));
	}
	assert.ok(base > 3 && base < 3.3, `MS 9:16 stands ${base.toFixed(2)} m off`);
	assert.ok(pos > 0.03 && pos < 0.06, `the handheld moves ${(pos * 100).toFixed(1)} cm (4 to 6 cm wanted at 3 m)`);
	assert.ok(aim > 0.005 && aim < 0.0125, `and turns ±${aim.toFixed(4)} rad (~0.01 wanted)`);
	const far = computeShotFraming({ size: "EWS", view: "front", move: "handheld", frames: 60, seed: "S1" });
	for (const { t, framing: f } of far.mid) assert.ok(Math.abs(f.pos.z - lerp(far.start.pos.z, far.end.pos.z, t)) <= 0.15 + 5e-4, "a far shake stays inside the wall gap");

	// the walls: the arrival of a wider move stays WALL_GAP (0.25 m) in front of them
	const wall = { minX: -5, maxX: 5, minZ: 4.2, maxZ: 4.4 };
	const pulled = shot("pull", "S1", { obstacles: [wall] }).end;
	assert.ok(pulled.pos.z <= wall.minZ - 0.25 + 1e-3, `the pull lands at z ${pulled.pos.z}, before the wall at ${wall.minZ}`);
	assert.ok(pulled.fovDeg > shot("pull").end.fovDeg, "with a wider lens");
	const side = { minX: 1.3, maxX: 1.5, minZ: -5, maxZ: 5 };
	const orbited = shot("orbit_r", "S1", { obstacles: [side] }).end;
	// the gap is kept along the line to the subject: 0.25 m of it is ~0.1 m across an oblique wall
	assert.ok(orbited.pos.x < side.minX - 0.05, `the orbit lands at x ${orbited.pos.x}, before the side wall`);
}

// 6. restorePlannedMoves: a reframed push or orbit gets its keys back; still, rail and moving shots are left alone
{
	const subject = { x: 0, y: 1.3, z: 0 };
	const reframed = computeShotFraming({ size: "MCU", view: "front34r", target: subject }).start;
	const one = (id, f = reframed, extra = {}) => ({ id, startFrame: 0, endFrame: 47, camera: { mode: "keys" }, cameraKeys: [{ id: `${id}-k`, frame: 0, framing: f }], ...extra });
	const moving = one("M");
	moving.cameraKeys.push({ frame: 47, framing: computeShotFraming({ size: "MS", target: subject }).start });
	const shots = [one("P"), one("O"), one("S"), one("R", reframed, { camera: { mode: "rail" } }), moving, one("X")];
	const project = { scenes: { scenes: [{ id: "set-a", objects: [], stage: { characters: [{ id: "a", x: 0, z: 0 }] }, shotDocument: { shots } }] } };
	const timeline = { shots: [{ id: "P", move: "push" }, { id: "O", move: "orbit_l" }, { id: "S", move: "static" }, { id: "R", move: "push" }, { id: "M", move: "push" }] };
	const before = structuredClone(project);
	const { project: out, restored, skipped } = restorePlannedMoves(project, timeline);
	assert.deepEqual(project, before, "the project given is not changed");
	assert.deepEqual(restored, ["P", "O"]);
	assert.deepEqual(skipped.map((s) => s.id), ["R", "M"]);
	assert.match(skipped[0].why, /rail/);
	assert.match(skipped[1].why, /moving/);
	const rows = Object.fromEntries(out.scenes.scenes[0].shotDocument.shots.map((s) => [s.id, s]));
	for (const id of ["S", "R", "M", "X"]) assert.deepEqual(rows[id], shots.find((s) => s.id === id), `${id} unchanged`);
	const push = rows.P.cameraKeys;
	assert.ok(push.length >= 2 && push[0].frame === 0 && push.at(-1).frame === 47);
	assert.deepEqual(push[0], { id: "P-k", frame: 0, framing: reframed }, "the push starts from the reframed camera, key and all");
	assert.ok(dist(push.at(-1).framing.pos, subject) < dist(reframed.pos, subject) * 0.85, "and lands closer to the subject");
	const orbit = rows.O.cameraKeys;
	assert.equal(orbit.length, 3);
	assert.deepEqual(orbit[1], { id: "O-k", frame: 24, framing: reframed }, "the orbit passes through the reframed camera halfway");
	assert.ok(Math.abs(dist(orbit[0].framing.pos, subject) - dist(orbit[2].framing.pos, subject)) < 0.01 && dist(orbit[0].framing.pos, orbit[2].framing.pos) > 0.5, "round the subject");
}

console.log("PASS verify-video-studio-p16 (short-way yaw, smooth multi-key path, key eases, wider moves, handheld, walls, planned moves restored)");
