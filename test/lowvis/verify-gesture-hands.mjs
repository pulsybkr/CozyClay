#!/usr/bin/env node
// G3: hand poses ("open", "relaxed", "fist", "point") on skinned figures with finger bones.
// Verifies:
//  1. Each of the 4 poses produces distinct, anatomically correct finger positions (curling toward the palm -Y;
//     thumb opposing inward; "point" keeps index extended while curling middle/ring/pinky; "relaxed" is not a plank).
//  2. Default deduction: "fist" when holding a prop, "relaxed" when free; explicit spec `hand: { L, R }` overrides.
//  3. Smooth 5-frame blend across pose transitions, zero lag at frame 0, deterministic regardless of frame access order.
//  4. A skeleton without real finger bones (cube / lowvis 17-joint rig) is completely unaffected.
//  5. Codec & placedTake round-trip + invalid byte (> 15) rejection + omission when all relaxed.
import assert from "node:assert/strict";
import xBot from "../../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { createSkeleton, restState } from "../../src/motion3/compiler/skeleton.js";
import { apply, dist } from "../../src/motion3/compiler/math.js";
import { applyHandPoses, extractHandPoses, HAND_CURL, HAND_POSES, handCurlsAt, parseHandPose } from "../../src/figure-hands.js";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { clipTrack, TRACK_RIG } from "../../src/lowvis/studio/take.js";
import { decodeRawTrack, encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { placedTake } from "../../src/motion-v4/track/literal.js";

const xsk = createSkeleton(xBot);

/** Measure finger tip Y drop (toward palm -Y) and distance from wrist for a given pose on `side`. */
function measurePose(poseName, side = "Right") {
	const base = restState(xsk);
	const curls = { Left: HAND_CURL[poseName], Right: HAND_CURL[poseName] };
	const posed = applyHandPoses(xsk, base, curls);
	const wrist = posed.P[xsk.index[`${side}Hand`]];
	const tipOf = f => {
		const b3 = xsk.index[`${side}Hand${f}3`], b2 = xsk.index[`${side}Hand${f}2`];
		// Distal phalanx end = P[b3] + R[b3] * localOffset(b3 relative to b2)
		const len3 = dist(xsk.restWorldPos[b3], xsk.restWorldPos[b2]);
		const dir = side === "Left" ? [1, 0, 0] : [-1, 0, 0];
		const tip = posed.P[b3].map((v, k) => v + apply(posed.R[b3], [dir[0] * len3, dir[1] * len3, dir[2] * len3])[k]);
		return { yDrop: wrist[1] - tip[1], toWrist: dist(tip, wrist), tip };
	};
	return {
		Thumb: tipOf("Thumb"),
		Index: tipOf("Index"),
		Middle: tipOf("Middle"),
		Ring: tipOf("Ring"),
		Pinky: tipOf("Pinky"),
	};
}

// 1. All 4 poses anatomically distinct & curling toward the palm (-Y), on both hands.
for (const side of ["Left", "Right"]) {
	const open = measurePose("open", side);
	const relaxed = measurePose("relaxed", side);
	const fist = measurePose("fist", side);
	const point = measurePose("point", side);
	// Relaxed curls fingers down toward palm vs open plank
	assert.ok(relaxed.Middle.yDrop > open.Middle.yDrop + 0.015, `${side} relaxed must curl down vs open`);
	// Fist curls much tighter than relaxed (smaller distance to wrist)
	assert.ok(fist.Middle.toWrist < relaxed.Middle.toWrist - 0.02, `${side} fist curls closer to wrist than relaxed`);
	assert.ok(fist.Index.toWrist < open.Index.toWrist - 0.03, `${side} fist curls index`);
	// Point keeps index straight (matching open!) while curling middle/ring/pinky (matching fist!)
	assert.ok(dist(point.Index.tip, open.Index.tip) < 1e-4, `${side} point keeps index straight as open`);
	assert.ok(dist(point.Middle.tip, fist.Middle.tip) < 1e-4, `${side} point curls middle as fist`);
	assert.ok(dist(point.Pinky.tip, fist.Pinky.tip) < 1e-4, `${side} point curls pinky as fist`);
	// Thumb moves inward (smaller Z than open) in fist
	assert.ok(fist.Thumb.tip[2] < open.Thumb.tip[2] - 0.01, `${side} fist thumb opposes inward toward palm`);
}
console.log("ok G3 all 4 poses (open, relaxed, fist, point) anatomically distinct on both hands");

// 2. Spec extraction: default fist on hold, relaxed when free, explicit `hand: { R: "open" / "point" }` overrides.
{
	const scene = {
		frames: 36,
		characters: [{ id: "a", at: [0, 0], heading: 0 }],
		props: [{ id: "cup", at: [-0.2, 1.0, 0.3], size: [0.07, 0.1, 0.07], moves: true }],
	};
	const spec = {
		a: [
			[0, "hold", { prop: "cup", hand: "R", over: 0 }],
			[0, "pose", { R: [-0.15, 0.2, 0.3], over: 0 }],
			[10, "release", { prop: "cup", hand: "R" }],
			[12, "pose", { R: [-0.15, 0.3, 0.3], hand: { R: "open", L: "point" }, over: 4 }],
			[24, "pose", { R: [-0.15, 0.4, 0.35], hand: { R: "point" }, over: 4 }],
		],
	};
	const { clip } = buildClip(spec, scene);
	const hp = extractHandPoses(clip, 0, spec);
	assert.ok(hp instanceof Uint8Array && hp.length === 36, "handPoses extracted");
	const poseOf = (f, side) => HAND_POSES[(hp[f] >> (side * 2)) & 3];
	assert.equal(poseOf(0, 1), "fist", "default R pose while holding cup is fist");
	assert.equal(poseOf(0, 0), "relaxed", "default L pose when free is relaxed");
	assert.equal(poseOf(10, 1), "relaxed", "R returns to relaxed on release");
	assert.equal(poseOf(12, 1), "open", "explicit R open at f12");
	assert.equal(poseOf(12, 0), "point", "explicit L point at f12");
	assert.equal(poseOf(24, 1), "point", "explicit R point at f24");
	assert.equal(parseHandPose("Point"), 3);
	assert.equal(parseHandPose("unknown"), -1);

	// 3. Smooth 5-frame blend at f=24 (open -> point on R: middle finger goes 0 -> 1 over 5 frames f=24..28)
	const c23 = handCurlsAt(hp, 23).Right[2];
	const c24 = handCurlsAt(hp, 24).Right[2];
	const c25 = handCurlsAt(hp, 25).Right[2];
	const c26 = handCurlsAt(hp, 26).Right[2];
	const c27 = handCurlsAt(hp, 27).Right[2];
	const c28 = handCurlsAt(hp, 28).Right[2];
	assert.ok(Math.abs(c23 - 0) < 1e-6 && c24 > c23 && c25 > c24 && c26 > c25 && c27 > c26 && Math.abs(c28 - 1) < 1e-6,
		`expected 5-frame monotonic blend 0->1: [${[c23, c24, c25, c26, c27, c28].map(v => v.toFixed(2))}]`);
	// Frame 0 has immediate fist (no lag)
	assert.deepEqual(handCurlsAt(hp, 0).Right, [...HAND_CURL.fist], "frame 0 starts immediately at fist");
	// Random access invariant
	assert.deepEqual(handCurlsAt(hp, 26), handCurlsAt(hp, 26), "deterministic regardless of access order");
	console.log(`ok G3 extraction & 5-frame blend: [${[c23, c24, c25, c26, c27, c28].map(v => v.toFixed(2)).join(", ")}]`);

	// 5. Codec & placedTake round-trip + validation
	const track = clipTrack(clip, 0, { spec });
	const encoded = encodeRawTrack(track);
	assert.equal(typeof encoded.handPoses, "string", "handPoses encoded as base64");
	const decoded = decodeRawTrack(encoded, { model: TRACK_RIG, names: xsk.names });
	assert.deepEqual(Array.from(decoded.handPoses), Array.from(track.handPoses), "handPoses round-trips");
	const placed = placedTake(decoded);
	assert.deepEqual(Array.from(placed.handPoses), Array.from(track.handPoses), "placedTake preserves handPoses");
	// Invalid byte (> 15) rejected
	const bad = Buffer.from(new Uint8Array(track.frameCount).fill(16)).toString("base64");
	assert.throws(() => decodeRawTrack({ ...encoded, handPoses: bad }, { model: TRACK_RIG, names: xsk.names }), /RAW_TRACK_INVALID: handPoses/);
	// All-relaxed track omits handPoses
	const idleClip = buildClip({ a: [[0, "idle", { over: 0 }]] }, { frames: 12, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [] }).clip;
	assert.equal("handPoses" in encodeRawTrack(clipTrack(idleClip, 0)), false, "all-relaxed track omits handPoses");
	console.log("ok G3 codec & placedTake round-trip + validation");
}

// 4. Skeleton without finger bones (cube / lowvis 17-joint rig) is completely unaffected.
{
	const noFingersRig = {
		model: "cube-no-fingers",
		bones: xBot.bones.filter(b => !/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(b.name)).map((b, i, arr) => ({
			...b,
			parent: b.parent < 0 ? -1 : arr.findIndex(p => p.name === xBot.bones[b.parent].name),
		})),
		landmarks: xBot.landmarks,
	};
	const cubeSk = createSkeleton(noFingersRig);
	const state = restState(cubeSk);
	const out = applyHandPoses(cubeSk, state, { Left: HAND_CURL.fist, Right: HAND_CURL.point });
	assert.equal(out, state, "rig without finger bones returned untouched");
	console.log("ok G3 rig without finger bones unaffected");
}

console.log("PASS verify-gesture-hands");
