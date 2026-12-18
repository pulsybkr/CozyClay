// Where the feet go before a sit on a prop: a body that stands with its feet over the seat's footprint (placed at the
// chair, the sofa or the bench) would keep them there as it sits, its shins and feet in the seat's front. The feet step
// forward first, out of that footprint, so the calves clear its front once seated (spec-layers.js then plays them as
// the written feet of a sit: legs.js stepFeet). Rig units (size.js): the body layer's own size.
// The footprint: of a prop with drawn parts, the parts a seated body's shins can meet (their bottom under KNEE; of a
// sit {on, part}, that part if it is one of them, else none); else the prop's box. Each turned as the prop and the
// part stand (prop-frame).
import { qRotate } from "./math.js";

/** m behind the ankle joint: a point there over the footprint makes the feet step (TRIGGER: the calf would sink in it
 *  deeper than the inside measure tells), and they step until a point CALF behind it is CLEAR out of it (the back of the
 *  drawn calf over a seated, upright shin: the cube and block looks 0.09). Parts with a bottom under KNEE are the ones a
 *  shin meets (m). */
const TRIGGER = 0.05, CALF = 0.1, CLEAR = 0.02, KNEE = 0.5, MOST = 0.8, AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** [x, z] half extents and centre, in the prop's own frame, of the boxes a sit on prop `p` (part: the part named) can meet. */
function footprint(p, part) {
	const ext = b => [0, 1, 2].map(k => [0, 1, 2].reduce((t, a) => t + Math.abs(qRotate(b.q, AXES[a])[k]) * b.h[a], 0)); // a turned part's half extents
	if (!p.parts) return [{ c: [0, 0], h: [p.size[0] / 2, p.size[2] / 2] }];
	return p.parts.filter(b => (part == null || b.names.has(part)) && p.c[1] + b.c[1] - ext(b)[1] < KNEE).map(b => ({ c: [b.c[0], b.c[2]], h: [ext(b)[0], ext(b)[2]] }));
}

/** feet { L: [0, d], R: [0, d] } (legs.js: metres in the body frame, d forward) that take both feet's calves out of the
 *  footprint of a sit on prop p from standing state st, or null when they are out of it already. */
export function seatFeet(st, p, part) {
	const fp = footprint(p, part), cs = Math.cos(p.turn), sn = Math.sin(p.turn), fx = Math.sin(st.yaw), fz = Math.cos(st.yaw);
	const inside = (x, z, m) => { const lx = (x - p.c[0]) * cs - (z - p.c[2]) * sn, lz = (x - p.c[0]) * sn + (z - p.c[2]) * cs; return fp.some(b => Math.abs(lx - b.c[0]) < b.h[0] + m && Math.abs(lz - b.c[1]) < b.h[1] + m); };
	if (!st.feet.some(f => inside(f.g[0] - fx * TRIGGER, f.g[1] - fz * TRIGGER, 0))) return null;
	const out = st.feet.map(f => { let t = 0; while (t < MOST && inside(f.g[0] + fx * (t - CALF), f.g[1] + fz * (t - CALF), CLEAR)) t += 0.01; return t; });
	const d = Math.round(Math.max(...out) * 100) / 100;
	return d > 0 ? { L: [0, d], R: [0, d] } : null;
}
