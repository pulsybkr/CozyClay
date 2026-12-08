// The props a contact sheet (render.mjs) draws as their edges alone, so the bodies show: a prop that does not move and
// stands between the sheet's camera and a character, as the walls and the ceiling of a closed room do when the sheet's
// camera, set back to frame the characters, falls outside the room. The scene is not changed; only how it is drawn.
import { JOINT_COUNT, qRotate } from "../rig17.js";

// the share of a body's joints (over the frames shown) a prop must hide from the camera to be drawn as its edges: a wall
// or a ceiling hides the whole body; a table in front of a seated body, its legs only, and stays solid
const HIDES = 0.5;

/** Whether the segment from eye to p crosses the box { c, q, size } whole before p: a box p is inside or on (a shell a
 *  body sits in, a wall a hand rests on) does not hide p; the view into it is the outline look's (render.mjs). */
function meets(eye, p, box) {
	const inv = [-box.q[0], -box.q[1], -box.q[2], box.q[3]], a = qRotate(inv, [0, 1, 2].map(k => eye[k] - box.c[k])), b = qRotate(inv, [0, 1, 2].map(k => p[k] - box.c[k]));
	let t0 = 0, t1 = 1;
	for (let k = 0; k < 3; k++) {
		const h = box.size[k] / 2, d = b[k] - a[k];
		if (Math.abs(d) < 1e-12) { if (Math.abs(a[k]) > h) return false; continue; }
		const u = (-h - a[k]) / d, v = (h - a[k]) / d;
		t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
		if (t0 > t1) return false;
	}
	return t1 < 1 - 1e-6;
}

/**
 * The ids of the still props of clip that hide at least HIDES of one character's joints from eye on frames (Set).
 * A prop that moves is never cut: what a body carries in front of its face is what the sheet must show.
 */
export function cutaway(clip, frames, eye) {
	const cut = new Set();
	const still = (clip.props ?? []).filter(p => p.pos.length === 3).map(p => ({ id: p.id, c: Array.from(p.pos), q: Array.from(p.quat), size: p.size }));
	for (const box of still) {
		for (const ch of clip.characters) {
			let hidden = 0, all = 0;
			for (const f of frames) for (let j = 0; j < JOINT_COUNT; j++, all++) { const o = (f * JOINT_COUNT + j) * 3; if (meets(eye, [ch.pos[o], ch.pos[o + 1], ch.pos[o + 2]], box)) hidden++; }
			if (all && hidden >= HIDES * all) { cut.add(box.id); break; }
		}
	}
	return cut;
}
