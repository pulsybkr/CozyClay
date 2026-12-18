// The shape of an upper-layer action's fields, checked before the layers read them (spec-layers.js buildUpper): a field of
// the wrong form is named with the form to write, instead of a TypeError from deep in the solve.
import { LINES } from "./line-point.js";

const FORMS = ["prop", "on", "meet", "chest", "world", "joint"];
const TARGET = `"rest", [x, y, z] (body frame), {prop: id}, {on: id, at?}, {world: [x, y, z]}, {joint: name}, {meet: id} or {chest: id}`;
const point = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const show = v => JSON.stringify(v);

/** The prop ids a message offers: those that share a piece of the bad name, else the first few. */
function near(props, bad) {
	const ids = Object.keys(props), words = String(bad ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
	const like = ids.filter(id => words.some(w => id.toLowerCase().includes(w) || w.includes(id.toLowerCase())));
	return `props in the scene: ${(like.length ? like : ids).slice(0, 12).join(", ") || "none"}`;
}
const atOf = (props, id) => { const p = props[id]; return p ? ` (${id} stands at [${p.c.map(v => +v.toFixed(2))}], size [${p.size.map(v => +v.toFixed(2))}], its top at y ${+(p.c[1] + p.size[1] / 2).toFixed(2)})` : ""; };

/** One hand or elbow target (field: "L", "R", "hands", "elbowL"...) of a pose; throws with the form to write. */
function checkTarget(at, field, t, props) {
	if (t === "rest" || t === "keep" || point(t)) return;
	const bad = why => { throw new Error(`${at}: ${field} ${why}; ${field} wants ${TARGET}, got ${show(t)}`); };
	if (typeof t === "string") return bad(props[t] ? `names the prop ${t}; write {prop: ${show(t)}}` : "is a word the engine does not know");
	if (t === null || typeof t !== "object" || Array.isArray(t)) return bad("is not a target");
	const form = FORMS.find(k => t[k] !== undefined);
	if (!form) return bad(`has none of ${FORMS.join(", ")}${typeof t.to === "string" ? `; "to" is not a key (write ${props[t.to] ? `{prop: ${show(t.to)}}` : "the form that names the place"})` : ""}`);
	if (form === "prop" && !props[t.prop]) bad(`names ${show(t.prop)}, no such prop (${near(props, t.prop)})`);
	if (form === "world" && !point(t.world)) bad("has a world that is not [x, y, z]");
}

const plain = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
/** The id a look key's name stands for (engine.js, the head): a character, a prop or a line of the scene, or the one id
 *  it names but for case, accents and spaces ("ordinateur portable" → ordinateur_portable); throws, with the ids it may
 *  have meant, when it names none (a name that names nothing used to turn the head's angles to NaN). */
export function lookId(name, chars, props, who, f) {
	if (chars[name] || props[name] || props[LINES]?.get(name)) return name;
	const ids = [...Object.keys(chars), ...Object.keys(props), ...(props[LINES]?.keys() ?? [])], same = ids.filter(id => plain(id) === plain(name));
	if (same.length === 1) return same[0];
	throw new Error(`engine-simple: ${who} pose at frame ${f}: look ${show(name)} names no character, prop or line; look wants an id, [x, y, z] or "fwd" (characters: ${Object.keys(chars).join(", ") || "none"}; ${near(props, name)})`);
}

/** Checks the action [verb, o] of character id at frame f against the scene's props (those drawn; lines are handled apart). */
export function checkAction(id, f, verb, o, props) {
	const at = `engine-simple: ${id} ${verb} at frame ${f}`;
	if (verb === "pose") {
		for (const field of ["L", "R", "hands", "elbowL", "elbowR"]) if (o[field] !== undefined && !(field === "hands" && point(o[field]))) checkTarget(at, field, o[field], props);
		return;
	}
	if (verb !== "hold" && verb !== "place" && verb !== "carry" && verb !== "release") return;
	if (typeof o.prop !== "string" || !props[o.prop]) {
		const other = ["object", "item", "thing", "id", "name"].find(k => typeof o[k] === "string");
		if (o.prop !== undefined) throw new Error(`${at}: no prop "${o.prop}" in the scene (${near(props, o.prop)})`);
		throw new Error(`${at}: ${verb} wants prop: <the prop's id>, none given${other ? `; "${other}" is not a key, write prop: ${show(o[other])}` : ""} (${near(props, o[other])})`);
	}
	if (verb === "place" && !point(o.at)) {
		const on = typeof o.on === "string" ? `; "on" is not a place key${props[o.on] ? `: to set it on ${o.on}, write at: [x, y, z] of the prop's centre over its top${atOf(props, o.on)}` : ""}` : "";
		throw new Error(`${at}: place wants at: [x, y, z] (world, where the prop's centre ends up), got ${show(o.at)}${on}`);
	}
}

// What an unknown verb most likely meant, told with the unknown-verb error: the head, the eyes and the hands move by pose.
const HINTS = [[/^(head|look|gaze|eyes?|stare|watch|face)/i, 'a head or a gaze is a pose key: [f, "pose", { look: "<name>" | [x, y, z] }]'], [/^nod/i, 'a nod is a pose key: [f, "pose", { nod: true }]'],
	[/^(reach|point|touch|wave|raise|lift|arm|hand)/i, 'a hand is a pose key: [f, "pose", { L | R: target, hand: { R: "point" } }]'], [/^(take|grab|pick|catch)/i, 'a hand takes a prop with hold { prop, hand }']];
/** The hint told with engine-simple's unknown-verb error (spec-layers.js buildUpper); body: its body verbs. */
export function verbHint(verb, body) {
	const hit = HINTS.find(([re]) => re.test(String(verb)));
	return `${hit ? hit[1] + "; " : ""}the verbs are ${[...body].join(", ")} (body) and pose, hold, carry, release, place, give (hands), touch, hug, handshake, push {to: <character>} (two bodies); a prop moves under its own id (move, tip, ride, hide, show, level)`;
}
