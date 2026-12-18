#!/usr/bin/env node
// What a video_animate_shot refusal tells an agent so it does not send the same spec again (motion-gate.mjs,
// motion-inside.mjs, motion-refused.mjs). (a) The same spec and scene as a refusal kept for the shot is answered at once,
// without compiling (repeated: true, the kept refusal and what to change); a changed spec or accept: true compiles.
// (b) A body inside a prop gets a move out of the box: the direction out of its footprint (from the object toward the
// body, or its nearest side) and the depth plus 10 cm, as a scene at (clear). (c) Sit on it is advised from the posture
// (a body that sits, or hips and thighs in a seat-high prop), whatever the prop's name; never on a desk the body sits at.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { refusals } from "../bin/video-studio/motion-gate.mjs";
import { refusalKey } from "../bin/video-studio/motion-refused.mjs";

const inside = (prop, value, part, frame = 5) => ({ key: `inside:lea>${prop}`, who: "lea", prop, value, frame, note: `deepest part: ${part}` });

// (b) A body over a crate's footprint, nearer its +x side: out by +x, 120 mm + 10 cm = 0.22 m, from the scene at.
const crate = { id: "prop_7", at: [0, 0.4, 0], size: [1, 0.8, 1] };
const [b1] = refusals({ rows: [inside("prop_7", 120, "Spine")], scene: { props: [crate], characters: [{ id: "lea", at: [0.3, 0.1] }] } });
assert.deepEqual(b1.clear, { at: [0.52, 0.1], toward: [1, 0], m: 0.22 }, JSON.stringify(b1));
assert.match(b1.text, /stand lea 0\.22 m toward \+x \(the depth plus 10 cm, out of prop_7's box\): at \[0\.52, 0\.1\] in the scene/);
// beside the footprint (a leg in): straight away from it, here toward -z; a prop turned 90°: the move turns with it
const [b2] = refusals({ rows: [inside("prop_7", 80, "LeftLeg")], scene: { props: [crate], characters: [{ id: "lea", at: [0.1, -0.6] }] } });
assert.deepEqual(b2.clear, { at: [0.1, -0.78], toward: [0, -1], m: 0.18 });
const long = { id: "prop_8", at: [0, 0.4, 0], size: [2, 0.8, 0.6], turn: 90 }; // 2 m along z once turned: nearest side is ±x
const [b3] = refusals({ rows: [inside("prop_8", 150, "Spine")], scene: { props: [long], characters: [{ id: "lea", at: [-0.1, 0.2] }] } });
assert.deepEqual(b3.clear.toward, [-1, 0], JSON.stringify(b3.clear));
assert.equal(b3.clear.m, 0.25);

// (c) Sit advice from the posture, not the name: an unnamed seat-high block the body sits at, or hips in it
const block = { id: "prop_12", at: [0, 0.22, 0], size: [0.5, 0.44, 0.5] };
const sitting = refusals({ rows: [inside("prop_12", 90, "LeftLeg")], spec: { lea: [[0, "sit", {}]] }, scene: { props: [block] } });
assert.match(sitting[0].text, /To sit on it: \[<frame>, "sit", \{on: "prop_12"\}\]/, "a body that sits: sit on the seat-high block");
const hips = refusals({ rows: [inside("prop_12", 90, "Hips")], spec: { lea: [[0, "stand", {}]] }, scene: { props: [block] } });
assert.match(hips[0].text, /To sit on it: .*\{on: "prop_12"\}/, "hips in a seat-high block: sit on it");
const chairParts = { id: "objet_3", at: [0, 0.45, 0], size: [0.45, 0.9, 0.45], parts: [{ at: [0, -0.04, 0], size: [0.45, 0.06, 0.45] }, { at: [0, 0.22, -0.2], size: [0.45, 0.46, 0.05] }] };
assert.match(refusals({ rows: [inside("objet_3", 120, "RightUpLeg")], scene: { props: [chairParts] } })[0].text, /To sit on it: .*\(it sits on the drawn seat\)/, "a drawn seat under a back, unnamed");
const shin = refusals({ rows: [inside("prop_12", 90, "LeftLeg")], spec: { lea: [[0, "walk", { to: [1, 0] }]] }, scene: { props: [block] } });
assert.doesNotMatch(shin[0].text, /To sit on it/, "a walking shin in a block is no seat");
const desk = { id: "bureau_1", at: [0, 0.32, 0], size: [1.2, 0.64, 0.6] };
assert.doesNotMatch(refusals({ rows: [inside("bureau_1", 100, "RightUpLeg")], spec: { lea: [[0, "sit", { on: "chaise" }]] }, scene: { props: [desk] } })[0].text, /To sit on it/, "a thigh under a desk while sitting on a chair");
const table = { id: "prop_9", at: [0, 0.375, 0], size: [1.8, 0.75, 0.9] };
assert.doesNotMatch(refusals({ rows: [inside("prop_9", 100, "Hips")], scene: { props: [table] } })[0].text, /To sit on it/, "a table-high top is no seat");

// (a) key: the same input in another key order gives the same key
assert.equal(refusalKey({ a: 1, b: [{ x: 1, y: 2 }] }), refusalKey({ b: [{ y: 2, x: 1 }], a: 1 }));
assert.notEqual(refusalKey({ a: 1 }), refusalKey({ a: 2 }));

// (a) and (b) through video_animate_shot: a body standing in a crate is refused with a clear at; the same call again is
// answered from the kept refusal without compiling; a changed spec compiles; accept: true installs.
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p110-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const slug = "gate-advice";
const CRATE = { rotX: 0, rotZ: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 0, id: "cube-2", name: "Caisse", renderer: "cube", x: 0, y: 0.45, z: 0, rot: 0, scaleX: 0.7, scaleY: 0.9, scaleZ: 0.7 };
try {
	createEpisode({ rootDir: tmpRoot, slug, title: "Caisse", lang: "fr", aspect: "9:16", script: ["Elle attend."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", action: "Character waits" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const project = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	project.scenesDocument.scenes[0].objects = [...(project.scenesDocument.scenes[0].objects ?? []), CRATE];
	writeFileSync(paths.projectFile, `${JSON.stringify(createProjectDocument({ ...project, name: "gate", savedAt: Date.now() }), null, 2)}\n`);
	const { scene } = await lowvisSceneForShot({ slug, shotId: "S1", rootDir: tmpRoot });
	const who = scene.characters[0].id, at = { ...scene, characters: scene.characters.map((c) => ({ ...c, at: [0.1, 0], heading: 0 })) };
	const spec = { [who]: [[0, "idle", { over: 0 }]] };
	const first = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: at, spec, install: false });
	assert.equal(first.status, "refused", first.text);
	const box = first.refused.find((r) => r.kind === "inside");
	assert.ok(box?.clear, `inside refusal carries clear: ${JSON.stringify(first.refused)}`);
	assert.equal(box.clear.m, Math.round(box.mm / 10 + 10) / 100, "the depth plus 10 cm");
	assert.ok(Math.abs(Math.hypot(...box.clear.toward) - 1) < 0.02 && box.clear.toward[0] > 0, `out by the +x side, the nearest: ${JSON.stringify(box.clear)}`);
	assert.match(first.text, /Out of it: stand .* toward \+x .*: at \[/);
	assert.equal(first.repeated, undefined);
	const runDir = join(paths.dir, "motions", "S1"), kept = () => readdirSync(runDir).filter((f) => f.startsWith("refused-")).length;
	const nKept = kept();
	const again = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: at, spec: JSON.parse(JSON.stringify(spec)), install: false });
	assert.equal(again.ok, false);
	assert.equal(again.repeated, true, again.text);
	assert.equal(again.status, "refused");
	assert.match(again.text, /^Same spec and scene as the refusal kept at .*not compiled again.*Change what the refusal names/s);
	assert.match(again.text, new RegExp(`The refusal:\\nNot installed: .*${who}'s body is ${box.mm} mm inside`, "s"), "the kept refusal is quoted");
	assert.deepEqual(again.refused, first.refused, "the structured refusal comes back");
	assert.equal(kept(), nKept, "nothing compiled, nothing kept again");
	const moved = { ...at, characters: at.characters.map((c) => ({ ...c, at: box.clear.at })) };
	const out = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: moved, spec, install: false });
	assert.ok(!out.repeated, "a changed scene compiles");
	assert.ok(!(out.refused ?? []).some((r) => r.kind === "inside" && r.prop === box.prop), `the proposed at is out of the crate: ${out.text ?? "installed"}`);
	const accepted = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: at, spec, install: false, accept: true });
	assert.equal(accepted.ok, true, "accept: true compiles and installs the same input");
	console.log("PASS verify-video-studio-p110 (same refused input answered without compiling, inside move out of the box, sit advised from the posture)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
