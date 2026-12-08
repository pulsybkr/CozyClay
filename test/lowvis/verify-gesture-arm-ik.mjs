#!/usr/bin/env node
// G1: two-bone analytical arm IK for skinned figures with shorter arms than the canonical X Bot skeleton.
// Verifies:
//  1. On contact frames within the figure's reach, figure palm lands within 15 mm of engine palm target without bone stretching.
//  2. On contact frames beyond the figure's reach, the arm extends straight toward the target without stretching bones.
//  3. Smooth fade over CONTACT_FADE frames at contact entry and exit keeps wrist velocity continuous (no single-frame snap).
//  4. Outside contact (more than CONTACT_FADE frames away, or no contacts), output is bit-for-bit identical to plain carryAcross.
//  5. Contact extraction (holds + spec `{ on }` surface targets) and RawTrack codec / placedTake round-trip + invalid rejection.
import assert from "node:assert/strict";
import xBot from "../../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { createSkeleton, fk } from "../../src/motion3/compiler/skeleton.js";
import { add, apply, dist, dot, mul, norm, quatFromMat, sub, T } from "../../src/motion3/compiler/math.js";
import { applyArmIk, CONTACT_FADE, contactWeights, extractHandContacts, palmLocalOffset, reachArm } from "../../src/figure-arm-ik.js";
import { buildClip } from "../../src/lowvis/engine-simple/engine.js";
import { clipTrack, TRACK_RIG } from "../../src/lowvis/studio/take.js";
import { decodeRawTrack, encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { placedTake } from "../../src/motion-v4/track/literal.js";

/** Build a synthetic VRoid-proportioned canonical rig (arms & hands 20% shorter than X Bot, matching real VRoid skins). */
function makeShortArmRig(armRatio = 0.8, handRatio = 0.75) {
	const rig = structuredClone(xBot);
	rig.model = "vroid-short-test";
	const armBones = new Set(["LeftForeArm", "RightForeArm", "LeftHand", "RightHand"]);
	const handBones = /^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)/;
	for (const b of rig.bones) {
		if (armBones.has(b.name)) b.localPos = b.localPos.map(v => v * armRatio);
		else if (handBones.test(b.name)) b.localPos = b.localPos.map(v => v * handRatio);
	}
	// Recompute rest world positions from local offsets
	const skTmp = createSkeleton(rig);
	const rest = fk(skTmp, rig.bones.map(b => b.localQuat), skTmp.restWorldPos[0]);
	for (let i = 0; i < rig.bones.length; i++) rig.bones[i].worldPos = rest.P[i].map(v => v * 100);
	return createSkeleton(rig);
}

/** Run carryAcross-equivalent pose transfer from `from` to `to`, optionally with arm IK weights. */
function carryPose(from, to, quats, hips, weights = null) {
	const src = fk(from, quats, hips);
	const world = to.names.map((name, j) => {
		const i = from.index[name];
		return i === undefined ? null : mul(src.R[i], mul(T(from.restWorldRot[i]), to.restWorldRot[j]));
	});
	const local = to.names.map((_, j) => {
		if (!world[j]) return quatFromMat(to.restLocalRot[j]);
		const p = to.parent[j];
		return quatFromMat(p < 0 || !world[p] ? world[j] : mul(T(world[p]), world[j]));
	});
	const yFrom = from.restWorldPos[from.index.Hips][1], yTo = to.restWorldPos[to.index.Hips][1];
	const dst = fk(to, local, [hips[0], yTo + (hips[1] - yFrom) * (yTo / yFrom), hips[2]]);
	return { src, dst, out: applyArmIk(from, to, src, dst, weights) };
}

const palmPos = (sk, state, side) => {
	const h = sk.index[`${side}Hand`];
	return add(state.P[h], apply(state.R[h], palmLocalOffset(sk, side)));
};

const xsk = createSkeleton(xBot);
const vsk = makeShortArmRig(0.8, 0.75);

// Compile a real clip where the right hand reaches to touch a notebook on a counter (within the 80% arm's reach) at frame 10..20 and returns to rest.
const scene = {
	frames: 36,
	characters: [{ id: "a", at: [0, 0], heading: 0 }],
	props: [
		{ id: "counter", at: [0, 0.54, 0.35], size: [1.0, 1.08, 0.4] },
		{ id: "notebook", at: [-0.08, 1.1, 0.25], size: [0.22, 0.02, 0.16] },
	],
};
const spec = {
	a: [
		[0, "idle", { over: 0 }],
		[6, "pose", { R: { on: "notebook", at: [0, 0.01, 0] }, over: 8 }],
		[22, "pose", { R: "rest", over: 10 }],
	],
};
const { clip } = buildClip(spec, scene);
const track = clipTrack(clip, 0, { spec });
assert.ok(track.contacts instanceof Uint8Array, "clipTrack extracts contacts for spec `{ on }` target");
assert.equal(track.contacts[0], 0, "no contact at frame 0");
assert.equal(track.contacts[14] & 2, 2, "right hand in contact at frame 14 (10 + over 4)");
assert.equal(track.contacts[21] & 2, 2, "right hand still in contact at frame 21");
assert.equal(track.contacts[22] & 2, 0, "right hand contact released at frame 22");

const framePose = f => {
	const B = track.bones.length;
	const quats = Array.from({ length: B }, (_, b) => Array.from(track.rot.subarray((f * B + b) * 4, (f * B + b) * 4 + 4)));
	const hips = Array.from(track.hips.subarray(f * 3, f * 3 + 3));
	return { quats, hips };
};

// 1. Contact frame within figure's reach: plain carryAcross misses by > 40 mm; IK lands palm within 15 mm (actually < 1 mm).
{
	const { quats, hips } = framePose(16);
	const plain = carryPose(xsk, vsk, quats, hips, null);
	const solved = carryPose(xsk, vsk, quats, hips, contactWeights(track.contacts, 16));
	const enginePalm = palmPos(xsk, plain.src, "Right");
	const missBefore = dist(palmPos(vsk, plain.out, "Right"), enginePalm);
	const missAfter = dist(palmPos(vsk, solved.out, "Right"), enginePalm);
	assert.ok(missBefore > 0.04, `expected plain carryAcross to miss by >40 mm on shorter arm, got ${(missBefore * 1000).toFixed(1)} mm`);
	assert.ok(missAfter < 0.015, `expected IK palm within 15 mm, got ${(missAfter * 1000).toFixed(2)} mm`);
	// Bone lengths preserved (no stretching)
	const sh = vsk.index.RightArm, el = vsk.index.RightForeArm, wr = vsk.index.RightHand;
	const upRest = dist(vsk.restWorldPos[sh], vsk.restWorldPos[el]), foRest = dist(vsk.restWorldPos[el], vsk.restWorldPos[wr]);
	const upNow = dist(solved.out.P[sh], solved.out.P[el]), foNow = dist(solved.out.P[el], solved.out.P[wr]);
	assert.ok(Math.abs(upNow - upRest) < 1e-4 && Math.abs(foNow - foRest) < 1e-4, `bone lengths stretched: up=${upNow}/${upRest}, fo=${foNow}/${foRest}`);
	// Hand world orientation preserved
	const handDiff = Math.max(...[0, 1, 2].flatMap(r => [0, 1, 2].map(c => Math.abs(solved.out.R[wr][r][c] - plain.out.R[wr][r][c]))));
	assert.ok(handDiff < 1e-4, `hand world orientation drifted by ${handDiff}`);
	console.log(`ok G1 contact within reach: palm gap ${(missBefore * 1000).toFixed(1)} mm -> ${(missAfter * 1000).toFixed(2)} mm (bones unstretched)`);
}

// 2. Out-of-reach target: arm extends straight toward target without stretching bones.
{
	const shoulder = [0, 1.4, 0], target = [0, 1.4, 0.9], pole = [0, 1.2, 0.2];
	const upperLen = 0.22, foreLen = 0.23;
	const r = reachArm({ shoulder, upperLen, foreLen, target, pole });
	assert.equal(r.clamped, true, "out-of-reach target flagged clamped");
	assert.ok(Math.abs(dist(shoulder, r.elbowPos) - upperLen) < 1e-4, "upper arm unstretched out of reach");
	assert.ok(Math.abs(dist(r.elbowPos, r.wristPos) - foreLen) < 1e-4, "forearm unstretched out of reach");
	const dirToTarget = norm(sub(target, shoulder)), dirToWrist = norm(sub(r.wristPos, shoulder));
	assert.ok(dot(dirToTarget, dirToWrist) > 0.9999, "out-of-reach arm points straight at target");
	console.log(`ok G1 out-of-reach: clamped straight toward target (len ${(dist(shoulder, r.wristPos) * 1000).toFixed(1)} mm / ${((upperLen + foreLen) * 1000).toFixed(1)} mm)`);
}

// 3. Smooth transition at contact entry & exit: IK offset changes smoothly over CONTACT_FADE frames (no single-frame snap).
{
	const wristsPlain = [], wristsFaded = [], wristsSnapped = [];
	const wr = vsk.index.RightHand;
	for (let f = 0; f < clip.frameCount; f++) {
		const { quats, hips } = framePose(f);
		wristsPlain.push(carryPose(xsk, vsk, quats, hips, null).out.P[wr]);
		wristsFaded.push(carryPose(xsk, vsk, quats, hips, contactWeights(track.contacts, f, CONTACT_FADE)).out.P[wr]);
		wristsSnapped.push(carryPose(xsk, vsk, quats, hips, contactWeights(track.contacts, f, 0)).out.P[wr]);
	}
	const deltaStep = (arr, f) => dist(sub(arr[f], wristsPlain[f]), sub(arr[f - 1], wristsPlain[f - 1]));
	const snapEntry = deltaStep(wristsSnapped, 14), fadeEntryMax = Math.max(...[10, 11, 12, 13, 14].map(f => deltaStep(wristsFaded, f)));
	const snapExit = deltaStep(wristsSnapped, 22), fadeExitMax = Math.max(...[22, 23, 24, 25, 26].map(f => deltaStep(wristsFaded, f)));
	assert.ok(fadeEntryMax < snapEntry * 0.45, `entry fade did not smooth IK step: fade ${(fadeEntryMax * 1000).toFixed(1)} mm vs snap ${(snapEntry * 1000).toFixed(1)} mm`);
	assert.ok(fadeExitMax < snapExit * 0.45, `exit fade did not smooth IK step: fade ${(fadeExitMax * 1000).toFixed(1)} mm vs snap ${(snapExit * 1000).toFixed(1)} mm`);
	console.log(`ok G1 smooth fade: entry max IK delta ${(fadeEntryMax * 1000).toFixed(1)} mm (snap ${(snapEntry * 1000).toFixed(1)} mm), exit ${(fadeExitMax * 1000).toFixed(1)} mm (snap ${(snapExit * 1000).toFixed(1)} mm)`);
}

// 4. Bit-for-bit equality outside contact (frame 0..5 and frame 28..35 are > CONTACT_FADE from [14..21]).
{
	for (const f of [0, 1, 5, 28, 35]) {
		const { quats, hips } = framePose(f);
		const w = contactWeights(track.contacts, f, CONTACT_FADE);
		assert.equal(w, null, `frame ${f} must have null weights outside contact`);
		const plain = carryPose(xsk, vsk, quats, hips, null);
		const withIk = carryPose(xsk, vsk, quats, hips, w);
		assert.equal(withIk.out, withIk.dst, `frame ${f}: applyArmIk returns dst reference untouched`);
		assert.deepEqual(withIk.out.P, plain.out.P, `frame ${f}: bit-for-bit P equality outside contact`);
		assert.deepEqual(withIk.out.R, plain.out.R, `frame ${f}: bit-for-bit R equality outside contact`);
	}
	console.log("ok G1 outside contact: bit-for-bit identical to plain carryAcross");
}

// 5. Codec + placedTake round-trip, hold extraction, and invalid rejection.
{
	const encoded = encodeRawTrack(track);
	assert.equal(typeof encoded.contacts, "string", "contacts encoded as base64");
	const decoded = decodeRawTrack(encoded, { model: TRACK_RIG, names: xsk.names });
	assert.deepEqual(Array.from(decoded.contacts), Array.from(track.contacts), "contacts round-trip through codec");
	const placed = placedTake(decoded);
	assert.deepEqual(Array.from(placed.contacts), Array.from(track.contacts), "placedTake preserves contacts");
	// Track without contacts omits the field
	const plainTrack = { ...track, contacts: undefined };
	assert.equal("contacts" in encodeRawTrack(plainTrack), false, "no contacts field when absent");
	// Invalid contacts (> 3) rejected
	const badBytes = Buffer.from(new Uint8Array(track.frameCount).fill(7)).toString("base64");
	assert.throws(() => decodeRawTrack({ ...encoded, contacts: badBytes }, { model: TRACK_RIG, names: xsk.names }), /RAW_TRACK_INVALID: contacts/);
	// Hold contact detection (via clip.holds and handGrips fallback)
	const holdScene = { frames: 16, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [{ id: "cup", at: [-0.2, 1.0, 0.3], size: [0.06, 0.1, 0.06], moves: true }] };
	const holdClip = buildClip({ a: [[0, "hold", { prop: "cup", hand: "R", over: 0 }], [0, "pose", { R: [-0.15, 0.25, 0.3], over: 0 }]] }, holdScene).clip;
	const cHolds = extractHandContacts(holdClip, 0);
	assert.ok(cHolds && cHolds.every(v => (v & 2) === 2), "hold clip marks right hand contact on every frame");
	const noHoldsClip = structuredClone(holdClip);
	delete noHoldsClip.characters[0].holds;
	const cFallback = extractHandContacts(noHoldsClip, 0);
	assert.ok(cFallback && cFallback.some(v => (v & 2) === 2), "handGrips fallback detects thin held prop when clip.holds is absent");
	console.log("ok G1 codec, placedTake, hold & handGrips extraction");
}

console.log("PASS verify-gesture-arm-ik");
