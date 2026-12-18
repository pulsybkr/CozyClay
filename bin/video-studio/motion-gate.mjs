// What keeps a shot's motion out of the episode on the file motion path (motion-shots.mjs): the cases the Studio's
// motion writer is told as rows (src/lowvis/pi/measure.mjs) and that read as a broken action on screen. A hand whose
// action aims it at an object and that ends far from its target (a mime beside the object), a body deep inside a prop
// (through the sofa), a prop the motion moves that the set does not have (a hand holding nothing), a prop that rides a
// joint of a hand (its fixed place in the hand's frame turns with the wrist: the object floats off the visible hand; a
// hold puts it in the hand), a prop that rides a joint of the body that is no hand and does not touch the body there
// (body-ride.mjs: it floats in front of the chest). Each refusal says what to change. accept: true on the call installs the motion all the same.
import { INDEX, JOINTS, JOINT_COUNT } from "../../src/lowvis/rig17.js";
import { BODY as ENGINE_BODY } from "../../src/lowvis/engine-simple/spec-layers.js";
import { heldInsideText, heldOn } from "../../src/lowvis/pi/inside-held.mjs";
import { figureOf } from "../../src/lowvis/studio/figure.js";
import { bodyRideRefusals } from "./body-ride.mjs";
import { FLOOR_MM, floorSeatRefusals } from "./body-floor.mjs";
import { clearMove, clearText, half, local, sitAdvised, world } from "./motion-inside.mjs";
export { gripReport } from "./motion-grip-gate.mjs"; // notes on phones, sheets and bags held (never a refusal), the jump at a take (reach:<who>:<i>:took) among them

/** A hand aimed at an object that ends further than this from its target (mm) is refused. */
export const HAND_MISS_MM = 150;
/** A body deeper than this inside a prop (mm; the engine's own line starts at 25 mm) is refused. */
export const BODY_INSIDE_MM = 50;
/** A hand or forearm touching a placed object (letter, laptop, keyboard, phone, table) up to this depth (mm) is accepted. */
export const HAND_TOUCH_MM = 60;
/** A reach-assist hip hinge deeper than this (deg; held-rows.mjs HINGE = 45) without an asked bow/bend is refused. */
export const TRUNK_HINGE_DEG = 45;
const HAND_PARTS = new Set(["LeftHand", "RightHand", "LeftForeArm", "RightForeArm"]);
const normId = (id) => String(id ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const SEAT_PROP = /(?:^|[^a-z])(chair|chaise|stool|tabouret|bench|banc|sofa|canape|couch|fauteuil|armchair|loveseat|divan|pouf|banquette|seat|siege|bed|lit|matelas|mattress|recliner|transat|bleacher|gradin)(?:[^a-z]|$)/i;
const HANGING_PROP = /(?:^|[^a-z])(suspension|lustre|chandelier|pendant|ceiling|plafond|plafonnier)(?:[^a-z]|$)/i;
const STRUCTURAL_PROP = /(?:^|[^a-z])(wall|mur|floor|sol|ceiling|plafond|door|porte|window|fenetre|pillar|pilier|column|colonne)(?:[^a-z]|$)/i;
const SMALL_PROP = /(?:^|[^a-z])(lettre|letter|feuille|paper|sheet|page|note|laptop|ordinateur|ordi|computer|clavier|keyboard|souris|mouse|phone|telephone|smartphone|tablet|tablette|lampe|lamp|suspension|lustre|chandelier|bouquet|livre|book|cahier|notebook|carnet|tasse|mug|cup|verre|glass|bouteille|bottle|assiette|plate|bol|bowl|stylo|pen|crayon|pencil|dossier|folder|journal|carte|card|manette|controller|telecommande|remote|sac|bag|boite|box|ventouse|plunger|micro|microphone|outil|tool|cadre|frame|horloge|clock|plante|plant|vase|pot)(?:[^a-z]|$)/i;
const deepestPart = (row) => row.part ?? /deepest part:\s*([A-Za-z0-9_]+)/i.exec(String(row.note ?? ""))?.[1] ?? null;
const isSeatProp = (id, p) => SEAT_PROP.test(normId(id)) && (!p || Math.max(...p.size) >= 0.3);
const isHangingProp = (id, p) => HANGING_PROP.test(normId(id)) || (!!p && p.at[1] - half(p)[1] >= 1.7);
const isSmallProp = (id, p) => !isSeatProp(id, p) && (SMALL_PROP.test(normId(id)) || (!!p && Math.max(...p.size) <= 0.7));
const isNormalHandTouch = (row, p) => row.value <= HAND_TOUCH_MM && HAND_PARTS.has(deepestPart(row)) && !isSeatProp(row.prop, p) && !isHangingProp(row.prop, p) && !STRUCTURAL_PROP.test(normId(row.prop));
const BEND_ACTION = /pench|baiss|inclin|ramass|accroupi|agenouill|à genoux|allong|couch|tomb|chut|bascul|bends?\b|bows?\b|leans?\b|kneel|crouch|lies? down|picks? up|falls?\b/i;
const BEND_POSTURE = new Set(["crouch", "kneel", "lie"]);
const RESET_POSTURE = new Set(["stand", "walk", "run", "sit", "push", "launch", "turn"]);
const DEFAULT_OVER = 12;
/** The posture changes the engine plays over their whole span when no over is written (spec-layers.js buildBody). */
const ENGINE_POSTURE = new Set(["stand", "sit"]);
/** A world point within this of a prop's box is a place on that prop (the engine's own rule for a hand on a thing, m). */
const ON_PROP = 0.05;
/** Where a stand point is looked for: this far from the target over the floor (m, times the body's scale), then further
 *  out until a body this wide (m, times the scale) clears the prop's footprint. */
const STAND = 0.35, BODY = 0.15, FARTHEST = 1.2;
const DEG = 180 / Math.PI, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
/** The rig's joints of a hand (the wrist, and a finger if the rig has one): a prop does not ride one, a hand holds it. */
const HAND_JOINTS = new Set(JOINTS.filter(n => /Hand/.test(n)));
/** The rides the spec puts on a joint of a character's hand: [{ prop, of, joint, frame }]. */
const handRides = spec => Object.entries(spec ?? {}).flatMap(([prop, acts]) => (Array.isArray(acts) ? acts : [])
	.filter(a => Array.isArray(a) && a[1] === "ride" && HAND_JOINTS.has(a[2]?.joint) && typeof a[2]?.of === "string")
	.map(([frame, , o]) => ({ prop, of: o.of, joint: o.joint, frame })));

/** The point of a prop's box nearest w, and how far w is from it. */
function nearest(p, w) {
	const l = local(p, w), h = half(p), c = l.map((v, k) => Math.max(-h[k], Math.min(h[k], v)));
	return { point: world(p, c), d: Math.hypot(l[0] - c[0], l[1] - c[1], l[2] - c[2]) };
}
/** How far a floor point is from a prop's footprint (0 inside it). */
const offFootprint = (p, x, z) => { const l = local(p, [x, p.at[1], z]), h = half(p); return Math.hypot(Math.max(0, Math.abs(l[0]) - h[0]), Math.max(0, Math.abs(l[2]) - h[2])); };

/** The prop a hand target names, with the point it aims at (null: the target is no object). */
function propTarget(t, props, hips) {
	if (!t || typeof t !== "object" || Array.isArray(t)) return null;
	const named = props.get(t.prop ?? t.on);
	if (named) return { prop: named, point: t.on && Array.isArray(t.at) ? world(named, t.at) : t.on && !t.part ? named.at.slice() : nearest(named, hips).point };
	if (!Array.isArray(t.world)) return null;
	const near = [...props.values()].map(p => ({ prop: p, ...nearest(p, t.world) })).filter(n => n.d <= ON_PROP).sort((a, b) => a.d - b.d)[0];
	return near ? { prop: near.prop, point: t.world.slice(), world: true } : null;
}

/** The object the action at frame `key` of character `who` aims hand `side` ("L" | "R") at, or null. */
function aimOf(spec, who, key, side, props, hips) {
	for (const [f, verb, o = {}] of Array.isArray(spec?.[who]) ? spec[who] : []) {
		if (f !== key || !o || typeof o !== "object") continue;
		if (verb === "pose") { const hit = propTarget(o[side] ?? o.hands, props, hips); if (hit) return hit; }
		const hands = verb === "hold" ? o.hand ?? "both" : verb === "carry" || verb === "place" ? "both" : null;
		if (hands && (hands === side || hands === "both") && props.has(o.prop)) return { prop: props.get(o.prop), point: nearest(props.get(o.prop), hips).point };
	}
	return null;
}

/** A floor point within arm's reach of `point`, toward where the body stands, clear of the prop: { at: [x, z], heading }. */
function standPoint(point, hips, prop, s) {
	let dx = hips[0] - point[0], dz = hips[2] - point[2];
	const l = Math.hypot(dx, dz);
	if (l < 1e-6) { dx = 1; dz = 0; } else { dx /= l; dz /= l; }
	let r = STAND * s;
	while (r < FARTHEST && offFootprint(prop, point[0] + dx * r, point[2] + dz * r) < BODY * s) r += 0.05;
	const at = [point[0] + dx * r, point[2] + dz * r];
	return { at: at.map(r2), heading: Math.round(Math.atan2(point[0] - at[0], point[2] - at[1]) * DEG) };
}

const hipsAt = (c, f) => { const i = (Math.max(0, f ?? 0) * JOINT_COUNT + INDEX.Hips) * 3; return [c.pos[i], c.pos[i + 1], c.pos[i + 2]]; };

/** The frames a posture change (stand, sit) out of a bend lasts, as the engine plays it (engine-simple/spec-layers.js
 *  buildBody): without over, its whole span up to the next body action (or the clip's end); with over, that many frames
 *  of it, or the whole span when it names feet to step. Any other reset (a walk, a turn...): over, else DEFAULT_OVER. */
function resetSpan(acts, k, frames) {
	const [fRaw, verb, o = {}] = acts[k], f = Number(fRaw), told = o?.over != null && Number.isFinite(Number(o.over));
	if (!ENGINE_POSTURE.has(verb)) return told ? Math.max(0, Number(o.over)) : DEFAULT_OVER;
	const next = acts.slice(k + 1).find((a) => ENGINE_BODY.has(a[1])), span = Math.max(0, (next ? Number(next[0]) : frames) - f);
	return told && !o.feet ? Math.min(span, Math.max(0, Number(o.over))) : span;
}

/** First of the `frames` (ascending) where `who` is NOT covered by an explicitly asked bend or its release blend, or
 *  `null` when every one is covered (or when the shot's untimed `action` prose asks to bend). `preferred` (one of them,
 *  the run's worst) is returned when it is uncovered. clipFrames: the clip's length (a posture change's last span).
 *  Single chronological sweep in O(acts.length + frames.length). */
function firstUnaskedBendFrame(spec, who, action, frames, preferred = null, clipFrames = Infinity) {
	if (BEND_ACTION.test(String(action ?? ""))) return null;
	const list = frames.map((f) => Math.max(0, Math.round(f))).filter(Number.isFinite);
	if (!list.length) return null;
	const all = (Array.isArray(spec?.[who]) ? spec[who] : [])
		.filter((a) => Array.isArray(a) && Number.isFinite(Number(a[0])))
		.sort((a, b) => Number(a[0]) - Number(b[0]));
	const hi = list.at(-1), acts = all.filter((a) => Number(a[0]) <= hi);
	const overOf = (o) => (o?.over != null && Number.isFinite(Number(o.over)) ? Math.max(0, Number(o.over)) : DEFAULT_OVER);
	const update = (cur, active, f, over) => (active ? Infinity : cur === Infinity ? f + over : cur);
	let postureEnd = -Infinity, bowEnd = -Infinity, leanEnd = -Infinity, hipEnd = -Infinity, i = 0;
	let first = null, prefUnasked = false;
	for (const t of list) {
		while (i < acts.length && Number(acts[i][0]) <= t) {
			const k = i, [fRaw, verb, o = {}] = acts[i++], f = Number(fRaw), over = overOf(o);
			if (BEND_POSTURE.has(verb)) postureEnd = Infinity;
			else if (RESET_POSTURE.has(verb)) postureEnd = update(postureEnd, false, f, resetSpan(all, k, clipFrames));
			if (verb === "pose" && o && typeof o === "object") {
				if (o.bow !== undefined) bowEnd = update(bowEnd, Number(o.bow) > 0, f, over);
				if (o.lean !== undefined) leanEnd = update(leanEnd, Math.abs(Number(o.lean) || 0) >= 25, f, over);
				if (Array.isArray(o.hip) && Number.isFinite(Number(o.hip[1]))) hipEnd = update(hipEnd, Number(o.hip[1]) <= -0.15, f, over);
			}
		}
		if (t < Math.max(postureEnd, bowEnd, leanEnd, hipEnd)) continue;
		if (first === null) first = t;
		if (t === preferred) { prefUnasked = true; break; }
		if (preferred == null || t > preferred) break;
	}
	return prefUnasked ? preferred : first;
}

/** Nearest prop aimed at by character `who` around `frame`, for stand-point advice on a hinge refusal. */
function latestAim(spec, who, frame, props, hips) {
	const acts = (Array.isArray(spec?.[who]) ? spec[who] : []).filter((a) => Number(a?.[0]) <= frame).sort((a, b) => Number(b[0]) - Number(a[0]));
	for (const [f] of acts) for (const side of ["R", "L"]) { const hit = aimOf(spec, who, f, side, props, hips); if (hit) return hit; }
	return null;
}

/**
 * refusals({ rows, spec, scene, clip, missing, action, look }) -> [{ kind: "hand" | "inside" | "hinge" | "ride" | "floor" | "seat" | "missing", text, ... }]: why the motion
 * is not installed, each with what to change. rows: the compile's measured rows (compile-tool.mjs result.rows); spec and
 * scene: as compiled (result.spec, result.scene); clip: the compiled clip; missing: the props the motion moves that the
 * set does not have (motion-objects.mjs shotTakes); look: the look the bodies are drawn in (figure.js figureOf).
 */
export function refusals({ rows = [], spec = {}, scene = {}, clip = null, missing = [], action = "", look = figureOf() }) {
	const props = new Map((scene.props ?? []).filter(p => Array.isArray(p.size) && Array.isArray(p.at) && !p.hollow).map(p => [p.id, p]));
	const bodies = new Map((clip?.characters ?? []).map(c => [c.id, c])), out = [];
	for (const row of rows) {
		const hand = /^reach:(.+):([01])$/.exec(row.key); // a take's jump (reach:<who>:<i>:took) is a note of motion-grip-gate.mjs, not a refusal
		if (!hand) continue;
		const who = hand[1], side = hand[2] === "1" ? "R" : "L", body = bodies.get(who), s = body?.scale ?? 1;
		for (const inst of row.inst ?? []) {
			const key = Number(/^action f(\d+)/.exec(inst.tag ?? "")?.[1]);
			if (!(inst.value > HAND_MISS_MM) || !Number.isInteger(key) || !body) continue;
			const hips = hipsAt(body, inst.frame), aim = aimOf(spec, who, key, side, props, hips);
			if (!aim) continue;
			const stand = standPoint(aim.point, hips, aim.prop, s), mm = Math.round(inst.value), on = local(aim.prop, aim.point).map(r3);
			out.push({ kind: "hand", who, hand: side, prop: aim.prop.id, mm, frame: inst.frame, action: key, stand,
				text: `${who}'s ${side} hand ends ${mm} mm from its target on ${aim.prop.id} (the action at f${key}, worst at f${inst.frame}${inst.note ? `; ${inst.note}` : ""}). Stand ${who} within arm's reach before the gesture: at [${stand.at.join(", ")}] heading ${stand.heading} (its at in the scene, or a walk there that ends before f${key}); the engine bends the trunk toward a target out of reach, it does not step.${aim.world ? ` Aim at the object by its id: {on: "${aim.prop.id}", at: [${on.join(", ")}]} is that point on it.` : ""}` });
		}
	}
	for (const row of rows) {
		if (!row.key.startsWith("inside:") || !row.who || !(row.value > BODY_INSIDE_MM)) continue;
		const p = props.get(row.prop), mm = Math.round(row.value);
		const hold = heldOn(spec, row.frame).get(row.prop); // a prop this body holds on the worst frame: no seat, the hand clear of the body (inside-held.mjs)
		if (hold?.who !== row.who && isNormalHandTouch(row, p)) continue;
		const corners = p ? [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => world(p, [a * half(p)[0], 0, b * half(p)[2]])) : [];
		const span = k => `${r2(Math.min(...corners.map(c => c[k])))}..${r2(Math.max(...corners.map(c => c[k])))}`;
		const boxSpan = p ? `: its box spans x ${span(0)}, z ${span(2)}` : "";
		// where to stand the body out of the box (motion-inside.mjs): from its hips on the worst frame, moved from its scene at
		const body = bodies.get(row.who), sceneAt = (scene.characters ?? []).find(c => c.id === row.who)?.at;
		const hips = body ? hipsAt(body, row.frame) : Array.isArray(sceneAt) ? [sceneAt[0], 0, sceneAt[1]] : null;
		const clear = p && hips && hold?.who !== row.who ? clearMove(p, hips, row.value, sceneAt) : null, clearWords = clear ? clearText(row.who, row.prop, clear) : "";
		let text;
		if (hold?.who === row.who) text = heldInsideText(row, hold, spec);
		else if (isSeatProp(row.prop, p) || sitAdvised(row, p, spec, deepestPart(row))) {
			// drawn with a top lower than its box's (a seat under a back): sit {on} finds it; drawn as one box: height says it
			const seat = p?.parts?.some(q => q.at[1] + q.size[1] / 2 < half(p)[1] - 0.1), top = p ? ` (${r2(p.at[1] + half(p)[1])} m)` : "";
			text = `${row.who}'s body is ${mm} mm inside ${row.prop} (${row.note ?? `at f${row.frame}`}). To sit on it: [<frame>, "sit", {on: "${row.prop}"}]${seat ? " (it sits on the drawn seat)" : `, with height: <the seat's height, m> when the seat is lower than its top${top}`}: a body is not measured against the prop it sits on. Otherwise stand ${row.who} clear of it${boxSpan}.${clearWords}`;
		} else if (isSmallProp(row.prop, p)) {
			const advice = isHangingProp(row.prop, p)
				? `Move ${row.prop} higher or aside (video_dress_set), or keep ${row.who} clear of it${boxSpan}.`
				: `Move ${row.prop} aside or further away (video_dress_set), hold it in a hand ([<frame>, "hold", {prop: "${row.prop}", hand: "R"}]), or keep ${row.who} clear of it${boxSpan}.`;
			text = `${row.who}'s body is ${mm} mm inside ${row.prop} (${row.note ?? `at f${row.frame}`}). ${advice}${clearWords}`;
		} else {
			text = `${row.who}'s body is ${mm} mm inside ${row.prop} (${row.note ?? `at f${row.frame}`}). Move ${row.prop} aside or stand ${row.who} clear of it${boxSpan} (or adjust the gesture above it).${clearWords}`;
		}
		out.push({ kind: "inside", who: row.who, prop: row.prop, mm, frame: row.frame, ...(hold?.who === row.who ? { held: hold.hand } : {}), ...(clear ? { clear } : {}), text });
	}
	for (const row of rows) {
		if (!row.key.startsWith("assist:") || !row.who) continue;
		const runs = Array.isArray(row.inst) && row.inst.length ? row.inst : [{ a: row.frame ?? 0, b: row.frame ?? 0, frame: row.frame ?? 0, value: row.value }];
		// a run's frames over the line (held-rows.mjs past): a run joins frames a few apart, and those between are under it
		const overFrames = (r) => (Array.isArray(r.past) && r.past.length ? r.past : Array.from({ length: Math.max(0, (r.b ?? r.frame) - (r.a ?? r.frame)) + 1 }, (_, k) => (r.a ?? r.frame) + k));
		const clipFrames = Number(clip?.frameCount ?? scene.frames) || Infinity;
		const unasked = runs
			.filter((r) => r.value > TRUNK_HINGE_DEG)
			.map((r) => ({ r, frame: firstUnaskedBendFrame(spec, row.who, action, overFrames(r), r.frame, clipFrames) }))
			.filter((x) => x.frame !== null);
		if (!unasked.length) continue;
		const { r: worst, frame } = unasked.reduce((best, x) => (x.r.value > best.r.value ? x : best), unasked[0]);
		const body = bodies.get(row.who), s = body?.scale ?? 1, deg = Math.round(worst.value);
		const hips = body ? hipsAt(body, frame) : null, aim = hips ? latestAim(spec, row.who, frame ?? 0, props, hips) : null;
		const stand = aim ? standPoint(aim.point, hips, aim.prop, s) : null;
		out.push({ kind: "hinge", who: row.who, deg, frame, ...(aim ? { prop: aim.prop.id } : {}), ...(stand ? { stand } : {}),
			text: `${row.who}'s trunk is bent ${deg}° by the reach assist at f${worst.frame} (without a bow asked in the spec${frame !== worst.frame ? ` from f${frame}, already past ${TRUNK_HINGE_DEG}° there` : ""}). Stand ${row.who} within arm's reach before the gesture${stand ? `: at [${stand.at.join(", ")}] heading ${stand.heading}` : ""} (its at in the scene, or a walk there first); the engine bends the trunk toward a target out of reach, it does not step.` });
	}
	for (const r of handRides(spec)) {
		const side = r.joint.startsWith("Left") ? "L" : "R";
		out.push({ kind: "ride", prop: r.prop, who: r.of, joint: r.joint, frame: r.frame,
			text: `${r.prop} rides ${r.of}'s ${r.joint} (the ride at f${r.frame}): a ride keeps a fixed place in the hand's frame, which turns with the wrist, so the object floats off the visible hand. Put it in the hand instead: [${r.frame}, "hold", {prop: "${r.prop}", hand: "${side}"}] in ${r.of}'s actions (hand: "L", "R" or "both"; the object follows the hand and settles on the visible hand), and [<frame>, "release", {prop: "${r.prop}"}] to let go. A ride on the chest or the back (Spine2) stays allowed.` });
	}
	out.push(...bodyRideRefusals({ spec, scene, clip, look }));
	out.push(...floorSeatRefusals({ clip, spec, scene, look, limit: BODY_INSIDE_MM })); // body-floor.mjs: knees, shins, a low body's feet under the floor; a body inside the prop it sits on
	for (const id of missing) out.push({ kind: "missing", prop: id, text: `the spec moves ${id}, which is not an object of the set: add it to the set first (video_dress_set), then use the id video_shot_scene gives it. A prop added to the scene alone is never drawn.` });
	return out;
}

/** The answer's text for refusals: what keeps the motion out and what to do. */
export const refusalText = list => [`Not installed: ${list.length} problem${list.length === 1 ? "" : "s"} (a hand more than ${HAND_MISS_MM} mm off an object it aims at, a body more than ${BODY_INSIDE_MM} mm inside a prop [normal hand/forearm touch on a placed object accepted up to ${HAND_TOUCH_MM} mm], a trunk bent more than ${TRUNK_HINGE_DEG}° by the reach assist, a knee, a shin or a low body's foot more than ${FLOOR_MM} mm under the floor, a body more than ${BODY_INSIDE_MM} mm inside the seat it sits on, a moved prop the set lacks, a prop riding the body without touching it, a prop riding a hand).`, ...list.map(r => `- ${r.text}`), "Fix the spec and call again. accept: true installs it as it is: only for a case you mean."].join("\n");
