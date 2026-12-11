#!/usr/bin/env node
// video_frame_shot when a wall hides the head (frame-clear-view.mjs): the tool tries the nearby views itself, the plan's size
// and move kept. (A) the view asked blocked, the front clear: the front is written and told (changed: from, to, because);
// the opposite three-quarter when the front is blocked too; (B) every view blocked: nothing written, blocked, the views
// tried listed with what blocks each, at most MAX_TRIES cameras; (C) the only view clear that repeats the shot before
// (same size and view) is passed over for another clear one, and taken when no other is clear; an insert is never touched.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { frameEpisodeShots } from "../bin/video-studio/frame-shots.mjs";
import { MAX_TRIES } from "../bin/video-studio/frame-clear-view.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-clear-view-"));
const slug = "clear-view";
const ROW = { rotX: 0, rotZ: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 1, rot: 0, y: 0, renderer: "cube" };
const wall = (id, name, x, z, w, d) => ({ ...ROW, id, name, x, z, scaleX: w, scaleY: 2.6, scaleZ: d });
const FRONT_WALL = wall("cube-w", "Paravent", 0, 1.6, 1.2, 0.2); // before the subject: hides the front, not the three-quarters
const LEFT_WALL = wall("cube-w", "Mur", -1.1, 0, 0.2, 9); // between the camera and the head from every view on the left
const paths = () => readEpisode(slug, { rootDir: tmpRoot }).paths;
const projectOf = () => readProjectDocument(readFileSync(paths().projectFile, "utf8")).project;
const writeProject = (project) => writeFileSync(paths().projectFile, `${JSON.stringify(createProjectDocument({ ...project, savedAt: Date.now() }), null, 2)}\n`);
const setWalls = (walls) => { const p = projectOf(); p.scenesDocument.scenes[0].objects = [...(p.scenesDocument.scenes[0].objects ?? []).filter((o) => !/^cube-(w|ring)/.test(o.id)), ...walls]; writeProject(p); };
const setTimeline = (edit) => { const t = JSON.parse(readFileSync(paths().timelineFile, "utf8")); edit(t); writeFileSync(paths().timelineFile, `${JSON.stringify(t, null, 2)}\n`); };
const keysOf = (id) => JSON.stringify(projectOf().scenesDocument.scenes[0].shotDocument.shots.find((r) => r.id === id).cameraKeys);
const frame = (opts) => frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S2", ...opts }).shots[0];

try {
	createEpisode({ rootDir: tmpRoot, slug, title: "Vue dégagée", lang: "fr", aspect: "9:16", script: ["Un.", "Deux.", "Trois.", "Quatre."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	const scene = (id, size, view, action) => ({ id, set: "salon", subject: "char-a", size, view, move: "static", action });
	episode.shots = [scene("S1", "medium shot", "back", "Il attend"), scene("S2", "medium shot", "front", "Il attend"), scene("S3", "wide shot", "profile", "Il attend"), { id: "S4", set: "salon", kind: "insert", focus: "le mur", size: "close-up", view: "front" }];
	episode.edit = ["Un", "Deux", "Trois", "Quatre"].map((at, i) => ({ at, shot: `S${i + 1}` }));
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });

	// A. the front is behind a screen (furniture) standing before the subject; the three-quarter of the same side is clear: it is written, and told
	const S2 = (view) => setTimeline((t) => { t.shots.find((x) => x.id === "S2").view = view; });
	setWalls([FRONT_WALL]);
	S2("front");
	const s2 = keysOf("S2"), tA = Date.now(), a = frame({}), msA = Date.now() - tA;
	assert.equal(a.status, "framed", JSON.stringify(a));
	assert.equal(a.size, "MS", "the size is kept");
	assert.equal(a.move, "static", "the move is kept");
	assert.equal(a.view, "front34l", "the three-quarter of the same side is the nearest clear view");
	assert.equal(a.changed.from.view, "front");
	assert.equal(a.changed.to.view, "front three-quarter left");
	assert.match(a.changed.because, /a piece of furniture \("Paravent"\) hides char-a's head/);
	assert.match(a.notes.join(" "), /front view was blocked.*framed from the front three-quarter left view instead, the size and the move kept/);
	assert.notEqual(keysOf("S2"), s2, "the clear view is written");
	assert.equal(JSON.parse(readFileSync(paths().timelineFile, "utf8")).shots.find((x) => x.id === "S2").view, "front three-quarter left", "the plan's view follows");
	// the left behind the wall too (camera pushed 2.2 m left): the opposite three-quarter
	setWalls([LEFT_WALL]);
	syncEpisodeScene({ slug, rootDir: tmpRoot, resetCameras: true });
	S2("front");
	const opposite = frame({ offset: -2.2 });
	assert.equal(opposite.status, "framed", JSON.stringify(opposite));
	assert.equal(opposite.changed.to.view, "front three-quarter right");
	assert.equal(opposite.size, "MS");

	// C. variety: S1 is MS front three-quarter left, which would be taken; another clear view (the right) exists, so it is taken instead
	setWalls([FRONT_WALL]);
	syncEpisodeScene({ slug, rootDir: tmpRoot, resetCameras: true });
	setTimeline((t) => { t.shots.find((x) => x.id === "S1").view = "front three-quarter left"; });
	S2("front");
	const varied = frame({});
	assert.equal(varied.status, "framed", JSON.stringify(varied));
	assert.equal(varied.view, "front34r", `not the view S1 already has: ${JSON.stringify(varied.changed)}`);
	// the only clear view repeats S1 (MS front three-quarter right): taken rather than nothing
	setWalls([LEFT_WALL]);
	syncEpisodeScene({ slug, rootDir: tmpRoot, resetCameras: true });
	setTimeline((t) => { t.shots.find((x) => x.id === "S1").view = "front three-quarter right"; });
	S2("front");
	const only = frame({ offset: -2.2 });
	assert.equal(only.status, "framed", JSON.stringify(only));
	assert.equal(only.view, "front34r", "the repeat is better than a blocked shot");

	// B. a ring of cabinets: no view is clear, nothing written, the views tried are listed with their obstacle
	setWalls([[0, 1.5, 3, 0.6], [0, -1.5, 3, 0.6], [1.5, 0, 0.6, 3], [-1.5, 0, 0.6, 3]].map(([x, z, w, d], i) => wall(`cube-ring${i}`, `Cabine ${i}`, x, z, w, d)));
	S2("front");
	const before = keysOf("S2"), t0 = Date.now(), b = frame({}), ms = Date.now() - t0;
	assert.equal(b.status, "blocked", JSON.stringify(b));
	assert.equal(keysOf("S2"), before, "nothing written when no view is clear");
	assert.ok(b.tried.length >= 6 && b.tried.length <= MAX_TRIES, `views tried: ${b.tried.length}`);
	for (const view of ["front three-quarter left", "front three-quarter right", "high", "low"]) assert.ok(b.tried.some((t) => t.view === view), `${view} tried: ${JSON.stringify(b.tried)}`);
	assert.ok(b.tried.every((t) => /^a piece of furniture \("Cabine \d"\)$/.test(t.obstacle)), JSON.stringify(b.tried));
	assert.ok(!b.tried.some((t) => /profile|back/.test(t.view)), "never a profile or a back");
	assert.match(b.text, /Views tried, size and move kept: front.*front three-quarter left.*\(a piece of furniture \("Cabine \d"\)\).*Move the object or the character/);
	assert.equal(frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S2" }).ok, false);
	assert.ok(ms < 20000, `search took ${ms} ms`);

	// an insert is never framed on a character, blocked or not: asked alone, it is aimed again on its plan's focus
	const insert = frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S4" }).shots[0];
	assert.equal(insert.status, "framed");
	assert.equal(insert.focus, "le mur", JSON.stringify(insert));
	assert.equal(insert.subject, undefined, "not on a character");
	console.log(`PASS verify-video-studio-p34 (same-side 3/4 taken for a blocked front in ${msA} ms, opposite 3/4 behind a wall, repeat of S1 passed over, all blocked listed (${b.tried.length} tried); blocked search ${ms} ms)`);
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
