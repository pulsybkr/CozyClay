// A carry written on frame 0 has no pose from the frame before to take its grip from (a carry on frame f > 0 reads the
// arms as they ended frame f - 1, `pose` targets and all). It takes it from the arms as frame 0 solves them: the event
// notes where the prop lay (`first`), and each pass of frame 0, once the arms are solved, measures the grip from there.
import { qRotate, qY, sub } from "./math.js";

/** Notes on prop p (its place now) that its holder has no pose of an earlier frame: the grip is taken in `regrip`. */
export const noteFirst = (p, f, hasWorld) => { p.first = hasWorld ? null : { f, c: p.c.slice(), q: p.q.slice(), yaw: p.yaw }; };

/** On the frame the carry began without an earlier pose: the grip from the hands line h (handLine) of the pose solved on this pass. */
export function regrip(p, f, h) {
	if (p.first?.f !== f) return;
	p.c = p.first.c.slice(); p.q = p.first.q.slice(); p.yaw = p.first.yaw;
	if (p.slide) p.off = sub(h.mid, p.c);
	else { p.yawOff = p.yaw - h.yaw; p.off = qRotate(qY(-p.yaw), sub(h.mid, p.c)); }
}
