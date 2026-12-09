// The 180-degree rule of video_check_shots, by geometry alone (no picture, no judge): two shots that follow each other in
// the cut, in one set, both framing the same two characters, keep the camera on one side of the line between them (the
// action line), or the two seem to swap places on the screen. Always a note, never a fix: crossing can be meant.
// Only the side of the line is read, never the shot itself: sizes, views, heights and angles stay free (the project wants
// varied shots). A cutaway or an insert, an almost on-axis camera (on the line, neither side) and a change of set end the
// reference: the next shot sets it again; a wide shot (EWS, WS) never draws a note and sets the reference (it shows the new
// axis). A shot that does not frame both (a single, a third character) keeps the two-shot reference; its cut with the shot
// just before is read by axis-reverse.mjs (shot / reverse shot, two-shot and single), under the same rules.
// Where: the camera the Studio plays (shot-body.mjs cameraTrack) in the middle of the shot, or at its start and its end
// when it crosses the line during the shot (the crossing is then seen); the characters where their installed take puts
// them at that frame (camera-direction.js castAimPoint, the stage spot without a take). The side is sideOfAxis
// (studio-geometry-facts.js), as the Studio's plan diagram (plan-diagram.js) reads it. Pure: nothing is read or written.
import { castAimPoint } from "../../src/camera-direction.js";
import { shotAspectRatio } from "../../src/shot.js";
import { lineSide, reverseCutNote, speakersOf } from "./axis-reverse.mjs";
import { normalizeSizeKey } from "./framing.mjs";
import { isCharacterShot } from "./shot-kind.mjs";
import { cameraTrack, num, shotCast } from "./shot-body.mjs";

const DEG = Math.PI / 180;
const HEAD_UP = 0.45; // metres from the chest (castAimPoint) to the head's middle, per unit of scale
const EDGE = 1; // a chest or a head whose middle is in the picture (-1..1) is framed
const WIDE = new Set(["EWS", "WS"]);
const SCREEN = { left: "à gauche", right: "à droite" };

// a set's scene, as propIssues (action-props.mjs) finds it
const sceneOf = (scenes, timeline, set) => scenes.find((sc) => sc.id === `set-${set}` || sc.id === set) ?? scenes.find((sc) => sc.name === (timeline.sets?.[set]?.name || set));
const nameOf = (c) => c.subject || c.name || c.id;

/** A world point on the camera's picture ({ x, y }, -1..1 inside), or null behind it. */
function onPicture(cam, p, aspect) {
	const yaw = num(cam.yaw), pitch = num(cam.pitch), roll = num(cam.rollDeg) * DEG;
	const f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
	const r0 = [Math.cos(yaw), 0, -Math.sin(yaw)], u0 = [Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)];
	const r = r0.map((v, k) => v * Math.cos(roll) + u0[k] * Math.sin(roll)), u = u0.map((v, k) => -r0[k] * Math.sin(roll) + v * Math.cos(roll));
	const v = [p.x - cam.pos.x, p.y - cam.pos.y, p.z - cam.pos.z], dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
	const depth = dot(f), tanV = Math.tan((num(cam.fovDeg, 45) * DEG) / 2);
	return depth <= 0.1 ? null : { x: dot(r) / (depth * tanV * aspect), y: dot(u) / (depth * tanV) };
}

const inside = (q) => Boolean(q) && Math.abs(q.x) <= EDGE && Math.abs(q.y) <= EDGE;

/** One frame of a shot: the camera, each visible character's spot, and its picture x when its chest or head is framed. */
function sampleAt(scene, camAt, cast, frame, aspect) {
	const cam = camAt(frame);
	if (!cam?.pos) return null;
	const framed = new Map(), spots = new Map();
	for (const c of cast.characters) {
		if (c.hidden) continue;
		const at = castAimPoint(c.id, frame, cast);
		if (!at) continue;
		spots.set(c.id, { character: c, at });
		const chest = onPicture(cam, at, aspect), head = onPicture(cam, { ...at, y: at.y + HEAD_UP * num(c.scale, 1) }, aspect);
		if (inside(chest) || inside(head)) framed.set(c.id, { character: c, at, x: (inside(head) ? head : chest).x });
	}
	return { frame, cam, framed, spots };
}

/** The camera's side of the line from a to b at a sample: "left", "right" or "on-axis" (null when either is not framed). */
function sideAt(sample, [a, b]) {
	const pa = sample?.framed.get(a), pb = sample?.framed.get(b);
	return pa && pb ? lineSide(pa.at, pb.at, sample.cam.pos) : null;
}

/** The camera at the start, middle and end of a planned shot's row, with what each frame frames. */
function shotSamples(scene, row) {
	const start = Math.round(num(row.startFrame)), end = Math.max(start, Math.round(num(row.endFrame, start)));
	const cast = shotCast(scene, end), camAt = cameraTrack(scene, row, cast), aspect = shotAspectRatio(scene.stage?.shotAspect);
	return [start, Math.round((start + end) / 2), end].map((frame) => sampleAt(scene, camAt, cast, frame, aspect));
}

/** The pair a shot is read on: the two it frames, or the reference's two when it frames them among more; null otherwise. */
function pairOf(sample, ref) {
	const ids = [...(sample?.framed.keys() ?? [])];
	if (ids.length === 2) return ids.sort();
	return ref && ref.pair.every((id) => ids.includes(id)) ? ref.pair : null;
}

/** The shot's side where it enters (compared with the shot before) and where it leaves (the next shot's reference). */
function sidesOf(samples, pair) {
	const [s, m, e] = samples.map((sample) => sideAt(sample, pair));
	if (s && e && s !== e) return { in: s, out: e, inAt: samples[0], outAt: samples[2] };
	return { in: m, out: m, inAt: samples[1], outAt: samples[1] };
}

/** "Katie à gauche et Jacob à droite": the two on the picture of a sample, left first. */
function screenWords(sample, pair) {
	const [a, b] = pair.map((id) => sample.framed.get(id)), [l, r] = a.x <= b.x ? [a, b] : [b, a];
	return `${nameOf(l.character)} ${SCREEN.left} et ${nameOf(r.character)} ${SCREEN.right}`;
}

function sentence(before, after, pair) {
	const names = pair.map((id) => nameOf(after.at.framed.get(id).character)).join(" et ");
	return `${before.shot.id} → ${after.shot.id} : la caméra passe de l'autre côté de la ligne entre ${names} (règle des 180°) : en ${before.shot.id}, ${screenWords(before.at, pair)} de l'image ; en ${after.shot.id}, ${screenWords(after.at, pair)} ; ils semblent échanger leur place. Si ce n'est pas voulu, garde la caméra de ${after.shot.id} du côté de ${before.shot.id} en variant la taille, la vue ou la hauteur (video_frame_shot { size, view, height }) ; pour changer de côté, passe par un insert, un plan large ou un plan sur la ligne (note géométrique, jamais bloquante)`;
}

/**
 * axisIssues(timeline, scenes, { set }?) -> { notes: [French sentences] } for the cuts that cross the action line, read
 * over timeline.shots in their order (the cut). set: only notes whose second shot is in that set (the check runs per set);
 * the shots of other sets still end the reference. A shot that cannot be measured ends it too, with a note. The cut from
 * the shot just before (same set, both character shots) is also read for a shot / reverse shot (axis-reverse.mjs).
 */
export function axisIssues(timeline, scenes, { set = null } = {}) {
	const notes = [];
	let ref = null, prev = null; // ref: { set, pair, side, shot, at }; prev: the shot just before, as reverseCutNote reads it
	for (const shot of timeline?.shots ?? []) {
		if (ref && ref.set !== shot.set) ref = null;
		if (prev && prev.set !== shot.set) prev = null;
		if (!isCharacterShot(shot)) { ref = prev = null; continue; }
		const scene = sceneOf(scenes, timeline, shot.set), row = scene?.shotDocument?.shots?.find((r) => r.id === shot.id);
		if (!row) { ref = prev = null; continue; }
		let samples;
		try { samples = shotSamples(scene, row); } catch (error) {
			if (!set || shot.set === set) notes.push(`${shot.id} : ligne des 180° non mesurée (${String(error?.message ?? error).slice(0, 80)})`);
			ref = prev = null;
			continue;
		}
		const wide = WIDE.has(normalizeSizeKey(shot.size)), told = !wide && (!set || shot.set === set);
		const here = samples[1] && { set: shot.set, shot, at: samples[1], speakers: speakersOf(shot, scene.stage?.characters) };
		const reverse = prev && here && told ? reverseCutNote(prev, here) : null;
		prev = here || null;
		const pair = pairOf(samples[1], ref);
		const sides = pair && sidesOf(samples, pair);
		const crossed = sides && ref && sides.in !== "on-axis" && ref.pair.join("|") === pair.join("|") && ref.side !== sides.in;
		if (crossed && told) notes.push(sentence(ref, { shot, at: sides.inAt }, pair));
		else if (reverse) notes.push(reverse);
		// an on-axis end (or start and end) leaves no reference: the next sided shot sets it again
		if (sides) ref = sides.out === "on-axis" ? null : { set: shot.set, pair, side: sides.out, shot, at: sides.outAt };
	}
	return { notes };
}
