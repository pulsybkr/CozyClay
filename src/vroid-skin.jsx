// A character's skin drawn over its Studio rig (character-skin.js): an anime figure from a VRM file stands where the X Bot
// stands and takes its pose at each render, so everything that moves the X Bot (its take, a held object, IK, a pose)
// moves the figure; the X Bot's own meshes hide, as under a lowvis look (lowvis/studio/skin.jsx). The figure hangs beside
// the X Bot's mesh, under the character's placement group, at the character's scale; its bones are the X Bot's local
// rotations carried from rest to rest onto its own skeleton (character-playback.js carryPoseOnto). Its face plays the
// character's expression keys, and its mouth on the lines it says, at the frame being drawn (vrm-face.js; an export's
// frame, not the playhead's). Its soft chains (hair, a hood, a coat's flaps) swing from the body at that frame, afresh at
// each shot's start (vrm-springs.js, spring-clock.js): `shots` are the scene's; `wind` is the set's breath of air on them
// (stage.lighting.wind), `springs` false keeps them stiff, following the body in a block (episode.json springs: false).
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { subscribeToMeshScene } from "./scene-mesh-cache.js";
import { buildImportedRig } from "./imported-rig-root.js";
import { carryPoseHands, carryPoseOnto, characterTakeShown } from "./character-playback.js";
import { contactWeights } from "./figure-arm-ik.js";
import { handCurlsAt } from "./figure-hands.js";
import { registerFigureHands, worldPalmFrames } from "./figure-hand-frames.js";
import { MIDDLE_BIND } from "./lowvis/studio/take.js";
import { sampleAt } from "./sample-at.js";
import { controlBones } from "./motion3/playback.js";
import { skeletonFor } from "./motion3/rigs/index.js";
import { createVrmActing } from "./vrm-acting.js";
import { applyFace, bindFace } from "./vrm-face.js";
import { drawingFrame } from "./motion/playback-frame-store.js";
import { bindSprings, poseSprings } from "./vrm-springs.js";
import { createSpringClock } from "./spring-clock.js";
import { shotAtFrame } from "./cuts.js";

// The skins still waiting for their file, and the figures standing: a renderer captures once every skinned character's
// figure stands (headless-studio.mjs), not only once nothing loads (a skin not mounted yet is not loading either)
const pending = new Set(), shown = new Set();
globalThis.__cozySkinsPending = () => pending.size;
globalThis.__cozySkinsShown = () => shown.size;

const BODY = "x-bot-tpose"; // the Studio rig a skin follows (lowvis/studio/take.js TRACK_RIG)
const CM = 0.01;

export function VroidSkin({ rig, skin, clip = null, faces = null, mouth = null, seed = "", scale = 1, shots = null, wind = 0, springs: sway = true }) {
	const [loaded, setLoaded] = useState(null); // { id, scene }: a scene loaded for another asset is not this skin's
	const assetId = skin?.rigImport?.assetId;
	useEffect(() => (assetId ? subscribeToMeshScene(assetId, scene => setLoaded({ id: assetId, scene })) : undefined), [assetId]);
	const source = loaded?.id === assetId ? loaded.scene : null;
	const figure = useMemo(() => (source ? buildImportedRig(source, skin) : null), [source, skin]);
	const face = useMemo(() => (figure ? bindFace(figure, source?.userData?.vrmFace) : null), [figure, source]);
	const bound = useMemo(() => (figure && sway ? bindSprings(figure, source?.userData?.vrmSprings) : null), [figure, source, sway]);
	// chains let go stand back at rest (stiff again, and bound again from there)
	useEffect(() => () => bound?.rig.chains.flatMap(chain => chain.segments).forEach((seg, i) => bound.joints[i].quaternion.fromArray(seg.rot)), [bound]);
	// a clock of its own for the set's wind: the chains are bound once, at the figure's rest
	const springs = useMemo(() => (bound ? { ...bound, at: createSpringClock(bound.rig, { wind, seed }) } : null), [bound, wind, seed]);
	const invalidate = useThree(state => state.invalidate);
	useEffect(() => {
		if (figure || !assetId) return undefined;
		const token = {};
		pending.add(token);
		return () => pending.delete(token);
	}, [figure, assetId]);

	// the X Bot's meshes hide while the figure shows (a ghost of the rig still draws them: underLook)
	useLayoutEffect(() => {
		if (!rig || !figure) return undefined;
		const hidden = [];
		rig.traverse(node => { if (node.isMesh && node.visible) { node.visible = false; node.userData.underLook = true; hidden.push(node); } });
		invalidate();
		return () => { for (const node of hidden) { node.visible = true; delete node.userData.underLook; } invalidate(); };
	}, [rig, figure, invalidate]);

	useLayoutEffect(() => {
		const parent = rig?.parent;
		if (!parent || !figure) return undefined;
		const holder = new THREE.Group();
		holder.name = "vroid-skin";
		holder.scale.setScalar(scale);
		holder.add(figure);
		parent.add(holder);
		shown.add(holder);
		const body = skeletonFor(BODY), names = body.names, update = holder.updateMatrixWorld;
		const act = createVrmActing(body, { clip, seed, faces, mouth, face: source?.userData?.vrmFace, shots });
		const midIdx = { Left: names.indexOf("LeftHandMiddle1"), Right: names.indexOf("RightHandMiddle1") };
		const pPos = new THREE.Vector3(), pQuat = new THREE.Quaternion(), pScale = new THREE.Vector3();
		const heldFromBones = quats => {
			const out = { Left: 0, Right: 0 };
			for (const side of ["Left", "Right"]) {
				const q = quats[midIdx[side]], b = MIDDLE_BIND[side];
				if (q && b) out[side] = 2 * Math.acos(Math.min(1, Math.abs(q[0] * b[0] + q[1] * b[1] + q[2] * b[2] + q[3] * b[3]))) > 0.65 ? 1 : 0;
			}
			return out;
		};
		const readPose = frame => {
			const { bones, hips } = controlBones(rig, names);
			const quats = bones.map(bone => (bone ? bone.quaternion.toArray() : [0, 0, 0, 1]));
			const at = bones[hips]?.position, hp = at ? [at.x * CM, at.y * CM, at.z * CM] : [0, 1, 0];
			const mf = clip ? sampleAt({ frameCount: clip.frames ?? clip.frameCount, motion: clip }, null, frame).motionFrame : frame;
			const ikWeights = clip?.contacts ? contactWeights(clip.contacts, mf) : null;
			const held = clip?.handPoses ? null : heldFromBones(quats);
			const handCurls = handCurlsAt(clip?.handPoses ?? null, mf, held);
			const acting = act(frame, mf, quats, ikWeights ?? (clip?.contacts ? null : held));
			return { ...acting, hp, opts: { grasps: clip?.grasps, graspFrame: Math.round(mf), ...(ikWeights ? { ikWeights } : {}), handCurls } };
		};
		const unregHands = registerFigureHands(seed, frame => {
			const { quats, hp, opts } = readPose(frame);
			const canonical = carryPoseHands(skin.model, BODY, quats, hp, opts);
			if (!canonical) return null;
			parent.updateWorldMatrix(true, false);
			parent.matrixWorld.decompose(pPos, pQuat, pScale);
			return worldPalmFrames(canonical, [pPos.x, pPos.y, pPos.z], [pQuat.x, pQuat.y, pQuat.z, pQuat.w], scale);
		});
		holder.updateMatrixWorld = function followBody(force) {
			const frame = drawingFrame();
			const mf = clip ? sampleAt({ frameCount: clip.frames ?? clip.frameCount, motion: clip }, null, frame).motionFrame : frame;
			const shown = clip?.vis ? characterTakeShown(clip, mf) : rig.visible !== false;
			holder.visible = shown;
			if (!shown) return update.call(this, force);
			const { quats, hp, opts, weights } = readPose(frame);
			carryPoseOnto(figure, skin.model, BODY, quats, hp, opts);
			applyFace(face, weights);
			const done = update.call(this, force);
			// the chains turn once the body's world matrices are fresh
			poseSprings(springs, frame, shotAtFrame(shots ?? [], frame)?.startFrame ?? null);
			return done;
		};
		invalidate();
		return () => { unregHands(); shown.delete(holder); holder.updateMatrixWorld = update; holder.remove(figure); parent.remove(holder); invalidate(); };
	}, [rig, figure, clip, face, springs, shots, faces, mouth, seed, scale, skin, source, invalidate]);

	useEffect(() => () => figure?.traverse(node => { if (node.isMesh) for (const material of [node.material].flat()) material?.dispose?.(); }), [figure]);
	return null;
}
