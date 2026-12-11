// The arm row (advice, compile-tool.mjs): an arm held out from the body, still, with nothing in the hand, for a second or
// more. A hand target keeps its value until a later key, so a gesture written as a point in the body frame stays up to
// the end of the shot unless a key brings it down; a body that stands with its arms out in front and does not move them
// reads as stiff (the "zombie" arms of the episodes dd8f2vzcu3q and speed-pari, docs/notes/lot-V5-bras-2026-12-11.md).
// The row tells the writer, who chooses: nothing here moves a body and nothing refuses a motion.
// Counted on a frame: the arm's latest hand target in the spec (as built) is a point in the body frame (a mime: not
// "rest", not a place on a prop, a body or the world), the hand holds nothing (hold, carry and place as written), its
// elbow has no target, the line from the shoulder to the wrist is more than ARM.out degrees from the trunk's down
// (Neck to Hips: a hanging arm is about 8), and the wrist moves less than ARM.still x scale metres from the frame
// before in the Hips frame. A run of such frames of at least ARM.seconds is told, one instance per run.
import { INDEX as J, JOINT_COUNT } from "../rig17.js";
import { qConj, qRotate } from "../engine-simple/math.js";
import { hang } from "../engine-simple/gait.js";
import { spanTag } from "./instances.mjs";

/** out: degrees from hanging; still: metres a frame at scale 1; seconds: the least run told. */
export const ARM = Object.freeze({ out: 45, still: 0.004, seconds: 2 }); // 30 deg and 1 s fired on 20 shots of 21 (dd8f2): relaxed 2026-12-11
const SIDES = [["L", J.LeftArm, J.LeftHand], ["R", J.RightArm, J.RightHand]], DEG = 180 / Math.PI;
const r2 = v => Math.round(v * 100) / 100;
/** Where a free hand hangs, in the body frame from the Hips joint (gait.js hang), as the note writes it. */
const HANG = (() => { const [x, y, z] = hang(1); return `[${r2(x)}, ${r2(y)}, ${r2(z)}] (right: x negated)`; })();

/** What one arm of a character's actions does on each frame: { key (the frame of its latest hand target), to } or null
 *  where it holds something, its elbow has a target or its target is not a body-frame point. */
function armState(acts, side, F) {
	const out = new Array(F).fill(null), held = new Set(), list = (acts ?? []).filter(a => Array.isArray(a) && Number.isFinite(a[0])).sort((x, y) => x[0] - y[0]);
	let to = null, key = null, elbow = null, placing = -1, n = 0;
	for (let f = 0; f < F; f++) {
		for (; n < list.length && list[n][0] <= f; n++) {
			const [at, verb, o = {}] = list[n];
			if (verb === "pose") {
				const t = side === "L" ? o.L ?? o.hands : o.R ?? (Array.isArray(o.hands) ? [-o.hands[0], o.hands[1], o.hands[2]] : o.hands);
				if (t !== undefined) { to = t; key = at; }
				if (o[`elbow${side}`] !== undefined) elbow = o[`elbow${side}`];
			} else if (verb === "hold" && (o.hand === "both" || (o.hand === "L" ? "L" : "R") === side)) held.add(o.prop);
			else if (verb === "carry") held.add(o.prop);
			else if (verb === "release" && (!o.hand || o.hand === side)) held.delete(o.prop);
			else if (verb === "place") { held.delete(o.prop); placing = at + (o.over ?? 12); to = null; }
		}
		out[f] = !held.size && f > placing && (elbow == null || elbow === "rest") && Array.isArray(to) ? { key, to } : null;
	}
	return out;
}

/** The arm rows of a clip: one per character that has a run, its instances one per run of either arm, the longest first. */
export function armRows(clip, spec) {
	const F = clip.frameCount, fps = clip.fps ?? 24, least = Math.ceil(ARM.seconds * fps - 1e-9), rows = [];
	for (const c of clip.characters) {
		const s = c.scale ?? 1, at = (f, j) => { const i = (f * JOINT_COUNT + j) * 3; return [c.pos[i], c.pos[i + 1], c.pos[i + 2]]; };
		const hips = f => { const i = f * JOINT_COUNT * 4; return [c.quat[i], c.quat[i + 1], c.quat[i + 2], c.quat[i + 3]]; };
		const own = (f, j) => { const p = at(f, j), h = at(f, J.Hips); return qRotate(qConj(hips(f)), [p[0] - h[0], p[1] - h[1], p[2] - h[2]]); };
		const inst = [];
		for (const [side, shoulder, wrist] of SIDES) {
			const state = armState(spec?.[c.id], side, F);
			let run = null;
			const close = () => { if (run && run.b - run.a + 1 >= least) inst.push(run); run = null; };
			for (let f = 0; f < F; f++) {
				const sh = at(f, shoulder), w = at(f, wrist), down = at(f, J.Hips).map((v, k) => v - at(f, J.Neck)[k]), arm = w.map((v, k) => v - sh[k]);
				const cos = (arm[0] * down[0] + arm[1] * down[1] + arm[2] * down[2]) / (Math.hypot(...arm) * Math.hypot(...down) || 1), deg = Math.acos(Math.max(-1, Math.min(1, cos))) * DEG;
				const moved = f ? Math.hypot(...own(f, wrist).map((v, k) => v - own(f - 1, wrist)[k])) : 0;
				const st = state[f], ok = st && deg > ARM.out && moved < ARM.still * s;
				if (!ok || (run && run.key !== st.key)) close();
				if (!ok) continue;
				run ??= { side, a: f, b: f, key: st.key, to: st.to, deg: 0 };
				run.b = f; run.deg = Math.max(run.deg, deg);
			}
			close();
		}
		if (!inst.length) continue;
		const note = r => `advice: ${r.side} arm ${Math.round(r.deg)} deg out from hanging, still, empty-handed, ${spanTag(r)}: the pose at f${r.key} keeps its wrist at [${r.to.join(", ")}] until a later key; once the gesture has read, pose { ${r.side}: "rest", over: 12 } (a free hand hangs at ${HANG}), unless the shot asks for the arm up`;
		const list = inst.map(r => ({ ...r, value: (r.b - r.a + 1) / fps, frame: r.a, tag: `${r.side} ${spanTag(r)}`, note: note(r) })).sort((x, y) => y.value - x.value || x.a - y.a), w = list[0];
		rows.push({ key: `arm:${c.id}`, label: "arm held out, still, nothing in the hand", short: "arm held out", value: w.value, unit: "s", frame: w.frame, who: c.id, worse: 1, note: w.note, inst: list });
	}
	return rows;
}
