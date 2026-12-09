// What a planned shot's action is done to, for the action check (action-view.mjs), read from the saved project alone.
// The object, in this order: the props the plan declares (shots[].props, action-props.mjs); else the objects the acting
// character's installed take puts a hand on, holds or carries (the lowvis spec the Studio keeps on the take,
// motionTake.spec.lowvis: a hand's { on } or { prop }, a hold, carry or place of a prop, from the shot's frames; its
// prop ids are the take's ties to the set's objects); else the object the action's words name right after a hand verb
// ("pose la main droite sur son carnet", "s'agrippe au plan de travail", "avec ses cartons"). Names are matched by the
// B-roll focus rule (focus.mjs resolveFocus); a look, a pointing or a seat is not a hand's object. Nothing found: null.
// An object is a box: its footprint and height times its scale, turned about Y as the object is, its pivot at its base
// (object rows are world-space: studio-local-frame.js); a take's object track or a route moves it.
import { objectTransformAt } from "../../src/object-path.js";
import { resolveFocus } from "./focus.mjs";
import { isWallLike } from "./set-quality.mjs";
import { bodyOf, num } from "./shot-body.mjs";

const DEG = Math.PI / 180;
// A hand verb, then what follows it: the object is the words after it, once a hand, a preposition and an article are past.
const HAND_VERB = /(?:^|[^\p{L}])(?:pos(?:e|ent)|touch(?:e|ent)|pren(?:d|nent)|saisi(?:t|ssent)|attrap(?:e|ent)|(?<!se )tien(?:t|nent)|agripp(?:e|ent)|appui(?:e|ent)|ouvr(?:e|ent)|ferm(?:e|ent)|pouss(?:e|ent)|tir(?:e|ent)|caress(?:e|ent)|feuillet(?:te|tent)|soulèv(?:e|ent)|ramass(?:e|ent)|rang(?:e|ent)|dépos(?:e|ent)|brandi(?:t|ssent)|serr(?:e|ent)|empoign(?:e|ent)|porte(?:nt)?(?= (?:un|une|des|ses|son|sa|le|les|leur|leurs)\b)|avec(?= (?:ses|son|sa|leur|leurs)\b)|puts?|places?|touch(?:es)?|takes?|grabs?|holds?|carr(?:y|ies)|opens?|pushes|pulls?|picks? up|reach(?:es)? for|lifts?|leans? on)(?=[^\p{L}]|$)/giu;
const TOWARD_VERB = /(?:^|[^\p{L}])(?:tend(?:s|ent)? (?:(?:la|sa|une|les|ses) )?(?:mains?|bras)(?: (?:droite|gauche|ouverte|tendue|libres?))* vers|reaches?(?: out)? toward)(?=[^\p{L}]|$)/giu;
const HAND_WORDS = /^(?:(?:la|les|sa|ses|une|deux) )?(?:mains?|doigts?)(?: (?:droite|gauche|ouverte|tendue|à plat|libre))*/u;
const LEADING = /^(?:(?:sur|vers|à|au|aux|contre|dans|de|du|des|par|on|to|at|the|a|an|his|her|their|le|la|les|un|une|son|sa|ses|leur|leurs|ce|cet|cette|ces)(?: |$)|[ld]['’])+/u;
const PHRASE_END = /[,.;:!?()]| (?:et|puis|pour|avant|après|pendant|tandis|en|qui|sur|sous|devant|derrière|près|contre|dans|vers|avec|chez|and|then|to|on|in|near|by) /u;
const FLAT_M = 0.1; // lower than this, an object lies on the floor (a rug, the floor itself): no body is in it
const ROOM_M = 1.8; // wider than this both ways, an object is a room, a building, a ground or a group of furniture with room between its pieces (a table and its chairs): its box is not solid

/** An object's box sides in metres: [width, height, depth] (a sphere: its width every way). */
export function sidesOf(row) {
	const w = num(row.footprint?.width, 1) * num(row.scaleX, 1), h = num(row.height, 1) * num(row.scaleY, 1), d = num(row.footprint?.depth, 1) * num(row.scaleZ, 1);
	return row.renderer === "sphere" ? [w, w, w] : [w, h, d];
}

/** A drawn, solid object of the set: not hidden, not a light, an effect, a group's empty or a part of a bone. */
const solid = (row) => row && !row.hidden && !row.attach && !["light", "effect", "empty"].includes(row.renderer) && sidesOf(row).every((v) => v > 0);

/** The objects of `rows` the words name best, by the focus rule (resolveFocus), one word at a time so the best score wins.
 *  head: the first word must name the object ("cours de danse" is not the dance mat, "carnet de croquis" is the sketchbook). */
function named(rows, words, { head = false } = {}) {
	const list = [...new Set(String(words ?? "").split(/[^\p{L}\p{N}]+/u).filter(Boolean))];
	const names = (row, word) => resolveFocus({ objects: [row] }, { focus: word }).found;
	const first = list.find((word) => word.length > 2);
	const scored = rows.filter((row) => !head || (first && names(row, first))).map((row) => ({ row, score: list.filter((word) => names(row, word)).length }));
	const best = Math.max(0, ...scored.map((s) => s.score));
	return best ? scored.filter((s) => s.score === best).map((s) => s.row) : [];
}

/** The noun phrases the action puts right after a verb pattern ("la main droite sur son carnet de croquis et..." -> "carnet de croquis"). */
function phrasesAfter(action, pattern) {
	const text = String(action ?? "").toLowerCase().replace(/\s+/g, " ");
	return [...text.matchAll(pattern)].map((m) => {
		const after = text.slice(m.index + m[0].length).trim().replace(HAND_WORDS, "").trim().replace(LEADING, "").trim();
		return after.split(PHRASE_END)[0].split(" ").slice(0, 4).join(" ");
	}).filter(Boolean);
}

/** The prop ids a spec's action list puts a hand on, holds, carries or places during [start, end]. */
function specPropIds(acts, start, end) {
	const held = new Set(), ids = new Set();
	for (const [frame, verb, opts] of [...acts].sort((a, b) => num(a[0]) - num(b[0]))) {
		const f = num(frame, -1), prop = typeof opts?.prop === "string" ? opts.prop : null;
		if (f > end) break;
		if (f < start) {
			if ((verb === "hold" || verb === "carry") && prop) held.add(prop);
			else if (["place", "release", "drop", "put"].includes(verb)) { if (prop) held.delete(prop); else held.clear(); }
			continue;
		}
		if (prop && !["sit", "lie", "look"].includes(verb)) ids.add(prop);
		for (const hand of ["L", "R", "hands"]) for (const key of ["on", "prop"]) if (typeof opts?.[hand]?.[key] === "string") ids.add(opts[hand][key]);
	}
	return [...held, ...ids];
}

/** The set's object a take's prop id stands for: its tie, else an object of that name (the take's ids are names with _). */
export function propObject(rows, lowvis, id) {
	const tied = lowvis?.ties?.[id] ?? lowvis?.studioIds?.[id] ?? Object.entries(lowvis?.given ?? {}).find(([, prop]) => prop === id)?.[0];
	const idOf = (name) => String(name ?? "").trim().replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
	return rows.find((row) => row.id === tied) ?? rows.find((row) => row.id === id || idOf(row.name) === id) ?? null;
}

/** The props the acting character's take puts a hand on, holds, carries or places during [start, end]. */
function takeProps(character, start, end) {
	const lowvis = character?.motionTake?.spec?.lowvis, acts = lowvis?.spec?.[lowvis?.as];
	return Array.isArray(acts) ? { lowvis, ids: specPropIds(acts, start, end) } : { lowvis, ids: [] };
}

/** The props an MCP shot motion file (episodes/<slug>/motions/<shotId>.json) puts a hand on, holds, carries or places. */
function motionFileProps(motion, character) {
	if (!motion?.spec || typeof motion.spec !== "object") return { lowvis: null, ids: [] };
	const normId = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
	const keys = Object.keys(motion.spec).filter((k) => Array.isArray(motion.spec[k]));
	const charKey = keys.find((k) => normId(k) === normId(character?.id) || normId(k) === normId(character?.subject)) ?? (keys.length === 1 ? keys[0] : null);
	const acts = charKey ? motion.spec[charKey] : keys.flatMap((k) => motion.spec[k]);
	const ids = specPropIds(acts, 0, Math.max(0, num(motion.frameCount, 9999)));
	return { lowvis: { studioIds: motion.scene?.studioIds }, ids };
}

/**
 * The objects a planned shot's action is done to: { rows, from: "plan" | "prise" | "action", mode: "touch" | "toward" } or null.
 * scene: the parsed scene; character: the acting one; start, end: the shot's scene frames; motion: optional parsed motions/<shotId>.json.
 */
export function actionObjects(scene, shot, character, start, end, { motion = null } = {}) {
	const rows = (scene.objects ?? []).filter(solid);
	const declared = (shot.props ?? []).flatMap((prop) => named(rows, prop));
	if (declared.length) return { rows: [...new Set(declared)], from: "plan", mode: "touch" };
	const fromTake = takeProps(character, start, end);
	const aimed = fromTake.ids.map((id) => propObject(rows, fromTake.lowvis, id)).filter(Boolean);
	if (aimed.length) return { rows: [...new Set(aimed)], from: "prise", mode: "touch" };
	const fromMotion = motionFileProps(motion, character);
	const motionAimed = fromMotion.ids.map((id) => propObject(rows, fromMotion.lowvis, id)).filter(Boolean);
	if (motionAimed.length) return { rows: [...new Set(motionAimed)], from: "prise", mode: "touch" };
	const said = phrasesAfter(shot.action, HAND_VERB).flatMap((phrase) => named(rows, phrase, { head: true }));
	if (said.length) return { rows: [...new Set(said)], from: "action", mode: "touch" };
	const toward = phrasesAfter(shot.action, TOWARD_VERB).flatMap((phrase) => named(rows, phrase, { head: true }));
	return toward.length ? { rows: [...new Set(toward)], from: "action", mode: "toward" } : null;
}

/** Where an object stands at a scene frame: { x, y, z, rot } (a take's track of it, else its route, else its row). */
export function objectAt(row, frame, cast) {
	for (const character of cast.characters) {
		const track = bodyOf(character)?.raw.objects?.[row.id];
		if (!track?.pos) continue;
		const f = Math.max(0, Math.min(track.pos.length / 3 - 1, Math.round(frame)));
		return { x: track.pos[f * 3], y: track.pos[f * 3 + 1], z: track.pos[f * 3 + 2], rot: num(row.rot) };
	}
	const routed = row.path ? objectTransformAt(row, frame, { frameCount: cast.frameCount, fps: cast.fps }) : null;
	return routed ? { x: routed.x, y: routed.y, z: routed.z, rot: routed.rot ?? num(row.rot) } : { x: num(row.x), y: num(row.y), z: num(row.z), rot: num(row.rot) };
}

/** A world point in the object's own frame at `at` (x, z turned back by its yaw; y above its base). */
export function inObject(point, at) {
	const a = -at.rot * DEG, dx = point[0] - at.x, dz = point[2] - at.z;
	return [dx * Math.cos(a) + dz * Math.sin(a), point[1] - at.y, -dx * Math.sin(a) + dz * Math.cos(a)];
}

/** Signed distance from a local point `p` to an axis-aligned box centred at `c` with sides `s`. */
function sdfBox(p, c, s) {
	const q = [Math.abs(p[0] - c[0]) - s[0] / 2, Math.abs(p[1] - c[1]) - s[1] / 2, Math.abs(p[2] - c[2]) - s[2] / 2];
	const outside = Math.hypot(...q.map((v) => Math.max(v, 0)));
	return outside > 0 ? outside : Math.max(...q);
}

/** The signed distance (metres) from a world point to an object's drawn parts (when measured by motion-shapes.mjs), else its box: positive outside, minus its depth inside. */
export function boxDistance(point, row, at) {
	const p = inObject(point, at);
	if (Array.isArray(row?.parts) && row.parts.length) {
		let best = Infinity;
		for (const part of row.parts) {
			if (!Array.isArray(part?.at) || !Array.isArray(part?.size)) continue;
			const a = -num(part.turn) * DEG;
			const dx = p[0] - part.at[0], dz = p[2] - part.at[2];
			const lp = a ? [dx * Math.cos(a) + dz * Math.sin(a), p[1] - part.at[1], -dx * Math.sin(a) + dz * Math.cos(a)] : [dx, p[1] - part.at[1], dz];
			best = Math.min(best, sdfBox(lp, [0, 0, 0], part.size));
		}
		if (Number.isFinite(best)) return best;
	}
	const [w, h, d] = sidesOf(row);
	return sdfBox(p, [0, h / 2, 0], [w, h, d]);
}

/** The set's furniture a body may go into: solid, standing up from the floor, smaller than a room, not a wall. */
export const furnitureOf = (scene) => (scene.objects ?? []).filter((row) => solid(row) && !isWallLike(row) && sidesOf(row)[1] >= FLAT_M && !(sidesOf(row)[0] >= ROOM_M && sidesOf(row)[2] >= ROOM_M));
