#!/usr/bin/env node
// Video Studio motion gate (motion-gate.mjs): a prop that rides a joint of a character's hand is refused by
// video_animate_shot (a ride keeps a fixed place in the hand's frame, which turns with the wrist: the object floats off
// the visible hand), with a hold and a release to write instead; a ride on the chest or the back stays allowed; accept:
// true installs it all the same, as any refusal. The MCP manual and the directing reference say to hold, not ride.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { refusals, refusalText } from "../bin/video-studio/motion-gate.mjs";

// 1. The gate on its own: a ride on either hand is refused with the hold of that hand; a ride on the chest, on a prop or
//    a hold is not.
const ride = (joint, extra = {}) => ({ bouquet: [[0, "ride", { joint, of: "theo", at: [0, 0.14, 0.18], ...extra }]], theo: [[0, "kneel", {}]] });
const right = refusals({ spec: ride("RightHand") });
assert.equal(right.length, 1, JSON.stringify(right));
assert.deepEqual({ kind: right[0].kind, prop: right[0].prop, who: right[0].who, joint: right[0].joint, frame: right[0].frame }, { kind: "ride", prop: "bouquet", who: "theo", joint: "RightHand", frame: 0 });
assert.match(right[0].text, /^bouquet rides theo's RightHand \(the ride at f0\): .*floats off the visible hand\. Put it in the hand instead: \[0, "hold", \{prop: "bouquet", hand: "R"\}\] in theo's actions .*\[<frame>, "release", \{prop: "bouquet"\}\] to let go\. A ride on the chest or the back \(Spine2\) stays allowed\.$/);
assert.match(refusals({ spec: ride("LeftHand") })[0]?.text ?? "", /hand: "L"\}/, "the left hand: a hold of the left hand");
assert.deepEqual(refusals({ spec: ride("Spine2") }), [], "a ride on the chest stays allowed");
assert.deepEqual(refusals({ spec: { bouquet: [[0, "ride", { on: "table" }]] } }), [], "a ride on a prop stays allowed");
assert.deepEqual(refusals({ spec: { theo: [[0, "hold", { prop: "bouquet", hand: "R" }]] } }), [], "a hold is no ride");
assert.match(refusalText(right), /^Not installed: 1 problem \(.*a prop riding a hand\)\.\n- bouquet rides theo's RightHand/);

// 2. Through video_animate_shot on an episode shot: refused (nothing installed), installed with accept: true; a hold passes.
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p35-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const slug = "p35-ride";
const ROW = { rotX: 0, rotZ: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 1 };
const MUG = { ...ROW, id: "cube-2", name: "Mug", renderer: "cube", x: 0.3, y: 0.9, z: 0.3, rot: 0, scaleX: 0.08, scaleY: 0.1, scaleZ: 0.08 };
try {
	createEpisode({ rootDir: tmpRoot, slug, title: "Bouquet", lang: "fr", aspect: "9:16", script: ["Il tient sa tasse."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", action: "Character holds the mug" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const project = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	project.scenesDocument.scenes[0].objects = [...(project.scenesDocument.scenes[0].objects ?? []), MUG];
	writeFileSync(paths.projectFile, `${JSON.stringify(createProjectDocument({ ...project, name: "p35", savedAt: Date.now() }), null, 2)}\n`);
	const { scene } = await lowvisSceneForShot({ slug, shotId: "S1", rootDir: tmpRoot });
	const who = scene.characters[0].id, at = { ...scene, characters: scene.characters.map((c) => ({ ...c, at: [0.3, 0], heading: 0 })) };
	const riding = { [who]: [[0, "idle", { over: 0 }]], Mug: [[0, "ride", { joint: "RightHand", of: who, at: [0, 0.14, 0.18] }]] };
	const before = readFileSync(paths.projectFile, "utf8");
	const refused = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: at, spec: riding });
	assert.equal(refused.ok, false, refused.text);
	assert.equal(refused.status, "refused");
	assert.ok(refused.refused.some((r) => r.kind === "ride" && r.prop === "Mug" && r.who === who), JSON.stringify(refused.refused));
	assert.match(refused.text, new RegExp(`\\[0, "hold", \\{prop: "Mug", hand: "R"\\}\\] in ${who}'s actions`));
	assert.equal(readFileSync(paths.projectFile, "utf8"), before, "nothing installed");
	const accepted = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: at, spec: riding, accept: true, install: false });
	assert.equal(accepted.ok, true, accepted.text);
	assert.ok(accepted.accepted?.some((r) => r.kind === "ride"), "accept: true installs it and says what was accepted");
	const chest = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene: at, spec: { ...riding, Mug: [[0, "ride", { joint: "Spine2", of: who, at: [0, 0.05, 0.14] }]] }, install: false }); // against the chest: a ride off the body is refused (p41)
	assert.ok(!(chest.refused ?? chest.accepted ?? []).some((r) => r.kind === "ride"), `a ride on the chest is no ride refusal: ${chest.text ?? ""}`);

	// 3. What the MCP client is told: hold, release, never ride on a hand
	const lowvisMotion = readFileSync("mcp/lowvis-motion.mjs", "utf8"), directing = readFileSync("plugins/cozyclay/skills/cozyclay-video/references/directing-3d.md", "utf8");
	assert.match(lowvisMotion, /An object in a hand: hold \{ prop, hand: "R" \| "L" \| "both" \}.*release to let go; never ride \{ joint: <a hand> \}/, "the MCP manual says to hold, never ride on a hand");
	assert.match(directing, /never `ride` on a hand joint/);
	console.log("PASS verify-video-studio-p35 (a ride on a hand refused with the hold to write, chest ride allowed, accept installs, manuals)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
