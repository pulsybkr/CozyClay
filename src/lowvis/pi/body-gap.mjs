// How far an object is from the surface of a body: the body's solids as the inside measure takes them (inside.mjs: each
// part of the look as drawn, the convex solid around it, at the body's scale), the object as boxes (its box, or its
// drawn parts). The distance of two convex solids is 0 when they meet (no separating axis among the face normals of
// both and the crosses of their edges), else the least of: a corner of one to the other (a box corner to the solid's
// triangles, a solid corner to the box), and an edge of one to an edge of the other. Used where a prop rides a joint
// of a body that is no hand (bin/video-studio/body-ride.mjs, held-reach.mjs): a prop that does not touch the body it
// rides floats beside it. Pure: nothing is read or written.
import { LOOK_SOLIDS } from "../looks/solids.js";
import { PARENT } from "../rig17.js";

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const l = Math.hypot(...v); return l > 1e-9 ? mul(v, 1 / l) : null; };

const cache = {};
/** The solids of look `name` ({ joint, v, t, n, e: [[i, j]] }, in the joint's frame at scale 1), the inside measure's
 *  (inside.mjs solidsLook: the look named when it states solids, else block), once. */
export const surfaceSolids = name => (cache[LOOK_SOLIDS[name] ? name : "block"] ??= LOOK_SOLIDS[LOOK_SOLIDS[name] ? name : "block"]().map(o => ({ joint: o.joint, v: o.v, t: o.t, n: o.n, e: o.e.map(([i, j]) => [i, j]) })));

/** The solids of the body around joint `joint`, that carry what rides it: that joint's own and those of the joints
 *  joined to it (its parent and its children: for Spine2, Spine, Neck and the upper arms). A forearm or a head that
 *  swings past a riding object does not carry it. */
export const carrierSolids = (solids, joint) => solids.filter(o => o.joint === joint || PARENT[o.joint] === joint || PARENT[joint] === o.joint);

/** The solids placed: jointAt(j) -> { c: [x, y, z], turn: v -> v turned by the joint's rotation from rest }, s the
 *  body's scale. -> [{ joint, v (world corners), t, n (world normals), e, c (centre), r (radius around it) }]. */
export function placeSolids(solids, jointAt, s = 1) {
	return solids.map(o => {
		const J = jointAt(o.joint), v = o.v.map(p => add(J.c, J.turn(mul(p, s)))), c = mul(v.reduce(add, [0, 0, 0]), 1 / v.length);
		return { joint: o.joint, v, t: o.t, n: o.n.map(n => J.turn(n)), e: o.e, c, r: Math.max(...v.map(p => Math.hypot(...sub(p, c)))) };
	});
}

/** A box { c, ax: [3 unit axes], h: [3 half sizes] }: its corners and its 12 edges. */
const corners = b => [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => add(b.c, add(mul(b.ax[0], x * b.h[0]), add(mul(b.ax[1], y * b.h[1]), mul(b.ax[2], z * b.h[2])))))));
const BOX_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
/** Distance of point p to box b (0 inside). */
const pointBox = (p, b) => { const d = sub(p, b.c); return Math.hypot(...b.ax.map((u, k) => Math.max(0, Math.abs(dot(d, u)) - b.h[k]))); };
/** Distance of point p to the triangle a b c. */
function triDist(p, a, b, c) {
	const n = cross(sub(b, a), sub(c, a)), side = (x, y) => dot(cross(sub(y, x), sub(p, x)), n) >= 0;
	if (side(a, b) && side(b, c) && side(c, a)) return Math.abs(dot(sub(p, a), n)) / (Math.hypot(...n) || 1);
	return Math.min(segPoint(p, a, b), segPoint(p, b, c), segPoint(p, c, a));
}
function segPoint(p, x, y) { const xy = sub(y, x), l = dot(xy, xy), t = l > 0 ? Math.max(0, Math.min(1, dot(sub(p, x), xy) / l)) : 0; return Math.hypot(...sub(p, add(x, mul(xy, t)))); }
/** Distance of segments p1 q1 and p2 q2 (closest points of two segments, clamped). */
function segSeg(p1, q1, p2, q2) {
	const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
	if (a < 1e-12 || e < 1e-12) return a < 1e-12 ? segPoint(p1, p2, q2) : segPoint(p2, p1, q1);
	const c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
	let s = den > 1e-12 ? Math.max(0, Math.min(1, (b * f - c * e) / den)) : 0, t = (b * s + f) / e;
	if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); } else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / a)); }
	return Math.hypot(...sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
}

/** Distance (m) of a placed solid and a box: 0 when they meet. */
function solidBox(o, b) {
	const bc = corners(b), axes = [...o.n, ...b.ax];
	for (const [i, j] of o.e) { const d = sub(o.v[j], o.v[i]); for (const u of b.ax) { const n = unit(cross(d, u)); if (n) axes.push(n); } }
	const apart = axes.some(u => { // a separating axis: the two spans along it do not overlap
		let lo = Infinity, hi = -Infinity;
		for (const p of o.v) { const x = dot(p, u); if (x < lo) lo = x; if (x > hi) hi = x; }
		const m = dot(b.c, u), r = b.h[0] * Math.abs(dot(b.ax[0], u)) + b.h[1] * Math.abs(dot(b.ax[1], u)) + b.h[2] * Math.abs(dot(b.ax[2], u));
		return m - r > hi || m + r < lo;
	});
	if (!apart) return 0;
	let best = Infinity;
	for (const p of o.v) best = Math.min(best, pointBox(p, b));
	for (const p of bc) for (const [i, j, k] of o.t) best = Math.min(best, triDist(p, o.v[i], o.v[j], o.v[k]));
	for (const [i, j] of o.e) for (const [a, c] of BOX_EDGES) best = Math.min(best, segSeg(o.v[i], o.v[j], bc[a], bc[c]));
	return best;
}

/** How far boxes (an object: its box or its drawn parts) are from a placed body: { d (m, 0 when they touch), joint
 *  (of the nearest solid) }. A solid whose ball is further than the best so far is not worked out. */
export function bodyGap(placed, boxes) {
	let best = { d: Infinity, joint: null };
	const pairs = placed.flatMap(o => boxes.map(b => ({ o, b, low: Math.hypot(...sub(o.c, b.c)) - o.r - Math.hypot(...b.h) }))).sort((x, y) => x.low - y.low);
	for (const { o, b, low } of pairs) {
		if (low >= best.d) break;
		const d = solidBox(o, b);
		if (d < best.d) best = { d, joint: o.joint };
		if (d === 0) break;
	}
	return best;
}

/** Where an object riding joint `joint` of a body touches it: rel { c, ax } its centre and axes in the joint's frame,
 *  parts its boxes in its own frame ({ c, ax, h }, from its centre), s the scale. Along the line from the joint's
 *  solids' centre to its place, the place nearest to it whose gap to those solids is `gap` (m) or less: [x, y, z],
 *  or null when the joint has no solid. */
export function touchingAt(solids, joint, rel, parts, s = 1, gap = 0.015) {
	const own = placeSolids(solids.filter(o => o.joint === joint), () => ({ c: [0, 0, 0], turn: v => v }), s);
	if (!own.length) return null;
	const mid = mul(own.reduce((t, o) => add(t, o.c), [0, 0, 0]), 1 / own.length);
	const boxesAt = c => parts.map(p => ({ c: add(c, rel.ax.reduce((t, u, k) => add(t, mul(u, p.c[k])), [0, 0, 0])), ax: p.ax.map(a => unit(rel.ax.reduce((t, u, k) => add(t, mul(u, a[k])), [0, 0, 0]))), h: p.h }));
	const at = t => add(mid, mul(sub(rel.c, mid), t));
	if (bodyGap(own, boxesAt(rel.c)).d <= gap) return rel.c.slice();
	let lo = 0, hi = 1;
	for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (bodyGap(own, boxesAt(at(m))).d <= gap) lo = m; else hi = m; }
	return at(lo);
}
