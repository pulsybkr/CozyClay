// The action check of video_check_shots, by geometry alone (no picture, no judge, no network): is the planned action
// done, where the camera sees it? Measured on SAMPLES frames spread over each scene shot, from the acting character's
// take and the camera the Studio plays (shot-body.mjs), against the object the action is done to (action-target.mjs):
// - the hand far from that object (more than REACH_MM at the closest the shot comes): a fix;
// - the body in a piece of furniture (deeper than INSIDE_MM; not the seat it sits on, not the action's own object): a fix;
// - the head out of the picture at the contact, or on more than OUT_SHARE of the shot once an entrance at its start or an
//   exit at its end that the action says is left out: a fix;
// - the chest bent past BEND_DEG, the contact after LATE_SHARE of the shot: notes;
// - on every scene shot with a character, an object held or riding a hand further than HOLD_MM from its palm: a fix
//   (held-reach.mjs).
// Only scene shots with a subject and an action are measured: never a cutaway, an insert or a shot without a character.
// The plan's size, view and move stand: no sentence asks for a closer or centred shot; a close-up on the face (CU, ECU)
// has no hand to show, an over-the-shoulder shot may cut the head it looks past. Pure: nothing is read or written.
import { normalizeSizeKey } from "./framing.mjs";
import { isCharacterShot } from "./shot-kind.mjs";
import { actingCharacter, bodyOf, cameraTrack, num, poseAt, shotCast } from "./shot-body.mjs";
import { actionObjects, boxDistance, furnitureOf, inObject, objectAt, sidesOf } from "./action-target.mjs";
import { heldReachLines } from "./held-reach.mjs";
import { add, apply, scale } from "../../src/motion3/compiler/math.js";
import { shotAspectRatio } from "../../src/shot.js";

export const REACH_MM = 150; // the hand's nearest point that far from the object's surface: the action is not done
export const INSIDE_MM = 50; // a body that far into a piece of furniture
export const OUT_SHARE = 0.25; // the head out of the picture on more than this share of the measured frames
export const BEND_DEG = 45; // the chest this far from upright (a note)
export const LATE_SHARE = 2 / 3; // the contact this late in the shot (a note)
export const SAMPLES = 12; // frames measured per shot, the first and the last included
const STILL_SAMPLE = 0.35; // where video_stills draws a shot's still by default (stills.mjs stillTarget)
const CONTACT_SLACK = 0.03; // the contact: the first measured frame within this of the closest the hand comes (metres)
const SEAT_FEET_M = 0.2; // a foot this high over a seat's base rests on it (lying, kneeling on it)
const DEG = 180 / Math.PI;
const FACE_SIZES = new Set(["CU", "ECU"]);
const OVER_SHOULDER = /\bots\b|over.the.shoulder|par-dessus l['’]épaule|amorce/i;
export const ENTERS = /\b(?:r?entr(?:e|ent))\b|\barriv|surgi|appara[iî]|débarqu|travers(?:e|ent)\s+(?:la|une|le|un)\s+(?:porte|seuil|entr[eé]e)|franch(?:it|issent)\b|pass(?:e|ent)\s+la\s+porte|\benters?\b|\barriv(?:es?|ing)\b|comes? in|steps? through|bursts? through/i;
export const LEAVES = /\bsort(?:ent)?\b|s[’']éloign|s[’']en va|\bquitt|\bpart(?:ent)?\b|dispara[iî]|\bleaves?\b|\bexits?\b|walks? away|goes? away/i;
const BENDS = /pench|baiss|inclin|ramass|accroupi|agenouill|à genoux|allong|couch|tomb|chut|bascul|effondr|s[’']écroul|bends?\b|bows?\b|leans?\b|kneel|crouch|lies? down|picks? up|falls?\b/i;
// the wrist and the knuckles: the palm, which holds and leans (the fingers are a few centimetres more, inside REACH_MM)
const HAND_POINTS = ["Hand", "HandMiddle1", "HandIndex1"].flatMap((bone) => [`Left${bone}`, `Right${bone}`]);
const TRUNK = [["Hips", 0.12], ["Spine", 0.12], ["Spine1", 0.12], ["Spine2", 0.12], ["Neck", 0.06]]; // bone, radius of the body around it (metres)
const HEAD_RADIUS = 0.1;

/** The picture's coordinates of a world point for a camera ({ x, y } in -1..1 inside), or null behind it. */
function onPicture(cam, point, aspect) {
	const yaw = num(cam.yaw), pitch = num(cam.pitch), roll = num(cam.rollDeg) / DEG;
	const f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
	const r0 = [Math.cos(yaw), 0, -Math.sin(yaw)], u0 = [Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)];
	const r = r0.map((v, k) => v * Math.cos(roll) + u0[k] * Math.sin(roll)), u = u0.map((v, k) => -r0[k] * Math.sin(roll) + v * Math.cos(roll));
	const v = [point[0] - cam.pos.x, point[1] - cam.pos.y, point[2] - cam.pos.z], dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
	const depth = dot(f), tanV = Math.tan((num(cam.fovDeg, 45) / DEG) / 2);
	return depth <= 0.05 ? null : { x: dot(r) / (depth * tanV * aspect), y: dot(u) / (depth * tanV) };
}

/** Is the body seated on `row` at that frame: hips over its footprint (or about to be: within `margin`), no foot standing on the floor inside it. */
function seatedOn(row, at, hips, feet, margin) {
	const [w, , d] = sidesOf(row), over = (p, m) => { const [x, , z] = inObject(p, at); return Math.abs(x) <= w / 2 + m && Math.abs(z) <= d / 2 + m; };
	return over(hips, margin) && feet.every((p) => !over(p, 0) || p[1] - at.y >= SEAT_FEET_M);
}

/** One measured frame: the hand's distance to the action's objects, the deepest furniture, the head on the picture, the chest's bend. */
function sampleAt(ctx, frame) {
	const { body, cam, aspect, targets, furniture, cast } = ctx, { sk, size } = body, { P, R } = poseAt(body, frame);
	const at = (name) => (sk.index[name] === undefined ? null : P[sk.index[name]].map((v) => v * size));
	const onHead = (mark) => scale(add(P[sk.index.Head], apply(R[sk.index.Head], mark ?? [0, 0, 0])), size), head = onHead(sk.landmarks?.headCentre);
	const hands = HAND_POINTS.map(at).filter(Boolean);
	const reach = targets ? Math.min(...targets.flatMap((row) => { const place = objectAt(row, frame, cast); return hands.map((p) => Math.max(0, boxDistance(p, row, place))); })) : null;
	const trunk = [...TRUNK.map(([name, radius]) => [at(name), radius * size]).filter(([p]) => p), [head, HEAD_RADIUS * size]];
	const feet = ["LeftFoot", "RightFoot"].map(at).filter(Boolean);
	let inside = { depth: 0, row: null };
	for (const row of furniture) {
		const place = objectAt(row, frame, cast);
		if (seatedOn(row, place, at("Hips"), feet, TRUNK[0][1] * size)) continue;
		const depth = Math.max(...trunk.map(([p, radius]) => radius - boxDistance(p, row, place)));
		if (depth > inside.depth) inside = { depth, row };
	}
	// the head is out when its middle is out of the picture; a close-up may cut the top of the skull (its mouth will do) or
	// frame the hands at work instead of the face (a wrist will do)
	const marks = ctx.close ? [head, onHead(sk.landmarks?.mouth), at("LeftHand"), at("RightHand")].filter(Boolean) : [head];
	const camera = cam(frame), seen = camera?.pos ? marks.map((p) => onPicture(camera, p, aspect)) : null;
	const inPicture = (p) => p && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1;
	const chest = [0, 1, 2].map((k) => at("Neck")[k] - at("Spine")[k]);
	return { frame, reach, inside, out: seen ? !seen.some(inPicture) : null, bend: Math.acos(Math.max(-1, Math.min(1, chest[1] / Math.hypot(...chest)))) * DEG };
}

/** The scene frames measured on a shot row: SAMPLES spread over it, the first and the last included. */
const sampleFrames = (row) => {
	const start = Math.round(num(row.startFrame)), end = Math.max(start, Math.round(num(row.endFrame, start))), count = Math.min(SAMPLES, end - start + 1);
	return [...new Set(Array.from({ length: count }, (_, i) => Math.round(start + ((end - start) * i) / Math.max(1, count - 1))))];
};

/** Why a shot's action is not measured ("" when it is): not a character's scene shot, no subject, no action. */
const notMeasured = (shot) => (!isCharacterShot(shot) ? "plan de coupe" : !shot.subject ? "sans sujet" : !String(shot.action ?? "").trim() ? "sans action" : "");

/**
 * The action of one planned shot measured on its frames, or null when it is not measured (see notMeasured, no acting
 * character on the stage, no raw take, no row): { name, target: { rows, from } | null, samples, contact, start, end, at }.
 * at: the frames asked for besides (measured the same way, counted by no rule).
 */
export function shotAction(scene, { shot, row, motion = null }, { at = [] } = {}) {
	const character = notMeasured(shot) ? null : actingCharacter(scene, shot), body = character && bodyOf(character);
	if (!body || !row) return null;
	const start = Math.round(num(row.startFrame)), end = Math.max(start, Math.round(num(row.endFrame, start)));
	const cast = shotCast(scene, end), target = actionObjects(scene, shot, character, start, end, { motion });
	const own = new Set(target?.rows ?? []);
	const ctx = { body, cast, close: FACE_SIZES.has(normalizeSizeKey(shot.size)), cam: cameraTrack(scene, row, cast), aspect: shotAspectRatio(scene.stage?.shotAspect), targets: target?.rows ?? null, furniture: furnitureOf(scene).filter((r) => !own.has(r)) };
	const samples = sampleFrames(row).map((frame) => sampleAt(ctx, frame));
	const nearest = target ? Math.min(...samples.map((s) => s.reach)) : null;
	const contact = target && target.mode !== "toward" && nearest !== null && nearest * 1000 <= REACH_MM ? samples.find((s) => s.reach <= nearest + CONTACT_SLACK) : null;
	return { name: shot.subject, target, samples, nearest, contact, start, end, at: at.map((frame) => sampleAt(ctx, frame)) };
}

/**
 * The frame a shot's still is drawn at for its action (stills.mjs), else null: the contact, when the hand is not
 * already on its object at the default still (a third of the way in, which keeps its cached still).
 */
export function actionMoment(scene, shot, row, planned = null) {
	try {
		const third = planned ?? Math.round(num(row?.startFrame) + (num(row?.endFrame) - num(row?.startFrame)) * STILL_SAMPLE);
		const m = shotAction(scene, { shot, row }, { at: [third] });
		return m?.contact && m.at[0].reach > m.nearest + CONTACT_SLACK ? m.contact.frame : null;
	} catch { return null; }
}

const cm = (metres) => `${Math.round(metres * 100)} cm`;
const share = (m, frame) => Math.round((100 * (frame - m.start)) / Math.max(1, m.end - m.start));
const objectName = (target) => target.rows.map((r) => `« ${r.name || r.id} »`).slice(0, 2).join(" ou ");
const SOURCE = { plan: "accessoire déclaré par le plan", prise: "objet visé par la prise", action: "objet nommé par l'action" };

/** Indices of `out` (boolean per sample) that are not a leading entrance or trailing exit declared by `action`.
 *  A shot whose subject is never seen in frame at all (every sample out) has no valid entrance or exit: every index counts. */
export function unexpectedOut(out, action) {
	if (!out.length) return [];
	if (out.every(Boolean)) return out.map((_, i) => i);
	let first = 0, last = out.length - 1;
	if (ENTERS.test(String(action ?? ""))) while (first < out.length && out[first]) first++;
	if (LEAVES.test(String(action ?? ""))) while (last >= first && out[last]) last--;
	return out.map((flag, i) => (flag && i >= first && i <= last ? i : -1)).filter((i) => i >= 0);
}

/** The head out of the picture that counts: the measured frames out, less an entrance the action says at the start and an exit at the end. */
function outFrames(m, action) {
	return unexpectedOut(m.samples.map((s) => s.out === true), action).map((i) => m.samples[i]);
}

/** The French lines of one measured shot: { fix, notes }. */
function shotLines(shot, m) {
	const fix = [], notes = [], id = shot.id, who = m.name, size = normalizeSizeKey(shot.size), action = String(shot.action ?? "");
	const plan = [shot.size, shot.view, shot.move].filter(Boolean).join(", ");
	if (m.target && !FACE_SIZES.has(size)) {
		const name = objectName(m.target);
		if (m.target.mode === "toward") {
			const startDist = m.samples[0].reach, endDist = m.samples.at(-1).reach;
			if (m.nearest * 1000 > REACH_MM && endDist >= startDist - 0.05) {
				fix.push(`${id} : ${who} doit tendre la main vers ${name}, mais sa main ne s'en rapproche pas (${cm(startDist)} au début, ${cm(endDist)} à la fin) : anime le bras de ${who} en direction de ${name} dès le premier tiers du plan`);
			}
		} else if (m.nearest * 1000 > REACH_MM) {
			const best = m.samples.find((s) => s.reach === m.nearest);
			fix.push(`${id} : la main de ${who} reste à ${cm(m.nearest)} de ${name} au plus près (${SOURCE[m.target.from]}, image ${best.frame}) : l'action n'est pas réalisée ; place ${who} à portée de bras de l'objet (moins de 0,5 m entre l'épaule et l'objet, déplace le meuble qui prend la place), vise l'objet par son nom dans le mouvement (la main sur ${name}), et fais arriver le contact dans le premier tiers du plan, puis tiens-le`);
		}
	}
	const deepest = m.samples.reduce((a, s) => (s.inside.depth > a.inside.depth ? s : a), m.samples[0]);
	if (deepest.inside.depth * 1000 > INSIDE_MM) {
		const name = `« ${deepest.inside.row.name || deepest.inside.row.id} »`;
		fix.push(`${id} : le corps de ${who} entre de ${cm(deepest.inside.depth)} dans ${name} (image ${deepest.frame}) : déplace ${who} hors du meuble, ou déplace le meuble gênant ; s'il doit s'y asseoir, assieds-le dessus (motion : sit sur ${name}, les pieds devant le siège)`);
	}
	const out = OVER_SHOULDER.test(String(shot.view ?? "")) ? [] : outFrames(m, action);
	const atContact = m.contact && out.includes(m.contact);
	if (atContact || out.length > OUT_SHARE * m.samples.length) {
		fix.push(`${id} : la tête de ${who} sort du cadre ${atContact ? `au moment du contact (image ${m.contact.frame}) et ` : ""}sur ${out.length} des ${m.samples.length} images mesurées (images ${out.map((s) => s.frame).join(", ")}) : déplace la caméra pour garder sa tête dans l'image pendant tout le plan, en gardant la taille, la vue et le mouvement prévus du plan (${plan || "ceux du plan"}) ; ou garde ${who} dans le champ prévu`);
	}
	const bent = m.samples.reduce((a, s) => (s.bend > a.bend ? s : a), m.samples[0]);
	if (bent.bend > BEND_DEG && !BENDS.test(action)) notes.push(`${id} : ${who} a le buste plié à ${Math.round(bent.bend)}° (image ${bent.frame}) : si ce n'est pas voulu, place-le plus près de l'objet de son action au lieu de plier le buste`);
	if (m.contact && share(m, m.contact.frame) > LATE_SHARE * 100) notes.push(`${id} : le contact avec ${objectName(m.target)} n'arrive qu'à ${share(m, m.contact.frame)} % du plan (image ${m.contact.frame}) : avance le moment clé dans le premier tiers du plan, puis tiens-le`);
	return { fix, notes };
}

/**
 * The French lines for the planned shots whose action is not done where the camera sees it:
 * items [{ shot (timeline.json), row (the scene's shot row) }] -> { fix: [sentences], notes: [sentences] }.
 * A shot that cannot be measured (a broken take) is a note, never a fix.
 */
export function actionViewIssues(scene, items) {
	const fix = [], notes = [];
	for (const item of items) {
		try {
			const m = shotAction(scene, item), lines = m ? shotLines(item.shot, m) : { fix: [], notes: [] };
			if (item.row) lines.fix.push(...heldReachLines(scene, item, sampleFrames(item.row)));
			fix.push(...lines.fix.map((line) => `${line} (mesure géométrique)`));
			notes.push(...lines.notes);
		} catch (error) {
			notes.push(`${item.shot.id} : action non mesurée (${String(error?.message ?? error).slice(0, 80)})`);
		}
	}
	return { fix, notes };
}
