import assert from "node:assert/strict";
import { fixtures, palms, scene } from "../../tools/lowvis/interaction-scenes.mjs";
import { clipTrack, TRACK_RIG } from "../../src/lowvis/studio/take.js";
import { dist, sub } from "../../src/motion3/compiler/math.js";

for (const [id, size] of fixtures.filter(([name]) => ["box", "handoff", "airborne"].includes(name))) {
	const { clip, spec, prop } = scene(id, size);
	const tracks = clip.characters.map((_, i) => clipTrack(clip, i, { spec }));
	if (id === "box") assert.deepEqual(tracks[0].grasps.frames[35].map(p => p.mask), [1, 2]);
	else {
		const [start, end] = id === "airborne" ? [46, 58] : [40, 50];
		assert.deepEqual(prop.by[start - 1], ["a"]);
		assert.deepEqual(prop.by[end], ["b"]);
		for (let f = start; f < end; f++) {
			assert.deepEqual(prop.by[f].slice().sort(), ["a", "b"]);
			const clearance = prop.pos[f * 3 + 1] - size[1] / 2 - 0.75;
			assert(id === "airborne" ? clearance > 0.35 : Math.abs(clearance) < 0.005);
			for (const t of tracks) {
				assert.equal(t.grasps.frames[f][0].bits, 0, "a shared frame has no unique prop driver");
				assert(t.grasps.frames[f][0].mask, "both actors retain a contact target");
			}
		}
	}
	for (const t of tracks) {
		const before = { ...t, grasps: null };
		const samples = new Map(), prev = {}, moved = new Set();
		let maxStep = 0;
		for (let f = 0; f < t.frameCount; f++) {
			const pose = palms(t, TRACK_RIG, f), original = palms(before, TRACK_RIG, f);
			assert.deepEqual(pose.anchors, original.hands, "the wrist adjustment cannot drive the object");
			for (const side of ["Left", "Right"]) {
				const offset = sub(pose.hands[side].figPos, original.hands[side].figPos);
				if (prev[side]) maxStep = Math.max(maxStep, dist(offset, prev[side]));
				if (Math.hypot(...offset) > 0.001) moved.add(side);
				prev[side] = offset;
			}
			if (f % 9 === 0) samples.set(f, pose.hands);
		}
		assert.equal(moved.size, id === "box" ? 2 : 1);
		assert(maxStep < 0.015, id + " max change in correction " + maxStep);
		const fresh = structuredClone(t);
		for (const [f, expected] of [...samples].reverse()) assert.deepEqual(palms(fresh, TRACK_RIG, f).hands, expected);
		console.log("PASS", id, [...moved], maxStep);
	}
}
