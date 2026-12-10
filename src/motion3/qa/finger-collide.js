// COLLIDE for the fingers (#1113): the phalanx capsules (geometry.js fingerCapsules) against the scene bodies, as
// "fingers_<k> x <id>". The hand capsule ends at HandMiddle3, so a fingertip in a box went unreported. The fingers are
// the hand's: a spec's allow entry for the hand ({ part: "hand", object }: reachGrip's on what it grips) lets them touch
// as deep, and one for "fingers" sets theirs alone. Fingers on a body's top are on the ground there, as a sole on it
// (foot-checks.js): through the top face they may sit QA_LIMITS.groundAllow in it, the floor's allowance (floor.js);
// through a side face the usual allowance holds.
import { dot } from "../compiler/math.js";
import { boxNormal, fingerCapsules, sdBoxAt } from "./geometry.js";

const TOP = 0.7;

/**
 * Push COLLIDE "fingers_<k> x <id>" for each hand in each body at frame f. spheres: [id, box, centre, radius] of the
 * bodies (checks.js); allowed(part, id) the spec's allow depth or null; L.allow and L.groundAllow the defaults.
 */
export function fingerCollide(sk, s, f, spheres, L, allowed, push) {
	for (const side of ["Left", "Right"]) {
		const caps = fingerCapsules(sk, s, side);
		if (!caps.length) continue;
		const k = side === "Left" ? "l" : "r", part = `fingers_${k}`, wrist = s.P[sk.index[`${side}Hand`]], w0 = wrist[0], w1 = wrist[1], w2 = wrist[2];
		let reach = 0;
		for (let ci = 0; ci < caps.length; ci++) {
			const b = caps[ci][2], dx = w0 - b[0], dy = w1 - b[1], dz = w2 - b[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) + caps[ci][3];
			if (d > reach) reach = d;
		}
		for (let si = 0; si < spheres.length; si++) {
			const [id, box, c, rb] = spheres[si], dx = w0 - c[0], dy = w1 - c[1], dz = w2 - c[2], maxD = reach + rb;
			if (dx * dx + dy * dy + dz * dz > maxD * maxD) continue;
			const own = allowed(part, id) ?? allowed(`hand_${k}`, id);
			let excess = -Infinity, worst = 0, limit = 0;
			for (let ci = 0; ci < caps.length; ci++) {
				const [, a, b, r] = caps[ci], a0 = a[0], a1 = a[1], a2 = a[2], ex = (b[0] - a0) / 3, ey = (b[1] - a1) / 3, ez = (b[2] - a2) / 3;
				for (let i = 0; i < 4; i++) {
					const p0 = a0 + ex * i, p1 = a1 + ey * i, p2 = a2 + ez * i, depth = r - sdBoxAt(p0, p1, p2, box);
					if (depth <= 0) continue;
					const lim = own ?? (dot(boxNormal([p0, p1, p2], box), [0, 1, 0]) > TOP ? L.groundAllow : L.allow);
					if (depth - lim > excess) { excess = depth - lim; worst = depth; limit = lim; }
				}
			}
			if (excess > 0) push("COLLIDE", `${part} x ${id}`, f, worst, limit);
		}
	}
}
