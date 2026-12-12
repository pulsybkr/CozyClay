#!/usr/bin/env node
// Lot C2 (p87): object continuity and state "after" too early.
//  1. A prop put down (place) or put on a body (ride {joint, of}) at the end of a shot keeps that place in the next shots of
//     the set, as a held one does (motion-keep.mjs): the next shot's scene has the put-down prop where it was left, the
//     worn prop is put on its joint again from frame 0 (a ride added first in its own actions), unless the spec names it
//     (a move, a hold, a place), and the stitched take keeps it so.
//  2. shots[].changes: [{ object, becomes, at? }] in video_plan (shot-changes.mjs): compiled between shots (gone / appears) and
//     inside a shot (a cut at the frame of `at`), inserts included, written normalized to ids in timeline.json; a name the
//     built set lacks, a wrong shape and an `at` outside the shot are clear errors.
//  3. The advice (state-advice.mjs, said by video_check_shots through presenceIssues): an object of a changed state seen
//     before the shot that causes it draws a note saying changes / gone until / appears; never a refusal.
// Mutations (each makes one assertion below fail, see docs/notes/lot-C2-continuite-2026-12-12.md):
//   M7 sceneObjectTracks drops lvl (the level a shot writes is lost at the join);
//   M1 keptFromBefore returns { scene } only; M2 carryRides returns the spec as it is; M3 objectEvents ignores `changes`;
//   M4 objectPresenceVis ignores the cut (objectCuts); M5 resolveChanges does not resolve names; M6 stateIssues returns no notes.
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
import { carryRides } from "../bin/video-studio/motion-keep.mjs";
import { objectPresenceVis, resolveSetPresence } from "../bin/video-studio/presence.mjs";
import { presenceIssues } from "../bin/video-studio/presence-check.mjs";
import { stateIssues } from "../bin/video-studio/state-advice.mjs";
import { planChanges } from "../bin/video-studio/shot-changes.mjs";
import { decodeRawTrack } from "../src/motion-v4/track/codec.js";
import xBot from "../src/motion3/rigs/x-bot-tpose.json" with { type: "json" };
import { createSkeleton } from "../src/motion3/compiler/skeleton.js";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { lookBody } from "../src/lowvis/studio/figure.js";
import { sceneObjectTracks, shotTakes } from "../bin/video-studio/motion-objects.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p87-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const ROW = { rotX: 0, rotZ: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 1 };
const MUG = { ...ROW, id: "cube-2", name: "Mug", renderer: "cube", x: 0.3, y: 0.9, z: 0.45, rot: 0, scaleX: 0.08, scaleY: 0.1, scaleZ: 0.08 };
const SKEL = (character) => ({ model: character.model, names: xBot.bones.map((b) => b.name) });

/** A two-shot episode of one set with the objects given in its built scene: { paths, slug, who, scene }. */
async function build(slug, objects, shots, edit, script = ["Il prend sa tasse.", "Il marche avec."]) {
	createEpisode({ rootDir: tmpRoot, slug, title: slug, lang: "fr", aspect: "9:16", script });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = shots;
	episode.edit = edit;
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const project = readProjectDocument(readFileSync(paths.projectFile, "utf8")).project;
	project.scenesDocument.scenes[0].objects = [...(project.scenesDocument.scenes[0].objects ?? []), ...objects];
	writeFileSync(paths.projectFile, `${JSON.stringify(createProjectDocument({ ...project, name: slug, savedAt: Date.now() }), null, 2)}\n`);
	return { paths, slug };
}
const sceneOf = (paths) => readProjectDocument(readFileSync(paths.projectFile, "utf8")).project.scenesDocument.scenes[0];
const timelineOf = (paths) => JSON.parse(readFileSync(paths.timelineFile, "utf8"));

try {
	// 1. Continuity of a put-down prop and of a worn one, over two shots of one set
	const two = [{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", action: "a" }, { id: "S2", set: "salon", size: "MS", view: "front", move: "static", action: "b" }];
	const cues = [{ at: "start", shot: "S1" }, { at: "marche", shot: "S2" }];
	for (const mode of ["place", "ride"]) {
		const { paths, slug } = await build(`p87-${mode}`, [MUG], two, cues);
		const first = await lowvisSceneForShot({ slug, shotId: "S1", rootDir: tmpRoot });
		assert.equal(first.keptFromBefore, undefined, "the first shot has nothing kept from before");
		const who = first.scene.characters[0].id, scene = { ...first.scene, characters: first.scene.characters.map((c) => ({ ...c, at: [0.3, 0], heading: 0 })) };
		const hold = [[0, "hold", { prop: "Mug", hand: "R", over: 0 }], [0, "pose", { R: [-0.2, 0.35, 0.3], over: 0 }]];
		const s1 = await animateEpisodeShot({ slug, shotId: "S1", rootDir: tmpRoot, scene, spec: mode === "place"
			? { [who]: [...hold, [6, "place", { prop: "Mug", at: [0.45, 0.95, 0.4] }]] }
			: { [who]: [...hold, [4, "release", { prop: "Mug" }]], Mug: [[4, "ride", { joint: "Head", of: who, at: [0, 0.2, 0] }]] } });
		assert.equal(s1.ok, true, s1.text);

		const told = await lowvisSceneForShot({ slug, shotId: "S2", rootDir: tmpRoot });
		assert.equal(told.keptFromBefore?.length, 1, `${mode}: shot 2 is told what shot 1 left (${JSON.stringify(told.keptFromBefore)})`);
		const [kept] = told.keptFromBefore;
		assert.equal(kept.prop, "Mug");
		assert.equal(kept.kind, mode);
		assert.equal(kept.from, "S1");
		assert.match(told.keptText, /^Left by the shot before \(S1\): Mug /);
		const walk = { [who]: [[0, "walk", { to: [0.3, 1.2] }]] };
		if (mode === "place") {
			const [x, y, z] = told.scene.props.find((p) => p.id === "Mug").at;
			assert.ok(x > 0.38 && x < 0.55 && z > 0.3 && z < 0.45 && y > 0.9, `the scene of shot 2 has the mug where shot 1 put it down (${[x, y, z]}), not at the set's [0.3, 0.9, 0.45] place`);
			assert.deepEqual(told.keptFromBefore[0].rest.map((v) => Math.round(v * 100) / 100), [0.3, 0.95, 0.45].map((v, i) => (i === 1 ? told.keptFromBefore[0].rest[1] : v)).map((v) => Math.round(v * 100) / 100), "kept says the set's own place too");
			// a scene of the caller's that moved the mug itself keeps its own place
			const own = { ...told.scene, props: told.scene.props.map((p) => (p.id === "Mug" ? { ...p, at: [-1, 0.9, -1] } : p)) };
			assert.deepEqual((await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene: own, spec: walk, install: false })).ok, true, "a caller's own place for the mug is compiled as given");
		} else assert.deepEqual([kept.joint, kept.of], ["Head", who]);
		const s2 = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene, spec: walk });
		assert.equal(s2.ok, true, `${mode}: shot 2 is compiled with the mug where it was left: ${s2.text}`);
		if (mode === "ride") assert.deepEqual(s2.worn, [{ prop: "Mug", joint: "Head", of: who, from: "S1" }]);
		const record = JSON.parse(readFileSync(join(paths.dir, "motions", "S2.json"), "utf8"));
		if (mode === "ride") assert.deepEqual(record.spec.Mug[0].slice(0, 2), [0, "ride"], "the record keeps the ride put first in the prop's own actions");

		// the stitched take: where the mug is over shot 2's frames
		const ch = sceneOf(paths).stage.characters[0], dec = decodeRawTrack(ch.motionTake.spec.raw, SKEL(ch)), track = dec.objects["cube-2"];
		const row = sceneOf(paths).shotDocument.shots.find((s) => s.id === "S2"), at = (f) => Array.from(track.pos.subarray(f * 3, f * 3 + 3));
		if (mode === "place") for (let f = row.startFrame; f <= row.endFrame; f += 6) assert.ok(Math.hypot(at(f)[0] - at(row.startFrame - 1)[0], at(f)[2] - at(row.startFrame - 1)[2]) < 0.02, `frame ${f}: the mug stays where shot 1 put it`);
		else assert.ok(Math.abs(at(row.endFrame)[2] - at(row.startFrame)[2]) > 0.5, "the mug follows the head over the walk of shot 2");

		// a spec of shot 2 that names the prop: compiled as written, nothing put on again
		if (mode === "ride") {
			const named = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, scene, spec: { ...walk, Mug: [[0, "move", { to: [0.1, 0.9, 0.2], over: 0 }]] }, install: false });
			assert.equal(named.worn, undefined, "a spec that names the prop is compiled as written");
		}
	}
	// carryRides on its own
	const E = { prop: "Mug", kind: "ride", from: "S1", joint: "Head", of: "a", at: [0, 0.2, 0], axis: [0, 1, 0], deg: 30 };
	assert.deepEqual(carryRides({ a: [[0, "idle"]] }, [E]).spec.Mug, [[0, "ride", { joint: "Head", of: "a", at: [0, 0.2, 0], axis: [0, 1, 0], deg: 30, over: 0 }]]);
	for (const spec of [{ a: [[2, "release", { prop: "Mug" }]] }, { Mug: [[0, "hide"]] }, { a: [[2, "place", { prop: "Mug", at: [0, 1, 0] }]] }]) assert.equal(carryRides(spec, [E]).worn, undefined);
	assert.equal(carryRides({ a: [] }, [{ ...E, kind: "place" }]).worn, undefined);

	// 2. shots[].changes: compiled between shots and inside a shot, inserts included
	assert.deepEqual(planChanges({ id: "S", changes: [{ object: " Vase ", becomes: "Vase brisé", at: "S3+6" }] }), { changes: [{ object: "Vase", becomes: "Vase brisé", at: "S3+6" }] });
	for (const bad of ["vase", [{ object: "Vase" }], [{ object: "Vase", becomes: "Vase" }], [{ object: "Vase", becomes: "Brisé", at: "" }], [{ object: 3, becomes: "x" }]]) assert.throws(() => planChanges({ id: "S", changes: bad }), /changes must be a list/);
	const VASE = { ...ROW, id: "cube-5", name: "Vase", renderer: "cube", x: -1, y: 0, z: 0, rot: 0, scaleX: 0.2, scaleY: 0.3, scaleZ: 0.2 };
	const BROKEN = { ...VASE, id: "cube-6", name: "Vase brisé", x: -1 };
	const shots = [
		{ id: "S1", set: "salon", kind: "insert", focus: "Vase", size: "CU", view: "front", move: "static", action: "Le vase sur la table." },
		{ id: "S2", set: "salon", size: "MS", view: "front", move: "static", action: "Il le renverse.", changes: [{ object: "Vase", becomes: "Vase brisé" }] },
		{ id: "S3", set: "salon", size: "MS", view: "front", move: "static", action: "Il le ramasse." },
		{ id: "S4", set: "salon", kind: "insert", focus: "Vase brisé", size: "CU", view: "front", move: "static", action: "Les morceaux." },
	];
	const ed = [{ at: "start", shot: "S1" }, { at: "+48", shot: "S2" }, { at: "+48", shot: "S3" }, { at: "+48", shot: "S4" }];
	const { paths, slug } = await build("p87-changes", [VASE, BROKEN], shots, ed);
	// before the set is built the names are kept; once it is, they become ids
	planEpisode({ slug, rootDir: tmpRoot });
	let timeline = timelineOf(paths);
	assert.deepEqual(timeline.shots.find((s) => s.id === "S2").changes, [{ object: "cube-5", becomes: "cube-6" }], "timeline.json keeps the change, normalized to ids");
	assert.equal(timeline.shots.find((s) => s.id === "S1").changes, undefined);
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const total = 4 * 48 + 24, scene = sceneOf(paths), shotRow = (id) => scene.shotDocument.shots.find((s) => s.id === id);
	let vis = objectPresenceVis(timeline, scene, total);
	const visAt = (map, id, f) => map.get(id)?.[f] ?? 1;
	assert.ok(vis.has("cube-5") && vis.has("cube-6"), "both objects get a vis track");
	for (const [id, f, want] of [["S1", 0, [1, 0]], ["S2", 0, [0, 1]], ["S3", 0, [0, 1]], ["S4", 0, [0, 1]]].map(([sid, , w]) => [sid, shotRow(sid).startFrame + 2, w])) {
		assert.deepEqual([visAt(vis, "cube-5", f), visAt(vis, "cube-6", f)], want, `${id}: vase, broken vase = ${want} (the insert before shows the intact vase, the insert after the broken one)`);
	}
	// a change inside a shot: at "S3+6" the vase of S3 is the broken one only from frame 6 of the shot
	const inside = structuredClone(shots);
	inside[1].changes = [];
	inside[2].changes = [{ object: "Vase", becomes: "Vase brisé", at: "S3+6" }];
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.shots = inside;
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	timeline = timelineOf(paths);
	assert.deepEqual(timeline.shots.find((s) => s.id === "S3").changes, [{ object: "cube-5", becomes: "cube-6", at: "S3+6", offset: 6 }]);
	vis = objectPresenceVis(timeline, scene, total);
	const s3 = shotRow("S3").startFrame;
	assert.deepEqual([vis.get("cube-5")[s3 + 5], vis.get("cube-6")[s3 + 5]], [1, 0], "S3 frame 5: still the vase");
	assert.deepEqual([vis.get("cube-5")[s3 + 6], vis.get("cube-6")[s3 + 6]], [0, 1], "S3 frame 6: the broken vase");
	assert.deepEqual([vis.get("cube-5")[shotRow("S2").startFrame + 2], vis.get("cube-6")[shotRow("S2").startFrame + 2]], [1, 0], "S2, before the change: the vase");
	assert.equal(resolveSetPresence(timeline, "salon").byShot.get("S4").objectVis.get("cube-6"), 1);
	// a change by word: "marche" is spoken in the voice; an unknown name, an at outside the shot and a bad shape are errors of video_plan
	const plan = (changes) => { const e = readEpisode(slug, { rootDir: tmpRoot }).episode; e.shots = structuredClone(shots); e.shots[1].changes = changes; writeEpisode(slug, e, { rootDir: tmpRoot }); return planEpisode({ slug, rootDir: tmpRoot }); };
	assert.throws(() => plan([{ object: "Zorglub", becomes: "Vase brisé" }]), /Shot "S2": changes object: no object of the set is named "Zorglub" \(objects: .*Vase/);
	assert.throws(() => plan([{ object: "Vase", becomes: "Vase cassé en deux" }]), /Shot "S2": changes becomes: /);
	assert.throws(() => plan([{ object: "Vase", becomes: "Vase brisé", at: "f:9999" }]), /falls at frame 9999, outside the shot/);
	assert.throws(() => plan([{ object: "Vase" }]), /changes must be a list/);
	assert.ok(plan([{ object: "cube-5", becomes: "VASE BRISÉ", at: "f:60" }]).timeline.shots.find((s) => s.id === "S2").changes[0].offset === 12, "an id, a name in another case, a frame cue: offset 12");

	// 2b. The level a shot writes (lvl: how lit an object is, 0..4) survives the join of the shots (motion-objects.mjs sceneObjectTracks)
	const lampIds = { characters: { a: "char-A" }, props: { lamp: { id: "obj-lamp", x: 0, y: 0.2, z: 0.5, rot: 0 } } }, lamp = [{ id: "lamp", at: [0, 0.2, 0.5], size: [0.2, 0.2, 0.2], moves: true, lit: true }];
	const lit = async (spec, frames) => { const { clip } = buildClip(spec, { frames, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: lamp }); return (await shotTakes(clip, lampIds, lookBody(), spec)).tracks; };
	const off = await lit({ a: [[0, "idle"]], lamp: [[4, "level", { to: 0 }]] }, 24), quiet = await lit({ a: [[0, "idle"]] }, 24);
	const joined = sceneObjectTracks({ objects: [{ id: "obj-lamp", x: 0, y: 0.2, z: 0.5 }], stage: { characters: [{ id: "char-A" }] } }, [
		{ shotRow: { startFrame: 0, endFrame: 11 }, data: { tracks: quiet } }, { shotRow: { startFrame: 12, endFrame: 35 }, data: { tracks: off } },
		{ shotRow: { startFrame: 36, endFrame: 47 }, data: { tracks: {} } }, { shotRow: { startFrame: 48, endFrame: 59 }, data: { tracks: quiet } },
	], 60, { model: xBot.model, names: createSkeleton(xBot).names }).get("char-A")["obj-lamp"].lvl;
	assert.ok(joined instanceof Float32Array && joined.length === 60, "the scene track carries lvl");
	for (const [f, want] of [[0, 1], [11, 1], [12, 1], [15, 1], [16, 0], [35, 0], [36, 0], [47, 0], [59, 0]]) assert.equal(joined[f], want, `lvl at frame ${f}: before the shot that writes it 1, from its level key 0, held over the shots after it`);
	const none = sceneObjectTracks({ objects: [{ id: "obj-lamp", x: 0, y: 0.2, z: 0.5 }], stage: { characters: [{ id: "char-A" }] } }, [{ shotRow: { startFrame: 0, endFrame: 23 }, data: { tracks: await lit({ a: [[0, "idle"]], lamp: [[4, "level", { to: 1 }]] }, 24) } }], 24, { model: xBot.model, names: createSkeleton(xBot).names });
	assert.equal(none.get("char-A")?.["obj-lamp"]?.lvl, undefined, "a level that is 1 on every frame leaves no lvl track");

	// 3. The advice: an object of a changed state seen before its cause
	const tl = { sets: { salon: { name: "Salon" } }, shots: [
		{ id: "S1", set: "salon", action: "Il entre dans la cuisine." },
		{ id: "S2", set: "salon", action: "Le verre tombe : la flaque s'étend sur le sol." },
		{ id: "S3", set: "salon", action: "Il ouvre la porte." },
	], segments: [] };
	const sc = (objects) => ({ id: "set-salon", name: "Salon", objects: objects.map((name, i) => ({ id: `o${i}`, name, renderer: "cube", hidden: false })), stage: { characters: [] } });
	const loose = stateIssues(tl, [sc(["Table", "Flaque d'eau", "Lit double"])], { set: "salon" });
	assert.equal(loose.fix.length, 0);
	assert.equal(loose.notes.length, 1, loose.notes.join(" | "));
	assert.match(loose.notes[0], /^S1 : « Flaque d'eau » est un état « après » visible dès S1, avant S2 qui le cause : écris changes: \[\{ object: "<l'objet d'avant>", becomes: "Flaque d'eau" \}\] sur S2, ou gone: \["Flaque d'eau"\] jusqu'à S2 puis appears: \["Flaque d'eau"\] sur S2 \(conseil, jamais bloquant\)$/);
	assert.doesNotMatch(loose.notes[0], /Lit double/, "a bed is not a lit object");
	const noCause = stateIssues({ ...tl, shots: tl.shots.map((s) => ({ ...s, action: "Il parle." })) }, [sc(["Porte ouverte", "Chaise"])]);
	assert.match(noCause.notes.join(" "), /« Porte ouverte » est un état « après » \(cassé, renversé, ouvert, flaque, allumé\.\.\.\) visible dès le premier plan du décor.*changes: \[\{ object, becomes \}\]/);
	// declared: no note; a declared target an earlier shot already frames: a note naming both shots
	const declared = { ...tl, shots: tl.shots.map((s) => (s.id === "S2" ? { ...s, changes: [{ object: "Verre", becomes: "Flaque d'eau" }] } : s)) };
	assert.equal(stateIssues(declared, [sc(["Verre", "Flaque d'eau"])]).notes.length, 0, "a declared change is handled: no note");
	const early = { ...declared, shots: declared.shots.map((s) => (s.id === "S1" ? { ...s, kind: "insert", focus: "la flaque" } : s)) };
	assert.match(stateIssues(early, [sc(["Verre", "Flaque d'eau"])]).notes.join(" "), /^S1 : « Flaque d'eau » est cadré ou tenu dans S1, avant S2 qui le fait apparaître \(changes sur S2\) : /);
	const appearing = { ...tl, shots: tl.shots.map((s) => (s.id === "S2" ? { ...s, appears: ["Flaque d'eau"] } : s)) };
	assert.equal(stateIssues(appearing, [sc(["Flaque d'eau"])]).notes.length, 0, "an appears is handled too");
	// an unknown changes name once the set is built is a fix (the plan could not check before)
	assert.match(stateIssues({ ...tl, shots: tl.shots.map((s) => (s.id === "S3" ? { ...s, changes: [{ object: "Porte", becomes: "Porte ouverte" }] } : s)) }, [sc(["Table"])]).fix.join(" "), /^S3 : changes « Porte » : no object of the set is named "Porte"/);
	// said by presenceIssues, so by video_check_shots of both surfaces; never a fix for a loose state object
	const said = presenceIssues(tl, [sc(["Flaque d'eau"])], { set: "salon" });
	assert.equal(said.fix.length, 0);
	assert.ok(said.notes.some((n) => /Flaque d'eau/.test(n) && /changes/.test(n)), "video_check_shots says it as a note");
	console.log("PASS verify-video-studio-p87 (a put-down or worn prop keeps its place over the next shots, shots[].changes compiled between and inside shots, inserts included, and the early state advice)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
