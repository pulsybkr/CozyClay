import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../../bin/video-studio/episode.mjs";
import { planEpisode } from "../../bin/video-studio/plan.mjs";
import { generateEpisodeVoice } from "../../bin/video-studio/nouveau-voice.mjs";
import { syncEpisodeScene } from "../../bin/video-studio/sync-scene.mjs";
import { frameEpisodeShots } from "../../bin/video-studio/frame-shots.mjs";
import { directCameras } from "../../bin/video-studio/camera-direction.mjs";
import { frameShotCamera } from "../../bin/video-studio/shot-camera.mjs";
import { scene } from "../../tools/lowvis/interaction-scenes.mjs";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { encodeRawTrack } from "../../src/motion-v4/track/codec.js";

const make = (id, focus, beat, subject = "Ana", partner = "Bo") => ({
	id, subject, set: "room", action: "Ils se regardent", view: "front", size: "MS", move: "orbitL", direction: { focus, beat, partner },
});
const shots = [make("A", "pair", "setup"), make("B", "face", "reaction"), make("C", "face", "reaction", "Bo", "Ana"),
	make("D", "hands", "action"), make("E", "pov", "action"), make("F", "shoulder", "pause"), make("G", "object", "reveal"),
	make("H", "face", "reaction"), make("I", "face", "reaction"), make("J", "face", "reaction")];
shots[6].props = ["tasse"];
shots.at(-1).direction.motivation = "Orbite demandée";
const episode = { shots };
const row = { startFrame: 0, endFrame: 60 };
const test = scene("handoff", [0.16, 0.1, 0.08]);
for (const aspect of ["9:16", "16:9"]) {
	const timeline = { aspect, shots: structuredClone(shots), segments: shots.map(s => ({ shot: s.id })) };
	directCameras(timeline, episode);
	const [pair, face, reverse, hands, pov, shoulder, object, first, second, manual] = timeline.shots;
	assert.equal(pair.size, aspect === "9:16" ? "MWS" : "MS");
	assert.equal(face.direction.camera.axis, -reverse.direction.camera.axis);
	assert.equal(face.move, "static");
	assert.equal(timeline.segments[3].move, "static");
	assert.notEqual(first.size, second.size);
	assert.equal(manual.move, "orbitL");
	assert.equal(manual.view, "front");
	const stage = { shotAspect: aspect, characters: [{ id: "a", subject: "Ana", x: -0.75, z: 0 }, { id: "b", subject: "Bo", x: 0.75, z: 0 }] };
	const camera = shot => frameShotCamera({ stage, objects: [] }, { shot, row });
	const key = shot => camera(shot).keys[0].framing;
	assert.equal(Math.sign(key(face).pos.z), Math.sign(key(reverse).pos.z));
	assert.equal(Math.sign(key(pair).pos.z), Math.sign(key(face).pos.z));
	assert.equal(camera(pair).after.all, 1);
	assert(key(pov).pos.x < 0.75 && key(pov).pos.x > 0.4);
	assert(key(shoulder).pos.x > 0.75);
	const mug = { renderer: "cube", name: "tasse", id: "mug", footprint: { width: 0.08, depth: 0.08 }, height: 0.1, x: -0.5, y: 0.7, z: 0.2 };
	const insert = frameShotCamera({ stage, objects: [mug] }, { shot: object, row });
	assert.equal(insert.composition, "object");
	assert(Math.abs(insert.ref[1] - 0.75) < 0.001);
	const characters = stage.characters.map((actor, i) => ({ ...actor, motionTake: { spec: { raw: encodeRawTrack(clipTrack(test.clip, i, { spec: test.spec })) } } }));
	const gesture = frameShotCamera({ stage: { ...stage, characters }, objects: [] }, { shot: hands, row });
	assert.equal(gesture.composition, "hands");
	assert(gesture.contact.length > 1);
	const { pos, fovDeg } = gesture.keys[0].framing;
	const [x, y, z] = gesture.ref;
	const distance = Math.hypot(pos.x - x, pos.y - y, pos.z - z);
	assert(2 * distance * Math.tan(fovDeg * Math.PI / 360) < 1, "less than one metre of vertical coverage at contact");
	assert.equal(gesture.keptAfter.all, 1, "both wrists visible above the subtitle band");
	assert.equal(gesture.keys.length, 1);
	assert.equal(camera(manual).composition, undefined);
}
const rootDir = mkdtempSync(join(tmpdir(), "camera-test-"));
try {
	const slug = "camera-test";
	createEpisode({ slug, rootDir, title: "Test", script: ["Une soirée étrange."] });
	await generateEpisodeVoice({ slug, rootDir, mock: true });
	const { episode: e, paths } = readEpisode(slug, { rootDir });
	writeEpisode(slug, { ...e, cinematic: true, sets: { room: { name: "room" } }, shots: [make("A", "face", "reaction", "char-a", "")], edit: [{ at: "start", shot: "A" }] }, { rootDir });
	planEpisode({ slug, rootDir });
	syncEpisodeScene({ slug, rootDir });
	const locked = () => JSON.parse(readFileSync(paths.timelineFile)).shots[0].direction.camera.locked;
	const reframe = dry => frameEpisodeShots({ slug, rootDir, shotId: "A", view: "high", dry });
	assert.equal(reframe(true).written, false);
	assert(!locked());
	const first = reframe(false);
	assert(first.written);
	assert(locked());
	assert.match(first.autoFix, /A: camera now locked[\s\S]*no video_stills \{ autoFix: true \} has run[\s\S]*run video_stills \{ autoFix: true \} first/, "before any autoFix, the hand's framing says to run autoFix first");
	writeFileSync(join(paths.outDir, "visual-review.json"), "{}");
	assert.doesNotMatch(reframe(false).autoFix, /first/, "after a review, only the lock is said");
	assert.equal(frameEpisodeShots({ slug, rootDir, shotId: "A" }).autoFix, undefined, "a framing that keeps the plan's settings locks nothing");
} finally {
	rmSync(rootDir, { recursive: true, force: true });
}
console.log("PASS cinematic cameras, action coverage, reverse angles, overrides and subtitle margins");
