#!/usr/bin/env node
// G2: held objects ride the visible skinned figure's hand (M_fig * inv(M_skel) * M_prop_track) during hold frames.
// Verifies:
//  1. When a shorter-armed figure holds a prop (even extended past the figure's arm reach), the prop's grip point
//     stays within 10 mm (0.00 mm) of the visible figure's palm instead of floating beside the hand.
//  2. Two-hand hold (handBits === 3) centers the prop between both visible palms.
//  3. At mid-clip pick-up and put-down, no frame-to-frame teleportation > 10 mm occurs (edge fade smooths any delta).
//  4. Outside held frames (hand[f] === 0), heldTrackDelta is null and the prop stays at the exact track pose.
//  5. extractPropHoldHands + codec + placedTake round-trip and invalid hand mask rejection.
import assert from "node:assert/strict";
import xBot from "../../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { createSkeleton, fk } from "../../src/motion3/compiler/skeleton.js";
import { dist, mul, quatFromMat, T } from "../../src/motion3/compiler/math.js";
import { applyArmIk } from "../../src/figure-arm-ik.js";
import {
	applyRigidDelta, canonicalPalmFrames, extractPropHoldHands,
	heldObjectDelta, heldTrackDelta, holdEdgeWeight, registerFigureHands, worldPalmFrames,
} from "../../src/figure-hand-frames.js";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { clipTrack, TRACK_RIG } from "../../src/lowvis/studio/take.js";
import { decodeRawTrack, encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { placedTake } from "../../src/motion-v4/track/literal.js";
import { installClip } from "../../src/lowvis/studio/install.js";
import { sceneObjectTracks } from "../../bin/video-studio/motion-objects.mjs";

function makeShortArmRig(armRatio = 0.78, handRatio = 0.72) {
	const rig = structuredClone(xBot);
	rig.model = "vroid-g2-test";
	const armBones = new Set(["LeftForeArm", "RightForeArm", "LeftHand", "RightHand"]);
	const handBones = /^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)/;
	for (const b of rig.bones) {
		if (armBones.has(b.name)) b.localPos = b.localPos.map(v => v * armRatio);
		else if (handBones.test(b.name)) b.localPos = b.localPos.map(v => v * handRatio);
	}
	const skTmp = createSkeleton(rig);
	const rest = fk(skTmp, rig.bones.map(b => b.localQuat), skTmp.restWorldPos[0]);
	for (let i = 0; i < rig.bones.length; i++) rig.bones[i].worldPos = rest.P[i].map(v => v * 100);
	return createSkeleton(rig);
}

const xsk = createSkeleton(xBot);
const vsk = makeShortArmRig(0.78, 0.72);
const carryRest = vsk.names.map((name, j) => {
	const i = xsk.index[name];
	return i === undefined ? null : mul(T(xsk.restWorldRot[i]), vsk.restWorldRot[j]);
});

function evalWorldHands(track, f, ikWeights = { Left: 1, Right: 1 }, parentPos = [0, 0, 0], parentQuat = [0, 0, 0, 1], scale = 1) {
	const B = track.bones.length;
	const quats = Array.from({ length: B }, (_, b) => Array.from(track.rot.subarray((f * B + b) * 4, (f * B + b) * 4 + 4)));
	const hips = Array.from(track.hips.subarray(f * 3, f * 3 + 3));
	const src = fk(xsk, quats, hips);
	const world = vsk.names.map((name, j) => {
		const i = xsk.index[name];
		return i === undefined ? null : mul(src.R[i], carryRest[j]);
	});
	const local = vsk.names.map((_, j) => {
		if (!world[j]) return quatFromMat(vsk.restLocalRot[j]);
		const p = vsk.parent[j];
		return quatFromMat(p < 0 || !world[p] ? world[j] : mul(T(world[p]), world[j]));
	});
	const yFrom = xsk.restWorldPos[xsk.index.Hips][1], yTo = vsk.restWorldPos[vsk.index.Hips][1];
	const dst = fk(vsk, local, [hips[0], yTo + (hips[1] - yFrom) * (yTo / yFrom), hips[2]]);
	const out = applyArmIk(xsk, vsk, src, dst, ikWeights);
	return worldPalmFrames(canonicalPalmFrames(xsk, vsk, carryRest, src, out), parentPos, parentQuat, scale);
}

// 1. Extended one-hand hold (beyond the shorter VRoid arm reach): without G2 prop floats > 40 mm off visible palm;
// with G2 it sits at 0.00 mm (< 10 mm) from the visible palm!
{
	const scene = {
		frames: 24,
		characters: [{ id: "a", at: [0, 0], heading: 0 }],
		props: [{ id: "phone", at: [-0.15, 1.38, 0.45], size: [0.08, 0.16, 0.015], moves: true }],
	};
	const spec = {
		a: [
			[0, "hold", { prop: "phone", hand: "R", over: 0 }],
			[0, "pose", { R: [-0.15, 0.35, 0.5], aim: { y: [0, 1, 0], z: [0, 0, -1] }, over: 0 }],
		],
	};
	const { clip } = buildClip(spec, scene);
	const prop = clip.props.find(p => p.id === "phone");
	const handMask = extractPropHoldHands(clip, prop, 0);
	assert.ok(handMask && handMask.every(v => v === 2), "phone held by Right hand (bit 2) on every frame");

	const track = clipTrack(clip, 0, { spec });
	const f = 5;
	const worldHands = evalWorldHands(track, f);
	// Grip point on the phone track = skeleton palm at frame f
	const propPos = Array.from(prop.pos.subarray(f * 3, f * 3 + 3));
	const propQuat = Array.from(prop.quat.subarray(f * 4, f * 4 + 4));
	const gripBefore = dist(worldHands.Right.skelPos, worldHands.Right.figPos);
	assert.ok(gripBefore > 0.04, `expected extended reach to leave >40 mm gap without G2, got ${(gripBefore * 1000).toFixed(1)} mm`);

	const delta = heldObjectDelta(worldHands, 2, 1);
	const movedGrip = applyRigidDelta(delta, worldHands.Right.skelPos, worldHands.Right.skelQuat);
	const movedProp = applyRigidDelta(delta, propPos, propQuat);
	const gripAfter = dist(movedGrip.pos, worldHands.Right.figPos);
	assert.ok(gripAfter < 0.01, `expected grip point within 10 mm of visible palm, got ${(gripAfter * 1000).toFixed(2)} mm`);
	// Prop moved by the exact palm delta
	assert.ok(dist(movedProp.pos, propPos) > 0.04, "prop actually shifted into the visible hand");
	console.log(`ok G2 extended hold: grip gap ${(gripBefore * 1000).toFixed(1)} mm -> ${(gripAfter * 1000).toFixed(2)} mm`);
}

// 2. Two-hand carry (handBits === 3): box shifts by average of Left & Right visible palm offsets.
{
	const fakeHands = {
		Left: { skelPos: [0.2, 1.0, 0.5], skelQuat: [0, 0, 0, 1], figPos: [0.2, 1.0, 0.44], figQuat: [0, 0, 0, 1] },
		Right: { skelPos: [-0.2, 1.0, 0.5], skelQuat: [0, 0, 0, 1], figPos: [-0.2, 1.0, 0.46], figQuat: [0, 0, 0, 1] },
	};
	const delta = heldObjectDelta(fakeHands, 3, 1);
	const moved = applyRigidDelta(delta, [0, 1.0, 0.5], [0, 0, 0, 1]);
	assert.ok(dist(moved.pos, [0, 1.0, 0.45]) < 1e-6, `two-hand carry centered between visible palms: ${moved.pos}`);
	console.log("ok G2 two-hand carry: centered between both visible palms");
}

// 3. Pick-up & put-down continuity: no > 10 mm teleportation across hold edges, AND exact track outside held frames.
{
	const F = 24;
	const handTrack = new Uint8Array(F);
	for (let f = 8; f <= 16; f++) handTrack[f] = 2;
	const fakeHands = {
		Right: { skelPos: [0, 1.0, 0.5], skelQuat: [0, 0, 0, 1], figPos: [0, 1.0, 0.475], figQuat: [0, 0, 0, 1] }, // 25 mm shorter reach
	};
	const unreg = registerFigureHands("char-g2", () => fakeHands);
	try {
		const take = { objectTracks: new Map([["cup", { frameCount: F, characterId: "char-g2", hand: handTrack }]]) };
		const positions = [];
		for (let f = 0; f < F; f++) {
			const d = heldTrackDelta("cup", f, take);
			if (f < 8 || f > 16) assert.equal(d, null, `frame ${f} outside hold must return null delta`);
			positions.push(applyRigidDelta(d, [0, 1.0, 0.5], [0, 0, 0, 1]).pos);
		}
		// Exact track outside hold
		assert.deepEqual(positions[7], [0, 1.0, 0.5]);
		assert.deepEqual(positions[17], [0, 1.0, 0.5]);
		// Full attachment in middle of hold
		assert.ok(dist(positions[12], [0, 1.0, 0.475]) < 1e-6, "full attachment in middle of hold");
		// Max single-frame jump across pick-up (7->11) and put-down (13->17) must be < 10 mm (snap would be 25 mm!)
		let maxStep = 0;
		for (let f = 1; f < F; f++) maxStep = Math.max(maxStep, dist(positions[f], positions[f - 1]));
		assert.ok(maxStep < 0.01, `expected < 10 mm max step across pick-up/put-down, got ${(maxStep * 1000).toFixed(1)} mm`);
		// Held from frame 0 has immediate weight 1 (no lag on f=0)
		const fromZero = new Uint8Array(F).fill(2);
		assert.equal(holdEdgeWeight(fromZero, 0), 1, "held from frame 0 starts at weight 1");
		console.log(`ok G2 pick-up/put-down continuity: max step ${(maxStep * 1000).toFixed(1)} mm (< 10 mm vs 25 mm snap), exact outside hold`);
	} finally {
		unreg();
	}
}

// 4. Codec & placedTake round-trip + invalid hand mask rejection.
{
	const F = 8, B = xsk.names.length;
	const rot = new Float32Array(F * B * 4), hips = new Float32Array(F * 3);
	for (let i = 0; i < F * B; i++) rot[i * 4 + 3] = 1;
	const pos = new Float32Array(F * 3), quat = new Float32Array(F * 4);
	for (let f = 0; f < F; f++) quat[f * 4 + 3] = 1;
	const hand = Uint8Array.from([0, 0, 2, 2, 2, 2, 0, 0]);
	const raw = { schema: "cozyclay.take.v3", fps: 24, frameCount: F, rig: TRACK_RIG, bones: xsk.names, rot, hips, objects: { cup: { pos, quat, hand } } };
	const encoded = encodeRawTrack(raw);
	assert.equal(typeof encoded.objects.cup.hand, "string", "objects.cup.hand encoded as base64");
	const decoded = decodeRawTrack(encoded, { model: TRACK_RIG, names: xsk.names });
	assert.deepEqual(Array.from(decoded.objects.cup.hand), Array.from(hand), "objects.cup.hand round-trips");
	const placed = placedTake(decoded);
	assert.deepEqual(Array.from(placed.objects.cup.hand), Array.from(hand), "placedTake preserves objects.cup.hand");
	// Invalid hand byte (> 3) rejected
	const bad = structuredClone(encoded);
	bad.objects.cup.hand = Buffer.from(new Uint8Array(F).fill(5)).toString("base64");
	assert.throws(() => decodeRawTrack(bad, { model: TRACK_RIG, names: xsk.names }), /RAW_TRACK_INVALID: objects\.cup\.hand/);
	// Single-owner track omits holders/holder
	assert.equal("holders" in encoded.objects.cup, false, "single-owner track omits holders");
	assert.equal("holder" in encoded.objects.cup, false, "single-owner track omits holder");
	// Corrupt holder byte (> holders.length) rejected
	const badHolder = structuredClone(encoded);
	badHolder.objects.cup.holders = ["A"];
	badHolder.objects.cup.holder = Buffer.from(new Uint8Array(F).fill(2)).toString("base64");
	assert.throws(() => decodeRawTrack(badHolder, { model: TRACK_RIG, names: xsk.names }), /RAW_TRACK_INVALID: objects\.cup\.holder/);
	console.log("ok G2 codec & placedTake round-trip + validation");
}

// 5. Multi-character cross-shot handoff (A -> B -> A) through sceneObjectTracks + codec + placedTake + heldTrackDelta.
{
	const makeEncoded = (F, handArr) => {
		const B = xsk.names.length, rot = new Float32Array(F * B * 4), hips = new Float32Array(F * 3);
		for (let i = 0; i < F * B; i++) rot[i * 4 + 3] = 1;
		const pos = new Float32Array(F * 3), quat = new Float32Array(F * 4);
		for (let f = 0; f < F; f++) quat[f * 4 + 3] = 1;
		return encodeRawTrack({
			rig: TRACK_RIG, frameCount: F, bones: xsk.names, rot, hips,
			objects: { cup: { pos, quat, hand: Uint8Array.from(handArr) } },
		});
	};
	const scene = { objects: [{ id: "cup", x: 0, y: 0.9, z: 0 }], stage: { characters: [{ id: "A" }, { id: "B" }] } };
	const records = [
		{ shotRow: { startFrame: 0, endFrame: 9 }, data: { tracks: { A: makeEncoded(10, Array(10).fill(2)) } } },
		{ shotRow: { startFrame: 10, endFrame: 29 }, data: { tracks: { B: makeEncoded(20, Array(20).fill(1)) } } },
		{ shotRow: { startFrame: 30, endFrame: 39 }, data: { tracks: { A: makeEncoded(10, Array(10).fill(2)) } } },
	];
	const stitched = sceneObjectTracks(scene, records, 40, xsk);
	const owner = [...stitched.keys()][0];
	const rawCup = stitched.get(owner).cup;
	const B = xsk.names.length, rot = new Float32Array(40 * B * 4), hips = new Float32Array(40 * 3);
	for (let i = 0; i < 40 * B; i++) rot[i * 4 + 3] = 1;
	const encoded = encodeRawTrack({ rig: TRACK_RIG, frameCount: 40, bones: xsk.names, rot, hips, objects: { cup: rawCup } });
	const placed = placedTake(decodeRawTrack(encoded, { model: TRACK_RIG, names: xsk.names }));
	const handsA = { Right: { skelPos: [0, 1, 0], skelQuat: [0, 0, 0, 1], figPos: [0.08, 1, 0], figQuat: [0, 0, 0, 1] } };
	const handsB = { Left: { skelPos: [2, 1, 0], skelQuat: [0, 0, 0, 1], figPos: [2, 1, -0.09], figQuat: [0, 0, 0, 1] } };
	let callsA = 0, callsB = 0;
	const unA = registerFigureHands("A", () => { callsA++; return handsA; });
	const unB = registerFigureHands("B", () => { callsB++; return handsB; });
	try {
		const take = { objectTracks: new Map([["cup", { frameCount: 40, characterId: owner, ...placed.objects.cup }]]) };
		const dA1 = heldTrackDelta("cup", 3, take);
		assert.equal(callsA, 1, "frame 3 (A holds) must query A's visible hand");
		assert.equal(callsB, 0, "frame 3 (A holds) must NOT query B's visible hand");
		assert.ok(Math.abs(dA1.pos[0] - 0.08) < 1e-5, `frame 3 must apply A's +80 mm X delta, got ${dA1.pos}`);
		const dB = heldTrackDelta("cup", 20, take);
		assert.equal(callsB, 1, "frame 20 (B holds) must query B's visible hand");
		assert.ok(Math.abs(dB.pos[2] - -0.09) < 1e-5, `frame 20 must apply B's -90 mm Z delta, got ${dB.pos}`);
		const dA2 = heldTrackDelta("cup", 36, take);
		assert.equal(callsA, 2, "frame 36 (A holds again) must query A's visible hand");
		assert.ok(Math.abs(dA2.pos[0] - 0.08) < 1e-5, `frame 36 must apply A's +80 mm X delta again, got ${dA2.pos}`);
		const w9 = holdEdgeWeight(placed.objects.cup.hand, 9, 3, placed.objects.cup.holder);
		const w10 = holdEdgeWeight(placed.objects.cup.hand, 10, 3, placed.objects.cup.holder);
		assert.ok(w9 < 0.25 && w10 < 0.25, `holder boundary f=9->10 fades smoothly: w9=${w9.toFixed(3)}, w10=${w10.toFixed(3)}`);
		console.log("ok G2 cross-shot handoff A -> B -> A uses each frame's true holder with smooth boundary fade");
	} finally {
		unA(); unB();
	}
}

// 6. Same-shot A -> B handoff through real buildClip + installClip preserves per-frame holder identity.
{
	const scene = {
		frames: 48,
		characters: [
			{ id: "a", at: [0, 0], heading: 0 },
			{ id: "b", at: [0, 0.72], heading: 180 },
		],
		props: [{ id: "cup", at: [-0.12, 1.05, 0.36], size: [0.08, 0.1, 0.08], moves: true }],
	};
	const spec = {
		a: [
			[0, "idle"],
			[0, "hold", { prop: "cup", hand: "R", over: 0 }],
			[0, "pose", { R: [-0.08, 0.12, 0.36], over: 0 }],
			[20, "release", { prop: "cup", hand: "R" }],
		],
		b: [
			[0, "idle"],
			[22, "hold", { prop: "cup", hand: "R", over: 4 }],
		],
	};
	const { clip } = buildClip(spec, scene);
	const installed = {};
	const run = (action, args) => {
		if (action === "motion.v4.install") installed[args.characterId] = args.raw;
		return { affectedIds: [args?.name ?? "cup-obj"] };
	};
	await installClip(clip, run, {
		existing: {
			characters: { a: "char-A", b: "char-B" },
			props: { cup: { id: "obj-cup", x: -0.12, y: 1.0, z: 0.36, rot: 0, group: true } },
		},
		spec,
	});
	const ownerId = Object.keys(installed).find(cid => installed[cid]?.objects?.["obj-cup"]);
	assert.ok(ownerId, "installClip placed obj-cup track on an owner");
	const placed = placedTake(decodeRawTrack(installed[ownerId], { model: TRACK_RIG, names: xsk.names }));
	const cupTrack = placed.objects["obj-cup"];
	assert.ok(cupTrack.holders?.includes("char-A") && cupTrack.holders?.includes("char-B"), `expected both char-A and char-B in holders, got ${JSON.stringify(cupTrack.holders)}`);
	const holderAt = f => cupTrack.holder?.[f] > 0 ? cupTrack.holders[cupTrack.holder[f] - 1] : null;
	assert.equal(holderAt(6), "char-A", "f=6 held by char-A");
	assert.equal(holderAt(38), "char-B", "f=38 held by char-B");
	console.log("ok G2 same-shot A -> B handoff via installClip records both char-A and char-B per frame");
}

console.log("PASS verify-gesture-held-hand");
