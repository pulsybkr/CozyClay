// What closes the horizon of each shot of an open-air set, measured from the shot's own camera on the saved scene (no
// picture, no judge). The set check (open-air.mjs) counts tall things far from the action over the whole set: four
// buildings behind one side, or a haze, passed it, while the cameras that looked the other way showed bare asphalt
// under a bare sky (kh-match, 18/12: a clubhouse and a fence on one side of the parking, nothing anywhere else).
//
// Two measures per shot, from its first camera key (pos, yaw, pitch, fovDeg: room-bounds.mjs cameraFrustums):
// - open: the share of the frame's width where the horizon is open. One ray per column, along the horizon row, rising
//   RISE above it: a column is closed when that ray meets a thing (a box of the set taller than LOW), at any distance.
//   A thing that does not rise RISE above the eye line at its distance (a car hood, a far hedge) leaves the horizon open.
//   Characters do not close it (the background behind them is what is judged); a haze does not either, by day.
// - empty: the share of the picture that is bare sky or bare ground (a ray that meets nothing, or the ground more than
//   NEAR_FEET from every character), on a COLS x ROWS grid of rays.
// A wide shot (EWS, WS, MWS) whose horizon is open on more than MAX_OPEN of its width is a fix; a closer one a note. A
// night look is not measured (the dark hides the far distance), nor a shot whose horizon is out of the frame (a camera
// looking down at the ground or up at the sky). Pure: nothing is read or written.
import { objectSize } from "../../src/object-size.js";
import { normalizeSizeKey } from "./framing.mjs";
import { cameraFrustums } from "./room-bounds.mjs";

export const MAX_OPEN = 0.6; // share of the frame's width: past this, the background of a wide shot is mostly bare sky over bare ground
const RISE = Math.tan((2 * Math.PI) / 180); // 2° above the eye line: about 4 % of a 9:16 frame's height, enough to read as a skyline
const LOW = 0.3; // metres: a thing lower than this is ground (a kerb, a road, a lawn)
const NEAR_FEET = 2.5; // metres: the ground this close to a character is the place they stand, not empty ground
const COLUMNS = 24, COLS = 12, ROWS = 20;
const WIDE = new Set(["EWS", "WS", "MWS"]);
const DEG = Math.PI / 180;
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const pct = (share) => `${Math.round(share * 100)} %`;

/** The boxes of the set: { x, z, cos, sin, hx, hz, y0, y1 } in metres, yaw only; lights, hidden and attached objects left out. */
function sceneBoxes(objects = []) {
	const boxes = [];
	for (const o of objects) {
		if (!o || o.hidden || o.renderer === "light" || o.parent || o.attach) continue;
		const size = objectSize(o), yaw = num(o.rot) * DEG;
		const h = o.renderer === "plane" ? 0.01 : Math.abs(num(size.height, 1));
		boxes.push({ id: o.id, x: num(o.x), z: num(o.z), cos: Math.cos(yaw), sin: Math.sin(yaw), hx: Math.abs(num(size.width, 1)) / 2, hz: Math.abs(num(size.depth, 1)) / 2, y0: num(o.y), y1: num(o.y) + h });
	}
	return boxes;
}

/** Distance along a unit ray (o, d) to the box, or Infinity. The box is turned back to its own frame (room-bounds.mjs turns it the other way). */
function hit(box, o, d) {
	const dx = o[0] - box.x, dz = o[2] - box.z;
	const lo = [dx * box.cos - dz * box.sin, o[1], dx * box.sin + dz * box.cos], ld = [d[0] * box.cos - d[2] * box.sin, d[1], d[0] * box.sin + d[2] * box.cos];
	const lo3 = [-box.hx, box.y0, -box.hz], hi3 = [box.hx, box.y1, box.hz];
	let t0 = 0, t1 = Infinity;
	for (let a = 0; a < 3; a += 1) {
		if (Math.abs(ld[a]) < 1e-9) { if (lo[a] < lo3[a] || lo[a] > hi3[a]) return Infinity; continue; }
		let ta = (lo3[a] - lo[a]) / ld[a], tb = (hi3[a] - lo[a]) / ld[a];
		if (ta > tb) [ta, tb] = [tb, ta];
		t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
		if (t0 > t1) return Infinity;
	}
	return t0 > 0.05 ? t0 : Infinity;
}

const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((c) => c / l); };
/** The world direction of the ray through the frame at (sx, sy) in [-1, 1] (right, up). */
const rayOf = (cam, sx, sy) => unit([0, 1, 2].map((i) => cam.f[i] + sx * cam.tanH * cam.r[i] + sy * cam.tanV * cam.u[i]));
const axisOf = (d) => (Math.abs(d[0]) >= Math.abs(d[2]) ? (d[0] >= 0 ? "+x" : "-x") : (d[2] >= 0 ? "+z" : "-z"));

/** horizonView(cam, boxes, people) -> { open, empty, side, toward } for one camera, or null when its horizon is out of the frame. */
function horizonView(cam, boxes, people = []) {
	const o = [num(cam.pos.x), num(cam.pos.y, 1.6), num(cam.pos.z)];
	const things = boxes.filter((b) => b.y1 - b.y0 >= LOW && b.y1 > LOW);
	// the horizon row: the screen height where a ray is level (f.y + sy * tanV * u.y = 0)
	const level = -cam.f[1] / (cam.tanV * cam.u[1] || 1e-9);
	if (!(Math.abs(level) < 0.95)) return null;
	const open = [];
	for (let i = 0; i < COLUMNS; i += 1) {
		const sx = ((i + 0.5) / COLUMNS) * 2 - 1, flat = rayOf(cam, sx, level), d = unit([flat[0], RISE * Math.hypot(flat[0], flat[2]), flat[2]]);
		open.push(!things.some((b) => Number.isFinite(hit(b, o, d))));
	}
	const share = open.filter(Boolean).length / COLUMNS;
	// where the open horizon mostly is: the frame's third with the most open columns, and the world axis it looks to
	const thirds = [0, 1, 2].map((k) => open.slice((k * COLUMNS) / 3, ((k + 1) * COLUMNS) / 3).filter(Boolean).length);
	const k = thirds.indexOf(Math.max(...thirds));
	const side = thirds.every((n) => n === COLUMNS / 3) ? "sur toute la largeur du cadre" : ["à gauche du cadre", "au centre du cadre", "à droite du cadre"][k];
	const toward = axisOf(rayOf(cam, ((k + 0.5) / 3) * 2 - 1, level));
	const bodies = people.map((p) => ({ x: num(p.x), z: num(p.z), cos: 1, sin: 0, hx: 0.3, hz: 0.3, y0: 0, y1: 1.75 }));
	let empty = 0;
	for (let j = 0; j < ROWS; j += 1) for (let i = 0; i < COLS; i += 1) {
		const d = rayOf(cam, ((i + 0.5) / COLS) * 2 - 1, 1 - ((j + 0.5) / ROWS) * 2);
		const near = Math.min(...things.map((b) => hit(b, o, d)), ...bodies.map((b) => hit(b, o, d)));
		const ground = d[1] < -1e-6 ? -o[1] / d[1] : Infinity;
		if (Number.isFinite(near) && near <= ground) continue;
		if (!Number.isFinite(ground)) { empty += 1; continue; } // the sky
		const gx = o[0] + d[0] * ground, gz = o[2] + d[2] * ground;
		if (!people.some((p) => Math.hypot(gx - num(p.x), gz - num(p.z)) <= NEAR_FEET)) empty += 1;
	}
	return { open: share, empty: empty / (COLS * ROWS), side, toward };
}

const night = (lighting = {}) => lighting.preset === "night" || lighting.hdr === "builtin:night-street";

/**
 * horizonIssues(scene, items, { aspect }) -> { fix, notes, measures }: items [{ shot (timeline: id, size), row (the
 * scene's shot: cameraKeys) }]. fix: one sentence per wide shot whose horizon is open on more than MAX_OPEN of its width;
 * notes: the same for closer shots. measures: { [shotId]: { open, empty, side, toward } }.
 */
export function horizonIssues(scene, items = [], { aspect = 9 / 16 } = {}) {
	const out = { fix: [], notes: [], measures: {} };
	if (night(scene?.stage?.lighting)) return out;
	const boxes = sceneBoxes(scene?.objects ?? []), people = (scene?.stage?.characters ?? []).filter((c) => !c.hidden);
	for (const { shot, row } of items) {
		const cam = row ? cameraFrustums([row], { aspect })[0] : null;
		if (!cam) continue;
		const view = horizonView(cam, boxes, people);
		if (!view) continue;
		const id = shot?.id ?? row.id;
		out.measures[id] = view;
		if (view.open <= MAX_OPEN) continue;
		const size = normalizeSizeKey(shot?.size);
		const line = `${id} (${size}, décor en plein air) : l'horizon est ouvert sur ${pct(view.open)} de la largeur du cadre, ${view.side}, vers ${view.toward} ; ${pct(view.empty)} de l'image est du ciel nu ou du sol nu. Ferme le fond de ce côté : video_dress_set { backdrop: { kind: "buildings" | "trees" | "stands" | "fence" | "hills", sides: ["${view.toward}"] } } pose une ceinture d'immeubles, d'arbres, de gradins, de clôture ou de collines au loin, puis des modèles de la bibliothèque (asset_library_kit) devant ; la brume seule ne ferme pas un horizon de jour`;
		(WIDE.has(size) ? out.fix : out.notes).push(line);
	}
	return out;
}

/** horizonIssues on every camera of a set, the shot sizes read from the timeline's shots (video_dress_set). */
export const setHorizonIssues = (scene, timelineShots = [], opts = {}) => horizonIssues(scene, (scene?.shotDocument?.shots ?? []).map((row) => ({ row, shot: timelineShots.find((s) => s.id === row.id) ?? { id: row.id } })), opts);
