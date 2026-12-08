// The face check of video_check_shots, by geometry alone (no picture, no judge): where the acting character's face
// points against where the camera stands. The face is the head bone of the character's take (motionTake.spec.raw, a
// world-frame take v3: codec.js) through the rig's forward kinematics (motion3 fk), its forward the rig's +Z at bind;
// the camera is the one the Studio plays at that frame: its keys (camera-move.js cameraMoveAt) or its rail or follow
// track (camera-travel.js travelTrack, camera-direction.js). Measured on the still's frame and on the shot's start,
// middle and end: a shot is flagged when the face is hidden on the still, or on most of the other three.
// Two angles, both in degrees: turn, the face turned away from the camera on the floor (0 face on, 90 profile, 180 the
// back); bow, the face pointing below the line from the head to the camera (a camera low enough sees a bowed face).
// Pure: the caller gives the parsed scene and the planned shots; nothing is read or written.
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { fk } from "../../src/motion3/compiler/skeleton.js";
import { add, apply, dot, norm, scale, sub, T } from "../../src/motion3/compiler/math.js";
import { decodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { placedTake } from "../../src/motion-v4/track/literal.js";
import { castAimPoint } from "../../src/camera-direction.js";
import { travelTrack } from "../../src/camera-travel.js";
import { cameraMoveAt } from "../../src/camera-move.js";
import { shotAspectRatio } from "../../src/shot.js";
import { TIMELINE_FPS } from "../../src/timeline-defaults.js";
import { isCastMember } from "./cast-skins.mjs";
import { normalizeSizeKey, normalizeViewKey } from "./framing.mjs";
import { isCharacterShot } from "./shot-kind.mjs";

const DEG = 180 / Math.PI;
const STILL_SAMPLE = 0.35; // where in the shot video_stills draws its still (stills.mjs stillTarget)
// Measured on nr8ztv7qdv8 (docs/notes/constats-premier-rendu-local-2026-12-08.md): its three-quarter shots turn 24-41°
// and read well, the shot seen from behind turns 115° on its still; the bowed face nobody could see (S2) points 37° under
// the camera on its still, the readable face of S4 1° (34° at most elsewhere in its shot): BOW_LIMIT sits in that narrow
// gap. A face hidden by its hair or collar while it faces the lens is not seen by this check.
const TURN_LIMIT = 75; // a three-quarter passes, a profile (85-90°) does not
const PROFILE_TURN_LIMIT = 105; // the plan asked for a profile: only a face turned past it is flagged
const BACK = 110; // turned this far, the camera sees the back of the head
const BOW_LIMIT = 36;
const WIDE = new Set(["EWS", "WS"]); // the place is the subject, not a face
const BACK_VIEWS = new Set(["back", "back34l", "back34r"]); // the plan asks for the back (a rear three-quarter, over the shoulder)
const PROFILE_VIEWS = new Set(["sidel", "sider", "side"]);
// An action that says the character shows its back or goes away from us: the back is what the shot is for.
const AWAY = /\bde dos\b|tourne le dos|\bdos (?:à|a|au|aux) |s[’']éloign|s[’']en va\b|\bquitte\b|walks? away|from behind|turns? (?:his|her|their) back/i;

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const bodies = new WeakMap();

/** The character's take decoded on its rig: { sk, raw, size, placed } (placed: the take the Studio plays), or null without a raw take. */
function bodyOf(character) {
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

/** The head's middle and the face's forward (unit) in the world at a scene frame. */
function headAt({ sk, raw, size }, frame) {
	const B = sk.names.length, f = Math.max(0, Math.min(raw.frameCount - 1, Math.round(frame))), head = sk.index.Head;
	const quats = Array.from({ length: B }, (_, b) => Array.from(raw.rot.subarray((f * B + b) * 4, (f * B + b) * 4 + 4)));
	const { P, R } = fk(sk, quats, Array.from(raw.hips.subarray(f * 3, f * 3 + 3)));
	// the rig faces +Z at bind: the face's forward is that direction carried in the head bone's own frame
	const forward = apply(T(sk.restWorldRot[head]), [0, 0, 1]);
	return { pos: scale(add(P[head], apply(R[head], sk.landmarks?.headCentre ?? [0, 0, 0])), size), face: norm(apply(R[head], forward)) };
}

/** The camera the Studio plays at `frame` of `row`: { pos } or null. A rail or follow camera is the track it lays; keys otherwise. */
function cameraAt(scene, row, frame, cast) {
	const stage = scene.stage ?? {}, filmback = { sensorId: stage.sensorId, aspectRatio: shotAspectRatio(stage.shotAspect) };
	if ((row.camera?.mode ?? "keys") !== "keys") {
		const track = travelTrack({ shot: row, frameCount: cast.frameCount, fps: TIMELINE_FPS, aimAt: (id, at) => castAimPoint(id, at, cast), filmback, fovDeg: 45 });
		const sample = track.find((cam) => cam.frame === frame);
		if (sample) return sample;
	}
	const anchor = (at) => castAimPoint(row.subjectIds?.[0], at, cast) ?? { x: 0, z: 0 };
	return Array.isArray(row.cameraKeys) && row.cameraKeys.length ? cameraMoveAt(row.cameraKeys, anchor, frame, filmback) : null;
}

/** The face against the camera at one frame: { frame, turn, bow, angle } in whole degrees, or null without a camera. */
function viewAt(scene, row, character, frame, cast) {
	const cam = cameraAt(scene, row, frame, cast);
	if (!cam?.pos) return null;
	const { pos, face } = headAt(bodyOf(character), frame);
	const toCam = norm(sub([cam.pos.x, cam.pos.y, cam.pos.z], pos));
	const flat = (v) => Math.atan2(v[0], v[2]);
	const turn = Math.hypot(face[0], face[2]) < 1e-3 ? 0 : Math.abs(Math.atan2(Math.sin(flat(toCam) - flat(face)), Math.cos(flat(toCam) - flat(face))));
	const bow = Math.asin(Math.max(-1, Math.min(1, toCam[1]))) - Math.asin(Math.max(-1, Math.min(1, face[1])));
	return { frame, turn: Math.round(turn * DEG), bow: Math.round(bow * DEG), angle: Math.round(Math.acos(Math.max(-1, Math.min(1, dot(face, toCam)))) * DEG) };
}

/** What hides the face at a measured frame: "back", "profile", "bowed" or null; turnLimit: the turn allowed by the plan. */
function hiddenBy(view, turnLimit) {
	if (view.turn >= BACK) return "back";
	// the two angles add up: a face both a little turned and a little bowed can be lost too
	const turned = (view.turn / turnLimit) ** 2, bowed = (Math.max(0, view.bow) / BOW_LIMIT) ** 2;
	if (turned + bowed <= 1) return null;
	return turned >= bowed ? "profile" : "bowed";
}

/** The character a planned shot is about: the visible cast member its subject names, or null. */
function actingCharacter(scene, shot) {
	if (!shot?.subject) return null;
	return (scene.stage?.characters ?? []).find((c) => !c.hidden && isCastMember(c, shot.subject)) ?? null;
}

/** Why a shot's face is not measured ("" when it is): not a character shot, a wide shot, a back the plan or the action asks for. */
function notMeasured(shot) {
	if (!isCharacterShot(shot)) return "plan de coupe";
	if (WIDE.has(normalizeSizeKey(shot.size))) return "plan large";
	if (BACK_VIEWS.has(normalizeViewKey(shot.view))) return "dos demandé par le plan";
	if (AWAY.test(String(shot.action ?? ""))) return "dos demandé par l'action";
	return "";
}

/**
 * The face of one planned shot: { hidden: "back" | "profile" | "bowed" | null, view, views } or null when it is not
 * measured (see notMeasured, no acting character on the stage, no raw take, no camera). frame: the still's frame (else
 * STILL_SAMPLE of the way in); view: the frame the verdict is told on (the still's, else the worst hidden one).
 */
export function shotFace(scene, { shot, row, frame = null }) {
	const character = notMeasured(shot) ? null : actingCharacter(scene, shot);
	if (!character || !row || !bodyOf(character)) return null;
	const start = Math.round(num(row.startFrame)), end = Math.round(num(row.endFrame, start));
	const still = Number.isFinite(frame) ? Math.round(frame) : Math.round(start + (end - start) * STILL_SAMPLE);
	const characters = scene.stage?.characters ?? [], rows = scene.shotDocument?.shots ?? [];
	const frameCount = Math.max(end + 1, ...rows.map((r) => Math.round(num(r.endFrame)) + 1), ...characters.map((c) => bodyOf(c)?.raw.frameCount ?? 0));
	const cast = { characters, objects: scene.objects ?? [], shots: rows, frameCount, fps: TIMELINE_FPS, clipOf: (c) => bodyOf(c)?.placed ?? null };
	const limit = PROFILE_VIEWS.has(normalizeViewKey(shot.view)) ? PROFILE_TURN_LIMIT : TURN_LIMIT;
	const measure = (at) => { const view = viewAt(scene, row, character, at, cast); return view && { ...view, hidden: hiddenBy(view, limit) }; };
	const onStill = measure(still);
	if (!onStill) return null;
	const spread = [start, Math.round((start + end) / 2), end].map(measure).filter(Boolean);
	const worst = spread.filter((v) => v.hidden).sort((a, b) => b.angle - a.angle);
	const view = onStill.hidden ? onStill : worst.length * 2 > spread.length ? worst[0] : onStill;
	return { name: shot.subject, hidden: view.hidden, view, views: [onStill, ...spread] };
}

const SENTENCES = {
	back: (name, v) => `on voit ${name} de dos (visage tourné à ${v.turn}° de la caméra) : on ne voit pas son visage ; place la caméra du côté de son visage`,
	profile: (name, v) => `on voit ${name} de profil (visage tourné à ${v.turn}° de la caméra) : son visage se lit mal ; place la caméra du côté de son visage (de face ou de trois quarts)`,
	bowed: (name, v) => `${name} a la tête baissée (visage ${v.bow}° sous l'axe de la caméra) : on ne voit pas ses yeux ; relève la tête du personnage (motion : son regard plus haut) ou baisse la caméra pour le voir en légère contre-plongée`,
};

/**
 * The French sentences for the planned shots whose acting character's face the camera does not see:
 * items [{ shot (timeline.json), row (the scene's shot row), frame? (the still's) }] -> { fix: [sentences], notes: [sentences] }.
 * A shot that cannot be measured (a broken take) is a note, never a fix: the judge still looks at its picture.
 */
export function faceViewIssues(scene, items) {
	const fix = [], notes = [];
	for (const item of items) {
		try {
			const face = shotFace(scene, item);
			if (face?.hidden) fix.push(`${item.shot.id} : ${SENTENCES[face.hidden](face.name, face.view)} (mesure géométrique, image ${face.view.frame})`);
		} catch (error) {
			notes.push(`${item.shot.id} : visage non mesuré (${String(error?.message ?? error).slice(0, 80)})`);
		}
	}
	return { fix, notes };
}
