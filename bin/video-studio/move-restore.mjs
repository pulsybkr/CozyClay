// Gives back the camera move the plan asked for to a shot a reframe left still. A corrective frame_shot on a one-key shot
// rewrites that key, and the push or the orbit of timeline.json is gone for good. restorePlannedMoves rebuilds the keys of
// that move from the shot's framing as it now stands, with the amplitudes of computeShotFraming (framing.mjs): a dolly
// starts from the reframed camera, a move round the subject passes through it halfway. A rail camera whose dolly barely
// travels (two close marks laid to hold a camera) is still too: its picture is worked out here as the Studio draws it, and
// the shot goes to keys that make its move. Pure: nothing is read or written.
import { FRAMING_PIVOT_Y, focalMmToFov, shotAspectRatio } from "../../src/shot.js";
import { framingMaker, lookAngles, moveKeyOf, plannedMove } from "./framing.mjs";
import { resolveFocus, wallBoxes } from "./focus.mjs";
import { isFocusShot } from "./shot-kind.mjs";

const DEG = Math.PI / 180;
// A rail whose marks span less floor than this is a camera held still, not a travelling: it is given its planned move.
const STILL_RAIL_M = 0.1;
// The tilt the Studio holds a rail camera within (src/camera-follow.js PITCH_LIMIT, src/camera-rail-head.js PITCH_LIMIT_DEG).
const PITCH_LIMIT = 85 * DEG;
// The shortest shot a rail plays in (src/camera-rail-schedule.js RAIL_FOLLOW_MIN_FRAMES): a shorter one shows no rail camera.
const RAIL_MIN_FRAMES = 10;
// How far a rail's cast aim may move during the shot for the keys to hold it where it starts (the Studio turns with it).
const AIM_DRIFT_M = 0.25;

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const near = (a, b) => Math.abs(num(a) - num(b)) < 1e-6;
const clampPitch = (pitch) => Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));
const arc = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const sameFraming = (a, b) =>
	["x", "y", "z"].every((axis) => near(a?.pos?.[axis], b?.pos?.[axis])) && ["yaw", "pitch", "fovDeg", "rollDeg"].every((field) => near(a?.[field], b?.[field]));

/** The points the shot may be about: its focus for a B-roll or an insert, else the visible cast. */
function subjectPoints(scene, shot) {
	if (isFocusShot(shot)) return [resolveFocus(scene, shot).target];
	return (scene.stage?.characters ?? []).filter((c) => !c.hidden).map((c) => ({ x: num(c.x), y: FRAMING_PIVOT_Y * num(c.scale, 1), z: num(c.z) }));
}

/**
 * The point the reframed camera turns round: on its line of sight, as deep as the subject nearest that line (the
 * composition the reframe chose stays). null when no subject is in front of the lens.
 */
function anchorOf(framing, points) {
	const { pos, yaw, pitch, fovDeg } = framing;
	const fwd = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
	const halfView = ((num(fovDeg, 40) / 2 + 8) * Math.PI) / 180;
	let best = null;
	for (const p of points) {
		const v = { x: p.x - pos.x, y: p.y - pos.y, z: p.z - pos.z }, depth = v.x * fwd.x + v.y * fwd.y + v.z * fwd.z;
		const off = Math.acos(Math.min(1, depth / Math.max(1e-9, Math.hypot(v.x, v.y, v.z))));
		if (depth > 0.2 && off < halfView && (!best || off < best.off)) best = { off, depth };
	}
	return best && { x: pos.x + fwd.x * best.depth, y: pos.y + fwd.y * best.depth, z: pos.z + fwd.z * best.depth };
}

/** False for a shot planned still ("static", no move, a word framing.mjs does not move for): asked of a stand-in camera. */
function plansAMove(shot) {
	const probe = framingMaker({ aim: { x: 0, y: 1, z: 0 }, azRad: 0, baseY: 1, fovDeg: 40 });
	return plannedMove(moveKeyOf(shot.move), { makeFraming: probe, baseDist: 3, start: probe(3, 0, 0, 0), seed: shot.id }) !== null;
}

/**
 * The keys of the planned move from the still `framing`, turning round `aim`, or { why } when it cannot be given back.
 * first: the stored key the framing comes from (it keeps its id and fields where the framing lands), or null.
 */
function moveKeys(scene, shot, { startFrame, endFrame, framing, aim, first = null }) {
	if (endFrame <= startFrame) return { why: "the shot has no length" };
	const floor = Math.hypot(framing.pos.x - aim.x, framing.pos.z - aim.z), rise = framing.pos.y - aim.y;
	// looking down (or up) on the aim more than across it: the camera moves along its line of sight (framingMaker slope)
	const steep = Math.abs(rise) > floor;
	if (floor < 1e-3 || (steep ? Math.hypot(floor, rise) : floor) < 0.2) return { why: "no subject in front of the camera" };
	const azRad = Math.atan2(framing.pos.x - aim.x, framing.pos.z - aim.z);
	const placer = framingMaker({ aim, azRad, baseY: framing.pos.y, fovDeg: framing.fovDeg, obstacles: wallBoxes(scene), ...(steep ? { slope: rise / floor } : {}) });
	// the camera's own turn off its aim (a rail head's hand angle, the Studio's tilt limit) and its roll ride every key
	const look = lookAngles(framing.pos, aim), turnYaw = arc(look.yaw, framing.yaw), turnPitch = framing.pitch - look.pitch;
	const turned = Math.abs(turnYaw) > 1e-3 || Math.abs(turnPitch) > 1e-3 || num(framing.rollDeg) !== 0;
	const makeFraming = !turned ? placer : (...args) => {
		const f = placer(...args);
		return { ...f, yaw: f.yaw + turnYaw, pitch: clampPitch(f.pitch + turnPitch), ...(framing.rollDeg ? { rollDeg: framing.rollDeg } : {}) };
	};
	const len = endFrame - startFrame + 1;
	const move = plannedMove(moveKeyOf(shot.move), { makeFraming, baseDist: floor, start: framing, frames: len, seed: shot.id, centred: true });
	let kept = !first; // the stored key keeps its id and fields once, where its framing lands
	const key = (frame, f) => {
		if (f !== framing || kept) return { frame, framing: f };
		kept = true;
		return { ...first, frame, framing: f };
	};
	const keys = [key(startFrame, move.start)];
	for (const m of move.mid ?? []) {
		const frame = startFrame + Math.round(m.t * (len - 1));
		if (frame > keys.at(-1).frame && frame < endFrame) keys.push(key(frame, m.framing));
	}
	keys.push(key(endFrame, move.end));
	return keys.every((k) => sameFraming(k.framing, framing)) ? { why: "the walls leave no room for the move" } : { keys };
}

/** The keys of the planned move from the row's still keyed framing. */
function keyedMove(scene, shot, row) {
	const first = row.cameraKeys[0], framing = first.framing;
	const aim = anchorOf(framing, subjectPoints(scene, shot));
	if (!aim) return { why: "no subject in front of the camera" };
	const startFrame = num(row.startFrame, first.frame);
	return moveKeys(scene, shot, { startFrame, endFrame: num(row.endFrame, startFrame), framing, aim, first });
}

/** The heights a rail's crane marks hold (src/camera-block.js createCameraBlock: without marks, the follow height). */
function craneHeights(camera) {
	const crane = camera.craneHeight;
	const marks = Array.isArray(crane?.points) ? crane.points : Number.isFinite(crane?.start) && Number.isFinite(crane?.end) ? [{ height: crane.start }, { height: crane.end }] : [];
	const heights = marks.filter((mark) => Number.isFinite(mark?.height)).map((mark) => Math.max(0.1, mark.height));
	return heights.length >= 2 ? heights : [num(camera.followCam?.height, 1.6)];
}

/**
 * A character's hips on the floor at each frame from..to, read from the raw take its motion keeps
 * (motionTake.spec.raw, src/motion-v4/track/codec.js: world-frame hips over the track's scale, little-endian Float32 in
 * base64, one row per scene frame); null when it keeps none.
 */
function castPath(character, from, to) {
	const raw = character.motionTake?.spec?.raw;
	if (raw?.schema !== "cozyclay.raw-track.v1" || typeof raw.hips !== "string") return null;
	const bytes = Buffer.from(raw.hips, "base64"), frames = Math.floor(bytes.length / 12), scale = num(raw.scale, 1);
	if (!frames) return null;
	const at = (f) => {
		const i = Math.max(0, Math.min(frames - 1, f)) * 12;
		return { x: bytes.readFloatLE(i) * scale, z: bytes.readFloatLE(i + 8) * scale };
	};
	return Array.from({ length: to - from + 1 }, (_, k) => at(from + k));
}

/**
 * Where a rail camera's aim is on the shot's first frame (from..to: the shot's frames): { point } or { why }. A cast aim is
 * the cast's hips where its raw take puts them on that frame; a character without one is read where it stands on the
 * stage (the motion engine is not run here). The Studio's rail keeps turning to a cast that moves: a cast that goes more
 * than AIM_DRIFT_M during the shot, walks a path or rides an object, or an aim at the chest (a height the take gives), is
 * not given back.
 */
function railAim(scene, aim, from, to) {
	const p = aim?.point;
	if (p) return [p.x, p.y, p.z].every(Number.isFinite) ? { point: { x: p.x, y: p.y, z: p.z } } : { why: "rail camera aimed at an invalid point" };
	const ids = Array.isArray(aim?.ids) ? aim.ids.slice(0, 4) : [];
	if (!ids.length) return { why: "rail camera without an aim: it follows the shot's subject" };
	if (!Number.isFinite(aim.height)) return { why: "rail camera aimed at a chest: its height comes from the take" };
	const cast = ids.map((id) => (scene.stage?.characters ?? []).find((c) => c.id === id));
	if (cast.some((c) => !c)) return { why: "rail camera aimed at an object or at a cast member not on the stage" };
	if (cast.some((c) => c.parent || c.layer?.waypoints?.length)) return { why: "rail camera aimed at a cast member who walks a path or rides an object" };
	const starts = [];
	for (const c of cast) {
		const path = castPath(c, from, to) ?? [{ x: num(c.x), z: num(c.z) }];
		const drift = Math.max(...path.map((q) => Math.hypot(q.x - path[0].x, q.z - path[0].z)));
		if (drift > AIM_DRIFT_M) return { why: `rail camera aimed at ${c.id}, who moves ${drift.toFixed(2)} m in the shot` };
		starts.push(path[0]);
	}
	const mean = (axis) => starts.reduce((sum, q) => sum + q[axis], 0) / starts.length;
	return { point: { x: mean("x"), y: aim.height, z: mean("z") } };
}

/**
 * The still picture of a rail camera that barely travels, as the Studio draws its first frame (src/camera-direction.js
 * shotTrack, src/camera-follow.js buildRailFollowTrack, src/camera-rail-head.js applyRailHead): the dolly on the rail's
 * first mark at the crane height, aimed at the aim (tilt held within 85°), turned by the head's hand angle, with the
 * rail's lens as a vertical field of view on the stage's sensor and picture (src/shot.js focalMmToFov). { framing, aim } or { why }.
 */
function railFraming(scene, row) {
	const camera = row.camera, rail = Array.isArray(camera.cameraRail) ? camera.cameraRail : [];
	if (rail.length < 2 || !rail.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.z))) return { why: "rail camera without a usable rail" };
	const travel = rail.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - rail[i].x, p.z - rail[i].z), 0);
	if (travel >= STILL_RAIL_M) return { why: `rail camera that travels ${travel.toFixed(2)} m` };
	if (travel < 1e-6) return { why: "rail camera on a rail of no length (the Studio follows the subject)" };
	const heights = craneHeights(camera);
	if (Math.max(...heights) - Math.min(...heights) > 1e-3) return { why: "rail camera that cranes" };
	if (camera.craneHeight?.points?.some((mark) => mark?.yawDeg || mark?.pitchDeg)) return { why: "rail camera turned by its crane marks" };
	if (camera.railFollow) return { why: "rail camera on a timed range (railFollow)" };
	if (camera.followCam?.railStartMode === "nearest") return { why: "rail camera that starts nearest its subject" };
	if (camera.aimTake) return { why: "rail camera with a recorded aim" };
	if (camera.head?.follow === false) return { why: "rail camera holding an angle of its own" };
	if (!(num(camera.focalMm) > 0)) return { why: "rail camera without a lens of its own" };
	if (num(row.endFrame) - num(row.startFrame) + 1 < RAIL_MIN_FRAMES) return { why: "shot too short for a rail" };
	const aim = railAim(scene, camera.aim, Math.round(num(row.startFrame)), Math.round(num(row.endFrame)));
	if (aim.why) return aim;
	const pos = { x: rail[0].x, y: heights[0], z: rail[0].z }, look = lookAngles(pos, aim.point), stage = scene.stage ?? {};
	const framing = {
		pos,
		yaw: look.yaw + num(camera.head?.yawDeg) * DEG,
		pitch: clampPitch(clampPitch(look.pitch) + num(camera.head?.pitchDeg) * DEG),
		fovDeg: focalMmToFov(camera.focalMm, stage.sensorId, shotAspectRatio(stage.shotAspect)) / DEG,
		...(num(camera.rollDeg) ? { rollDeg: num(camera.rollDeg) } : {}),
	};
	return { framing, aim: aim.point };
}

/** Why the row's camera keeps what it does, or the keys of its planned move. */
function restoredMove(scene, shot, row) {
	const mode = row.camera?.mode ?? "keys";
	if (mode === "rail") {
		const rail = railFraming(scene, row);
		if (rail.why) return rail;
		const startFrame = num(row.startFrame);
		return moveKeys(scene, shot, { startFrame, endFrame: num(row.endFrame, startFrame), framing: rail.framing, aim: rail.aim });
	}
	if (mode !== "keys") return { why: `${mode} camera` };
	const keys = Array.isArray(row.cameraKeys) ? row.cameraKeys : [];
	if (!keys.length) return { why: "no camera key" };
	if (keys.some((k) => !sameFraming(k.framing, keys[0].framing))) return { why: "already moving" };
	return keyedMove(scene, shot, row);
}

/**
 * restorePlannedMoves(project, timeline) -> { project, restored: [shot ids], skipped: [{ id, why }] }: a copy of the
 * project where every shot whose planned move (timeline.shots[].move) is not still but whose camera is (one key, keys all
 * alike, or a rail under STILL_RAIL_M that neither cranes nor follows a range) has the keys of that move again; a rail
 * shot goes to keys, its other camera fields kept. A follow camera, a longer rail and a camera already moving are left
 * as they are; a shot planned still is not listed. The project given is not changed.
 */
export function restorePlannedMoves(project, timeline) {
	const out = structuredClone(project);
	const planned = new Map((timeline?.shots ?? []).map((shot) => [shot.id, shot]));
	const restored = [], skipped = [];
	for (const scene of out?.scenes?.scenes ?? out?.scenesDocument?.scenes ?? []) {
		for (const row of scene.shotDocument?.shots ?? []) {
			const shot = planned.get(row.id);
			if (!shot || !plansAMove(shot)) continue;
			const result = restoredMove(scene, shot, row);
			if (result.why) {
				skipped.push({ id: row.id, why: result.why });
				continue;
			}
			if (row.camera?.mode === "rail") row.camera = { ...row.camera, mode: "keys" };
			row.cameraKeys = result.keys;
			restored.push(row.id);
		}
	}
	return { project: out, restored, skipped };
}
