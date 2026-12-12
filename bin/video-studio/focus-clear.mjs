// A B-roll or insert aimed at a focus (focus.mjs) is told when a solid piece of the set (a car, a cabinet, a big imported
// model) stands between its camera and the focus on most of the shot, as frame-clear-view.mjs does for a character's head:
// the nearby heights and views are tried, the plan's size and move kept, and the first clear one is written. With none
// clear the camera is kept and the obstacle is named. Walls are already kept off by the framing itself (wallBoxes).
// The focus itself, the ground and what lies under the focus (what it stands on) never count. Pure: nothing is read or written.
import { sidesOf } from "./action-target.mjs";
import { lookAngles, normalizeViewKey } from "./framing.mjs";
import { HEIGHT_STEPS, neighbours } from "./frame-clear-view.mjs";
import { isWallLike } from "./set-quality.mjs";
import { crosses } from "./shot-camera.mjs";

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const BIG_M = 6; // wider than this both ways, an object is a room or a ground, not something that stands in the way
const MIN_SHARE = 0.15; // an object smaller than this share of the focus's size hides little of it
const TIMES = [0, 0.25, 0.5, 0.75, 1];
const name = (row) => `"${row.name || row.id}"`;

/** The solid objects that may hide the focus: not the focus, not a wall, not flat, not a room, not under or around the focus point. */
function obstaclesOf(scene, found) {
	const own = new Set((found.objects ?? []).map((o) => o.id)), { target, extent } = found;
	const foot = found.objects?.length ? Math.min(...found.objects.map((o) => num(o.y))) : target.y;
	return (scene.objects ?? []).filter((o) => {
		if (!o || o.hidden || o.attach || own.has(o.id) || isWallLike(o) || ["light", "effect", "empty", "plane"].includes(o.renderer)) return false;
		const [w, h, d] = sidesOf(o);
		if (![w, h, d].every((v) => v > 0) || h < 0.3 || (w >= BIG_M && d >= BIG_M) || Math.max(w, h, d) < MIN_SHARE * extent || num(o.y) + h <= foot + 0.05) return false;
		return !crosses(o, { x: num(o.x), y: num(o.y), z: num(o.z), rot: num(o.rot) }, [target.x, target.y, target.z], [target.x, target.y, target.z]);
	});
}

/** The first obstacle between the camera and the focus on at least 3 of 5 moments of the shot, or null. */
function blockerOf(keys, rows, target) {
	const a = keys[0].framing.pos, b = keys.at(-1).framing.pos, hits = new Map();
	for (const t of TIMES) {
		const from = [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t];
		const row = rows.find((r) => crosses(r, { x: num(r.x), y: num(r.y), z: num(r.z), rot: num(r.rot) }, from, [target.x, target.y, target.z]));
		if (row) hits.set(row, (hits.get(row) ?? 0) + 1);
	}
	const [row, count] = [...hits].sort((x, y) => y[1] - x[1])[0] ?? [];
	return count >= 3 ? row : null;
}

/** The keys with the camera `dy` metres higher or lower, still looking where each looked. */
function lifted(keys, dy, target) {
	return keys.map(({ frame, framing: f }) => {
		const dist = Math.hypot(target.x - f.pos.x, target.y - f.pos.y, target.z - f.pos.z);
		const aim = { x: f.pos.x - Math.sin(f.yaw) * Math.cos(f.pitch) * dist, y: f.pos.y + Math.sin(f.pitch) * dist, z: f.pos.z - Math.cos(f.yaw) * Math.cos(f.pitch) * dist };
		const pos = { ...f.pos, y: Number(Math.max(0.3, f.pos.y + dy).toFixed(3)) };
		return { frame, framing: { ...f, pos, ...lookAngles(pos, aim) } };
	});
}

/**
 * clearFocusKeys(scene, shot, found, keys, build, report) -> the keys to write. `found` is resolveFocus's answer, `build(view)`
 * the keys of another view. report: { notes: [], changed } collects what is told (a view taken, or the obstacle left).
 */
export function clearFocusKeys(scene, shot, found, keys, build, report = {}) {
	if (!found.found) return keys;
	const rows = obstaclesOf(scene, found), first = rows.length ? blockerOf(keys, rows, found.target) : null;
	if (!first) return keys;
	const view = normalizeViewKey(shot.view), because = `${name(first)} stands between the camera and the focus`;
	const options = [...HEIGHT_STEPS.map((dy) => ({ view, dy })), ...neighbours(shot.view).map((v) => ({ view: v, dy: 0 }))];
	for (const o of options) {
		const next = o.view === view ? keys : build(o.view), moved = o.dy ? lifted(next, o.dy, found.target) : next;
		if (blockerOf(moved, rows, found.target)) continue;
		const to = { view: normalizeViewKey(o.view), ...(o.dy ? { height: Number(moved[0].framing.pos.y.toFixed(2)) } : {}) };
		report.changed = { from: { view }, to, because };
		(report.notes ??= []).push(`${because} on most of the shot: framed from the ${to.view} view${to.height !== undefined ? ` at ${to.height} m` : ""} instead, the size and the move kept.`);
		return moved;
	}
	(report.notes ??= []).push(`${because} on most of the shot, and so does it from the nearby views and heights: the camera is kept; move the object (${name(first)}) or change the view.`);
	return keys;
}
