// An insert or B-roll aimed at an object that is only a primitive block. A phone drawn as a flat cube, a "boîte" as a pink
// cube, a bench as a crate: framed in a big close-up it reads as an empty shape, and the judge (judge.mjs) only says whether
// the focus is visible, never that what is visible is a bare box. Measured on the project, no picture, no judge, so the MCP
// check (mcp/video-studio-check.mjs) and the live Studio check (bin/agent/video-check-tool.mjs) say the same thing.
//
// What makes a "bare block": the focus object's renderer is "cube" (the box-like primitive), it is not part of the set's
// structure (walls, floor, ceiling, slabs, a lit glass pane), and nothing in the data makes it read as a thing: it has no
// imported model (renderer "mesh" with an assetId, or a sculpt), and no screen (an `on:` overlay of the timeline resolving
// to it, or the `screen` feed written into the project). Materials and colours do not count: a wood cube is still a block.
// A cylinder, sphere, cone or capsule is not flagged (a cup, a ball and a lamp shade read as what they are). A focus that
// names a place (a B-roll on more than MAX_GROUP objects) is not concerned. A focus naming several things is judged on the
// one it names first ("téléphone posé sur le lit" is the phone). A focus given as a point (focusAt) is the object that
// contains the point or lies within NEAR metres of it. Pure: nothing is read or written.
import { findChangeObject } from "./shot-changes.mjs";
import { resolveFocus } from "./focus.mjs";
import { isFocusShot } from "./shot-kind.mjs";
import { BACKDROP_PREFIX, isWallLike } from "./set-quality.mjs";

const MAX_GROUP = 3; // a focus naming more objects than this is a place (a room, a street), not a thing
const NEAR = 0.25; // metres from a focusAt point to the object that stands for it
const STRUCTURE = /\b(sol|mur|murs|plafond|plancher|cloison|floor|ground|wall|ceiling|slab|pelouse|dalle)\b/;
const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const fold = (text) => String(text ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[_-]+/g, " ");
const sceneOf = (scenes, timeline, set) => scenes.find((sc) => sc.id === `set-${set}` || sc.id === set) ?? scenes.find((sc) => sc.name === (timeline.sets?.[set]?.name || set));

/** True for a piece of the set's shell: wall, floor, ceiling, a big flat slab, or a glass pane (it reads through its sheen). */
function isStructure(o) {
	if (isWallLike(o) || String(o.id ?? "").startsWith(BACKDROP_PREFIX) || STRUCTURE.test(fold(`${o.name} ${o.id}`)) || String(o.material) === "glass") return true;
	const flat = Math.min(num(o.scaleX, 1), num(o.scaleY, 1), num(o.scaleZ, 1));
	return flat <= 0.15 && Math.max(num(o.scaleX, 1), num(o.scaleZ, 1)) >= 4;
}

/** The ids of the objects a screen overlay of the timeline is shown on (overlays[].on, resolved on the scene). */
function screenIds(timeline, scene) {
	const ids = new Set();
	for (const ov of timeline?.overlays ?? []) {
		if (!ov?.on || (ov.type && ov.type !== "screen")) continue;
		const found = findChangeObject(scene, ov.on);
		if (found.object) ids.add(found.object.id);
	}
	return ids;
}

const hasScreen = (o, shown) => shown.has(o.id) || (Array.isArray(o.screen) ? o.screen.length > 0 : Boolean(o.screen));
const isBlock = (o, shown) => o.renderer === "cube" && !o.assetId && !o.path && !isStructure(o) && !hasScreen(o, shown);

/** The object a point stands for: the one that contains it, else the nearest within NEAR (a cube's pivot is its base centre). */
function objectAt(scene, at) {
	let best = null;
	for (const o of (scene.objects ?? []).filter((x) => x && !x.hidden && x.renderer !== "light")) {
		const hx = Math.max(num(o.scaleX, 1), 0.02) / 2, hz = Math.max(num(o.scaleZ, 1), 0.02) / 2, h = Math.max(num(o.scaleY, 1), 0.02);
		const dx = Math.max(Math.abs(at.x - num(o.x)) - hx, 0), dz = Math.max(Math.abs(at.z - num(o.z)) - hz, 0), dy = Math.max(num(o.y) - at.y, at.y - (num(o.y) + h), 0);
		const d = Math.hypot(dx, dy, dz);
		if (d <= NEAR && (!best || d < best.d || (d === best.d && h * hx * hz < best.v))) best = { o, d, v: h * hx * hz };
	}
	return best?.o ?? null;
}

const words = (text) => fold(text).split(/[^a-z0-9]+/).filter((t) => t.length > 2).map((t) => t.replace(/(x|s)$/, ""));

/** Where in the focus an object is first named (its name's words, as focus.mjs matches them): Infinity when it is not. */
function mention(o, wanted) {
	const have = words(`${o.name ?? ""} ${o.id ?? ""}`), at = wanted.findIndex((w) => have.some((h) => h === w || (h.length > 3 && w.length > 3 && (h.includes(w) || w.includes(h)))));
	return at < 0 ? Infinity : at;
}

/** The blocks a shot's focus is about ([] when it is a place, a model, a screen, structure, or not found): the object the focus
 *  names first (a phone "on the bed" is the phone), so a focus that also names a model or the walls is judged on its subject. */
function focusBlocks(scene, shot, shown) {
	if (shot.focusAt) { const o = objectAt(scene, shot.focusAt); return o && isBlock(o, shown) ? [o] : []; }
	const found = resolveFocus(scene, shot);
	if (!found.found || (shot.kind !== "insert" && (found.objects ?? []).length > MAX_GROUP)) return [];
	const wanted = words(shot.focus);
	// resolveFocus keeps the objects sharing the most words ("table de chevet" beats "téléphone"), so the subject is looked for
	// among every object of the set: the earliest named in the focus, then the one whose name is wholly in the focus
	// ("balance" before "ecran_balance"). A shell piece that ranks first (a window pane before its frame) ends the search.
	const rank = (o) => { const m = mention(o, wanted); return m === Infinity ? null : [m, words(`${o.name ?? o.id}`).filter((w) => !wanted.includes(w)).length]; };
	const ranked = (scene.objects ?? []).filter((o) => o && !o.hidden && o.renderer !== "light").map((o) => ({ o, r: rank(o) })).filter((x) => x.r);
	if (!ranked.length) return [];
	const best = ranked.reduce((a, x) => (x.r[0] < a[0] || (x.r[0] === a[0] && x.r[1] < a[1]) ? x.r : a), ranked[0].r);
	const exact = ranked.filter((x) => fold(x.o.name) === fold(shot.focus).trim());
	const subject = exact.length ? exact.map((x) => x.o) : ranked.filter((x) => x.r[0] === best[0] && x.r[1] === best[1]).map((x) => x.o);
	return subject.every((o) => isBlock(o, shown)) ? subject : [];
}

/**
 * primitiveFocusIssues(timeline, scenes, { set }) -> { fix }: one sentence in French per insert or B-roll whose focus is a
 * plain block. set: one set only (its timeline id), else every set of the timeline.
 */
export function primitiveFocusIssues(timeline, scenes, { set = null } = {}) {
	const fix = [];
	for (const shot of timeline?.shots ?? []) {
		if (!isFocusShot(shot) || (set !== null && String(shot.set) !== String(set))) continue;
		const scene = sceneOf(scenes ?? [], timeline, shot.set);
		if (!scene) continue;
		const blocks = focusBlocks(scene, shot, screenIds(timeline, scene));
		if (!blocks.length) continue;
		const names = blocks.map((o) => `« ${o.name || o.id} »`).join(", ");
		const kind = shot.kind === "insert" ? "insert" : "plan de coupe";
		fix.push(`${shot.id} (${kind}) montre ${names}${blocks.length > 1 ? ", de simples blocs" : ", un simple bloc"} : importe un vrai objet (asset_library_search { query, slug, set }), ou, pour un écran de téléphone ou d'ordinateur, donne-lui un calque screen avec on: "${blocks[0].name || blocks[0].id}" ; un ${shot.kind === "insert" ? "insert" : "plan de coupe"} sur une primitive se lit comme une forme vide`);
	}
	return { fix };
}
