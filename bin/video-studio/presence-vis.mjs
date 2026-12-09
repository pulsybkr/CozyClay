// Applies per-shot character and object `vis` tracks (Option 3b) onto a scene's stitched or synced motionTakes.
// Keeps `motion-shots.mjs` and `sync-scene.mjs` concise (<= 250 pure LOC).
import xBot from "../../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { decodeRawTrack, encodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { bodyScale, figureOf } from "../../src/lowvis/studio/figure.js";
import { TRACK_RIG } from "../../src/lowvis/studio/take.js";
import { characterVisTrack, objectPresenceVis, resolveSetPresence } from "./presence.mjs";

const BONE_NAMES = xBot.bones.map((b) => b.name);
const BONE_COUNT = BONE_NAMES.length;
const REST_SKEL = { model: TRACK_RIG, names: BONE_NAMES };

/** Rest pose track over `totalFrames` in units of a body of scale `size`. */
export function restTrack(totalFrames, character, size = 1) {
	const rot = new Float32Array(totalFrames * BONE_COUNT * 4);
	const hips = new Float32Array(totalFrames * 3);
	const cx = (Number(character.x) || 0) / size;
	const cy = ((Number(character.y) || 0) + 0.94) / size;
	const cz = (Number(character.z) || 0) / size;
	for (let f = 0; f < totalFrames; f += 1) {
		hips[f * 3] = cx;
		hips[f * 3 + 1] = cy;
		hips[f * 3 + 2] = cz;
		for (let b = 0; b < BONE_COUNT; b += 1) {
			const q = b === 0 ? xBot.bones[0].worldQuat : xBot.bones[b].localQuat;
			const off = (f * BONE_COUNT + b) * 4;
			rot[off] = q[0]; rot[off + 1] = q[1]; rot[off + 2] = q[2]; rot[off + 3] = q[3];
		}
	}
	return { rot, hips };
}

/**
 * Merges `shots[].appears` / `shots[].gone` visibility into `objectTracks` (Map<characterId, { [objId]: track }>).
 * Objects without any motion spec get a vis-only track on the first visible character of the scene.
 */
export function applyObjectPresenceTracks(timeline, scene, objectTracks, totalFrames) {
	const objVis = objectPresenceVis(timeline, scene, totalFrames);
	if (!objVis.size) return objectTracks;
	const chars = (scene.stage?.characters ?? []).filter((c) => !c.hidden);
	const fallbackOwner = chars[0]?.id ?? null;
	for (const [objId, pVis] of objVis) {
		let owner = null;
		for (const [cid, map] of objectTracks) if (map[objId]) { owner = cid; break; }
		owner ??= fallbackOwner;
		if (!owner) continue;
		const bucket = objectTracks.get(owner) ?? objectTracks.set(owner, {}).get(owner);
		const prev = bucket[objId];
		if (!prev) { bucket[objId] = { vis: pVis }; continue; }
		const vis = new Uint8Array(totalFrames);
		for (let f = 0; f < totalFrames; f++) {
			vis[f] = (prev.vis ? prev.vis[f] : 1) && pVis[f] ? 1 : 0;
			if (!vis[f] && prev.hand) { prev.hand[f] = 0; if (prev.holder) prev.holder[f] = 0; }
		}
		bucket[objId] = { ...prev, vis };
	}
	return objectTracks;
}

/**
 * Applies `shots[].present` character vis tracks (and `appears`/`gone` object vis tracks) onto `scene` in place.
 * Preserves existing animation poses/tracks; seeds a rest-pose take for an un-animated character that must be hidden.
 */
export function applyScenePresenceVis(timeline, scene) {
	if (!timeline || !scene) return false;
	const setId = String(scene.id ?? scene.name ?? "").replace(/^set-/, "");
	const resolved = resolveSetPresence(timeline, setId);
	const totalFrames = Math.max(24, Number(scene.shotDocument?.frameCount) || 24);
	const objVis = objectPresenceVis(timeline, scene, totalFrames);
	if (!resolved.hasExplicit && !objVis.size) return false;
	const chars = (scene.stage?.characters ?? []).filter((c) => !c.hidden);
	if (!chars.length) return false;
	const look = figureOf();
	let changed = false;

	const attachVis = (character, vis, extraObjects = null) => {
		const raw = character.motionTake?.spec?.raw;
		if (raw && raw.frames === totalFrames && raw.rig === TRACK_RIG) {
			const dec = decodeRawTrack(raw, REST_SKEL);
			const nextObjects = { ...(dec.objects ?? {}) };
			for (const [oid, oVis] of Object.entries(extraObjects ?? {})) {
				const prev = nextObjects[oid];
				if (!prev) { nextObjects[oid] = { vis: oVis }; continue; }
				const merged = new Uint8Array(totalFrames);
				for (let f = 0; f < totalFrames; f++) merged[f] = (prev.vis ? prev.vis[f] : 1) && oVis[f] ? 1 : 0;
				nextObjects[oid] = { ...prev, vis: merged };
			}
			const next = encodeRawTrack({ ...dec, objects: nextObjects, ...(vis ? { vis } : { vis: undefined }) });
			character.motionTake.spec.raw = next;
			changed = true;
			return;
		}
		if (!vis && (!extraObjects || !Object.keys(extraObjects).length)) return;
		const scale = bodyScale({ ...character, model: TRACK_RIG }, look);
		const { rot, hips } = restTrack(totalFrames, character, scale);
		const objects = Object.fromEntries(Object.entries(extraObjects ?? {}).map(([oid, oVis]) => [oid, { vis: oVis }]));
		character.model = TRACK_RIG;
		character.motionTake = {
			schema: "cozyclay.take.v3", rig: TRACK_RIG, takeId: `${scene.id}:${character.id}`,
			spec: {
				schema: "cozyclay.motion-spec.v1", fps: 24, frames: totalFrames, label: `${scene.name} (presence)`.slice(0, 80),
				raw: encodeRawTrack({
					schema: "cozyclay.take.v3", fps: 24, frameCount: totalFrames, rig: TRACK_RIG, bones: BONE_NAMES,
					rot, hips, objects, ...(Math.abs(scale - 1) > 1e-6 ? { scale } : {}), ...(vis ? { vis } : {}),
				}),
			},
			placement: { position: [Number(character.x) || 0, Number(character.y) || 0, Number(character.z) || 0], yaw: Number(character.rot) || 0 },
			scene: { objects: {} },
		};
		changed = true;
	};

	const extraObjMap = objVis.size ? Object.fromEntries(objVis) : null;
	chars.forEach((character, idx) => {
		const vis = characterVisTrack(timeline, scene, character, totalFrames);
		attachVis(character, vis, idx === 0 ? extraObjMap : null);
	});
	return changed;
}
