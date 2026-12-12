#!/usr/bin/env node
// Lot C4c (p90, docs/notes/lot-C4c-ecran-2026-12-12.md): a screen overlay shown on a screen object of the 3D set.
//  1. overlays[].on in video_plan: the exact name or id of an object of the set (a case, a word of the focus rule) is resolved to
//     the object's id once the set is built, an unknown name is a clear error, `on` on another type or on a graphic shot too.
//  2. A screen with `on` is not laid flat: flatOverlays drops it, so the 2D frames, their hash and the master do not see it.
//  3. screenFeeds / applyScreenFeeds write what the object shows into the project, in the scene's own frames of each shot, and
//     take it off again; the record keeps the field through the Studio's normalizer.
//  4. The picture of a frame is a pure function of the frame: the same frame twice, the same SVG; the plate lies on the thin
//     side of the box, the face a feed names wins.
// Mutations (each makes one assertion below fail, see docs/notes/lot-C4c-ecran-2026-12-12.md):
//   M1 resolveScreenOn leaves the name as given; M2 flatOverlays returns every overlay; M3 platePlacement ignores the thinnest side;
//   M4 screenFeeds writes scene frames without the shot's start row; M5 planFeed clock ignores the frame (t0 only);
//   M6 resolveOverlays drops `on`.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as THREE from "three";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { resolveOverlays } from "../bin/video-studio/overlay-cues.mjs";
import { flatOverlays, loadOverlayFrames, overlayHash } from "../bin/video-studio/overlay-composite.mjs";
import { renderEpisodeOverlays } from "../bin/video-studio/overlay-episode.mjs";
import { applyScreenFeeds, screenFeeds } from "../bin/video-studio/screen-feed.mjs";
import { normalizeSceneObject } from "../src/scene-objects.js";
import { normalizeScreenFeed } from "../src/screen-feed/screen-record.js";
import { planFeed } from "../src/screen-feed/screen-feed.js";
import { platePlacement } from "../src/screen-feed/screen-plate-geometry.js";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p90-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const ROW = { rotX: 0, rotZ: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 1, rot: 0 };
const TV = { ...ROW, id: "tv_ecran", name: "Écran télé", renderer: "cube", x: -0.7, y: 0.6, z: -2.2, scaleX: 1, scaleY: 0.55, scaleZ: 0.02, glow: { color: "#6ec8ff", intensity: 3, halo: 1.2 } };
const TABLET = { ...ROW, id: "tablette", name: "Tablette", renderer: "cube", x: 1, y: 0.7, z: -1, scaleX: 0.3, scaleY: 0.02, scaleZ: 0.2 };
const SCREEN = { type: "screen", device: "tv", view: "news", headline: "LE VASE TOMBE", at: "S1", until: "S3" };

try {
	// 0. The plate: on the thin side of the box (the front of a TV), on the top of a flat slab, on the face a feed names
	const tv = platePlacement(TV);
	assert.equal(tv.axis, "z"); assert.equal(tv.sign, 1);
	assert.deepEqual(tv.size, [1, 1]);
	assert.ok(Math.abs(tv.aspect - 1 / 0.55) < 1e-9, `aspect of the face in metres: ${tv.aspect}`);
	assert.ok(Math.abs(tv.position[1] - 0.5) < 1e-9 && tv.position[2] > 0.5 && tv.position[2] * 0.02 - 0.01 < 0.002, `in front of the +z face, a hair off it in metres: ${tv.position}`);
	const slab = platePlacement(TABLET);
	assert.equal(slab.axis, "y"); assert.ok(slab.position[1] > 1, "on the top of a slab (its box is 1 high, scaled to 2 cm)");
	const normal = (p) => new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(...p.rotation));
	assert.ok(normal(tv).distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-9, "front plate faces +z");
	assert.ok(normal(slab).distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-9, "top plate faces +y");
	for (const [face, want] of [["-z", [0, 0, -1]], ["+x", [1, 0, 0]], ["-x", [-1, 0, 0]], ["-y", [0, -1, 0]]]) {
		const p = platePlacement(TV, face);
		assert.ok(normal(p).distanceTo(new THREE.Vector3(...want)) < 1e-9, `face ${face} turns the plate to ${want}`);
		assert.equal(Math.sign(p.position[face[1] === "x" ? 0 : face[1] === "y" ? 1 : 2] - (face[1] === "y" ? 0.5 : 0)), face[0] === "-" ? -1 : 1, `face ${face}: the plate stands on that side`);
	}
	const phone = platePlacement({ footprint: { width: 0.07, depth: 0.008 }, height: 0.15, scaleX: 1, scaleY: 1, scaleZ: 1 });
	assert.equal(phone.axis, "z", "a phone mesh at scale 1: its thin side");
	assert.deepEqual(phone.size, [0.07, 0.15]);

	// 1. `on` through resolveOverlays: kept next to the props, not in them; refused on another type and in a graphic shot
	const segs = [{ shot: "S1", kind: null, startFrame: 0, endFrame: 48 }, { shot: "S2", kind: "screen", startFrame: 48, endFrame: 96 }];
	const base = { fps: 24, shotStarts: { S1: 0, S2: 48 }, totalFrames: 96, segments: segs };
	const [kept] = resolveOverlays([{ ...SCREEN, on: " tv_ecran ", until: "f:90" }], [], base);
	assert.equal(kept.on, "tv_ecran", "`on` is trimmed and kept");
	assert.equal("on" in kept.props, false, "`on` is not a prop of the drawing");
	assert.throws(() => resolveOverlays([{ type: "tag", text: "x", on: "tv" }], [], base), /overlays\[0\] \(tag\): "on" belongs to a screen overlay only/);
	assert.throws(() => resolveOverlays([{ ...SCREEN, on: 5 }], [], base), /"on" must be the name or the id of an object of the set/);
	assert.throws(() => resolveOverlays([{ ...SCREEN, on: "tv", at: "S2", until: "f:90" }], [], base), /no 3D clip/);
	assert.equal(resolveOverlays([{ ...SCREEN, until: "f:90" }], [], base)[0].on, undefined, "no `on`: a flat overlay as before");

	// 2. video_plan against a built set: the object's id; a clear error for an unknown name
	createEpisode({ rootDir: tmpRoot, slug: "p90", title: "p90", lang: "fr", aspect: "9:16", script: ["La télé s'allume d'un coup.", "Le vase tombe et se brise.", "L'eau déborde."] });
	await generateEpisodeVoice({ slug: "p90", rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode("p90", { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	const shot = (id) => ({ id, set: "salon", size: "MS", view: "front", move: "static", action: "a" });
	episode.shots = [shot("S1"), shot("S2"), shot("S3")];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "vase", shot: "S2" }, { at: "déborde", shot: "S3" }];
	writeEpisode("p90", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p90", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p90", rootDir: tmpRoot });
	const project = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	project.scenesDocument.scenes[0].objects = [...(project.scenesDocument.scenes[0].objects ?? []), TV, TABLET];
	writeFileSync(paths.projectFile, `${JSON.stringify(createProjectDocument({ ...project, name: "p90", savedAt: Date.now() }), null, 2)}\n`);
	const plan = (on, more = {}) => { const e = readEpisode("p90", { rootDir: tmpRoot }).episode; e.overlays = [{ ...SCREEN, ...(on ? { on } : {}), ...more }]; writeEpisode("p90", e, { rootDir: tmpRoot }); return planEpisode({ slug: "p90", rootDir: tmpRoot }).timeline; };
	for (const name of ["tv_ecran", "TV_ECRAN", "Écran télé", "ecran tele"]) assert.equal(plan(name).overlays[0].on, "tv_ecran", `"${name}" is the object tv_ecran`);
	assert.throws(() => plan("Zorglub"), /Overlay ov01 \(screen, on\): no object of the set is named "Zorglub" \(objects: .*Écran télé/);
	assert.equal(plan(null).overlays[0].on, undefined);

	// 3. Not laid flat: the 2D layer does not see an overlay with `on`
	const onTimeline = plan("tv_ecran");
	assert.deepEqual(flatOverlays(onTimeline.overlays), [], "a screen with `on` is not a flat overlay");
	assert.equal(loadOverlayFrames(paths, onTimeline), null, "no overlay frames are asked for");
	const drawn = await renderEpisodeOverlays({ slug: "p90", rootDir: tmpRoot, mock: true });
	assert.equal(drawn.overlays, 0, "the 2D layer draws none");
	const flatHash = overlayHash(flatOverlays([...onTimeline.overlays, { id: "ov02", type: "tag", startFrame: 0, endFrame: 5 }]), { width: 10, height: 10, fps: 24 });
	assert.equal(flatHash, overlayHash(flatOverlays([{ id: "ov02", type: "tag", startFrame: 0, endFrame: 5 }]), { width: 10, height: 10, fps: 24 }), "the on overlay does not move the hash of the flat frames");

	// 4. The feed written into the project, in the scene's frames of each shot
	const loaded = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	const doc = JSON.parse(JSON.stringify({ scenes: loaded.scenesDocument }));
	const rows = doc.scenes.scenes[0].shotDocument.shots, row = (id) => rows.find((r) => r.id === id);
	assert.equal(applyScreenFeeds(doc, onTimeline), true);
	const feed = doc.scenes.scenes[0].objects.find((o) => o.id === "tv_ecran").screen;
	assert.ok(Array.isArray(feed) && feed.length === 2, `one run per shot the overlay covers (S1, S2): ${JSON.stringify(feed?.map((f) => [f.from, f.to]))}`);
	const seg = (id) => onTimeline.segments.find((s) => s.shot === id);
	assert.equal(feed[0].from, row("S1").startFrame, "S1 from the shot's first scene frame");
	assert.equal(feed[0].to, row("S1").startFrame + seg("S1").durationFrames - 1);
	assert.equal(feed[0].t0, 0, "the screen's clock starts at the overlay's start");
	assert.equal(feed[0].dt, 1, "24 fps: one clock unit per frame");
	assert.equal(feed[1].from, row("S2").startFrame);
	assert.ok(Math.abs(feed[1].t0 - seg("S2").startFrame) < 1e-6, `S2 continues the clock: ${feed[1].t0}`);
	assert.deepEqual(feed[0].props, onTimeline.overlays[0].props);
	assert.equal(doc.scenes.scenes[0].objects.find((o) => o.id === "tablette").screen, undefined, "another object shows nothing");
	assert.equal(applyScreenFeeds(doc, onTimeline), false, "the same feed again changes nothing");
	assert.equal(applyScreenFeeds(doc, { ...onTimeline, overlays: [] }), true);
	assert.equal(doc.scenes.scenes[0].objects.find((o) => o.id === "tv_ecran").screen, undefined, "no overlay asks for it any more: taken off");
	const reversed = { ...onTimeline, segments: onTimeline.segments.map((s) => (s.shot === "S1" ? { ...s, reverse: true } : s)) };
	const back = [...screenFeeds(doc, reversed).values()][0].get("tv_ecran")[0];
	assert.equal(back.dt, -1, "a reversed shot runs the clock backwards");
	assert.equal(back.t0, seg("S1").durationFrames - 1, "and starts it at the last frame it shows first");

	// 5. The record keeps the field; a malformed feed is repaired
	const record = normalizeSceneObject({ ...TV, screen: feed });
	assert.deepEqual(record.screen.map((e) => [e.from, e.to]), feed.map((e) => [e.from, e.to]), "normalizeSceneObject keeps the screen feed");
	assert.equal(normalizeSceneObject({ ...TV, screen: [{ from: 5, to: 2, t0: 0, dt: 1, props: {} }, "x", { from: 1, to: 2, t0: 0, props: [] }] }).screen, undefined);
	assert.equal(normalizeScreenFeed([{ from: 0, to: 4, t0: 0, props: { device: "tv" }, face: "-z" }])[0].face, "-z");
	assert.equal(normalizeScreenFeed([{ from: 0, to: 4, t0: 0, props: { device: "tv" }, face: "up" }])[0].face, undefined);

	// 6. A pure function of the frame: the same frame draws the same SVG, a moving view changes with the clock
	const entry = { from: 10, to: 20, t0: 0, dt: 1, props: { device: "tv", view: "news", headline: "LE VASE TOMBE" } };
	const one = planFeed([entry], 640, 360), two = planFeed([entry], 640, 360);
	assert.deepEqual(one.svgs, two.svgs); assert.deepEqual([...one.frames], [...two.frames]);
	assert.equal(one.frames.size, 11);
	assert.ok(one.svgs[one.frames.get(12)].includes("LE VASE TOMBE"), "the headline is on the picture");
	assert.equal(one.svgs.length, 1, "a still view is one picture for all its frames (loaded once)");
	const noise = planFeed([{ ...entry, props: { device: "tv", view: "static" } }], 640, 360);
	assert.ok(noise.svgs.length > 1 && noise.frames.get(10) !== noise.frames.get(11), "snow changes with the clock");
	assert.equal(noise.svgs[noise.frames.get(15)], planFeed([{ ...entry, props: { device: "tv", view: "static" } }], 640, 360).svgs[noise.frames.get(15)], "and draws the same snow for the same frame");
	assert.ok(planFeed([{ ...entry, from: 0, to: 3, t0: 5 }], 640, 360).svgs[0].includes("<svg"));

	console.log("PASS verify-video-studio-p90 (overlays[].on resolved against the set, kept out of the flat 2D layer, written as a per-frame feed on the object, and a plate on its face that is a pure function of the frame)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
