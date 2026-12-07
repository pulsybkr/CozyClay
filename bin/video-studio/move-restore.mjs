// Gives back the camera move the plan asked for to a shot a reframe left still. A corrective frame_shot on a one-key shot
// rewrites that key, and the push or the orbit of timeline.json is gone for good. restorePlannedMoves rebuilds the keys of
// that move from the shot's framing as it now stands, with the amplitudes of computeShotFraming (framing.mjs): a dolly
// starts from the reframed camera, a move round the subject passes through it halfway. Pure: nothing is read or written.
import { FRAMING_PIVOT_Y } from "../../src/shot.js";
import { framingMaker, moveKeyOf, plannedMove } from "./framing.mjs";
import { resolveFocus, wallBoxes } from "./focus.mjs";
import { isFocusShot } from "./shot-kind.mjs";

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const near = (a, b) => Math.abs(num(a) - num(b)) < 1e-6;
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

/** The keys of the planned move from the row's still framing, or { why } when it cannot be given back. */
function restoredKeys(scene, shot, row) {
	const first = row.cameraKeys[0], framing = first.framing;
	const startFrame = num(row.startFrame, first.frame), endFrame = num(row.endFrame, startFrame);
	if (endFrame <= startFrame) return { why: "the shot has no length" };
	const aim = anchorOf(framing, subjectPoints(scene, shot));
	const baseDist = aim ? Math.hypot(framing.pos.x - aim.x, framing.pos.z - aim.z) : 0;
	if (baseDist < 0.2) return { why: "no subject in front of the camera" };
	const azRad = Math.atan2(framing.pos.x - aim.x, framing.pos.z - aim.z);
	const makeFraming = framingMaker({ aim, azRad, baseY: framing.pos.y, fovDeg: framing.fovDeg, obstacles: wallBoxes(scene) });
	const len = endFrame - startFrame + 1;
	const move = plannedMove(moveKeyOf(shot.move), { makeFraming, baseDist, start: framing, frames: len, seed: shot.id, centred: true });
	let kept = false; // the reframed key keeps its id and fields once, where its framing lands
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

/**
 * restorePlannedMoves(project, timeline) -> { project, restored: [shot ids], skipped: [{ id, why }] }: a copy of the
 * project where every shot whose planned move (timeline.shots[].move) is not still but whose camera is (one key, or keys
 * all alike) has the keys of that move again. A rail or follow camera and a camera already moving are left as they are;
 * a shot planned still is not listed. The project given is not changed.
 */
export function restorePlannedMoves(project, timeline) {
	const out = structuredClone(project);
	const planned = new Map((timeline?.shots ?? []).map((shot) => [shot.id, shot]));
	const restored = [], skipped = [];
	for (const scene of out?.scenes?.scenes ?? out?.scenesDocument?.scenes ?? []) {
		for (const row of scene.shotDocument?.shots ?? []) {
			const shot = planned.get(row.id);
			if (!shot || !plansAMove(shot)) continue;
			const keys = Array.isArray(row.cameraKeys) ? row.cameraKeys : [];
			let why = null;
			if (row.camera?.mode && row.camera.mode !== "keys") why = `${row.camera.mode} camera`;
			else if (!keys.length) why = "no camera key";
			else if (keys.some((k) => !sameFraming(k.framing, keys[0].framing))) why = "already moving";
			const result = why ? { why } : restoredKeys(scene, shot, row);
			if (result.why) skipped.push({ id: row.id, why: result.why });
			else {
				row.cameraKeys = result.keys;
				restored.push(row.id);
			}
		}
	}
	return { project: out, restored, skipped };
}
