import { reachShoulders } from "./figure-reach.js";
import { poseDrink } from "./figure-drink.js";
// Play a take v3 on a character's own bones. A take compiled for a built-in body (X Bot, Y Bot) goes straight onto the
// Mixamo bones (motion3/playback.js applyTakeFrame). A take compiled for an imported rig (character-rig.js) drives the
// rig's canonical bones, which the file does not have: each frame is posed on the canonical skeleton (fk), turned into
// the file's own bone rotations by the adapter's bind offsets (motion3/rigs/retarget.js), and written onto the bones
// named in rigImport.sources. Unmapped bones (twists, metacarpals, a root) go back to their bind. A take compiled for a
// built-in body played on an imported character (a body swapped after its motion was made) is first carried across onto
// the adapted rig, bone by bone from rest to rest (carryAcross); both skeletons have the same canonical bones.
// The rig object an imported character reports (imported-character.jsx) holds the file's top joint's parent space at
// canonicalFrame(model): canonical metres = axes x k x raw + shift, in the character's placement frame, as the X Bot's
// centimetre rig root does. Every caller that played takes with applyTakeFrame plays them with this.
import { applyTakeFrame, isTakeV3 } from "./motion3/playback.js";
import { skeletonFor } from "./motion3/rigs/index.js";
import { fk } from "./motion3/compiler/skeleton.js";
import { mul, T, quatFromMat } from "./motion3/compiler/math.js";
import { retargetPose } from "./motion3/rigs/retarget.js";
import { importedRigData, isImportedModel } from "./character-rig.js";
import { poseBody } from "./figure-grasp-body.js";
import { fitGrasp } from "./figure-grasp.js";
import { applyArmIk, contactWeights } from "./figure-arm-ik.js";
import { applyLegIk } from "./figure-leg-ik.js";
import { canonicalPalmFrames } from "./figure-hand-frames.js";
import { cleanElbowPose } from "./figure-elbow.js";
import { applyHandPoses, handCurlsAt } from "./figure-hands.js";

const orders = new WeakMap(), bonesByRig = new WeakMap(), carries = new WeakMap();
const IMPORTED = "imported:"; // the rig root's name before its model id (imported-rig-root.js)

/**
 * A pose of skeleton `from` (local quats by from's bone index, hips in metres) as a pose { P, R } of skeleton `to`, which
 * has the same canonical bones at another rest (an adapted rig against the X Bot's): each bone turns in the world from
 * its own rest as the same bone turns from its rest in `from` (R_to = R_from x T(rest_from) x rest_to). The hips keep
 * their path on the ground and drop or rise from their rest height in proportion to the two rests' hip heights.
 */
export function carryState(from, to, quats, hips, opts = null) {
	let carry = carries.get(to);
	if (carry?.from !== from) {
		const hf = from.index.Hips, ht = to.index.Hips;
		carry = { from, at: to.names.map(name => from.index[name]), rest: to.names.map((name, j) => (from.index[name] === undefined ? null : mul(T(from.restWorldRot[from.index[name]]), to.restWorldRot[j]))),
			yFrom: from.restWorldPos[hf][1], yTo: to.restWorldPos[ht][1] };
		carries.set(to, carry);
	}
	const src = fk(from, quats, hips), world = to.names.map((_, j) => (carry.at[j] === undefined ? null : mul(src.R[carry.at[j]], carry.rest[j])));
	const local = to.names.map((_, j) => {
		if (!world[j]) return quatFromMat(to.restLocalRot[j]);
		const p = to.parent[j];
		return quatFromMat(p < 0 || !world[p] ? world[j] : mul(T(world[p]), world[j]));
	});
	const dst = fk(to, local, [hips[0], carry.yTo + (hips[1] - carry.yFrom) * (carry.yTo / carry.yFrom), hips[2]]);
	const cue = from !== to && opts?.legIk !== false && opts?.grasps?.body?.[opts.graspFrame];
	let out = opts?.legIk === false ? dst : applyLegIk(from, to, src, cue ? poseBody(to, dst, cue, opts.ikWeights, opts.grasps.bend?.[opts.graspFrame] ?? opts.grasps.bend) : dst, opts);
	out = reachShoulders(from, to, src, out, opts?.ikWeights);
	if (opts?.ikWeights) out = applyArmIk(from, to, src, out, opts.ikWeights);
	if (opts?.handCurls) out = applyHandPoses(to, out, opts.handCurls);
	let anchors;
	if (opts?.handCurls && opts.grasps && Number.isInteger(opts.graspFrame)) {
		out = poseDrink(from, to, src, out, opts.grasps.frames[opts.graspFrame], opts.onFaceTarget);
		anchors = canonicalPalmFrames(from, to, carry.rest, src, out);
		if (!opts.anchorsOnly) out = fitGrasp(to, out, opts, from, src, anchors);
	}
	return { carry, src, out, anchors };
}
function carryAcross(from, to, quats, hips, opts = null) { return carryState(from, to, quats, hips, opts).out; }

/** The registered data of an imported model with its retarget plan (registerCastRigs builds it), else null. */
function planFor(model) {
	const data = importedRigData(model);
	return data && data.sk === skeletonFor(model) ? data : null;
}

/** The file's top joint's parent space in the placement frame: { axes (3x3 rows), k (metres per raw unit), shift (m) }. */
export function canonicalFrame(model) {
	const hit = planFor(model);
	return hit && { axes: hit.plan.B, k: hit.plan.k, shift: hit.plan.shift };
}

/** The live bones of `rig` for each raw bone (first object of that name), cached per rig and model. */
function bonesOf(rig, model, sources) {
	const hit = bonesByRig.get(rig);
	if (hit?.model === model) return hit.bones;
	const first = new Map();
	rig.traverse(o => { if (!first.has(o.name)) first.set(o.name, o); });
	const bones = sources.map(name => first.get(name) ?? null);
	bonesByRig.set(rig, { model, bones });
	return bones;
}

/** Puts every bone `rig` has of an imported model back at its bind (the file's own local rotation and offset). */
export function restoreImportedBind(rig, model) {
	const data = importedRigData(model);
	if (!rig || !data) return false;
	bonesOf(rig, model, data.sources).forEach((bone, i) => {
		if (!bone) return;
		bone.quaternion.fromArray(data.raw.bones[i].localQuat);
		bone.position.fromArray(data.raw.bones[i].localPos);
	});
	rig.updateMatrixWorld(true);
	return true;
}

/** True when `take` shows its character at `frame` (absent vis track = always shown). */
export function characterTakeShown(take, frame) {
	const vis = take?.vis;
	if (!vis?.length) return true;
	const f = Math.max(0, Math.min(vis.length - 1, Math.round(frame) || 0));
	return vis[f] !== 0;
}

/**
 * applyTakeFrame for any character: frame `frame` of `take` onto `rig` (see the head of this file). A take of an
 * imported rig that is not registered (its entry was refused) leaves the bones as they are and answers null.
 * A character take with a `vis` channel sets `rig.visible` (0 hidden, 1 shown; VroidSkin / LowvisSkin follow it).
 */
export function playTakeFrame(rig, take, frame) {
	if (rig && take) rig.visible = characterTakeShown(take, frame);
	const own = rig && isTakeV3(take) ? planFor(take.rig) : null;
	// a built-in body's take on an imported character (its body swapped after the motion was made): carried across below
	const hit = own ?? (rig && isTakeV3(take) && !isImportedModel(take.rig) && rig.name?.startsWith(IMPORTED) ? planFor(rig.name.slice(IMPORTED.length)) : null);
	if (!hit) return isImportedModel(take?.rig) ? null : applyTakeFrame(rig, take, frame);
	const { sk } = hit, from = own ? sk : skeletonFor(take.rig), B = take.bones.length, f = Math.max(0, Math.min(take.frameCount - 1, Math.round(frame) || 0));
	let order = orders.get(hit);
	if (order?.bones !== take.bones || order.from !== from) orders.set(hit, order = { bones: take.bones, from, at: from.names.map(name => take.bones.indexOf(name)) });
	const r = take.rot, h = take.hips, quats = order.at.map(b => { const i = (f * B + b) * 4; return b < 0 ? [0, 0, 0, 1] : [r[i], r[i + 1], r[i + 2], r[i + 3]]; });
	const hips = [h[f * 3], h[f * 3 + 1], h[f * 3 + 2]];
	const ikWeights = !own && take.contacts ? contactWeights(take.contacts, f) : null;
	const handCurls = !own && take.handPoses ? handCurlsAt(take.handPoses, f) : null;
	const opts = ikWeights || handCurls ? { ikWeights, handCurls, grasps: take.grasps, graspFrame: f } : null;
	writeImported(rig, hit, own ? fk(sk, quats, hips) : carryAcross(from, sk, quats, hips, opts));
}

/** The canonical pose `state` ({ P, R } of the adapted rig) onto the file's own bones of `rig`. */
function writeImported(rig, hit, state) {
	const pose = retargetPose(hit.plan, state);
	cleanElbowPose(hit, pose.quats);
	bonesOf(rig, hit.sk.model, hit.sources).forEach((bone, i) => {
		if (!bone) return;
		bone.quaternion.fromArray(pose.quats[i] ?? hit.raw.bones[i].localQuat);
		bone.position.fromArray(i === pose.hips.bone ? pose.hips.position : hit.raw.bones[i].localPos);
	});
	rig.updateMatrixWorld(true);
}

/**
 * A pose of the built-in body `from` (its model id; quats: each canonical bone's local rotation in skeletonFor(from)'s
 * order, hips in metres) onto `rig`, the rig root of the imported `model` (a VRoid skin over that body, vroid-skin.jsx).
 * False when the model is not registered.
 */
export function carryPoseOnto(rig, model, from, quats, hips, opts = null) {
	const hit = planFor(model);
	if (!rig || !hit) return false;
	writeImported(rig, hit, carryAcross(skeletonFor(from), hit.sk, quats, hips, opts));
	return true;
}

/** Canonical palm frames `{ Left, Right }` for a carried pose (used by G2 held-object attachment). */
export function carryPoseHands(model, from, quats, hips, opts = null) {
	const hit = planFor(model);
	if (!hit) return null;
	const srcSk = skeletonFor(from), { carry, src, out, anchors } = carryState(srcSk, hit.sk, quats, hips, { ...opts, anchorsOnly: true });
	return anchors ?? canonicalPalmFrames(srcSk, hit.sk, carry.rest, src, out);
}
