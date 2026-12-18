#!/usr/bin/env node
// Video Studio Lot 7 (Pieds B) — VRM leg grounding & 2-bone leg IK (src/figure-leg-ik.js + src/character-playback.js).
// Verifies seated grounding, kneeling hip+shin grounding, standing invariance, airborne invariance, transition
// continuity, arm-IK + leg-IK compatibility, and (when present locally) real episodes h99, 0jjs-v3, and ep-77.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import xBot from "../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { createSkeleton, fk } from "../src/motion3/compiler/skeleton.js";
import { add, apply, dist, dot, mul, norm, quatFromMat, sub, T } from "../src/motion3/compiler/math.js";
import { applyArmIk, palmLocalOffset } from "../src/figure-arm-ik.js";
import { applyLegIk, footSolePoints, footSoleY, LEG_CONTACT_FADE, legContactWeights, reachLeg } from "../src/figure-leg-ik.js";
import { carryPoseHands } from "../src/character-playback.js";
import { registerCastRigs } from "../src/character-rig.js";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { clipTrack } from "../src/lowvis/studio/take.js";
import { readProjectDocument } from "../src/project.js";
import { bodyOf } from "../bin/video-studio/shot-body.mjs";
import { feetIssues } from "../bin/video-studio/feet-check.mjs";

const xsk = createSkeleton(xBot);

/** Build a synthetic VRoid-proportioned canonical skeleton (audit § 4B boys: hips x0.968, thigh x0.876, shin x1.025, ankle 12.2 cm). */
function makeVrmRig() {
	const rig = structuredClone(xBot);
	rig.model = "vroid-leg-ik-test";
	const byName = Object.fromEntries(rig.bones.map(b => [b.name, b]));
	for (const s of ["Left", "Right"]) {
		byName[`${s}Leg`].localPos = byName[`${s}Leg`].localPos.map(v => v * 0.876);
		byName[`${s}Foot`].localPos = byName[`${s}Foot`].localPos.map(v => v * 1.025);
		byName[`${s}ForeArm`].localPos = byName[`${s}ForeArm`].localPos.map(v => v * 0.80);
		byName[`${s}Hand`].localPos = byName[`${s}Hand`].localPos.map(v => v * 0.80);
	}
	const tmp = createSkeleton(rig);
	const base = fk(tmp, rig.bones.map(b => b.localQuat), tmp.restWorldPos[0]);
	const dy = 0.122 - base.P[tmp.index.LeftFoot][1]; // lift so rest ankle = 12.2 cm, rest sole = 0
	const grounded = fk(tmp, rig.bones.map(b => b.localQuat), [base.P[0][0], base.P[0][1] + dy, base.P[0][2]]);
	for (let i = 0; i < rig.bones.length; i++) rig.bones[i].worldPos = grounded.P[i].map(v => v * 100);
	rig.bones[0].localPos = grounded.P[0].map(v => v * 100);
	const toeYCm = grounded.P[tmp.index.LeftToeBase][1] * 100;
	rig.landmarks.sole = { ball: toeYCm, tip: toeYCm - 0.6, heel: [5.1, 0.5] };
	return createSkeleton(rig);
}

const vsk = makeVrmRig();

function carryPose(from, to, quats, hips, opts = null) {
	const src = fk(from, quats, hips);
	const yF = from.restWorldPos[from.index.Hips][1], yT = to.restWorldPos[to.index.Hips][1];
	const world = to.names.map((n, j) => {
		const i = from.index[n];
		return i === undefined ? null : mul(src.R[i], mul(T(from.restWorldRot[i]), to.restWorldRot[j]));
	});
	const local = to.names.map((_, j) => {
		if (!world[j]) return quatFromMat(to.restLocalRot[j]);
		const p = to.parent[j];
		return quatFromMat(p < 0 || !world[p] ? world[j] : mul(T(world[p]), world[j]));
	});
	const dst = fk(to, local, [hips[0], yT + (hips[1] - yF) * (yT / yF), hips[2]]);
	let out = opts?.legIk === false ? dst : applyLegIk(from, to, src, dst, opts);
	if (opts?.ikWeights) out = applyArmIk(from, to, src, out, opts.ikWeights);
	return { src, dst, out };
}

function framePose(track, f) {
	const B = track.bones.length, cf = Math.max(0, Math.min(track.frameCount - 1, f));
	const quats = Array.from({ length: B }, (_, b) => Array.from(track.rot.subarray((cf * B + b) * 4, (cf * B + b) * 4 + 4)));
	const hips = Array.from(track.hips.subarray(cf * 3, cf * 3 + 3));
	return { quats, hips };
}

const minSole = (sk, st) => Math.min(footSoleY(sk, st, "Left"), footSoleY(sk, st, "Right"));
const assertBonesUnstretched = (sk, st, tag) => {
	for (const s of ["Left", "Right"]) {
		const u = sk.index[`${s}UpLeg`], l = sk.index[`${s}Leg`], f = sk.index[`${s}Foot`];
		const th0 = dist(sk.restWorldPos[u], sk.restWorldPos[l]), sh0 = dist(sk.restWorldPos[l], sk.restWorldPos[f]);
		assert.ok(Math.abs(dist(st.P[u], st.P[l]) - th0) < 1e-4, `${tag} ${s} thigh stretched`);
		assert.ok(Math.abs(dist(st.P[l], st.P[f]) - sh0) < 1e-4, `${tag} ${s} shin stretched`);
	}
};

// 1. reachLeg unit test + LEG_CONTACT_FADE temporal mask
{
	assert.equal(LEG_CONTACT_FADE, 5);
	const r = reachLeg({ hip: [0, 0.9, 0], thighLen: 0.39, shinLen: 0.45, target: [0, 0.12, 0.25], pole: [0, 0.5, 0.4] });
	assert.equal(r.clamped, false);
	assert.ok(Math.abs(dist([0, 0.9, 0], r.kneePos) - 0.39) < 1e-4);
	assert.ok(Math.abs(dist(r.kneePos, r.anklePos) - 0.45) < 1e-4);
	assert.ok(dist(r.anklePos, [0, 0.12, 0.25]) < 1e-4);
	const far = reachLeg({ hip: [0, 0.9, 0], thighLen: 0.39, shinLen: 0.45, target: [0, -0.5, 0], pole: [0, 0.5, 0.3] });
	assert.equal(far.clamped, true);
	assert.ok(dot(norm(sub(far.anklePos, [0, 0.9, 0])), [0, -1, 0]) > 0.9999);
	const sp = footSolePoints(vsk, fk(vsk, vsk.names.map((_, j) => quatFromMat(vsk.restLocalRot[j])), vsk.restWorldPos[0]), "Left");
	assert.ok(Math.abs(sp.ball[1]) < 0.002, `rest ball at 0: ${sp.ball[1]}`);
	const restSrc = fk(xsk, xsk.names.map((_, j) => quatFromMat(xsk.restLocalRot[j])), xsk.restWorldPos[0]);
	const mask = Uint8Array.from([0, 0, 0, 0, 0, 0, 3, 3, 3]);
	const w0 = legContactWeights(xsk, restSrc, { legContacts: mask, frame: 0 });
	const w3 = legContactWeights(xsk, restSrc, { legContacts: mask, frame: 3 });
	const w6 = legContactWeights(xsk, restSrc, { legContacts: mask, frame: 6 });
	assert.equal(w0.Left, 0);
	assert.ok(w3.Left > 0.2 && w3.Left < 0.8, `temporal fade at d=3: ${w3.Left}`);
	assert.equal(w6.Left, 1);
	console.log("ok P53.1 reachLeg + footSolePoints + LEG_CONTACT_FADE temporal fade");
}

// 2. Seated, Standing, Kneeling, Continuity, and Arm-IK compatibility on compiled lowvis clips
{
	const scene = {
		frames: 96,
		characters: [{ id: "a", at: [0, 0], heading: 0 }],
		props: [
			{ id: "chair", at: [0, 0.23, -0.34], size: [0.46, 0.46, 0.46] }, // the feet 7 cm in front of it: feet within 5 cm step out first (seat-feet.js, lot M1)
			{ id: "cup", at: [-0.14, 0.90, 0.32], size: [0.07, 0.10, 0.07], moves: true },
		],
	};
	const sitClip = buildClip({ a: [[0, "idle", { over: 0 }], [6, "sit", { on: "chair", over: 16 }], [30, "hold", { prop: "cup", hand: "R", over: 0 }], [30, "pose", { R: [-0.12, 0.15, 0.35], over: 8 }]] }, scene).clip;
	const sitTrack = clipTrack(sitClip, 0);

	// 2a. Standing (frame 2): sole unchanged within 0 ± 0.5 cm
	const st = carryPose(xsk, vsk, ...Object.values(framePose(sitTrack, 2)));
	assert.ok(Math.abs(minSole(vsk, st.dst)) < 0.005, `standing before=${minSole(vsk, st.dst)}`);
	assert.ok(Math.abs(minSole(vsk, st.out)) < 0.005, `standing after=${minSole(vsk, st.out)}`);

	// 2b. Seated (frame 26): improves from -3..-6 cm to 0 ± 0.5 cm without stretching bones
	const se = carryPose(xsk, vsk, ...Object.values(framePose(sitTrack, 26)));
	const sitBefore = minSole(vsk, se.dst), sitAfter = minSole(vsk, se.out);
	assert.ok(sitBefore < -0.025, `expected seated sink < -2.5 cm before IK, got ${(sitBefore * 100).toFixed(2)} cm`);
	assert.ok(Math.abs(sitAfter) <= 0.005, `expected seated sole 0 ± 0.5 cm after IK, got ${(sitAfter * 100).toFixed(2)} cm`);
	assertBonesUnstretched(vsk, se.out, "seated");

	// 2c. Seated + Arm IK compatibility (frame 42): palm within < 5 mm AND feet grounded
	const sa = carryPose(xsk, vsk, ...Object.values(framePose(sitTrack, 42)), { ikWeights: { Left: 0, Right: 1 } });
	const palmOf = (sk, s) => add(s.P[sk.index.RightHand], apply(s.R[sk.index.RightHand], palmLocalOffset(sk, "Right")));
	const palmErrSit = dist(palmOf(vsk, sa.out), palmOf(xsk, sa.src));
	assert.ok(palmErrSit < 0.005, `seated arm+leg IK palm error ${(palmErrSit * 1000).toFixed(2)} mm >= 5 mm`);
	assert.ok(Math.abs(minSole(vsk, sa.out)) <= 0.005);

	// 2d. Kneeling + transition continuity + Arm IK compatibility
	const kneelScene = { frames: 96, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [{ id: "bouquet", at: [-0.14, 0.72, 0.34], size: [0.1, 0.18, 0.1], moves: true }] };
	const kneelClip = buildClip({
		a: [
			[0, "idle", { over: 0 }],
			[8, "kneel", { over: 24 }],
			[40, "hold", { prop: "bouquet", hand: "R", over: 0 }],
			[40, "pose", { R: [-0.10, 0.14, 0.30], over: 8 }],
			[60, "stand", { over: 24 }],
		],
	}, kneelScene).clip;
	const kneelTrack = clipTrack(kneelClip, 0);
	const kn = carryPose(xsk, vsk, ...Object.values(framePose(kneelTrack, 38)));
	const knFootBefore = minSole(vsk, kn.dst), knFootAfter = minSole(vsk, kn.out);
	const knKneeBefore = kn.dst.P[vsk.index.LeftLeg][1] - kn.src.P[xsk.index.LeftLeg][1];
	const knKneeAfter = kn.out.P[vsk.index.LeftLeg][1] - kn.src.P[xsk.index.LeftLeg][1];
	assert.ok(knKneeBefore > 0.04, `expected kneeling knee float > 4 cm before IK, got ${(knKneeBefore * 100).toFixed(2)} cm`);
	assert.ok(Math.abs(knKneeAfter) <= 0.01, `expected kneeling knee within 1 cm of engine after IK, got ${(knKneeAfter * 100).toFixed(2)} cm`);
	assert.ok(knFootBefore > 0.035, `expected kneeling foot float > 3.5 cm before IK, got ${(knFootBefore * 100).toFixed(2)} cm`);
	assert.ok(Math.abs(knFootAfter) <= 0.01, `expected kneeling foot 0 ± 1 cm after IK, got ${(knFootAfter * 100).toFixed(2)} cm`);
	assertBonesUnstretched(vsk, kn.out, "kneeling");

	// Kneeling + Arm IK compatibility (frame 52): palm stays < 5 mm even after hip lowering
	const ka = carryPose(xsk, vsk, ...Object.values(framePose(kneelTrack, 52)), { ikWeights: { Left: 0, Right: 1 } });
	const palmErrKneel = dist(palmOf(vsk, ka.out), palmOf(xsk, ka.src));
	assert.ok(palmErrKneel < 0.005, `kneeling arm+leg IK palm error ${(palmErrKneel * 1000).toFixed(2)} mm >= 5 mm`);

	// Continuity across stand -> kneel -> stand: no single-frame IK discontinuity > 2.5 cm
	let prevDelta = null, maxJump = 0;
	for (let f = 0; f < kneelTrack.frameCount; f++) {
		const res = carryPose(xsk, vsk, ...Object.values(framePose(kneelTrack, f)));
		const dFoot = sub(res.out.P[vsk.index.LeftFoot], res.dst.P[vsk.index.LeftFoot]);
		const dKnee = sub(res.out.P[vsk.index.LeftLeg], res.dst.P[vsk.index.LeftLeg]);
		if (prevDelta) maxJump = Math.max(maxJump, dist(dFoot, prevDelta.dFoot), dist(dKnee, prevDelta.dKnee));
		prevDelta = { dFoot, dKnee };
	}
	assert.ok(maxJump < 0.018, `discontinuous jump across kneel transition: ${(maxJump * 100).toFixed(2)} cm`);

	// 2e. Airborne (hips raised +14 cm): foot untouched (< 1 mm, exact dst reference)
	const { quats: rq, hips: rh } = framePose(sitTrack, 2);
	const air = carryPose(xsk, vsk, rq, [rh[0], rh[1] + 0.14, rh[2]]);
	assert.equal(air.out, air.dst, "airborne pose returns dst reference untouched");
	console.log(`ok P53.2 seated ${(sitBefore * 100).toFixed(1)}->${(sitAfter * 100).toFixed(2)}cm | kneel foot ${(knFootBefore * 100).toFixed(1)}->${(knFootAfter * 100).toFixed(2)}cm knee ${(knKneeBefore * 100).toFixed(1)}->${(knKneeAfter * 100).toFixed(2)}cm | arm+leg palm ${(palmErrKneel * 1000).toFixed(2)}mm | maxJump ${(maxJump * 100).toFixed(2)}cm`);
}

// 3. Real episodes verification (when present in workspace; gracefully skipped in CI where episodes/ is untracked)
const checkReal = (slug, sceneId, charName, frame, check) => {
	const path = `episodes/${slug}/project.cclayproject`;
	if (!existsSync(path)) return false;
	const { project } = readProjectDocument(readFileSync(path, "utf8"));
	const sc = project.scenesDocument.scenes.find(s => s.id === sceneId);
	const c = sc.stage.characters.find(ch => (ch.subject || ch.name || "").toLowerCase() === charName.toLowerCase());
	const body = bodyOf(c), to = createSkeleton(c.skin.adaptedRig);
	const { quats, hips } = framePose(body.placed, frame);
	const res = carryPose(body.sk, to, quats, hips);
	check({ sc, c, to, from: body.sk, quats, hips, ...res });
	return true;
};

let realRan = 0;
if (checkReal("h99oryz_7_g", "set-salon", "Katie", 196, ({ to, dst, out }) => {
	assert.ok(minSole(to, dst) < -0.04, "h99 Katie seated sinks > 4 cm before IK");
	assert.ok(Math.abs(minSole(to, out)) <= 0.005, `h99 Katie seated after IK=${minSole(to, out)}`);
})) realRan++;
if (checkReal("0jjs-00fzwo-v3", "set-chambre_noe", "Noé", 20, ({ sc, to, dst, out }) => {
	assert.ok(minSole(to, dst) < -0.04, "0jjs-v3 Noé seated sinks > 4 cm before IK");
	assert.ok(Math.abs(minSole(to, out)) <= 0.005, `0jjs-v3 Noé seated after IK=${minSole(to, out)}`);
	assert.deepEqual(feetIssues(sc).findings, [], "feetIssues reports 0 findings on Noé seated after leg IK");
})) realRan++;
if (checkReal("ep-7707761003336895775", "set-impasse", "noah", 33, ({ sc, c, to, from, quats, hips, src, dst, out }) => {
	const kneeBefore = dst.P[to.index.LeftLeg][1] - src.P[from.index.LeftLeg][1];
	const kneeAfter = out.P[to.index.LeftLeg][1] - src.P[from.index.LeftLeg][1];
	assert.ok(kneeBefore > 0.05 && Math.abs(kneeAfter) <= 0.005, `ep77 Noah knee ${kneeBefore} -> ${kneeAfter}`);
	assert.ok(Math.abs(minSole(to, out)) <= 0.01, `ep77 Noah kneeling sole after IK=${minSole(to, out)}`);
	assert.deepEqual(feetIssues(sc).findings, [], "feetIssues reports 0 findings on ep77 impasse after leg IK");
	// Verify character-playback.js carryPoseHands runs applyLegIk by default and honors opts.legIk = false
	const reg = registerCastRigs([c.skin])[0];
	const handsOn = carryPoseHands(reg.model, "x-bot-tpose", quats, hips);
	const handsOff = carryPoseHands(reg.model, "x-bot-tpose", quats, hips, { legIk: false });
	assert.ok(handsOff.Left.figPos[1] - handsOn.Left.figPos[1] > 0.04, "carryPoseHands lowers kneeling hands with hips by default");
})) realRan++;
console.log(`PASS verify-video-studio-p53 (synthetic + ${realRan} real episodes verified)`);
