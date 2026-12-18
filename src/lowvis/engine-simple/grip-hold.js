// What a grip (grips.js) asks of a held prop while the clip is built.
//  - seatAt: a hold with a seat ({ q, at, n }: the prop's turn in the hand's rest frame, the point of it on the palm, the
//    frames it takes) moves the prop, from how it lay in the hand on the frame the hand took it (lay), to that seat over
//    n frames (eased; n 0: at once). take.js (a prop in one hand alone) and share.js (one hand of a shared hold) read it.
//  - pairFace: a prop held by two hands with a face ({ axis, c }: a hold's face, share.js) is turned about the line
//    between its two places, at most FACE_STEP a frame, until the + side of its axis `axis` (its screen, a sheet's face)
//    looks at the eyes of c, the character that holds it. The places stay on the hands: the turn is about their line.
import { INDEX as J, qAxisAngle } from "../rig17.js";
import { add, clamp, cross, dot, len, mixV, mul, norm, qMul, qRotate, qSlerp, smooth, sub } from "./math.js";

const FACE_STEP = 0.15; // rad a frame
const EYES = [0, 0.12, 0.1]; // the eyes in the Head joint's frame (grips.js FACE), scale 1
const E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** The seat of frame f: { q, at } from lay ({ q, at, f0 }) toward seat ({ q, at, n }). */
export function seatAt(lay, seat, f) {
	const w = seat.n > 0 ? smooth(clamp((f - lay.f0) / seat.n)) : 1;
	return { q: qSlerp(lay.q, seat.q, w), at: mixV(lay.at, seat.at, w) };
}

/** The turn q of prop p held at places g (its own frame) by hands at P (world), turned toward its face (p.face). */
export function pairFace(p, q, g, P) {
	const k = p.face;
	if (!k || g.length !== 2 || !k.c?.poseNow) return q;
	const line = qRotate(q, sub(g[1], g[0]));
	if (len(line) < 1e-6) return q;
	const l = norm(line), pose = k.c.poseNow, eyes = add(pose.pos[J.Head], qRotate(pose.quat[J.Head], mul(EYES, k.c.s ?? 1)));
	const mid = mixV(P[0], P[1], 0.5), d = sub(eyes, mid), n = qRotate(q, E[k.axis]);
	const flat = v => sub(v, mul(l, dot(v, l))), a = flat(n), b = flat(d);
	if (len(a) < 1e-6 || len(b) < 1e-6) return q;
	const turn = Math.atan2(dot(cross(a, b), l), dot(a, b));
	return qMul(qAxisAngle(l, clamp(turn, -FACE_STEP, FACE_STEP)), q);
}
