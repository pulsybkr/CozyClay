// Notes on how a shot's motion holds a phone, a sheet or a bag, measured on the compiled clip (the gate of
// video_animate_shot, motion-gate.mjs, motion-shots.mjs). Notes only: none of them keeps a motion out.
//  - held off the hand: a prop the clip has in a hand (holds, by) more than HELD_OFF_MM (times the body's scale) from
//    both the palm and the knuckles, for 3 frames in a row (a carry with no at keeps the gap the prop had at the take).
//  - jump at the take: a prop that moves more than TOOK_MM on the frame a character takes it (the clip), or a hand that
//    took hold of it that far short of its place (the measure's reach:<who>:<i>:took row): pulled to the hand on one frame.
//  - in the head: a small prop held more than HEAD_IN_MM inside the head (a ball, grips.js FACE).
//  - turned wrong: a grip (grips.js) whose prop, once settled, lies more than TURN_DEG off: phone.front and phone.film:
//    its screen from the eyes; phone.ear: its height from the line from the ear to the mouth; paper.read and
//    paper.two_hands: its face from the eyes.
//  - no grip: a phone, a sheet or a bag (by its id) held or carried with no grip: the grips to write.
//  - give: a give whose two characters stand more than GIVE_M apart on its frame (the hands reach by bending).
import { INDEX as J, JOINT_COUNT, qConj, qRotate } from "../../src/lowvis/rig17.js";
import { FACE, axesOf, expandGrips, kindOf } from "../../src/lowvis/engine-simple/grips.js";

const HELD_OFF_MM = 80, TOOK_MM = 150, HEAD_IN_MM = 15, TURN_DEG = 35, GIVE_M = 1.2;
const SMALL = 0.4, SIDE = ["L", "R"], DEG = 180 / Math.PI;
const SUGGEST = { phone: `"phone.front" (looked at), "phone.ear" (a call), "phone.show" or "phone.film"`, paper: `"paper.read", "paper.two_hands" (or give {prop, to} to hand it over)`, bag: `"bag.hand" or "bag.shoulder"` };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, s) => a.map(v => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(a[0], a[1], a[2]);
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b) || 1)))) * DEG;
const joint = (c, f, j) => ({ p: c.pos.slice((f * JOINT_COUNT + j) * 3, (f * JOINT_COUNT + j) * 3 + 3), q: c.quat.slice((f * JOINT_COUNT + j) * 4, (f * JOINT_COUNT + j) * 4 + 4) });
const at = (c, f, j, v) => { const { p, q } = joint(c, f, j); return add(p, qRotate(q, v)); };
const propAt = (p, f) => ({ c: p.pos.length === 3 ? p.pos.slice(0, 3) : p.pos.slice(f * 3, f * 3 + 3), q: p.quat.length === 4 ? p.quat.slice(0, 4) : p.quat.slice(f * 4, f * 4 + 4) });
/** How far world point w is from prop p's box on frame f (m; 0 inside). */
const boxDist = (p, f, w) => { const { c, q } = propAt(p, f), l = qRotate(qConj(q), sub(w, c)); return Math.hypot(...l.map((v, k) => Math.max(0, Math.abs(v) - p.size[k] / 2))); };
const axis = (p, f, k) => qRotate(propAt(p, f).q, [0, 1, 2].map(n => (n === k ? 1 : 0)));
const acts = (spec, id) => (Array.isArray(spec?.[id]) ? spec[id] : []).filter(a => Array.isArray(a) && Number.isFinite(Number(a[0])));

/** The props a clip has in character c's hand i on frame f: the nearest of those it holds (by). */
function heldIn(clip, c, i, f, s) {
	if (!((c.holds?.[f] ?? 0) & (i ? 2 : 1))) return null;
	const palm = at(c, f, i ? J.RightHand : J.LeftHand, [(i ? -1 : 1) * 0.0575 * s, -0.019 * s, 0]), tip = at(c, f, i ? J.RightHand : J.LeftHand, [(i ? -1 : 1) * 0.17 * s, -0.01 * s, 0]);
	let best = null;
	for (const p of clip.props ?? []) if (p.by?.[f]?.includes(c.id)) { const d = Math.min(boxDist(p, f, palm), boxDist(p, f, tip)); if (!best || d < best.d) best = { p, d }; }
	return best;
}

/** gripNotes({ rows, spec, scene, clip }) -> [{ kind: "held-off" | "took" | "head" | "turn" | "no-grip" | "give", who, prop, text, ... }]. */
export function gripNotes({ rows = [], spec = {}, scene = {}, clip = null }) {
	const out = [], F = clip?.frameCount ?? 0, chars = clip?.characters ?? [];
	for (const c of chars) {
		const s = c.scale ?? 1;
		for (const i of [0, 1]) { // held off the hand: the worst run of 3 frames or more
			let run = null, worst = null;
			for (let f = 0; f <= F; f++) {
				const h = f < F ? heldIn(clip, c, i, f, s) : null, off = h && h.d * 1000 > HELD_OFF_MM * s;
				if (off && run?.p === h.p) { run.b = f; run.mm = Math.max(run.mm, h.d * 1000); } else { if (run && run.b - run.a >= 2 && (!worst || run.mm > worst.mm)) worst = run; run = off ? { p: h.p, a: f, b: f, mm: h.d * 1000 } : null; }
			}
			if (worst) out.push({ kind: "held-off", who: c.id, hand: SIDE[i], prop: worst.p.id, mm: Math.round(worst.mm), frame: worst.a, text: `${worst.p.id} is in ${c.id}'s ${SIDE[i]} hand but stays ${Math.round(worst.mm)} mm off it (f${worst.a}-f${worst.b}; a carry with no at keeps the gap it had at the take). Hold it with a grip, [<frame>, "hold", {prop: "${worst.p.id}", hand: "${SIDE[i]}", grip: ...}], or carry it with at.` });
		}
		const head = []; // a small prop held inside the head
		for (let f = 0; f < F; f++) for (const p of clip.props ?? []) {
			if (!p.by?.[f]?.includes(c.id) || Math.max(...p.size) > SMALL) continue;
			const mm = (FACE.r * s - boxDist(p, f, at(c, f, J.Head, mul(FACE.centre, s)))) * 1000;
			if (mm > HEAD_IN_MM && !(head[0]?.mm >= mm)) head[0] = { p, f, mm };
		}
		if (head[0]) out.push({ kind: "head", who: c.id, prop: head[0].p.id, mm: Math.round(head[0].mm), frame: head[0].f, text: `${head[0].p.id} goes ${Math.round(head[0].mm)} mm into ${c.id}'s head at f${head[0].f}. To hold a phone to the ear write grip: "phone.ear"; else keep the hand further off the face.` });
	}
	const jumped = new Set();
	for (const p of clip?.props ?? []) for (let f = 1; f < F && p.pos.length > 3; f++) for (const who of p.by?.[f] ?? []) { // a jump at the take, on the clip
		if (p.by[f - 1]?.includes(who) || jumped.has(`${who}/${p.id}`)) continue;
		const mm = len(sub(p.pos.slice(f * 3, f * 3 + 3), p.pos.slice(f * 3 - 3, f * 3))) * 1000;
		if (mm > TOOK_MM) { jumped.add(`${who}/${p.id}`); out.push({ kind: "took", who, prop: p.id, mm: Math.round(mm), frame: f, text: `${p.id} jumps ${Math.round(mm)} mm into ${who}'s hand at f${f}. Give the hold an over of 8 frames or more (or a grip) so the hand goes to it, or pose the hand onto it first.` }); }
	}
	for (const r of rows) { // a jump at the take, from the measure
		const m = /^reach:(.+):([01]):took$/.exec(r.key ?? "");
		if (m && r.value > TOOK_MM && !jumped.has(`${m[1]}/${r.prop}`)) out.push({ kind: "took", who: m[1], hand: SIDE[m[2]], prop: r.prop, mm: Math.round(r.value), frame: r.frame, text: `${r.prop ?? "a prop"} jumps ${Math.round(r.value)} mm into ${m[1]}'s ${SIDE[m[2]]} hand at f${r.frame} (${r.note ?? "the hold takes it from where the hand is"}). Pose the hand onto it first, or give the hold an over of 8 frames or more so the hand goes to it.` });
	}
	const def = { props: scene.props ?? [], characters: scene.characters ?? [] }, props = new Map((clip?.props ?? []).map(p => [p.id, p]));
	let spans = [];
	try { spans = expandGrips(spec, def).spans; } catch { /* the engine told it already */ }
	for (const g of spans) { // turned wrong, once settled
		const c = chars.find(x => x.id === g.who), p = props.get(g.prop), kind = { "phone.front": "screen", "phone.film": "screen", "phone.ear": "ear", "paper.read": "face", "paper.two_hands": "face" }[g.grip];
		if (!c || !p || !kind || p.pos.length === 3) continue;
		const s = c.scale ?? 1, ax = axesOf(p.size), k = g.hand === "L" ? 1 : -1;
		let worst = null;
		for (let f = g.settle + 2; f < Math.min(F, g.to ?? F); f++) {
			const eyes = at(c, f, J.Head, mul(FACE.eyes, s)), centre = propAt(p, f).c, thin = axis(p, f, ax.thin);
			const deg = kind === "ear" ? Math.min(angle(axis(p, f, ax.long), sub(at(c, f, J.Head, mul(FACE.mouth, s)), at(c, f, J.Head, mul([k * FACE.ear[0], FACE.ear[1], FACE.ear[2]], s)))), angle(mul(axis(p, f, ax.long), -1), sub(at(c, f, J.Head, mul(FACE.mouth, s)), at(c, f, J.Head, mul([k * FACE.ear[0], FACE.ear[1], FACE.ear[2]], s)))))
				: kind === "face" ? Math.min(angle(thin, sub(eyes, centre)), angle(mul(thin, -1), sub(eyes, centre))) : angle(thin, sub(eyes, centre));
			if (deg > TURN_DEG && !(worst?.deg >= deg)) worst = { f, deg };
		}
		if (worst) out.push({ kind: "turn", who: g.who, prop: g.prop, grip: g.grip, deg: Math.round(worst.deg), frame: worst.f, text: `${g.prop} (grip ${g.grip}) lies ${Math.round(worst.deg)}° off at f${worst.f} (${kind === "ear" ? "its height from the line from the ear to the mouth" : kind === "screen" ? "its screen from the eyes" : "its face from the eyes"}): a later pose of that hand, a look or a lean turns it; key the grip again after it.` });
	}
	const said = new Set();
	for (const who of Object.keys(spec ?? {})) for (const [f, verb, o] of acts(spec, who)) { // no grip
		const kind = kindOf(o?.prop);
		if ((verb !== "hold" && verb !== "carry") || o?.grip !== undefined || !kind || said.has(`${who}/${o.prop}`)) continue;
		said.add(`${who}/${o.prop}`);
		out.push({ kind: "no-grip", who, prop: o.prop, frame: Number(f), text: `${who} ${verb}s ${o.prop} at f${f} with no grip: it lies in the hand as it lay where it was taken${kind === "bag" ? " (a bag: by its side, beside the hand)" : ""}. Write grip: ${SUGGEST[kind]} on that ${verb}.` });
	}
	for (const who of Object.keys(spec ?? {})) for (const [f, verb, o] of acts(spec, who)) { // give: the two close enough
		const a = chars.find(x => x.id === who), b = chars.find(x => x.id === o?.to), k = Math.min(Math.max(0, Math.round(Number(f))), F - 1);
		if (verb !== "give" || !a || !b || k < 0) continue;
		const pa = joint(a, k, J.Hips).p, pb = joint(b, k, J.Hips).p, m = Math.hypot(pa[0] - pb[0], pa[2] - pb[2]);
		if (m > GIVE_M * Math.max(a.scale ?? 1, b.scale ?? 1)) out.push({ kind: "give", who, prop: o.prop, mm: Math.round(m * 1000), frame: k, text: `the give of ${o.prop} at f${f}: ${who} and ${o.to} stand ${m.toFixed(1)} m apart, so the hands meet only by bending: walk them within ${GIVE_M} m before the give.` });
	}
	return out;
}

/** The notes of gripNotes as the answer's fields: { gripNotes, gripText } (none: {}). */
export function gripReport(args) {
	const list = gripNotes(args);
	return list.length ? { gripNotes: list, gripText: [`Grip notes (installed all the same): ${list.length}`, ...list.map(n => `- ${n.text}`)].join("\n") } : {};
}
