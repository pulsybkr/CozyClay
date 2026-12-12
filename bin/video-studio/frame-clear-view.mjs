// When a wall or a piece of furniture hides the subject's head on most of a shot (shot-camera.mjs: blocked), the nearby
// views are tried here, the plan's size and move kept: the view asked with a lower and a higher camera, then the
// three-quarter of the same side, the front, the three-quarter of the other side, a slight high, a low. Never a profile or a
// back. The first clear view is taken, except one that gives the shot the same size and view as the shot before or after it
// in the edit when another clear view exists. At most MAX_TRIES cameras are worked out. Pure: nothing is read or written.
import { normalizeViewKey } from "./framing.mjs";
import { isWallLike } from "./set-quality.mjs";
import { frameShotCamera } from "./shot-camera.mjs";

export const MAX_TRIES = 8; // cameras worked out in all, the one that was blocked included
export const HEIGHT_STEPS = [0.5, -0.35]; // metres over (+) or under the height asked, the view kept
const round = (n) => Number(n.toFixed(2));

/** "a wall ("Mur")" / "a piece of furniture ("Armoire")": what hides the head. */
const obstacleName = (row) => `${isWallLike(row) ? "a wall" : "a piece of furniture"} ("${row.name || row.id}")`;

/** The nearby views, nearest first, in the plan's words, the view asked left out. */
export function neighbours(view) {
	const key = normalizeViewKey(view), side = /r$/.test(key) && /34|side/.test(key) ? "right" : "left", other = side === "left" ? "right" : "left";
	return [`front three-quarter ${side}`, "front", `front three-quarter ${other}`, "high", "low"].filter((v) => normalizeViewKey(v) !== key);
}

/**
 * clearView(scene, { shot, row, settings }, blocked, avoid) -> { r, settings, changed: { from, to, because } } for the first clear
 * camera, or { tried: [{ view, height?, obstacle }] } when none is. `blocked` is frameShotCamera's blocked answer; `avoid` the
 * set of "SIZE view" kinds of the neighbouring shots a view should not repeat.
 */
export function clearView(scene, args, blocked, avoid = new Set()) {
	const { settings } = args, tried = [{ view: blocked.view, ...(settings.height !== undefined ? { height: settings.height } : {}), obstacle: obstacleName(blocked.blocked) }];
	const base = Number.isFinite(settings.height) ? settings.height : blocked.ref?.[1];
	const options = [...(Number.isFinite(base) ? HEIGHT_STEPS.map((d) => ({ ...settings, height: round(base + d) })) : []), ...neighbours(blocked.view).map((view) => ({ ...settings, view }))];
	let fallback = null;
	for (const next of options) {
		if (tried.length >= MAX_TRIES) break;
		const r = frameShotCamera(scene, { ...args, settings: next, quick: true });
		if (r.why) break;
		if (r.blocked) { tried.push({ view: next.view ?? blocked.view, ...(next.height !== undefined ? { height: next.height } : {}), obstacle: obstacleName(r.blocked) }); continue; }
		tried.push(null);
		const found = { r, settings: next, changed: { from: { view: blocked.view, ...(settings.height !== undefined ? { height: settings.height } : {}) }, to: { view: next.view ?? r.view, ...(next.height !== settings.height ? { height: next.height } : {}) }, because: `${obstacleName(blocked.blocked)} hides ${blocked.character.id}'s head on most of the shot` } };
		if (!avoid.has(`${r.size} ${r.view}`)) return found;
		fallback ??= found;
	}
	return fallback ?? { tried: tried.filter(Boolean) };
}
