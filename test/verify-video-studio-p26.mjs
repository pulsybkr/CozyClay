#!/usr/bin/env node
// The file motion path (video_animate_shot) at the Studio's level: the drawn shapes of the set reach the engine (a sit
// lands on a sofa's seat, not on its box), the objects a motion holds ride the episode's take, a hand that misses the
// object it aims at or a body through a prop is refused (accept: true installs it), the engine's lines reach the MCP
// answer, and the stitched take puts the body where the engine compiled it (a character away from the origin, turned).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import xBot from "../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { decodeRawTrack } from "../src/motion-v4/track/codec.js";
import { compileRawSource, rawCompile } from "../src/motion-v4/track/literal.js";
import { placedOut } from "../src/motion3/shot-framing.js";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { INDEX, JOINT_COUNT } from "../src/lowvis/rig17.js";
import { normalizeSculptRecipe } from "../src/sculpt-recipe.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { refusals, TRUNK_HINGE_DEG } from "../bin/video-studio/motion-gate.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p26-"));
process.env.COZYCLAY_RENDER = "local";
const SKEL = { model: "x-bot-tpose", names: xBot.bones.map((b) => b.name) };
const slug = "p26-actions";
const ROW = { rotX: 0, rotZ: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 1 };
// a sofa drawn as a seat and a back: its box is 0.95 m tall, its seat 0.45 m
const SOFA = { ...ROW, id: "sofa-1", name: "Canape", renderer: "sculpt", x: 0, y: 0, z: -1.6, rot: 0, scaleX: 1, scaleY: 1, scaleZ: 1,
	footprint: { width: 2, depth: 0.9 }, height: 0.95,
	recipe: normalizeSculptRecipe({ version: 1, parts: [
		{ id: "seat", shape: "box", size: [2, 0.45, 0.9], position: [0, 0.225, 0], rotation: [0, 0, 0], color: "#887766" },
		{ id: "back", shape: "box", size: [2, 0.5, 0.2], position: [0, 0.7, -0.35], rotation: [0, 0, 0], color: "#887766" },
	] }).recipe };
const TABLE = { ...ROW, id: "cube-1", name: "Table", renderer: "cube", x: 1.6, y: 0, z: 0.4, rot: 0, scaleX: 0.8, scaleY: 0.72, scaleZ: 0.5 };
const MUG = { ...ROW, id: "cube-2", name: "Mug", renderer: "cube", x: 1.6, y: 0.72, z: 0.4, rot: 0, scaleX: 0.08, scaleY: 0.1, scaleZ: 0.08 };

const projectOf = (paths) => readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
const hipsOf = (clip, who, f) => { const c = clip.characters.find((x) => x.id === who), i = (f * JOINT_COUNT + INDEX.Hips) * 3; return [c.pos[i], c.pos[i + 1], c.pos[i + 2]]; };

try {
	createEpisode({ rootDir: tmpRoot, slug, title: "Actions par MCP", lang: "fr", aspect: "9:16", script: ["Il s'assoit sur le canapé.", "Puis il prend sa tasse sur la table."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front", move: "static", action: "Character sits on the sofa" },
		{ id: "S2", set: "salon", size: "MS", view: "front", move: "static", action: "Character picks up the mug" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "prend", shot: "S2" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });

	// the set: a sofa, a table with a mug; the character away from the origin, turned, not at scale 1
	const project = projectOf(paths), set = project.scenesDocument.scenes[0];
	set.objects = [...(set.objects ?? []), SOFA, TABLE, MUG];
	Object.assign(set.stage.characters[0], { x: 0.9, z: 0.7, rot: 30, scale: 1.1 });
	writeFileSync(paths.projectFile, `${JSON.stringify(createProjectDocument({ ...project, name: "p26", savedAt: Date.now() }), null, 2)}\n`);

	// A. the scene video_shot_scene gives has the sofa's drawn parts: its seat under the box
	const s1 = await lowvisSceneForShot({ slug, shotId: "S1", rootDir: tmpRoot });
	const who = s1.scene.characters[0].id, sofa = s1.scene.props.find((p) => p.id === "Canape");
	assert.ok(sofa?.parts?.length >= 2, `the sofa has its drawn parts (${JSON.stringify(sofa)})`);
	assert.ok(sofa.parts.some((p) => Math.abs(p.at[1] + p.size[1] / 2 - (0.45 - sofa.size[1] / 2)) < 0.02), "a part's top is the seat, 0.45 m up");
	const ids = s1.ids, mugId = "cube-2";
	assert.equal(ids.props?.Mug?.id, mugId);

	// sit {on} lands on the seat (not on the 0.95 m box) and is not refused
	const sceneAt = (at, heading) => ({ ...s1.scene, characters: s1.scene.characters.map((c) => (c.id === who ? { ...c, at, heading } : c)) });
	const sit = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: sceneAt([0, -1.0], 0), spec: { [who]: [[0, "sit", { on: "Canape", over: 0 }], [s1.frameCount - 1, "pose", { nod: 1 }]] } });
	assert.equal(sit.ok, true, `sit on the sofa: ${sit.text ?? ""}`);
	const record = JSON.parse(readFileSync(sit.motionFile, "utf8"));
	assert.ok(record.scene.props.find((p) => p.id === "Canape").parts?.length >= 2, "the engine compiled the sofa with its parts");
	const sitClip = JSON.parse(readFileSync(join(paths.dir, "motions", "S1", "clip.json"), "utf8"));
	const seated = hipsOf(sitClip, who, s1.frameCount - 1);
	assert.ok(seated[1] > 0.45 && seated[1] < 0.75, `the hips sit on the seat (${seated[1].toFixed(3)} m), not on the box`);

	// B. a hold puts the mug on a track of the character's take in the project, in the hand over S2, on the table elsewhere
	const s2 = await lowvisSceneForShot({ slug, shotId: "S2", rootDir: tmpRoot });
	const near = { ...s2.scene, characters: s2.scene.characters.map((c) => (c.id === who ? { ...c, at: [1.6, -0.05], heading: 0 } : c)) };
	const hold = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene: near, spec: { [who]: [[0, "idle", { over: 0 }], [4, "hold", { prop: "Mug", hand: "R" }], [14, "pose", { R: [-0.15, 1.2, 0.3] }]] } });
	assert.equal(hold.ok, true, `hold the mug: ${hold.text ?? ""}`);
	assert.deepEqual(hold.objects, [mugId]);
	const charRow = projectOf(paths).scenesDocument.scenes[0].stage.characters[0];
	const take = decodeRawTrack(charRow.motionTake.spec.raw, SKEL), track = take.objects[mugId];
	assert.ok(track?.pos, "the mug rides the character's take");
	const shot2 = projectOf(paths).scenesDocument.scenes[0].shotDocument.shots.find((s) => s.id === "S2");
	const holdClip = JSON.parse(readFileSync(join(paths.dir, "motions", "S2", "clip.json"), "utf8")), held = holdClip.characters.find((c) => c.id === who);
	const last = Math.min(shot2.endFrame - shot2.startFrame, holdClip.frameCount - 1), hand = (f) => { const i = (f * JOINT_COUNT + INDEX.RightHand) * 3; return [held.pos[i], held.pos[i + 1], held.pos[i + 2]]; };
	const mugAt = (f) => [0, 1, 2].map((a) => track.pos[f * 3 + a]);
	const gap = Math.hypot(...hand(last).map((v, a) => v - mugAt(shot2.startFrame + last)[a]));
	assert.ok(gap < 0.15, `the mug is in the hand at the end of S2 (${(gap * 1000).toFixed(0)} mm)`);
	assert.ok(mugAt(shot2.startFrame + last)[1] > 0.9, "the mug is lifted");
	assert.deepEqual(mugAt(0).map((v) => Math.round(v * 100) / 100), [1.6, 0.72, 0.4], "over S1 the mug stands on the table");

	// D. a hand aimed at the table from 1.5 m off: refused with the distance and a stand point, nothing installed
	const before = readFileSync(paths.projectFile, "utf8"), recordBefore = readFileSync(hold.motionFile, "utf8");
	const far = { ...s2.scene, characters: s2.scene.characters.map((c) => (c.id === who ? { ...c, at: [0, 0.4], heading: 90 } : c)) };
	const reachSpec = { [who]: [[0, "idle", { over: 0 }], [6, "pose", { R: { on: "Table", at: [0, 0.36, 0] } }]] };
	const refused = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene: far, spec: reachSpec });
	assert.equal(refused.ok, false);
	assert.equal(refused.status, "refused");
	const miss = refused.refused.find((r) => r.kind === "hand");
	assert.ok(miss && miss.mm > 150 && miss.prop === "Table", `a hand refusal on the table (${JSON.stringify(refused.refused)})`);
	assert.match(refused.text, /hand ends \d+ mm from its target on Table/);
	assert.match(refused.text, /Stand \S+ within arm's reach before the gesture: at \[[-\d.]+, [-\d.]+\] heading -?\d+/);
	assert.ok(Math.hypot(miss.stand.at[0] - 1.6, miss.stand.at[1] - 0.4) < 0.9, `the stand point is by the table (${miss.stand.at})`);
	assert.equal(readFileSync(paths.projectFile, "utf8"), before, "nothing is stitched");
	assert.equal(readFileSync(hold.motionFile, "utf8"), recordBefore, "the shot's motion is not replaced");

	// accept: true installs it all the same, and says what was accepted
	const accepted = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene: far, spec: reachSpec, accept: true });
	assert.equal(accepted.ok, true);
	assert.ok(accepted.accepted?.some((r) => r.kind === "hand"));
	assert.notEqual(readFileSync(paths.projectFile, "utf8"), before, "accept stitches the motion");

	// a body through the sofa (standing in its back, too high to stand on, no sit): refused, with the sit advice
	const inside = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: sceneAt([0, -1.85], 0), spec: { [who]: [[0, "idle", { over: 0 }]] } });
	assert.equal(inside.status, "refused");
	const deep = inside.refused.find((r) => r.kind === "inside");
	assert.ok(deep && deep.mm > 50 && deep.prop === "Canape", `an inside refusal on the sofa (${JSON.stringify(inside.refused)})`);
	assert.match(inside.text, /\[<frame>, "sit", \{on: "Canape"\}\]/);

	// a prop the motion holds that the set does not have: refused (it would be drawn nowhere)
	const phone = { ...s2.scene, props: [...near.props, { id: "Phone", size: [0.08, 0.01, 0.16], at: [1.6, 0.73, 0.3] }], characters: near.characters };
	const lacking = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene: phone, spec: { [who]: [[0, "idle", { over: 0 }], [4, "hold", { prop: "Phone", hand: "R" }], [14, "pose", { R: [-0.15, 1.2, 0.3] }]] } });
	assert.equal(lacking.status, "refused");
	assert.ok(lacking.refused.some((r) => r.kind === "missing" && r.prop === "Phone"), JSON.stringify(lacking.refused));
	assert.match(lacking.text, /video_dress_set/);

	// C. through MCP: the refusal is an error whose answer has the gate's text and the engine's lines
	const byName = new Map(createToolHandlers().map((h) => [h.name, h]));
	const mcp = await byName.get("video_animate_shot").handler({ slug, shotId: "S2", rootDir: tmpRoot, scene: far, spec: reachSpec });
	assert.equal(mcp.isError, true);
	const answer = JSON.parse(mcp.content[0].text);
	// the same spec and scene as the refusal above: answered from the kept refusal, without compiling (motion-refused.mjs)
	assert.equal(answer.repeated, true);
	assert.match(answer.text, /^Same spec and scene as the refusal kept at .*\nThe refusal:\nNot installed: /s);
	assert.match(answer.checksText, /hand off its target: \d+(\.\d+)? mm/);
	assert.match(answer.checksText, /why: on that frame the target is \d+ mm beyond the arm's reach/);
	const manual = (await byName.get("motion_manual").handler({})).content[0].text;
	assert.match(manual, /EPISODE SHOTS/);
	assert.match(manual, /accept: true/);
	assert.match(manual, /hold \{ prop, hand: "both" \}/, "manual recommends hold both on sides over carry");
	assert.match(manual, /orient a held object with aim/, "manual notes aim to orient held props");
	assert.match(manual, new RegExp(`trunk bent more than ${TRUNK_HINGE_DEG}`), "manual notes trunk hinge refusal");
	assert.doesNotMatch(manual, /send report, missing and install|THE REQUEST/);

	// E. F5.1 trunk hinge > 45 deg refused at the gate unless bow is asked in spec or action; F5.3 Studio video_animate_shot accept
	const midFar = { ...s1.scene, characters: s1.scene.characters.map((c) => (c.id === who ? { ...c, at: [0.55, 0.4], heading: 90 } : c)) };
	const hingeSpec = { [who]: [[0, "idle", { over: 0 }], [6, "pose", { R: { on: "Mug" } }]] };
	const hinged = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: midFar, spec: hingeSpec });
	assert.equal(hinged.ok, false, "trunk bent > 45 deg is refused");
	const hingeRef = hinged.refused.find((r) => r.kind === "hinge");
	assert.ok(hingeRef && hingeRef.deg > TRUNK_HINGE_DEG && hingeRef.stand?.at, `hinge refusal with stand point (${JSON.stringify(hinged.refused)})`);
	assert.match(hinged.text, /trunk is bent \d+° by the reach assist/);
	// with bow explicitly asked in spec (or "picks up" in S2's action), the hinge is NOT refused
	const bowedSpec = { [who]: [[0, "idle", { over: 0 }], [6, "pose", { bow: 30, R: { on: "Mug" } }]] };
	const bowed = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: midFar, spec: bowedSpec, install: false });
	assert.ok(!(bowed.refused ?? []).some((r) => r.kind === "hinge"), `asked bow is not refused for hinge (${JSON.stringify(bowed.refused)})`);
	const pickUp = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene: midFar, spec: hingeSpec, install: false });
	assert.ok(!(pickUp.refused ?? []).some((r) => r.kind === "hinge"), `"picks up" action is not refused for hinge (${JSON.stringify(pickUp.refused)})`);
	// Temporal bend exemption: a later crouch/kneel or an already-ended crouch/bow must NOT exempt an unasked hinge
	const lateKneelSpec = { [who]: [[0, "idle", { over: 0 }], [6, "pose", { R: { on: "Mug" } }], [s1.frameCount - 6, "kneel", {}]] };
	const lateKneel = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: midFar, spec: lateKneelSpec, install: false });
	assert.equal(lateKneel.ok, false, "a later kneel does not exempt an earlier unasked reach-assist hinge");
	assert.ok(lateKneel.refused.some((r) => r.kind === "hinge"), `late kneel still refuses early hinge (${JSON.stringify(lateKneel.refused)})`);
	const earlyAssist = { key: "assist:a", who: "a", value: 60, frame: 5, inst: [{ a: 4, b: 8, frame: 5, value: 60 }] };
	assert.equal(refusals({ rows: [earlyAssist], spec: { a: [[0, "pose", { R: [0, 0, 1] }], [90, "crouch", {}]] } }).length, 1, "crouch@90 does not exempt hinge@5");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 50, inst: [{ a: 48, b: 54, frame: 50, value: 60 }] }], spec: { a: [[0, "crouch", {}], [20, "stand", { over: 12 }], [40, "pose", { R: [0, 0, 1] }]] } }).length, 1, "ended crouch@0->stand@20 over 12 does not exempt hinge@50");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 50, inst: [{ a: 48, b: 54, frame: 50, value: 60 }] }], spec: { a: [[0, "pose", { bow: 30 }], [20, "pose", { bow: 0 }], [40, "pose", { R: [0, 0, 1] }]] } }).length, 1, "cleared bow@0->bow:0@20 does not exempt hinge@50");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 50, inst: [{ a: 48, b: 54, frame: 50, value: 60 }] }], spec: { a: [[0, "pose", { lean: 30 }], [20, "pose", { lean: 0 }], [40, "pose", { R: [0, 0, 1] }]] } }).length, 1, "cleared lean@0->lean:0@20 does not exempt hinge@50");
	const multiRun = refusals({ rows: [{ key: "assist:a", who: "a", value: 70, frame: 92, inst: [{ a: 4, b: 8, frame: 5, value: 60 }, { a: 90, b: 96, frame: 92, value: 70 }] }], spec: { a: [[0, "pose", { R: [0, 0, 1] }], [90, "crouch", {}]] } });
	assert.equal(multiRun.length, 1, "multi-run assist still refuses the unasked early run");
	assert.equal(multiRun[0].frame, 5);
	assert.equal(multiRun[0].deg, 60);
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 92, inst: [{ a: 90, b: 96, frame: 92, value: 60 }] }], spec: { a: [[90, "crouch", {}]] } }).length, 0, "active crouch@90 allows hinge@92");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 10, inst: [{ a: 4, b: 32, frame: 10, value: 80 }] }], spec: { a: [[0, "pose", { bow: 30 }], [24, "pose", { bow: 0 }]] } }).length, 0, "bow@0 with release blend-out to f32 (< 24+12) stays allowed");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 10, inst: [{ a: 4, b: 55, frame: 10, value: 80 }] }], spec: { a: [[0, "pose", { bow: 30 }], [24, "pose", { bow: 0 }]] } }).length, 1, "hinge continuing past bow:0 release blend-out (f55 >= 36) is refused");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 28, inst: [{ a: 22, b: 35, frame: 28, value: 60 }] }], spec: { a: [[0, "kneel", {}], [15, "idle", {}]] } }).length, 0, "idle holds kneel posture so hinge@28 stays allowed");
	// Real-pipeline regression 1 (false negative): continuous hinge across an upright middle interval (start/peak/end bent, middle upright)
	const gapScene = {
		frames: 105,
		characters: [{ id: who, at: [0, 0], heading: 0 }],
		props: [{ id: "low", at: [0, 0.05, 1.05], size: [0.1, 0.1, 0.1] }, { id: "mid", at: [0, 0.75, 0.62], size: [0.1, 0.1, 0.1] }],
	};
	const gapSpec = { [who]: [[0, "pose", { bow: 30, R: { on: "low" }, over: 4 }], [18, "pose", { bow: 0, R: { on: "mid" }, over: 4 }], [80, "pose", { bow: 30, R: { on: "low" }, over: 4 }]] };
	const gapRes = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: gapScene, spec: gapSpec, install: false });
	assert.equal(gapRes.ok, false, "continuous hinge with upright middle gap is refused on real pipeline");
	const gapHinge = (gapRes.refused ?? []).find((r) => r.kind === "hinge");
	assert.ok(gapHinge && gapHinge.frame >= 22 && gapHinge.frame < 80, `gap hinge reported inside upright middle (${JSON.stringify(gapHinge)})`);
	// Exact crouch@0 -> stand@20 -> kneel@80 over continuous f0..100
	const gapRef = refusals({ rows: [{ key: "assist:a", who: "a", value: 62, frame: 10, inst: [{ a: 0, b: 100, frame: 10, value: 62 }] }], spec: { a: [[0, "crouch", {}], [20, "stand", { over: 12 }], [80, "kneel", {}]] } });
	assert.equal(gapRef.length, 1, "crouch@0->stand@20->kneel@80 over f0..100 refuses upright middle");
	assert.equal(gapRef[0].frame, 32, "upright middle starts right after stand@20 over 12");
	// Real-pipeline regression 2 (false positive): hinge run ENTIRELY inside release blend f24..35 (< 36) of bow:0@24 (default over=12)
	const blendScene = { frames: 60, characters: [{ id: who, at: [0, 0], heading: 0 }], props: [{ id: "mug", at: [0, 0.15, 0.75], size: [0.1, 0.1, 0.1] }] };
	const blendSpec = { [who]: [[0, "pose", { bow: 30, R: [-0.2, 0.0, 0.15] }], [24, "pose", { bow: 0 }], [24, "pose", { R: { on: "mug" }, over: 2 }], [28, "pose", { R: [-0.2, 0.0, 0.15], over: 2 }]] };
	const blendRes = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: blendScene, spec: blendSpec, install: false });
	assert.match(blendRes.checksText ?? "", /hips hinged by the reach assist:/, "real pipeline actually produced an assist hinge inside the release blend");
	assert.ok(!(blendRes.refused ?? []).some((r) => r.kind === "hinge"), `hinge strictly within bow:0@24 release blend (< f36) is NOT refused (${JSON.stringify(blendRes.refused)})`);
	// Neighbor cases: explicit over:0 / over:4 cutoff, spill past f36, voluntary hip/lean/persistent bow, overlapping channels, untimed prose
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 27, inst: [{ a: 26, b: 32, frame: 27, value: 60 }] }], spec: { a: [[0, "pose", { bow: 30 }], [24, "pose", { bow: 0 }]] } }).length, 0, "f26..32 inside default bow:0@24 blend (< f36) allowed");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 27, inst: [{ a: 26, b: 32, frame: 27, value: 60 }] }], spec: { a: [[0, "pose", { bow: 30 }], [24, "pose", { bow: 0, over: 0 }]] } }).length, 1, "bow:0@24 over:0 refuses f26..32");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 27, inst: [{ a: 26, b: 32, frame: 27, value: 60 }] }], spec: { a: [[0, "pose", { bow: 30 }], [24, "pose", { bow: 0, over: 4 }]] } })[0]?.frame, 28, "bow:0@24 over:4 refuses at f28");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 27, inst: [{ a: 26, b: 36, frame: 27, value: 60 }] }], spec: { a: [[0, "pose", { bow: 30 }], [24, "pose", { bow: 0 }]] } })[0]?.frame, 36, "spill onto boundary f36 is refused at f36");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 27, inst: [{ a: 26, b: 32, frame: 27, value: 60 }] }], spec: { a: [[0, "pose", { lean: 10 }], [24, "pose", { lean: 0 }]] } }).length, 1, "clearing a sub-threshold lean (<25 deg) creates no phantom release blend");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 30, inst: [{ a: 26, b: 35, frame: 30, value: 60 }] }], spec: { a: [[0, "pose", { bow: 30 }], [10, "pose", { L: [0.2, 0.2, 0.2] }]] } }).length, 0, "voluntary bow persists across unrelated pose keys");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 30, inst: [{ a: 26, b: 35, frame: 30, value: 60 }] }], spec: { a: [[0, "pose", { hip: [0, -0.25, 0] }], [24, "pose", { hip: [0, 0, 0] }]] } }).length, 0, "voluntary hip-squat release blend covers f26..35");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 35, inst: [{ a: 30, b: 40, frame: 35, value: 60 }] }], spec: { a: [[0, "crouch", {}], [10, "pose", { bow: 30 }], [20, "stand", { over: 24 }], [24, "pose", { bow: 0, over: 4 }]] } }).length, 0, "slow stand over:24 release blend stays active past shorter bow:0 blend");
	assert.equal(refusals({ rows: [{ ...earlyAssist, frame: 50, inst: [{ a: 48, b: 54, frame: 50, value: 60 }] }], spec: { a: [[0, "pose", { R: [0, 0, 1] }]] }, action: "Léo se penche pour ramasser le verre." }).length, 0, "untimed bend action prose exempts shot");

	// F5.3 Studio side video_animate_shot: refused without accept (no live reopen), installed with accept: true (saves & reopens)
	const liveCalls = [];
	const liveHub = {
		command: async (name) => {
			liveCalls.push(name);
			if (name === "export_project_text") return { ok: true, text: readFileSync(paths.projectFile, "utf8") };
			if (name === "open_project_text") return { ok: true, activeSceneId: "set-salon", scenes: [] };
			throw new Error(`unexpected live command: ${name}`);
		},
	};
	const studioAnimate = createVideoStudioAgentTools({ rootDir: tmpRoot, liveHub, workspaceHandle: "ws-p26" }).find((t) => t.name === "video_animate_shot");
	assert.ok(studioAnimate, "Studio agent has video_animate_shot");
	const studioRefused = await studioAnimate.handler({ slug, shotId: "S1", scene: midFar, spec: hingeSpec });
	assert.equal(studioRefused.ok, false);
	assert.equal(studioRefused.status, "refused");
	assert.deepEqual(liveCalls, ["export_project_text"], "refused Studio call does not reopen project");
	liveCalls.length = 0;
	const studioAccepted = await studioAnimate.handler({ slug, shotId: "S1", scene: midFar, spec: hingeSpec, accept: true });
	assert.equal(studioAccepted.ok, true);
	assert.ok(studioAccepted.accepted?.some((r) => r.kind === "hinge"), "Studio accept reports accepted hinge");
	assert.deepEqual(liveCalls, ["export_project_text", "open_project_text"], "Studio accept saves before and reopens after");
	// restore clean sit on S1 before section G placement check
	const restoredSit = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: sceneAt([0, -1.0], 0), spec: { [who]: [[0, "sit", { on: "Canape", over: 0 }], [s1.frameCount - 1, "pose", { nod: 1 }]] } });
	assert.equal(restoredSit.ok, true);

	// G. the stitched take puts the hips where the engine compiled them, the character away from the origin and turned
	const stitched = projectOf(paths).scenesDocument.scenes[0], row = stitched.stage.characters[0];
	const installed = compileRawSource(row.motionTake), out = placedOut(rawCompile(installed, stitched.objects).out, installed.placement, row, installed.scale ?? 1);
	let worst = 0;
	for (const shot of stitched.shotDocument.shots) {
		const rec = JSON.parse(readFileSync(join(paths.dir, "motions", `${shot.id}.json`), "utf8"));
		const d = decodeRawTrack(rec.tracks[row.id], SKEL), k = d.scale ?? 1;
		for (let f = 0; f < d.frameCount && shot.startFrame + f <= shot.endFrame; f++) {
			const P = out.frames[shot.startFrame + f].s.P[out.ctx.sk.index.Hips];
			worst = Math.max(worst, Math.hypot(...P.map((v, a) => v - d.hips[f * 3 + a] * k)));
		}
	}
	assert.ok(worst < 0.005, `installed hips within 5 mm of the compiled ones (${(worst * 1000).toFixed(1)} mm)`);
	assert.ok(existsSync(sit.motionFile));

	// a scene that turns the sofa off the set's turn would get its parts turned off the sofa: it keeps its box, and says so
	const turned = { ...s1.scene, props: s1.scene.props.map((p) => (p.id === "Canape" ? { ...p, turn: 90, size: [p.size[2], p.size[1], p.size[0]] } : p)) };
	const boxed = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, install: false, scene: turned, spec: { [who]: [[0, "idle", { over: 0 }]] } });
	assert.match(boxed.boxed ?? "", /^Canape: your scene gives it another turn or footprint than the set's/);

	console.log(`PASS verify-video-studio-p26 (drawn shapes, sit on a seat, held object track, refusals, accept, MCP lines, placement ${(worst * 1000).toFixed(2)} mm)`);
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
