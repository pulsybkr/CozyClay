#!/usr/bin/env node
// Lot M2 (18/12): grips on hold (src/lowvis/engine-simple/grips.js, grip-hold.js), give {prop, to}, the VRM call marked
// by phone.ear (src/figure-drink.js), the grip notes of the gate (bin/video-studio/motion-grip-gate.mjs), a grip kept
// from shot to shot (inside-held.mjs, motion-carry.mjs, motion-keep.mjs) and the agent texts. Each grip is measured on
// the clip after, and against the same take written without the grip (before: the hold and a pose to the same place).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { expandGrips, usesGrips, withGrips } from "../src/lowvis/engine-simple/grips.js";
import { INDEX as J, qConj, qRotate } from "../src/lowvis/rig17.js";
import { drinkCues } from "../src/figure-drink.js";
import { clipTrack } from "../src/lowvis/studio/take.js";
import { palms } from "../tools/lowvis/interaction-scenes.mjs";
import { applyRigidDelta, heldObjectDelta } from "../src/figure-hand-frames.js";
import { add, angle, apply, dist, matFromQuat, mul, sub, T } from "../src/motion3/compiler/math.js";
import { measure } from "../src/lowvis/pi/measure.mjs";
import { gripReport } from "../bin/video-studio/motion-gate.mjs";
import { gripNotes } from "../bin/video-studio/motion-grip-gate.mjs";
import { heldOn } from "../src/lowvis/pi/inside-held.mjs";
import { carryHolds } from "../bin/video-studio/motion-carry.mjs";
import { keptFromBefore } from "../bin/video-studio/motion-keep.mjs";
import { serializeClip } from "../src/lowvis/clip.js";
import { specFormat } from "../src/lowvis/pi/prompt.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { remindFor } from "../bin/video-studio/reminders.mjs";

const table = { id: "table", size: [1.2, 0.9, 0.4], at: [0, 0.45, 0.45] };
const A = { id: "a", at: [0, 0], heading: 0 }, B = { id: "b", at: [0, 0.95], heading: 180 };
const phoneUp = { id: "phone", size: [0.075, 0.15, 0.01], at: [-0.18, 0.975, 0.3], moves: true };
const phoneFlat = { id: "phone", size: [0.075, 0.01, 0.15], at: [-0.18, 0.905, 0.3], moves: true };
const paperFlat = { id: "paper", size: [0.21, 0.003, 0.297], at: [0, 0.9015, 0.33], moves: true };
const bagFloor = { id: "sac", size: [0.3, 0.3, 0.12], at: [-0.32, 0.15, 0.2], moves: true };
const build = (spec, props, chars = [A], frames = 60) => buildClip(structuredClone(spec), { frames, characters: structuredClone(chars), props: structuredClone(props) });

// geometry: the hand's palm point (touch.js), the head of grips.js FACE, a prop's box
const jp = (c, f, j) => Array.from(c.pos.slice((f * 17 + j) * 3, (f * 17 + j) * 3 + 3)), jq = (c, f, j) => Array.from(c.quat.slice((f * 17 + j) * 4, (f * 17 + j) * 4 + 4));
const at = (c, f, j, v) => add(jp(c, f, j), qRotate(jq(c, f, j), v));
const palm = (c, f, i) => at(c, f, i ? J.RightHand : J.LeftHand, [(i ? -1 : 1) * 0.0575, -0.019, 0]);
const pp = (p, f) => Array.from(p.pos.length === 3 ? p.pos : p.pos.slice(f * 3, f * 3 + 3)), pq = (p, f) => Array.from(p.quat.length === 4 ? p.quat : p.quat.slice(f * 4, f * 4 + 4));
const box = (p, f, w) => { const l = qRotate(qConj(pq(p, f)), sub(w, pp(p, f))); return Math.hypot(...l.map((v, k) => Math.max(0, Math.abs(v) - p.size[k] / 2))); };
const axis = (p, f, k) => qRotate(pq(p, f), [0, 1, 2].map(n => (n === k ? 1 : 0)));
const thin = p => p.size.indexOf(Math.min(...p.size)), long = p => p.size.indexOf(Math.max(...p.size));
const line = (a, b) => Math.min(angle(a, b), angle(a.map(v => -v), b));
const eyes = (c, f) => at(c, f, J.Head, [0, 0.12, 0.1]);
const R = 1, F = 55;

// 1. A spec with no grip and no give is built as before, to the byte (a clip pinned before the lot: hold, pose, carry, walk, release).
{
	const props = [table, { ...phoneFlat }, { ...paperFlat, at: [0.1, 0.9015, 0.33] }, { ...bagFloor, at: [-0.45, 0.15, 0.1] }];
	const spec = { a: [[0, "idle"], [4, "hold", { prop: "phone", hand: "R", over: 12 }], [18, "pose", { R: [-0.12, 0.32, 0.28], over: 12 }], [34, "hold", { prop: "paper", hand: "L", over: 10 }], [50, "carry", { prop: "paper", over: 10 }], [70, "release", { prop: "phone" }]], b: [[0, "idle"], [10, "walk", { to: [0.6, 1.2] }], [40, "pose", { look: "a" }]] };
	const { clip } = build(spec, props, [A, { id: "b", at: [0.8, 1.8], heading: 180 }], 90);
	const sha = createHash("sha256").update(JSON.stringify(clip, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v, x => Math.round(x * 1e5)) : v))).digest("hex").slice(0, 16);
	assert.equal(sha, "2600a647313555e4", "a spec without grip builds the clip it built before lot M2");
	assert.equal(usesGrips(spec), false);
	let seen = null;
	withGrips(spec, {}, s => (seen = s));
	assert.equal(seen, spec, "withGrips hands a spec without grip to the build untouched");
	assert.equal(clip.characters.some(c => c.calls), false);
}

// 2. phone.front: before, the hold and a pose to the same place keep the turn the phone had on the table.
{
	const after = build({ a: [[0, "idle"], [6, "hold", { prop: "phone", hand: "R", over: 12, grip: "phone.front" }]] }, [table, phoneFlat]).clip;
	const before = build({ a: [[0, "idle"], [6, "hold", { prop: "phone", hand: "R", over: 12 }], [8, "pose", { R: [-0.07, 0.36, 0.3], over: 12 }]] }, [table, phoneFlat]).clip;
	const screen = clip => { const p = clip.props.find(x => x.id === "phone"), c = clip.characters[0]; return line(axis(p, F, thin(p)), sub(eyes(c, F), pp(p, F))); };
	const a = after.props.find(x => x.id === "phone"), c = after.characters[0];
	console.log(`phone.front: screen to eyes ${screen(before).toFixed(0)}° -> ${screen(after).toFixed(0)}°, palm ${(box(a, F, palm(c, F, R)) * 1000).toFixed(0)} mm`);
	assert(screen(after) < 10 && screen(before) > 35, "the screen faces the eyes");
	assert(box(a, F, palm(c, F, R)) < 0.01, "the phone lies on the palm");
	for (const up of [phoneUp]) { const cl = build({ a: [[0, "idle"], [6, "hold", { prop: "phone", hand: "R", over: 12, grip: "phone.front" }]] }, [table, up]).clip; assert(screen(cl) < 10, "a standing phone too"); }
}

// 3. phone.ear: along the line from the ear to the mouth, beside the head and not in it; marked for the VRM call.
{
	for (const ph of [phoneUp, phoneFlat]) {
		const { clip } = build({ a: [[0, "idle"], [6, "hold", { prop: "phone", hand: "R", over: 12, grip: "phone.ear" }]] }, [table, ph]);
		const p = clip.props.find(x => x.id === "phone"), c = clip.characters[0];
		const ear = at(c, F, J.Head, [-0.075, 0.09, 0]), mouth = at(c, F, J.Head, [0, 0.03, 0.1]), centre = at(c, F, J.Head, [0, 0.1, 0.03]);
		const lean = line(axis(p, F, long(p)), sub(mouth, ear)), gap = (box(p, F, centre) - 0.09) * 1000;
		console.log(`phone.ear (${ph === phoneUp ? "standing" : "flat"}): ear-mouth ${lean.toFixed(0)}° (before 58-84°), head gap ${gap.toFixed(0)} mm (before -21), ear ${(dist(pp(p, F), ear) * 1000).toFixed(0)} mm`);
		assert(lean < 15 && gap > -5 && dist(pp(p, F), ear) < 0.12 && box(p, F, palm(c, F, R)) < 0.01);
		assert.deepEqual(c.calls?.map(m => [m.prop, m.hand, m.from]), [["phone", 1, 18]]);
	}
}

// 4. paper.read (one hand) and paper.two_hands (option B: both hands turn the sheet so its face meets the eyes).
{
	const face = (clip, f = F) => { const p = clip.props.find(x => x.id === "paper"), c = clip.characters[0]; return line(axis(p, f, thin(p)), sub(eyes(c, f), pp(p, f))); };
	const two = build({ a: [[0, "idle"], [6, "hold", { prop: "paper", over: 12, grip: "paper.two_hands" }]] }, [table, paperFlat]).clip;
	const twoBefore = build({ a: [[0, "idle"], [6, "hold", { prop: "paper", hand: "both", over: 12 }]] }, [table, paperFlat]).clip; // as the corpus writes it (hold/both, 5 of 9 sheets)
	const one = build({ a: [[0, "idle"], [6, "hold", { prop: "paper", hand: "R", over: 12, grip: "paper.read" }]] }, [table, paperFlat]).clip;
	const p = two.props.find(x => x.id === "paper"), c = two.characters[0];
	const tilt = clip => { const q = clip.props.find(x => x.id === "paper"); return line(axis(q, F, thin(q)), [0, 1, 0]); }, far = clip => dist(pp(clip.props.find(x => x.id === "paper"), F), eyes(clip.characters[0], F)) * 1000;
	console.log(`paper.two_hands: raised from flat ${tilt(twoBefore).toFixed(0)}° -> ${tilt(two).toFixed(0)}°, eyes ${far(twoBefore).toFixed(0)} -> ${far(two).toFixed(0)} mm, face to eyes ${face(two).toFixed(0)}°; paper.read ${tilt(one).toFixed(0)}°, ${face(one).toFixed(0)}°`);
	assert(face(two) < 15 && face(one) < 10, "the face of the sheet toward the eyes");
	assert(tilt(twoBefore) < 10 && tilt(two) > 30 && tilt(one) > 30, "held up, not flat like a tray");
	assert(far(two) < 450 && far(twoBefore) > 500, "at reading distance");
	assert(box(p, F, palm(c, F, 0)) < 0.01 && box(p, F, palm(c, F, 1)) < 0.01, "both hands on the sheet");
	assert.equal(two.characters[0].holds[F], 3);
}

// 5. bag.hand: taken from the floor by its top, hanging upright by the leg; a carry with a grip is that hold (no gap).
{
	const spec = grip => ({ a: [[0, "idle"], [2, "pose", { bow: 55, over: 10 }], [6, "carry", { prop: "sac", hand: "R", over: 16, ...(grip ? { grip } : {}) }], [24, "pose", { bow: 0, over: 16 }]] });
	const after = build(spec("bag.hand"), [bagFloor]).clip, before = build(spec(null), [bagFloor]).clip;
	const tip = (c, f, i) => at(c, f, i ? J.RightHand : J.LeftHand, [(i ? -1 : 1) * 0.17, -0.01, 0]); // the fingers round the top
	const gap = clip => { const p = clip.props.find(x => x.id === "sac"), c = clip.characters[0]; return Math.min(...[0, 1].flatMap(i => [box(p, F, palm(c, F, i)), box(p, F, tip(c, F, i))])) * 1000; };
	const p = after.props.find(x => x.id === "sac");
	console.log(`bag.hand: hand to bag ${gap(before).toFixed(0)} mm -> ${gap(after).toFixed(0)} mm, upright ${line(axis(p, F, 1), [0, 1, 0]).toFixed(0)}°`);
	assert(gap(before) > 300 && gap(after) < 10 && line(axis(p, F, 1), [0, 1, 0]) < 10);
	assert(pp(p, F)[1] - 0.15 > 0.3, "lifted off the floor");
}

// 6. give: one action on the giver; the receiver takes it, the giver lets go; with a walk of the receiver after.
{
	const spec = { a: [[0, "idle"], [4, "hold", { prop: "paper", hand: "R", over: 10, grip: "paper.read" }], [24, "give", { prop: "paper", to: "b" }]], b: [[0, "idle"], [60, "walk", { to: [0.5, 1.6] }]] };
	const { clip } = build(spec, [table, paperFlat], [A, B], 90);
	const p = clip.props.find(x => x.id === "paper"), [a, b] = clip.characters;
	assert.deepEqual([p.by[30], p.by[45], p.by[89]], [["a"], ["a", "b"], ["b"]]);
	assert.equal(a.holds[89] ?? 0, 0, "the giver's hands are free");
	assert(box(p, 89, palm(b, 89, R)) < 0.01, "in the receiver's palm as it walks");
	assert(dist(pp(p, 89), pp(p, 59)) > 0.3, "the sheet goes with the receiver's walk");
	assert.deepEqual([...heldOn(spec)].map(([id, h]) => [id, h.who]), [["paper", "b"]]);
	assert.throws(() => build({ a: [[0, "idle"], [4, "hold", { prop: "paper", hand: "R" }], [24, "give", { prop: "paper", to: "a" }]] }, [table, paperFlat]), /give wants to/);
	assert.throws(() => build({ a: [[0, "idle"], [4, "hold", { prop: "paper", hand: "R", grip: "paper.fold" }]] }, [table, paperFlat]), /grip wants one of/);
}

// 7. The VRM call: phone.ear's mark makes a call cue whatever the prop's name, laid along the ear and the cheek.
{
	const props = name => [table, { ...phoneFlat, id: name }];
	for (const name of ["phone", "gadget"]) {
		const spec = { a: [[0, "idle"], [6, "hold", { prop: name, hand: "R", over: 12, grip: "phone.ear" }]] }, { clip } = build(spec, props(name));
		const track = clipTrack(clip, 0, { spec, scene: { props: [props(name)[1]] } }), f = 50, row = track.grasps.frames[f], g = row.find(x => x?.sip);
		assert.equal(g?.sip.kind, "call", `${name}: a call cue`);
		assert.deepEqual(g.sip.axes, { screen: [0, 1, 0], top: [0, 0, 1] });
		const { anchors, sk, out } = palms(track, "y-bot-tpose", f), held = row.find(Boolean), p = clip.props.find(x => x.id === name);
		const o = applyRigidDelta(heldObjectDelta(anchors, held.bits, held.weight), pp(p, f), pq(p, f)), L = sk.landmarks, h = sk.index.Head;
		const basis = mul(out.R[h], T(sk.restWorldRot[h])), ear = add(add(out.P[h], apply(out.R[h], L.headCentre)), apply(basis, [-(L.headRadii[0] + 0.003), -0.22 * L.headRadii[1], 0]));
		const mouth = add(out.P[h], apply(out.R[h], L.mouth)), lean = line(apply(matFromQuat(o.quat), [0, 0, 1]), sub(mouth, ear));
		console.log(`VRM call (${name}): height to ear-mouth ${lean.toFixed(0)}°, ${(dist(o.pos, ear) * 1000).toFixed(0)} mm from the ear (before: no cue on a flat phone)`);
		assert(lean < 20 && dist(o.pos, ear) < 0.09);
	}
	// a track with no mark keeps the guess by name: a "gadget" lifted to the ear is no call
	const c = { scale: 1, pos: new Float32Array(17 * 3 * 4), quat: new Float32Array(17 * 4 * 4) };
	assert.deepEqual(drinkCues(c, { id: "gadget", size: [0.07, 0.15, 0.01], pos: new Float32Array(12) }, null, [2, 2, 2, 2]), []);
	assert.equal(drinkCues({ ...c, calls: [{ prop: "gadget", hand: 1, from: 0, to: null, screen: [0, 0, 1], top: [0, 1, 0] }] }, { id: "gadget", size: [0.07, 0.15, 0.01] }, null, [2, 2, 2, 2])[1]?.kind, "call");
}

// 8. The gate's grip notes: never a refusal, each where it applies, none on a held grip.
{
	const notes = (spec, props, chars = [A]) => { const scene = { frames: 60, characters: chars, props }, { clip, aux } = build(spec, props, chars); const m = measure(clip, aux, { spec }); return gripNotes({ rows: Array.isArray(m) ? m : m.rows, spec, scene, clip }).map(n => n.kind); };
	assert.deepEqual(notes({ a: [[0, "idle"], [6, "hold", { prop: "phone", hand: "R", over: 12, grip: "phone.ear" }]] }, [table, phoneUp]), []);
	assert.deepEqual(notes({ a: [[0, "idle"], [6, "hold", { prop: "paper", over: 12, grip: "paper.two_hands" }]] }, [table, paperFlat]), []);
	assert.deepEqual(notes({ a: [[0, "idle"], [2, "pose", { bow: 55, over: 10 }], [6, "carry", { prop: "sac", over: 16 }], [24, "pose", { bow: 0, over: 16 }]] }, [bagFloor]), ["held-off", "held-off", "no-grip"]);
	assert.deepEqual(notes({ a: [[0, "idle"], [10, "hold", { prop: "phone", hand: "R", over: 0 }], [12, "pose", { R: [-0.12, 0.32, 0.28], over: 12 }]] }, [table, phoneUp]), ["took", "no-grip"]);
	{ // the jump read on the clip itself, with no measure rows (a one-hand hold with no at has no took row)
		const spec = { a: [[0, "idle"], [10, "hold", { prop: "phone", hand: "R", over: 0 }]] }, { clip } = build(spec, [table, phoneUp]);
		const took = gripNotes({ rows: [], spec, scene: { characters: [A], props: [table, phoneUp] }, clip }).find(n => n.kind === "took");
		assert(took?.mm > 150 && took.frame === 10, "a phone pulled to the hand on one frame");
	}
	assert.deepEqual(notes({ a: [[0, "idle"], [6, "hold", { prop: "phone", hand: "R", over: 12, grip: "phone.front" }], [30, "pose", { R: [-0.25, -0.1, 0.25], over: 8 }]] }, [table, phoneFlat]), ["turn"]);
	assert.deepEqual(notes({ a: [[0, "idle"], [4, "hold", { prop: "paper", hand: "R", over: 10, grip: "paper.read" }], [24, "give", { prop: "paper", to: "b" }]], b: [[0, "idle"]] }, [table, paperFlat], [A, B]), []);
	const far = notes({ a: [[0, "idle"], [4, "hold", { prop: "paper", hand: "R", over: 10, grip: "paper.read" }], [24, "give", { prop: "paper", to: "b" }]], b: [[0, "idle"]] }, [table, paperFlat], [A, { ...B, at: [0, 2.6] }]);
	assert.deepEqual(far, ["head", "give"], "two 2.6 m apart: the sheet swept through the receiver's head");
	const head = { characters: [{ id: "a", scale: 1, holds: [2], pos: new Float32Array(17 * 3), quat: new Float32Array(17 * 4).map((_, k) => (k % 4 === 3 ? 1 : 0)) }], props: [{ id: "phone", size: [0.07, 0.15, 0.01], by: [["a"]], pos: new Float32Array([0, 0.1, 0.03]), quat: new Float32Array([0, 0, 0, 1]) }], frameCount: 1 };
	assert(gripNotes({ clip: head }).some(n => n.kind === "head" && n.mm > 15), "a phone in the head");
	assert.deepEqual(gripReport({ spec: {}, scene: {}, clip: null }), {});
	assert.match(gripReport({ spec: { a: [[0, "hold", { prop: "sac", hand: "R" }]] }, scene: {}, clip: null }).gripText, /^Grip notes \(installed all the same\): 1\n- a holds sac at f0 with no grip.*"bag\.hand"/);
}

// 9. A grip held at the end of a shot is held again with it in the next (motion-carry.mjs); a shoulder bag is no hand's.
{
	const held = heldOn({ a: [[0, "hold", { prop: "phone", hand: "R", grip: "phone.ear" }], [0, "hold", { prop: "sac", hand: "L", grip: "bag.shoulder" }]] });
	assert.deepEqual([...held], [["phone", { who: "a", hand: "R", from: 0, grip: "phone.ear" }]]);
	const next = carryHolds({ a: [[0, "idle"]] }, [{ prop: "phone", who: "a", hand: "R", from: "S1", grip: "phone.ear" }], { characters: [A] }).spec;
	assert.deepEqual(next.a[0], [0, "hold", { prop: "phone", hand: "R", over: 0, grip: "phone.ear" }]);
	const { clip } = build(next, [table, phoneUp]);
	assert(dist(pp(clip.props.find(x => x.id === "phone"), 30), at(clip.characters[0], 30, J.Head, [-0.075, 0.09, 0])) < 0.12, "still at the ear");
	assert.equal(expandGrips(next, { characters: [A], props: [table, phoneUp] }).calls[0].from, 0);
	// a bag on the shoulder is worn in the next shot (motion-keep.mjs reads the grip as the ride it is)
	const scene = { frames: 40, characters: [A], props: [bagFloor] }, worn = { a: [[0, "idle"], [4, "hold", { prop: "sac", hand: "R", grip: "bag.shoulder" }]] };
	const dir = mkdtempSync(join(tmpdir(), "p117-"));
	mkdirSync(join(dir, "S1"));
	writeFileSync(join(dir, "S1.json"), JSON.stringify({ spec: worn, scene }));
	writeFileSync(join(dir, "S1", "clip.json"), serializeClip(build(worn, [bagFloor], [A], 40).clip));
	const kept = keptFromBefore({ timeline: { shots: [{ id: "S1", set: "x" }, { id: "S2", set: "x" }] }, shotId: "S2", motionsDir: dir, scene }).keptFromBefore;
	rmSync(dir, { recursive: true, force: true });
	assert.deepEqual(kept?.map(k => [k.prop, k.kind, k.joint, k.of]), [["sac", "ride", "Spine2", "a"]]);
}

// 10. The texts the agents read: the engine's SPEC FORMAT, the manual's motion step, the reminder.
{
	assert.match(specFormat(), /hold \{prop, hand, grip\}[^]*"phone\.ear"[^]*"bag\.shoulder"[^]*give \{prop, to, hand\?, toHand\?, over\?\}/);
	const motion = videoManual({ surface: "mcp", step: "motion" });
	assert.match(motion, /Grips: [^]*grip: "phone\.ear"[^]*"paper\.two_hands"[^]*"bag\.hand"[^]*\[f, "give", \{prop: "letter", to: "b"\}\]/);
	assert.match(videoManual({ surface: "agent", step: "motion" }), /Grips: /);
	assert.match(remindFor("video_animate_shot"), /hold with grip[^]*give \{prop, to\}/);
}
console.log("PASS video-studio p117 (grips, give, VRM call, grip notes)");
