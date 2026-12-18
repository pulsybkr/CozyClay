// What a refusal of a body inside a prop (motion-gate.mjs) tells to do: where to stand the character out of the prop's
// box (the direction out of its footprint and the distance, the measured depth plus a margin, as a scene at), and when
// to sit on it instead (the body sits, or its hips and thighs go in a prop whose top is at a seat's height: whatever the
// prop's name). The prop's box: its centre `at`, its `size`, turned `turn` degrees about Y (engine-simple/spec-layers.js).
import { BODY as ENGINE_BODY } from "../../src/lowvis/engine-simple/spec-layers.js";

const DEG = 180 / Math.PI, r2 = v => Math.round(v * 100) / 100;
/** The margin added to the measured depth for the move out of the box (m). */
const CLEAR_MARGIN = 0.1;
/** A prop one may sit on: a top (or a drawn seat under a back) this high over the floor (m), this wide at least. */
const SEAT_LOW = 0.25, SEAT_HIGH = 0.65, SEAT_WIDE = 0.3;
/** The parts of the body that go into a seat a body should sit on. */
const SIT_PARTS = /^(?:Hips|Spine\d?|(?:Left|Right)UpLeg)$/;

/** A world point in a prop's own frame (from its centre). */
export const local = (p, w) => { const a = (p.turn ?? 0) / DEG, cs = Math.cos(a), sn = Math.sin(a), d = [w[0] - p.at[0], w[1] - p.at[1], w[2] - p.at[2]]; return [d[0] * cs - d[2] * sn, d[1], d[0] * sn + d[2] * cs]; };
/** A point of a prop's own frame in the world. */
export const world = (p, v) => { const a = (p.turn ?? 0) / DEG, cs = Math.cos(a), sn = Math.sin(a); return [p.at[0] + v[0] * cs + v[2] * sn, p.at[1] + v[1], p.at[2] - v[0] * sn + v[2] * cs]; };
/** Half the size of a prop's box. */
export const half = p => (p.shape === "sphere" ? [p.size[0], p.size[0], p.size[0]] : p.size).map(v => v / 2);

/** The sit the body of `who` is in at `frame` (its args: { on } or {}), or null when its last body action there is no sit. */
function sittingAt(spec, who, frame) {
	let last = null;
	for (const a of Array.isArray(spec?.[who]) ? spec[who] : []) {
		if (Array.isArray(a) && ENGINE_BODY.has(a[1]) && Number(a[0]) <= frame && (!last || Number(a[0]) >= Number(last[0]))) last = a;
	}
	return last?.[1] === "sit" ? (last[2] && typeof last[2] === "object" ? last[2] : {}) : null;
}

/** The height one sits at on a prop: its drawn seat under a back (a part whose top is lower than the box's), else its top. */
function seatTop(p) {
	const h = half(p)[1], tops = (p.parts ?? []).map(q => q.at[1] + q.size[1] / 2).filter(t => t < h - 0.1);
	return p.at[1] + (tops.length ? Math.max(...tops) : h);
}

/** Whether to tell the body of a row (rows of src/lowvis/pi/measure.mjs: who, prop, frame) to sit on the prop `p`: it is
 *  wide enough and seat-high, and the body sits there (with no seat named, or this one) or goes in at the hips or thighs
 *  (`part`, the deepest). Never when the body sits on another prop (a thigh under a desk is no seat). */
export function sitAdvised(row, p, spec, part) {
	if (!p || p.shape === "sphere") return false;
	const sit = sittingAt(spec, row.who, row.frame ?? 0);
	if ((sit?.on && sit.on !== row.prop) || Math.max(p.size[0], p.size[2]) < SEAT_WIDE) return false;
	const top = seatTop(p);
	return top >= SEAT_LOW && top <= SEAT_HIGH && (!!sit || SIT_PARTS.test(String(part ?? "")));
}

/** Where to stand a body out of a prop's box: { at: [x, z], toward: [dx, dz], m }. hips: the body's hips (world) on the
 *  worst frame; mm: the depth measured; from: the character's at in the scene ([x, z]; else the hips). Out of the
 *  footprint already (an arm or a leg in): straight away from it; over it: toward its nearest side. m: depth + margin. */
export function clearMove(p, hips, mm, from = null) {
	const l = local(p, hips), h = half(p), ox = Math.abs(l[0]) - h[0], oz = Math.abs(l[2]) - h[2];
	let v = ox > 0 || oz > 0 ? [ox > 0 ? Math.sign(l[0]) * ox : 0, oz > 0 ? Math.sign(l[2]) * oz : 0]
		: ox > oz ? [Math.sign(l[0]) || 1, 0] : [0, Math.sign(l[2]) || 1];
	const n = Math.hypot(v[0], v[1]), a = (p.turn ?? 0) / DEG, cs = Math.cos(a), sn = Math.sin(a);
	v = [v[0] / n, v[1] / n];
	const toward = [v[0] * cs + v[1] * sn, v[1] * cs - v[0] * sn], m = r2(mm / 1000 + CLEAR_MARGIN);
	const base = Array.isArray(from) && from.length >= 2 ? from : [hips[0], hips[2]];
	return { at: [r2(base[0] + toward[0] * m), r2(base[1] + toward[1] * m)], toward: toward.map(r2).map(t => t || 0), m };
}

/** The words of a move out of the box, for the refusal's text. */
export function clearText(who, prop, c) {
	const [x, z] = c.toward, axis = Math.abs(x) > 0.92 ? `${x > 0 ? "+" : "-"}x` : Math.abs(z) > 0.92 ? `${z > 0 ? "+" : "-"}z` : `(x ${x}, z ${z})`;
	return ` Out of it: stand ${who} ${c.m} m toward ${axis} (the depth plus ${CLEAR_MARGIN * 100} cm, out of ${prop}'s box): at [${c.at.join(", ")}] in the scene you pass (its heading kept), or move ${prop} as far the other way.`;
}
