// Ready-made grips of a phone, a sheet of paper and a bag, and the hand-over of a prop between two characters, written
// out before the build as verbs the engine already has (as auto-step.js does for steps): a spec with no grip and no
// give is built as it was, to the byte.
//  - hold {prop, hand, grip} (a carry with a grip reads as that hold): the hold with no `at`, the prop seated in the
//    hand as the grip says (seat: its turn in the hand and the point of it on the palm, grip-hold.js), then a pose of
//    that hand to the grip's place with an aim of two of the prop's axes, from the frame the hand takes it, over 12
//    frames (at once when the hold is on frame 0 with over 0: a prop already in hand). The aim goes off when that hand
//    lets go of it (phone.ear: also at its hand's next pose, which takes it from the ear).
//  - the axes are read from the prop's size, not from how it stands in the set: the thinnest is the screen or the
//    face (its + side is the screen), the longest the height (a phone's earpiece at its + end).
//  - two-hand grips (phone.film, paper.two_hands): a hold with both hands at two edges and a face (grip-hold.js
//    pairFace) that turns the prop about the line between the hands until its face looks at the holder's eyes.
//  - bag.shoulder: no hand; the bag rides the side of the chest (Spine2), hanging at the hip.
//  - give {prop, to, hand?, toHand?, over?}: the giver's hand goes to the point between the two (meet) over `over`
//    (16) with the prop held out flat, the receiver's hand meets it and takes the far end, the giver lets go 4 to 8
//    frames later, and the receiver brings it before itself (phone and paper: as phone.front and paper.read).
//  - phone.ear leaves a call mark on the clip character (calls: [{prop, hand, from, to, screen, top}]), which the VRM
//    playback reads (src/figure-drink.js) in place of guessing from the prop's name.
import { INDEX as J, REST } from "../rig17.js";
import { X, Y, Z, add, dot, mul, norm, qConj, qFrame, qMul, qRotate, qY, rad, sub } from "./math.js";
import { pointOf } from "./touch.js";
import { withPairs } from "./pairs.js";

const GRIPS = Object.freeze(["phone.front", "phone.ear", "phone.show", "phone.film", "paper.two_hands", "paper.read", "paper.give", "bag.hand", "bag.shoulder"]);
const TWO = new Set(["phone.film", "paper.two_hands"]), FRONT = { phone: "phone.front", paper: "paper.read", bag: "bag.hand" };
const E = [X, Y, Z], NAME = ["x", "y", "z"], SIDE = ["L", "R"];
const HEAD = sub(REST[J.Head], REST[J.Hips]); // the Head joint in the body frame at rest, from the Hips joint
/** Head landmarks in the Head joint's frame (the body frame at rest), scale 1: what the grips aim at and the gate measures. */
export const FACE = Object.freeze({ eyes: [0, 0.12, 0.1], mouth: [0, 0.03, 0.1], ear: [0.075, 0.09, 0], centre: [0, 0.1, 0.03], r: 0.09 });
const SETTLE = 12, GIVE_OVER = 16;

const plain = s => String(s ?? "").normalize("NFD").replace(/\p{Mark}/gu, "").toLowerCase().replace(/[_\-.]/g, " ");
const KINDS = {
	phone: /(^|[^a-z])(phone|telephone|smartphone|portable|mobile|cellphone|iphone|cell|gsm)([^a-z]|$)/,
	paper: /(^|[^a-z])(papier|paper|feuille|sheet|copie|lettre|letter|document|page|contrat|contract|enveloppe|envelope|photo|ticket|facture|bulletin|exam|devoir|note|notes|carte|card|cheque|check|rapport|report|journal|newspaper|flyer|tract|menu)([^a-z]|$)/,
	bag: /(^|[^a-z])(sac|bag|backpack|purse|handbag|valise|suitcase|cartable|pochette|tote|sacoche)([^a-z]|$)/,
};
/** "phone" | "paper" | "bag" | null: what a prop's id names. */
export const kindOf = id => Object.keys(KINDS).find(k => KINDS[k].test(plain(id))) ?? null;

/** The prop's axes by its size: thin (the screen, the face), long (the height) and mid, as indices 0..2 (x, y, z). */
export function axesOf(size) {
	const thin = [2, 0, 1].reduce((a, k) => (size[k] < size[a] ? k : a), 2);
	const rest = [1, 0, 2].filter(k => k !== thin), long = rest.reduce((a, k) => (size[k] > size[a] ? k : a), rest[0]);
	return { thin, long, mid: 3 - thin - long };
}
/** The turn that sends a1 along d1 and a2 as near d2 as it can. */
const turnTo = (a1, d1, a2, d2) => qMul(qFrame(d1, d2), qConj(qFrame(a1, a2)));
const across = (d, from) => norm(sub(from, mul(d, dot(from, d))));

/** The seat of a one-hand grip: { q: the prop's turn in the hand's rest frame, at: the point of the prop (its own frame)
 *  on the palm }, for hand i of a body of scale s. flat: the back of a phone or a sheet in the palm, its height along
 *  the fingers, its screen out of the palm; bag: the bag hangs by the middle of its top 0.14 m (times s) past the wrist, under the curled fingers (its handle). */
function seatOf(size, family, i, s = 1) {
	const { thin, long } = axesOf(size), k = i ? -1 : 1, L = [k, 0, 0], P = [0, -1, 0], palm = mul(pointOf(i ? J.RightHand : J.LeftHand, "palm").off, s);
	if (family === "bag") {
		const q = turnTo(E[long], mul(L, -1), E[thin], P);
		return { q, at: add(mul(E[long], size[long] / 2), qRotate(qConj(q), sub(palm, [k * 0.14 * s, 0, 0]))) };
	}
	const q = turnTo(E[long], L, E[thin], P), low = family === "paper" ? 0.3 : 0.2;
	return { q, at: add(mul(E[thin], -size[thin] / 2), mul(E[long], -size[long] * low)) };
}

/** Where a one-hand grip puts the prop: { centre, dirs: [screen, height], joint? } in the body frame from the Hips joint
 *  (joint "Head": in the Head joint's frame), scale s; side k: 1 left hand, -1 right. */
function placeOf(grip, size, k, s, toward) {
	const eyes = add(HEAD, mul(FACE.eyes, s)), up = [0, 1, 0];
	const facing = c => { const d = norm(sub(eyes, c)); return [d, across(d, up)]; };
	if (grip === "phone.front") { const c = [k * 0.07 * s, 0.36 * s, 0.3 * s]; return { centre: c, dirs: facing(c) }; }
	if (grip === "paper.read") { const c = [k * 0.06 * s, 0.33 * s, 0.33 * s]; return { centre: c, dirs: facing(c) }; }
	if (grip === "phone.show" || grip === "paper.give") {
		const d = toward ?? [0, 0, 1], c = add([k * 0.1 * s, 0.42 * s, 0], mul(d, 0.42 * s));
		const screen = norm(add(d, [0, 0.2, 0]));
		return grip === "phone.show" ? { centre: c, dirs: [screen, across(screen, up)] } : { centre: c, dirs: [up, d] };
	}
	if (grip === "bag.hand") { const { thin } = axesOf(size); return { centre: [k * (0.19 * s + size[thin] / 2), -0.27 * s - size[axesOf(size).long] / 2, 0.03 * s], dirs: [[-k, 0, 0], up] }; }
	// phone.ear: the phone lies on the side of the head (a ball, FACE.centre, r) where the line from the ear to the mouth
	// is nearest it, along that line, its screen on the cheek, its earpiece toward the ear (Head joint frame)
	const ear = mul([k * FACE.ear[0], FACE.ear[1], FACE.ear[2]], s), mouth = mul(FACE.mouth, s), centre = mul(FACE.centre, s), top = norm(sub(ear, mouth));
	const out = norm(sub(mul(add(ear, mouth), 0.5), centre)), screen = across(top, mul(out, -1));
	return { centre: add(centre, mul(out, FACE.r * s + size[axesOf(size).thin] / 2 + 0.004 * s)), dirs: [screen, top], joint: "Head" };
}

/** The grip of a one-hand hold written out: the hold's seat, the pose's target and aim. */
function oneHand(grip, prop, i, s, toward) {
	const family = grip.startsWith("bag") ? "bag" : grip.startsWith("paper") ? "paper" : "phone", seat = seatOf(prop.size, family, i, s), ax = axesOf(prop.size);
	const at = placeOf(grip, prop.size, i ? -1 : 1, s, toward), R = turnTo(E[ax.thin], at.dirs[0], E[ax.long], at.dirs[1]);
	const palm = add(at.centre, qRotate(R, seat.at)), target = at.joint ? { joint: at.joint, at: palm } : palm;
	return { seat, target, aim: { [NAME[ax.thin]]: at.dirs[0], [NAME[ax.long]]: at.dirs[1] }, ax };
}

/** A two-hand grip of character c: each hand's place on the prop (its own frame) at the ends of its edge axis (the
 *  end that looks to c's left as the set stands goes to the left hand), its targets (body frame) and the face to keep. */
function twoHands(grip, prop, s, c) {
	const ax = axesOf(prop.size), edge = grip === "phone.film" ? ax.long : ax.mid, half = prop.size[edge] / 2, sg = sideOf(prop, c, edge);
	const centre = grip === "phone.film" ? [0, 0.6 * s, 0.36 * s] : [0, 0.33 * s, 0.32 * s], eyes = add(HEAD, mul(FACE.eyes, s)), d = norm(sub(eyes, centre));
	const R = turnTo(E[ax.thin], d, mul(E[edge], sg), across(d, X)), up = grip === "phone.film" ? 0 : prop.size[ax.long] * 0.15;
	const place = sign => add(mul(E[edge], sign * sg * half), mul(E[ax.long], up));
	return { at: { L: place(1), R: place(-1) }, targets: { L: add(centre, qRotate(R, place(1))), R: add(centre, qRotate(R, place(-1))) }, face: { axis: ax.thin } };
}

/** The ride of bag.shoulder: its centre at the side of the chest frame (Spine2), hanging to the hip, its face along the body. */
function shoulderRide(prop, who, k, s, f) {
	const ax = axesOf(prop.size), q = turnTo(E[ax.thin], X, E[ax.long], Y), w = Math.min(1, Math.max(-1, q[3])), a = 2 * Math.acos(Math.abs(w)), n = Math.hypot(q[0], q[1], q[2]);
	const turn = n > 1e-9 && a > 1e-6 ? { axis: [q[0], q[1], q[2]].map(v => (v / n) * Math.sign(w || 1)), deg: (a * 180) / Math.PI } : {};
	return [f, "ride", { joint: "Spine2", of: who, at: [k * (0.17 * s + prop.size[ax.thin] / 2), -0.3 * s, -0.02 * s], ...turn, over: f === 0 ? 0 : 12 }];
}

const isAct = a => Array.isArray(a) && Number.isFinite(a[0]) && typeof a[1] === "string";
/** Whether a spec writes a grip or a give anywhere. */
export const usesGrips = spec => Object.values(spec ?? {}).some(acts => Array.isArray(acts) && acts.some(a => isAct(a) && (a[1] === "give" || ((a[1] === "hold" || a[1] === "carry") && a[2]?.grip !== undefined))));

/**
 * expandGrips(spec, def) -> { spec, calls, spans }: the spec with every grip and give written out (a spec without
 * either comes back as it is). calls: phone.ear marks [{ who, prop, hand, from, to, screen, top }]; spans: every grip
 * [{ who, prop, hand, grip, from (the take), settle (its pose ends), to (the let-go or null) }].
 */
export function expandGrips(spec, def) {
	if (!usesGrips(spec)) return { spec, calls: [], spans: [] };
	const props = new Map((def.props ?? []).filter(p => Array.isArray(p.size)).map(p => [p.id, p])), chars = new Map((def.characters ?? []).map(c => [c.id, c]));
	const out = { ...spec }, calls = [], spans = [], add2 = (id, list) => { out[id] = [...(Array.isArray(out[id]) ? out[id] : []), ...list]; };
	for (const c of def.characters ?? []) {
		const acts = Array.isArray(spec[c.id]) ? spec[c.id].slice().sort((a, b) => a[0] - b[0]) : null;
		if (!acts?.some(a => isAct(a) && (a[1] === "give" || a[2]?.grip !== undefined))) continue;
		const s = c.scale ?? 1, list = [];
		acts.forEach((a, n) => {
			const [f, verb, o = {}] = a;
			const where = `engine-simple: ${c.id} ${verb} at frame ${f}`, prop = props.get(o?.prop);
			if (verb === "give") return list.push(...give(c, f, o, acts, n, props, chars, add2, where));
			if (!((verb === "hold" || verb === "carry") && o.grip !== undefined) || !prop) return list.push(a);
			if (!GRIPS.includes(o.grip)) throw new Error(`${where}: grip ${JSON.stringify(o.grip)} is not a grip; grip wants one of ${GRIPS.join(", ")}`);
			const grip = o.grip, rest = Object.fromEntries(Object.entries(o).filter(([key]) => !["grip", "at", "with"].includes(key))), i = TWO.has(grip) ? null : o.hand === "L" ? 0 : 1, take = f + Math.max(0, Math.ceil(o.over ?? 0)), m = f === 0 && !(o.over > 0) ? 0 : SETTLE;
			const end = acts.slice(n + 1).find(b => isAct(b) && b[2]?.prop === o.prop && (b[1] === "release" ? b[2].hand == null || i == null || b[2].hand === SIDE[i] : b[1] === "hold" || b[1] === "carry" || b[1] === "place" || b[1] === "give"))?.[0] ?? null;
			if (grip === "bag.shoulder") { const k = o.hand === "L" ? 1 : -1; if (heldBefore(acts, n, o.prop)) list.push([f, "release", { prop: o.prop }]); add2(o.prop, [shoulderRide(prop, c.id, k, s, f)]); return; }
			if (i == null) {
				const two = twoHands(grip, prop, s, c);
				list.push([f, "hold", { ...rest, hand: "both", at: two.at, face: two.face }], [take, "pose", { L: two.targets.L, R: two.targets.R, look: o.prop, over: m }]);
				spans.push({ who: c.id, prop: o.prop, hand: "both", grip, from: take, settle: take + m, to: end });
				return;
			}
			const g = oneHand(grip, prop, i, s, towardOf(o.to, c, chars)), ear = grip === "phone.ear";
			const next = ear ? acts.slice(n + 1).find(b => isAct(b) && b[1] === "pose" && (b[2]?.[SIDE[i]] !== undefined || b[2]?.hands !== undefined))?.[0] : null, stop = [end, next].filter(v => v != null && v > take).sort((x, y) => x - y)[0] ?? null;
			list.push([f, "hold", { ...rest, hand: SIDE[i], seat: { ...g.seat, n: m } }], [take, "pose", { [SIDE[i]]: g.target, aim: g.aim, ...(grip === "phone.front" || grip === "paper.read" ? { look: o.prop } : {}), over: m }]);
			if (stop != null && !acts.some(b => isAct(b) && b[1] === "pose" && b[2]?.aim !== undefined && b[0] > take && b[0] <= stop)) list.push([stop, "pose", { aim: "off", over: 6 }]);
			spans.push({ who: c.id, prop: o.prop, hand: SIDE[i], grip, from: take, settle: take + m, to: stop });
			if (ear) calls.push({ who: c.id, prop: o.prop, hand: i, from: take, to: stop, screen: E[g.ax.thin].slice(), top: E[g.ax.long].slice() });
		});
		out[c.id] = [...list, ...(Array.isArray(out[c.id]) && out[c.id] !== spec[c.id] ? out[c.id].slice(spec[c.id].length) : [])];
	}
	return { spec: out, calls, spans };
}

/** Whether acts before index n leave prop in a hand of this character (a hold or carry with no release or place after). */
const heldBefore = (acts, n, prop) => { let held = false; for (const [, verb, o] of acts.slice(0, n)) if (o?.prop === prop) held = verb === "hold" || verb === "carry" ? true : verb === "release" || verb === "place" || verb === "give" ? false : held; return held; };
/** 1 when the + side of the prop's axis k looks to character c's left as the set stands, else -1. */
const sideOf = (prop, c, k) => (dot(qRotate(qY(rad(prop.turn ?? 0)), E[k]), qRotate(qY(rad(c.heading ?? 0)), X)) >= 0 ? 1 : -1);
/** The way to character `to` in c's body frame, as the set stands (null: none). */
function towardOf(to, c, chars) {
	const o = chars.get(to);
	if (!o || o === c) return null;
	const d = [o.at[0] - c.at[0], 0, o.at[1] - c.at[1]];
	return Math.hypot(d[0], d[2]) < 1e-6 ? null : norm(qRotate(qY(-rad(c.heading ?? 0)), d));
}
/** The hand of c that holds prop before index n (its last hold of it), or null. */
const holdingHand = (acts, n, prop) => acts.slice(0, n).findLast(([, verb, o]) => (verb === "hold" || verb === "carry") && o?.prop === prop)?.[2]?.hand ?? null;

/** A give written out: the giver's own actions; the receiver's go to its list (add2). */
function give(c, f, o, acts, n, props, chars, add2, where) {
	const prop = props.get(o.prop), r = chars.get(o.to);
	if (!prop) throw new Error(`${where}: give wants prop: <the prop's id>; no prop ${JSON.stringify(o.prop)} in the scene`);
	if (!r || r === c) throw new Error(`${where}: give wants to: <the receiver's id>, another character (characters: ${[...chars.keys()].join(", ")})`);
	const was = o.hand ?? holdingHand(acts, n, o.prop), hG = was === "L" ? 0 : 1, hR = o.toHand === "L" ? 0 : 1, over = Math.max(4, Math.round(o.over ?? GIVE_OVER)), T = f + over;
	const family = kindOf(o.prop) ?? (Math.min(...prop.size) < 0.05 ? "paper" : null), s = c.scale ?? 1, sR = r.scale ?? 1, ax = axesOf(prop.size);
	const seat = family && seatOf(prop.size, family === "bag" ? "bag" : "flat", hG, s), aim = family === "bag" ? { [NAME[ax.long]]: [0, 1, 0], [NAME[ax.thin]]: [hG ? 1 : -1, 0, 0] } : family ? { [NAME[ax.thin]]: [0, 1, 0], [NAME[ax.long]]: [0, 0, 1] } : null;
	const far = family === "bag" ? mul(E[ax.long], prop.size[ax.long] / 2) : family ? mul(E[ax.long], prop.size[ax.long] * 0.38) : null;
	const giver = [...(was === "both" ? [[f, "release", { prop: o.prop, hand: "L" }]] : []), ...(seat ? [[f, "hold", { prop: o.prop, hand: SIDE[hG], seat: { ...seat, n: 8 } }]] : []),
		[f, "pose", { [SIDE[hG]]: { meet: r.id }, ...(aim ? { aim } : {}), over }], [T + 8, "release", { prop: o.prop, hand: SIDE[hG] }], ...(aim ? [[T + 8, "pose", { aim: "off", over: 6 }]] : [])];
	const front = family && oneHand(FRONT[family], prop, hR, sR, null);
	add2(r.id, [[Math.max(0, T - 10), "pose", { [SIDE[hR]]: { meet: c.id }, over: Math.min(10, T) }], [T, "hold", { prop: o.prop, hand: SIDE[hR], ...(far ? { at: far } : {}), over: 4 }],
		...(front ? [[T + 10, "hold", { prop: o.prop, hand: SIDE[hR], seat: { ...front.seat, n: 14 } }], [T + 10, "pose", { [SIDE[hR]]: front.target, aim: front.aim, over: 14 }]] : [[T + 10, "pose", { [SIDE[hR]]: [hR ? -0.12 * sR : 0.12 * sR, 0.25 * sR, 0.3 * sR], over: 14 }]])]);
	return giver;
}

/** The spec as the engine builds it: its gestures between two bodies, grips and gives written out (none: the same object).
 *  What the measures read in place of the written spec (pi/compile-tool.mjs: a give or a touch is no verb of buildUpper). */
export function writtenOut(spec, def) { const p = withPairs(spec, def); return usesGrips(p) ? expandGrips(p, def).spec : p; }

/** buildClip's grips (engine.js): build(spec) with the spec's gestures between two bodies (pairs.js), grips and gives
 *  written out (a spec with none: as it is), each character's phone.ear marks set on its clip character as calls (clip.js). */
export function withGrips(written, def, build) {
	written = withPairs(written, def); // pairs.js: touch, hug, handshake, push {to: character} written out (none: as it is)
	if (!usesGrips(written)) return build(written);
	const { spec, calls } = expandGrips(written, def), built = build(spec);
	for (const c of built.clip.characters) {
		const mine = calls.filter(k => k.who === c.id).map(k => ({ prop: k.prop, hand: k.hand, from: k.from, to: k.to, screen: k.screen, top: k.top }));
		if (mine.length) c.calls = mine;
	}
	return built;
}
