// The 180-degree rule over a cut between shots that do not both frame the two characters, for axis-check.mjs: a shot
// of A without B then a shot of B without A (champ-contrechamp), or a shot of the two then a shot of one of them (or the
// reverse). The line between A and B only means something when the two are in an exchange, so the cut is read only:
// - shot / reverse shot: when they answer each other (A has a line, says, in the first shot and B in the second) or look
//   at each other (each one's face, from its installed take, else its stage rotation, within 45° of the other at the
//   middle of its own shot);
// - two-shot and single: when both shots carry a line of A or B (the same dialogue). A look alone is not enough there.
// Then each camera, in the middle of its shot, must stand on the same side of the A-B line (sideOfAxis, the characters
// where they are at that frame, framed or not), and the two eyelines must point to opposite edges of the picture (A
// toward B, then B toward A). Only the side is read: sizes, views and heights stay free. Pure: nothing is read or written.
import { sideOfAxis } from "../../src/studio-geometry-facts.js";
import { isCastMember } from "./cast-skins.mjs";
import { headAt } from "./face-view.mjs";
import { bodyOf, num } from "./shot-body.mjs";

const DEG = Math.PI / 180;
// Seen from the middle of the two, a camera within this angle of the line (its extension on either side) is on-axis: it
// films one character over or behind the other, and screen left and right mean nothing. An over-the-shoulder stands at
// 15-25° and is sided.
const ON_AXIS_DEG = 10;
const LOOK_DEG = 45; // a face turned within this angle of the other character looks at it
const EDGE_WORD = { right: "droite", left: "gauche" };
const nameOf = (c) => c.subject || c.name || c.id;

/** The camera's side of the line a->b (world spots): "left", "right" or "on-axis" (within ON_AXIS_DEG of the line, or null spots). */
export function lineSide(a, b, camPos) {
	const side = sideOfAxis(a, b, camPos);
	if (!side || side === "on-axis") return "on-axis";
	const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, ax = b.x - a.x, az = b.z - a.z, len = Math.hypot(ax, az);
	const cx = camPos.x - mid.x, cz = camPos.z - mid.z, along = Math.abs(cx * ax + cz * az) / len, across = Math.abs(az * cx - ax * cz) / len;
	return Math.atan2(across, along) < ON_AXIS_DEG * DEG ? "on-axis" : side;
}

/** The ids of the scene characters a shot gives a line (its says: { <cast name>: line }). */
export function speakersOf(shot, characters = []) {
	const says = shot?.says && typeof shot.says === "object" && !Array.isArray(shot.says) ? Object.keys(shot.says) : [];
	return new Set(characters.filter((c) => says.some((name) => isCastMember(c, name))).map((c) => c.id));
}

/** The character's facing on the floor at a frame ({ x, z }): its take's face, else its stage rotation (the rig faces +Z). */
function facingAt(character, frame) {
	const body = bodyOf(character);
	if (body) {
		const { face } = headAt(body, frame);
		if (Math.hypot(face[0], face[2]) > 1e-3) return { x: face[0], z: face[2] };
	}
	const yaw = num(character.rot) * DEG;
	return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

/** Whether `id` looks at `other` at a sample: its face within LOOK_DEG of the other's spot, and of no one else's more
 * closely (two who both look at a third standing behind one of them do not look at each other). */
function looksAt(sample, id, other) {
	const me = sample.spots.get(id), f = facingAt(me.character, sample.frame);
	const off = (to) => { const dx = to.at.x - me.at.x, dz = to.at.z - me.at.z; return Math.abs(Math.atan2(f.x * dz - f.z * dx, f.x * dx + f.z * dz)); };
	const angle = off(sample.spots.get(other));
	return angle <= LOOK_DEG * DEG && [...sample.spots].every(([k, to]) => k === id || k === other || off(to) > angle);
}

/** The picture edge ("right" | "left") a look from `from` toward `to` points to, on a sample's camera. */
function edgeOf(sample, from, to) {
	const a = sample.spots.get(from).at, b = sample.spots.get(to).at, yaw = num(sample.cam.yaw);
	return (b.x - a.x) * Math.cos(yaw) - (b.z - a.z) * Math.sin(yaw) >= 0 ? "right" : "left";
}

/** The pairs a cut is read on: [a, b, kind, who] (who: the character whose eyeline is followed in each shot). */
function candidates(before, after) {
	const fb = [...before.at.framed.keys()], fa = [...after.at.framed.keys()], out = [];
	const onlyB = fb.filter((id) => !fa.includes(id)), onlyA = fa.filter((id) => !fb.includes(id)), both = fb.filter((id) => fa.includes(id));
	for (const a of onlyB) for (const b of onlyA) out.push([a, b, "reverse", [a, b]]);
	for (const x of both) for (const y of [...onlyB, ...onlyA]) out.push([x, y, "single", [x, x]]);
	return out.filter(([a, b]) => [before, after].every((s) => s.at.spots.has(a) && s.at.spots.has(b)));
}

/** Whether a and b are in an exchange over the cut (see the header). */
function related(before, after, [a, b, kind]) {
	if (kind === "reverse") return (before.speakers.has(a) && after.speakers.has(b)) || (looksAt(before.at, a, b) && looksAt(after.at, b, a));
	return [before, after].every((s) => s.speakers.has(a) || s.speakers.has(b));
}

function sentence(before, after, [a, b, kind, [w1, w2]], [e1, e2]) {
	const name = (id) => nameOf(before.at.spots.get(id).character), P = before.shot.id, Q = after.shot.id, other = (id) => name(id === a ? b : a);
	const looks = kind === "reverse"
		? `en ${P}, ${name(w1)} regarde vers la ${EDGE_WORD[e1]} de l'image (vers ${other(w1)}) ; en ${Q}, ${name(w2)} regarde aussi vers la ${EDGE_WORD[e2]} : ils ont l'air de ne pas se parler`
		: `en ${P}, ${name(w1)} regarde vers la ${EDGE_WORD[e1]} de l'image (vers ${other(w1)}) ; en ${Q}, vers la ${EDGE_WORD[e2]} : ${other(w1)} semble avoir changé de place`;
	const what = kind === "reverse" ? "champ-contrechamp de part et d'autre" : "la caméra passe de l'autre côté";
	return `${P} → ${Q} : ${what} de la ligne entre ${name(a)} et ${name(b)} (règle des 180°) : ${looks}. Si ce n'est pas voulu, garde la caméra de ${Q} du côté de ${P}, où chacun regarde vers l'autre bord, en variant la taille, la vue ou la hauteur (video_frame_shot { size, view, height }) ; pour changer de côté, passe par un insert, un plan large ou un plan sur la ligne (note géométrique, jamais bloquante)`;
}

/**
 * reverseCutNote(before, after) -> a French note, or null: before and after are two shots in a row of one set, each
 * { shot, at: its middle sample ({ frame, cam, framed, spots }), speakers: speakersOf }. The first related pair whose
 * cameras stand on both sides of their line (neither on it) and whose eyelines then point the wrong way is told.
 */
export function reverseCutNote(before, after) {
	for (const pair of candidates(before, after)) {
		if (!related(before, after, pair)) continue;
		const [a, b, kind, [w1, w2]] = pair, [lo, hi] = [a, b].sort();
		const sides = [before, after].map((s) => lineSide(s.at.spots.get(lo).at, s.at.spots.get(hi).at, s.at.cam.pos));
		if (sides.includes("on-axis") || sides[0] === sides[1]) continue;
		const edges = [edgeOf(before.at, w1, w1 === a ? b : a), edgeOf(after.at, w2, w2 === a ? b : a)];
		// a reverse shot reads wrong when both look to one edge, a two-shot and its single when the one look flips
		if ((kind === "reverse") === (edges[0] === edges[1])) return sentence(before, after, pair, edges);
	}
	return null;
}
