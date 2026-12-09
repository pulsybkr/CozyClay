// The acting character's body and the camera the Studio plays, at any frame of a planned shot, read from the saved
// project alone (no picture, no Studio): shared by the face check (face-view.mjs) and the action check (action-view.mjs).
// The body is the character's take (motionTake.spec.raw, a world-frame take v3: codec.js) through the rig's forward
// kinematics (motion3 fk), in world metres once scaled by the take's scale; the camera is its keys (camera-move.js
// cameraMoveAt) or its rail or follow track (camera-travel.js travelTrack, camera-direction.js), laid once per shot.
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { fk } from "../../src/motion3/compiler/skeleton.js";
import { decodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { placedTake } from "../../src/motion-v4/track/literal.js";
import { characterTakeShown } from "../../src/character-playback.js";
import { castAimPoint } from "../../src/camera-direction.js";
import { travelTrack } from "../../src/camera-travel.js";
import { cameraMoveAt } from "../../src/camera-move.js";
import { shotAspectRatio } from "../../src/shot.js";
import { TIMELINE_FPS } from "../../src/timeline-defaults.js";
import { isCastMember } from "./cast-skins.mjs";

export const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const bodies = new WeakMap();

/** The character's take decoded on its rig: { sk, raw, size, placed } (placed: the take the Studio plays), or null without a raw take. */
export function bodyOf(character) {
	if (bodies.has(character)) return bodies.get(character);
	const encoded = character?.motionTake?.spec?.raw, sk = encoded ? skeletonFor(encoded.rig) : null;
	let body = null;
	if (sk && sk.index.Head !== undefined) {
		const raw = decodeRawTrack(encoded, sk);
		const placed = placedTake(raw, { position: [num(character.x), num(character.y), num(character.z)], yaw: num(character.rot) });
		body = { sk, raw, size: num(encoded.scale, 1), placed };
	}
	bodies.set(character, body);
	return body;
}

/** True when `character` is visible at scene `frame` (not hidden and its take's vis channel is not 0). */
export function characterShownAt(character, frame) {
	if (!character || character.hidden) return false;
	const raw = bodyOf(character)?.raw;
	return raw ? characterTakeShown(raw, frame) : true;
}

/** The posed bones at a scene frame (clamped to the take): { P, R }, P in the take's units (times body.size: metres). */
export function poseAt({ sk, raw }, frame) {
	const B = sk.names.length, f = Math.max(0, Math.min(raw.frameCount - 1, Math.round(frame)));
	const quats = Array.from({ length: B }, (_, b) => Array.from(raw.rot.subarray((f * B + b) * 4, (f * B + b) * 4 + 4)));
	return fk(sk, quats, Array.from(raw.hips.subarray(f * 3, f * 3 + 3)));
}

/** The character a planned shot is about: the visible cast member its subject names, or null. */
export function actingCharacter(scene, shot) {
	if (!shot?.subject) return null;
	return (scene.stage?.characters ?? []).find((c) => !c.hidden && isCastMember(c, shot.subject)) ?? null;
}

/** The scene's cast as camera-direction.js reads it, long enough for the shot ending at `end`. */
export function shotCast(scene, end) {
	const characters = scene.stage?.characters ?? [], rows = scene.shotDocument?.shots ?? [];
	const frameCount = Math.max(end + 1, ...rows.map((r) => Math.round(num(r.endFrame)) + 1), ...characters.map((c) => bodyOf(c)?.raw.frameCount ?? 0));
	return { characters, objects: scene.objects ?? [], shots: rows, frameCount, fps: TIMELINE_FPS, clipOf: (c) => bodyOf(c)?.placed ?? null };
}

/** The camera the Studio plays on `row`: frame -> { pos, yaw, pitch, fovDeg, rollDeg? } or null. A rail or follow camera is the track it lays (once); keys otherwise. */
export function cameraTrack(scene, row, cast) {
	const stage = scene.stage ?? {}, filmback = { sensorId: stage.sensorId, aspectRatio: shotAspectRatio(stage.shotAspect) };
	const laid = (row.camera?.mode ?? "keys") !== "keys"
		? new Map(travelTrack({ shot: row, frameCount: cast.frameCount, fps: TIMELINE_FPS, aimAt: (id, at) => castAimPoint(id, at, cast), filmback, fovDeg: 45 }).map((cam) => [cam.frame, cam]))
		: new Map();
	const anchor = (at) => castAimPoint(row.subjectIds?.[0], at, cast) ?? { x: 0, z: 0 };
	const keyed = Array.isArray(row.cameraKeys) && row.cameraKeys.length;
	return (frame) => laid.get(frame) ?? (keyed ? cameraMoveAt(row.cameraKeys, anchor, frame, filmback) : null);
}
