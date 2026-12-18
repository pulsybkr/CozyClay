#!/usr/bin/env node
// Lot M4 (18/12): gestures between two bodies written by one action of the one who does it (src/lowvis/engine-simple/
// pairs.js: touch, hug, handshake, push {to: character}), written out as walk, turn, idle and pose keys for both bodies
// before the build, in any spec (not the cinematic blocking alone, and beside other moves). Each gesture is measured
// after, and against how it was written before the lot (a pose to the other body, or the cinematic blocking-pair.mjs).
// Measures: the palm to its target (the drawn part of the other, its hand or its back), how far the trunk bends, the
// two chests (box to box: a gap, or a depth when negative), the heads, how far the pushed body goes back.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { expandPairs, usesPairs, withPairs } from "../src/lowvis/engine-simple/pairs.js";
import { writtenOut } from "../src/lowvis/engine-simple/grips.js";
import { bodyParts } from "../src/lowvis/engine-simple/body-parts.js";
import { INDEX as J, qConj, qRotate } from "../src/lowvis/rig17.js";
import { measure } from "../src/lowvis/pi/measure.mjs";
import { refusals } from "../bin/video-studio/motion-gate.mjs";
import { pairGesture } from "../bin/video-studio/blocking-pair.mjs";
import { createCompileTool } from "../src/lowvis/pi/compile-tool.mjs";
import { specFormat } from "../src/lowvis/pi/prompt.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { manualBefore } from "./lowvis/manual-before.mjs";

const F = 110, mm = v => Math.round(v * 1000);
const two = (gap, x = 0) => [{ id: "a", at: [0, 0], heading: 0 }, { id: "b", at: [x, gap], heading: 180 }];
const sha = clip => createHash("sha256").update(JSON.stringify(clip, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v, x => Math.round(x * 1e5)) : v))).digest("hex").slice(0, 16);

// geometry: joints, the block look's drawn parts (boxes in their joint's frame), the palm and the back of a hand
const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), dist = (a, b) => Math.hypot(...sub(a, b));
const jp = (c, f, j) => Array.from(c.pos.slice((f * 17 + j) * 3, (f * 17 + j) * 3 + 3)), jq = (c, f, j) => Array.from(c.quat.slice((f * 17 + j) * 4, (f * 17 + j) * 4 + 4));
const PARTS = bodyParts("block");
const part = (c, f, name) => { const p = PARTS.find(x => x.name === name); return { c: add(jp(c, f, p.joint), qRotate(jq(c, f, p.joint), p.c)), q: jq(c, f, p.joint), h: p.h }; };
const sd = (b, w) => { const l = qRotate(qConj(b.q), sub(w, b.c)), d = l.map((v, k) => Math.abs(v) - b.h[k]), o = Math.hypot(...d.map(v => Math.max(0, v))); return o > 0 ? o : Math.max(...d); };
/** Box A against box B: the least signed distance of A's surface (a 7 x 7 grid on each face) to B (negative: that deep in it). */
function gap(A, B) {
	let m = Infinity;
	for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) for (let k = 0; k <= 6; k++) {
		const u = [i, j, k].map(t => -1 + t / 3);
		if (u.some(v => Math.abs(v) === 1)) m = Math.min(m, sd(B, add(A.c, qRotate(A.q, u.map((v, x) => v * A.h[x])))));
	}
	return m;
}
const handAt = (c, f, i, y) => add(jp(c, f, i ? J.RightHand : J.LeftHand), qRotate(jq(c, f, i ? J.RightHand : J.LeftHand), [(i ? -1 : 1) * 0.0575, y, 0]));
const palm = (c, f, i) => handAt(c, f, i, -0.019), backOf = (c, f, i) => handAt(c, f, i, 0.019);
const hinge = (c, f) => { const v = sub(jp(c, f, J.Spine2), jp(c, f, J.Hips)); return (Math.acos(v[1] / Math.hypot(...v)) * 180) / Math.PI; };
const most = (n, fn) => Math.max(...Array.from({ length: n }, (_, f) => fn(f))), least = (n, fn) => Math.min(...Array.from({ length: n }, (_, f) => fn(f)));

/** The clip of a spec, its rows as the compile tool measures them (on the spec as built) and the gate's refusals. */
function run(spec, chars, frames = F, props = []) {
	const def = { frames, characters: structuredClone(chars), props: structuredClone(props) }, built = buildClip(structuredClone(spec), def), asBuilt = writtenOut(spec, def);
	const rows = measure(built.clip, built.aux, { spec: asBuilt, inside: { def, spec: asBuilt, look: "block", bodies: true } });
	return { ...built, rows, refused: refusals({ rows, spec, scene: def, clip: built.clip, look: "block" }), spans: expandPairs(spec, def).spans, A: built.clip.characters[0], B: built.clip.characters[1] };
}
const through = r => r.rows.filter(x => /^body:.*limbs>/.test(x.key) && x.who !== undefined);
const table = [];

// 1. A spec with none of the four is built as before, to the byte: the clip p117 pinned before lot M2, and a gait push to
//    a place (push with an array to stays the gait), a hand on a shoulder by a pose and a walk (pinned on HEAD dd7c719b).
{
	const props = [{ id: "table", size: [1.2, 0.9, 0.4], at: [0, 0.45, 0.45] }, { id: "phone", size: [0.075, 0.01, 0.15], at: [-0.18, 0.905, 0.3], moves: true }, { id: "paper", size: [0.21, 0.003, 0.297], at: [0.1, 0.9015, 0.33], moves: true }, { id: "sac", size: [0.3, 0.3, 0.12], at: [-0.45, 0.15, 0.1], moves: true }];
	const spec = { a: [[0, "idle"], [4, "hold", { prop: "phone", hand: "R", over: 12 }], [18, "pose", { R: [-0.12, 0.32, 0.28], over: 12 }], [34, "hold", { prop: "paper", hand: "L", over: 10 }], [50, "carry", { prop: "paper", over: 10 }], [70, "release", { prop: "phone" }]], b: [[0, "idle"], [10, "walk", { to: [0.6, 1.2] }], [40, "pose", { look: "a" }]] };
	const chars = [{ id: "a", at: [0, 0], heading: 0 }, { id: "b", at: [0.8, 1.8], heading: 180 }];
	assert.equal(sha(buildClip(structuredClone(spec), { frames: 90, characters: structuredClone(chars), props }).clip), "2600a647313555e4", "the clip of before lot M2");
	const gait = { a: [[0, "idle"], [6, "push", { to: [0, 0.3] }], [30, "pose", { L: { joint: "RightArm", of: "b" }, over: 10 }], [50, "pose", { L: "rest", over: 10 }]], b: [[0, "idle"], [8, "walk", { to: [0.3, 1.0] }], [40, "pose", { look: "a", R: [-0.2, 0.3, 0.3], over: 8 }]] };
	const gdef = { frames: 72, characters: [{ id: "a", at: [0, 0], heading: 0 }, { id: "b", at: [0.3, 1.6], heading: 180 }], props: [{ id: "cart", size: [0.6, 0.9, 0.9], at: [0, 0.45, 0.9], moves: true }] };
	assert.equal(sha(buildClip(structuredClone(gait), structuredClone(gdef)).clip), "089bd4d34fc16b5d", "a gait push and a pose on a shoulder build as on HEAD dd7c719b");
	for (const s of [spec, gait]) { assert.equal(usesPairs(s, gdef), false); assert.equal(withPairs(s, gdef), s, "handed on untouched"); assert.equal(writtenOut(s, gdef), s); }
	console.log("no pair verb: clips unchanged (2600a647313555e4, 089bd4d34fc16b5d)");
}

// 2. touch: before, a pose on the other's shoulder 0.7 m away folds the trunk (refused); after, the body steps in.
{
	const before = run({ a: [[12, "pose", { R: { joint: "LeftArm", of: "b" }, over: 10 }]], b: [] }, two(0.7));
	const bHinge = Math.round(before.rows.find(r => r.key === "assist:a")?.value ?? 0);
	assert(bHinge > 45 && before.refused.some(x => x.kind === "hinge"), "before: the trunk folds past 45 deg and the gate refuses it");
	for (const [where, g, x] of [["shoulder", 0.7, 0], ["shoulder", 1.6, 0], ["arm", 1.0, 0], ["hand", 1.2, 0], ["back", 1.2, 0.3]]) {
		const r = run({ a: [[6, "touch", { to: "b", where }]] }, two(g, x)), sp = r.spans[0], f = sp.contact + 4, i = sp.hand === "L" ? 0 : 1, P = palm(r.A, f, i);
		const contact = where === "hand" ? dist(P, backOf(r.B, f, sp.hand === "R" ? 0 : 1)) : sd(part(r.B, f, where === "back" ? "Spine2" : sp.part === "L" ? "LeftArm" : "RightArm"), P);
		const trunk = most(F, k => hinge(r.A, k)), apart = least(F, k => gap(part(r.A, k, "Spine2"), part(r.B, k, "Spine2")));
		table.push(`touch ${where} at ${g} m: palm ${mm(contact)} mm from target, trunk ${trunk.toFixed(0)} deg (before ${bHinge} deg by the assist), chests ${mm(apart)} mm`);
		assert(Math.abs(contact) < 0.03, `touch ${where}: the palm on its target (${mm(contact)} mm)`);
		assert(trunk < 45 && !r.rows.some(x => x.key.startsWith("assist:")), `touch ${where}: no fold (${trunk.toFixed(0)} deg)`);
		assert(apart > -0.03 && !through(r).length, `touch ${where}: not through the other body`);
		assert.deepEqual(r.refused, [], `touch ${where}: the gate installs it`);
		const out = palm(r.A, sp.end + 14, i);
		assert(dist(out, P) > 0.15, `touch ${where}: the hand goes back after over (${mm(dist(out, P))} mm)`);
	}
	// release {to} ends it early
	const r = run({ a: [[6, "touch", { to: "b", where: "shoulder" }], [40, "release", { to: "b" }]] }, two(0.6));
	assert.equal(r.spans[0].end, 40);
	assert(sd(part(r.B, 56, "LeftArm"), palm(r.A, 56, 1)) > 0.12, "released at 40: off the shoulder by 56");
}

// 3. hug: before, the cinematic blocking leaves the chests apart; after, chest to chest, heads side by side.
{
	const chars = two(0.46), spec = { a: [], b: [] };
	assert.equal(pairGesture(spec, chars, { kind: "hug" }, [0, 0], 1, 72, null, []), undefined);
	// the chests: centre to centre along the way a's hips face, less the two half depths (face to face at mid-chest), and box to box (a depth when negative)
	const faces = (r, f) => { const a = part(r.A, f, "Spine2"), b = part(r.B, f, "Spine2"), d = qRotate(jq(r.A, f, J.Hips), [0, 0, 1]), n = Math.hypot(d[0], d[2]); return ((b.c[0] - a.c[0]) * d[0] + (b.c[2] - a.c[2]) * d[2]) / n - a.h[2] - b.h[2]; };
	const was = run(spec, chars, 72), bGap = faces(was, 35);
	for (const g of [1.4, 0.8]) {
		const r = run({ a: [[6, "hug", { to: "b" }]] }, two(g)), sp = r.spans[0], hold = Array.from({ length: sp.end - sp.contact }, (_, k) => sp.contact + k);
		const chest = Math.max(...hold.map(f => faces(r, f))), deepest = least(F, k => gap(part(r.A, k, "Spine2"), part(r.B, k, "Spine2")));
		const heads = least(F, k => gap(part(r.A, k, "Head"), part(r.B, k, "Head"))), f = sp.contact + 6;
		const palms = [0, 1].flatMap(i => [sd(part(r.B, f, "Spine2"), palm(r.A, f, i)), sd(part(r.A, f, "Spine2"), palm(r.B, f, i))]);
		table.push(`hug from ${g} m: chests face to face ${mm(chest)} mm at most while held (before ${mm(bGap)} mm), boxes ${mm(deepest)} mm at the deepest, heads ${mm(heads)} mm apart at the nearest, palms on the backs ${palms.map(mm).join("/")} mm`);
		assert(chest < 0.08 && deepest > -0.03, `hug: chest to chest (${mm(chest)} mm, deepest ${mm(deepest)} mm)`);
		assert(heads > 0, `hug: the heads pass side by side (${mm(heads)} mm)`);
		assert(palms.every(v => Math.abs(v) < 0.03), "hug: the four palms on the backs");
		assert(!through(r).length && r.refused.length === 0, "hug: no arm through a body, installed");
		assert(gap(part(r.A, sp.end + 30, "Spine2"), part(r.B, sp.end + 30, "Spine2")) > 0.15, "hug: let go and stepped back");
	}
	assert(bGap > 0.08, `before: the chests stay ${mm(bGap)} mm apart`);
}

// 4. handshake: before (blocking) and after, the right palms against each other half way.
{
	const chars = two(1.02), spec = { a: [], b: [] };
	pairGesture(spec, chars, { kind: "handshake" }, [0, 0.51], 1, 72, null, []);
	const was = run(spec, chars, 72), bPalms = dist(palm(was.A, 35, 1), palm(was.B, 35, 1));
	for (const g of [1.6, 0.9]) {
		const r = run({ a: [[6, "handshake", { to: "b" }]] }, two(g)), f = r.spans[0].contact + 2, pa = palm(r.A, f, 1), pb = palm(r.B, f, 1);
		const mid = [0, 1].map(k => (jp(r.A, f, J.Hips)[k * 2] + jp(r.B, f, J.Hips)[k * 2]) / 2), off = Math.hypot(pa[0] - mid[0], pa[2] - mid[1]);
		table.push(`handshake from ${g} m: palms ${mm(dist(pa, pb))} mm apart (before ${mm(bPalms)} mm), ${mm(off)} mm from half way, trunk ${most(F, k => hinge(r.A, k)).toFixed(0)} deg`);
		assert(dist(pa, pb) < 0.03 && off < 0.05, "handshake: palm to palm half way");
		assert(r.refused.length === 0 && !through(r).length, "handshake: installed");
		const ys = Array.from({ length: 16 }, (_, k) => palm(r.A, r.spans[0].contact + k, 1)[1]);
		assert(Math.max(...ys) - Math.min(...ys) > 0.03, "handshake: it shakes");
	}
}

// 5. push: before, palms on the chest move nothing; after, the other steps back (hard: further, leaning back).
{
	const was = run({ a: [[10, "pose", { L: { chest: "b" }, R: { chest: "b" }, over: 6, fast: true }], [24, "pose", { L: "rest", R: "rest", over: 10 }]], b: [] }, two(0.6), 72);
	const bMoved = dist(jp(was.B, 71, J.Hips), jp(was.B, 0, J.Hips));
	let lightLean = 0;
	for (const strength of ["light", "hard"]) {
		const r = run({ a: [[6, "push", { to: "b", strength }]] }, two(1.0)), f = r.spans[0].contact, moved = dist(jp(r.B, F - 1, J.Hips), jp(r.B, f, J.Hips));
		const palms = [0, 1].map(i => sd(part(r.B, f, "Spine2"), palm(r.A, f, i))), apart = least(F, k => gap(part(r.A, k, "Spine2"), part(r.B, k, "Spine2")));
		const backLean = most(20, k => { const v = sub(jp(r.B, f + k, J.Neck), jp(r.B, f + k, J.Hips)); return (Math.atan2(v[2], v[1]) * 180) / Math.PI; }); // b faces -z: leaning back is +z
		table.push(`push ${strength}: b goes back ${mm(moved)} mm (before ${mm(bMoved)} mm), palms on the chest ${palms.map(mm).join("/")} mm, chests ${mm(apart)} mm at the nearest, b leans back ${backLean.toFixed(0)} deg`);
		assert(palms.every(v => Math.abs(v) < 0.03), "push: the palms on the chest at the contact");
		assert(strength === "light" ? moved > 0.25 && moved < 0.5 : moved > 0.6, `push ${strength}: b steps back (${mm(moved)} mm)`);
		assert(apart > -0.03 && !through(r).length && r.refused.length === 0, "push: a does not go through b; installed");
		if (strength === "hard") assert(backLean > lightLean + 8, `push hard: b staggers back (${backLean.toFixed(0)} deg, light ${lightLean.toFixed(0)} deg)`); else lightLean = backLean;
	}
	assert(bMoved < 0.03, "before: b did not move");
}

// 6. Beside other moves: b walks in, a holds a phone with a grip and touches with its free hand; both written as usual.
{
	const phone = { id: "phone", size: [0.075, 0.15, 0.01], at: [-0.25, 1.0, 0.25], moves: true };
	const spec = { a: [[0, "hold", { prop: "phone", hand: "R", grip: "phone.front" }], [40, "touch", { to: "b", where: "arm", hand: "L" }]], b: [[0, "walk", { to: [0.2, 1.1] }], [36, "pose", { look: "a" }]] };
	const r = run(spec, [{ id: "a", at: [0, 0], heading: 0 }, { id: "b", at: [1.4, 2.2], heading: 200 }], F, [phone]), sp = r.spans[0], f = sp.contact + 4;
	const contact = sd(part(r.B, f, sp.part === "L" ? "LeftArm" : "RightArm"), palm(r.A, f, 0));
	assert(Math.abs(contact) < 0.03 && most(F, k => hinge(r.A, k)) < 45 && r.refused.length === 0, `with a grip and a walk: on the arm (${mm(contact)} mm), no fold, installed`);
	const ph = r.clip.props.find(p => p.id === "phone"), pp = Array.from(ph.pos.slice(f * 3, f * 3 + 3));
	assert(dist(pp, palm(r.A, f, 1)) < 0.1, "the phone stays in the other hand");
	// a seated character is not walked: it reaches from its seat
	const ex = expandPairs({ a: [[0, "sit", { on: "chair", over: 0 }], [10, "touch", { to: "b", where: "hand" }]] }, { characters: two(1.2), props: [] }).spec;
	assert(!ex.a.some(x => x[1] === "walk"), "a seated body does not walk");
}

// 7. Refused words, and the compile tool (the path of video_animate_shot) measures the spec as built (a give too).
{
	assert.throws(() => expandPairs({ a: [[4, "touch", { where: "arm" }]] }, { characters: two(1) }), /touch wants to: <the other character's id>/);
	assert.throws(() => expandPairs({ a: [[4, "touch", { to: "b", where: "knee" }]] }, { characters: two(1) }), /where: one of shoulder, arm, hand, back/);
	assert.throws(() => expandPairs({ a: [[4, "push", { to: "b", strength: "soft" }]] }, { characters: two(1) }), /strength: "light" or "hard"/);
	const dir = mkdtempSync(join(tmpdir(), "p118-"));
	try {
		const tool = createCompileTool({ name: "p118", outDir: dir, clipFile: join(dir, "clip.json"), variant: "studio" });
		const res = tool.call({ scene: { frames: 96, characters: two(1.2), props: [] }, spec: { a: [[6, "hug", { to: "b" }]] } });
		assert.notEqual(res.status, "rejected", res.error); assert.equal(res.error, undefined, res.error);
		const tool2 = createCompileTool({ name: "p118b", outDir: dir, clipFile: join(dir, "clip2.json"), variant: "studio" });
		const give = tool2.call({ scene: { frames: 60, characters: two(0.9), props: [{ id: "phone", size: [0.075, 0.15, 0.01], at: [-0.1, 1.0, 0.3], moves: true }] }, spec: { a: [[0, "hold", { prop: "phone", hand: "R" }], [10, "give", { prop: "phone", to: "b" }]] } });
		assert.equal(give.error, undefined, `a give is measured as built (${give.error})`);
	} finally { rmSync(dir, { recursive: true, force: true }); }
}

// 8. The texts: the engine's spec text (and the manual of before without it), the MCP manual, the skill.
{
	assert.match(specFormat(), /touch \{to, where: "shoulder"\|"arm"\|"hand"\|"back", hand\?, over\?\}[^]*hug \{to, over\?\}[^]*handshake \{to, over\?\}[^]*push \{to: characterId, strength\?: "light"\|"hard"\}/);
	assert.doesNotMatch(manualBefore(specFormat()), /touch \{to/);
	const motion = videoManual({ surface: "mcp", step: "motion" });
	assert.match(motion, /Two bodies: [^]*\[f, "touch", \{to: "b", where: "shoulder"\}\][^]*\[f, "hug", \{to: "b"\}\][^]*\[f, "handshake", \{to: "b"\}\][^]*\[f, "push", \{to: "b", strength: "hard"\}\]/);
	assert.match(videoManual({ surface: "mcp" }), /hug = the hug verb of the motion[^;]*two-shot from behind/);
	assert.match(readFileSync(new URL("../plugins/cozyclay/skills/cozyclay-video/SKILL.md", import.meta.url), "utf8"), /\*\*Two bodies\*\*[^\n]*"touch"[^\n]*"hug"[^\n]*"handshake"[^\n]*"push"/);
}
for (const line of table) console.log(line);
console.log("PASS video-studio p118 (touch, hug, handshake, push between two bodies)");
