#!/usr/bin/env node
// video_frame_shot: the camera of a shot framed on its whole action, by file (MCP and the Studio's agent). A subject that
// walks during a still shot leaves the camera video_sync_scene seeded and stays in the camera the tool writes, from the
// first frame to the last, as the Studio plays it (shot-body.mjs cameraTrack, the one face-view.mjs measures); every
// shot of the set keeps its planned size and view (a wide front, a profile medium shot, a three-quarter close-up, a back
// shot) and the cutaway is not touched; two shots in a row left with one camera are told; a view and a height asked for
// are kept; a wall or a cabinet between the camera and the head is told with nothing written; video_animate_shot says
// when the motion it installed took the subject out of its camera, and no longer once the shot is framed again.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { add, apply, scale } from "../src/motion3/compiler/math.js";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { shotAspectRatio } from "../src/shot.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { bodyOf, cameraTrack, poseAt, shotCast } from "../bin/video-studio/shot-body.mjs";
import { Vector3 } from "three";
import { frameEpisodeShots } from "../bin/video-studio/frame-shots.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";
import { frameDraft, projectSubject } from "../src/studio-agent-commands.js";
import { shotEnvelope } from "../src/studio-frame-subject.js";
import { validateStudioCommand } from "../src/studio-agent-protocol.js";
import { focalMmToFov } from "../src/shot.js";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p29-"));
const slug = "p29-camera";
const DEG = Math.PI / 180;
const ROW = { rotX: 0, rotZ: 0, path: null, parent: null, attach: null, hidden: false, footprint: { width: 1, depth: 1 }, height: 1, supportY: 1, rot: 0, y: 0 };
const TABLE = { ...ROW, id: "cube-t", name: "Table", renderer: "cube", x: 2.2, z: -2, scaleX: 1, scaleY: 0.75, scaleZ: 0.6 };
const WALL = { ...ROW, id: "cube-w", name: "Mur", renderer: "cube", x: -1.1, z: 0, scaleX: 0.2, scaleY: 2.6, scaleZ: 9 };
const CABINET = { ...ROW, id: "cube-c", name: "Armoire", renderer: "cube", x: 0, z: -1.2, scaleX: 1.2, scaleY: 2, scaleZ: 0.45 };
// framing.mjs's sizes: [metres off the subject, vertical lens degrees]; a 9:16 picture stands 1.18 times farther
const SIZES = { WS: [4.8, 45], MS: [2.7, 40], CU: [1.45, 34] };
const VIEW_AZ = { front: 0, front34r: 35, sider: 85, back: 180 };

const paths = () => readEpisode(slug, { rootDir: tmpRoot }).paths;
const projectOf = () => readProjectDocument(readFileSync(paths().projectFile, "utf8")).project;
const sceneOf = (project) => project.scenesDocument.scenes[0];
const rowOf = (project, id) => sceneOf(project).shotDocument.shots.find((r) => r.id === id);
const writeProject = (project) => writeFileSync(paths().projectFile, `${JSON.stringify(createProjectDocument({ ...project, savedAt: Date.now() }), null, 2)}\n`);

/** The picture's coordinates of a world point for a camera (-1..1 inside), or null behind it. */
function onPicture(cam, p, aspect) {
	const f = [-Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch)];
	const r = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)], u = [Math.sin(cam.yaw) * Math.sin(cam.pitch), Math.cos(cam.pitch), Math.cos(cam.yaw) * Math.sin(cam.pitch)];
	const v = [p[0] - cam.pos.x, p[1] - cam.pos.y, p[2] - cam.pos.z], dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2], t = Math.tan((cam.fovDeg * DEG) / 2);
	return dot(f) <= 0.05 ? null : { x: dot(r) / (dot(f) * t * aspect), y: dot(u) / (dot(f) * t), s: dot(f) * t };
}

/** The head's middle at a frame, from the take on the saved project. */
const headAt = (character, frame) => { const b = bodyOf(character), { P, R } = poseAt(b, frame), h = b.sk.index.Head; return scale(add(P[h], apply(R[h], b.sk.landmarks?.headCentre ?? [0, 0, 0])), b.size); };

/** The share of a shot's frames whose head the camera the Studio plays keeps in the picture, read from the file (whole: the
 *  whole head, its middle 0.11 m from the picture's edges, else its middle). */
function headShare(id, { whole = false } = {}) {
	const project = projectOf(), scene = sceneOf(project), row = rowOf(project, id), character = scene.stage.characters[0];
	const cam = cameraTrack(scene, row, shotCast(scene, row.endFrame)), aspect = shotAspectRatio(scene.stage.shotAspect);
	const frames = Array.from({ length: row.endFrame - row.startFrame + 1 }, (_, i) => row.startFrame + i);
	return frames.filter((f) => {
		const p = onPicture(cam(f), headAt(character, f), aspect), r = whole && p ? 0.11 / p.s : 0;
		return p && Math.abs(p.x) + r / aspect <= 1 && Math.abs(p.y) + r <= 1;
	}).length / frames.length;
}

/** Where a shot's camera starts, against its subject: { size ratio to its planned size, azimuth off the facing, height }. */
function cameraVsPlan(id, size) {
	const project = projectOf(), scene = sceneOf(project), row = rowOf(project, id), character = scene.stage.characters[0];
	const cam = cameraTrack(scene, row, shotCast(scene, row.endFrame))(row.startFrame), head = headAt(character, Math.round((row.startFrame + row.endFrame) / 2));
	const floor = Math.hypot(cam.pos.x - head[0], cam.pos.z - head[2]), [dist, fov] = SIZES[size];
	const shown = floor * Math.tan((cam.fovDeg * DEG) / 2), planned = dist * 1.18 * Math.tan((fov * DEG) / 2);
	const az = Math.atan2(cam.pos.x - head[0], cam.pos.z - head[2]) / DEG - (character.rot ?? 0);
	return { ratio: shown / planned, az: ((az % 360) + 540) % 360 - 180, height: cam.pos.y };
}
const azOff = (az, want) => Math.abs(((az - want) % 360 + 540) % 360 - 180);

try {
	createEpisode({ rootDir: tmpRoot, slug, title: "Caméra sur tout le plan", lang: "fr", aspect: "9:16", script: ["Il entre.", "Il marche vers la fenêtre.", "Puis il sourit.", "Il regarde dehors.", "La table attend.", "Il hoche la tête.", "Encore une fois."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	const scene = (id, size, view, move, action) => ({ id, set: "salon", subject: "char-a", size, view, move, action });
	episode.shots = [
		scene("S1", "wide shot", "front", "static", "Il entre"),
		scene("S2", "medium shot", "profile", "static", "Il marche vers la fenêtre"),
		scene("S3", "close-up", "front three-quarter", "push", "Il sourit"),
		scene("S4", "medium shot", "back", "static", "Il regarde par la fenêtre, de dos"),
		{ id: "S5", set: "salon", kind: "broll", focus: "la table", size: "wide shot", view: "front three-quarter", move: "push" },
		scene("S6", "medium shot", "front", "static", "Il hoche la tête"),
		scene("S7", "medium shot", "front", "static", "Il hoche encore la tête"),
	];
	episode.edit = ["start", "marche", "sourit", "regarde", "table", "hoche", "encore"].map((at, i) => ({ at, shot: `S${i + 1}` }));
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const set = projectOf();
	sceneOf(set).objects = [...(sceneOf(set).objects ?? []), TABLE, WALL];
	rowOf(set, "S5").subjectIds = ["char-a"]; // a cutaway row that names a character (the Studio names one on every row it frames)
	writeProject(set);
	syncEpisodeScene({ slug, rootDir: tmpRoot, resetCameras: true }); // the cameras of the plan, on the set as built

	// A. S2, a still profile medium shot: the character walks 1.2 m along its facing, out of the camera the plan seeded
	const s2 = await lowvisSceneForShot({ slug, shotId: "S2", rootDir: tmpRoot }), who = s2.scene.characters[0].id;
	const walk = { [who]: [[0, "walk", { to: [0, 1.2] }]] };
	const animated = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, spec: walk });
	assert.equal(animated.ok, true, animated.text);
	const seeded = headShare("S2");
	assert.ok(seeded < 0.9, `the seeded camera loses the walking head (${seeded.toFixed(2)} of S2 in the picture)`);
	// point 3: the install says the subject left its camera, and what to call
	assert.match(animated.camera ?? "", /video_frame_shot \{ slug, shotId: "S2" \}/, `animate's camera line: ${animated.camera}`);
	assert.match(animated.camera, /keeps its head in the picture on \d+ % of the shot/);

	// B. every shot of the set framed: each keeps its size and its view, the cutaway is not touched
	const cutawayBefore = JSON.stringify(rowOf(projectOf(), "S5").cameraKeys);
	const all = frameEpisodeShots({ slug, rootDir: tmpRoot, shots: ["S1", "S2", "S3", "S4", "S5", "S6", "S7"] });
	assert.equal(all.written, true);
	const told = new Map(all.shots.map((s) => [s.id, s]));
	assert.equal(told.get("S5").status, "skipped", "the cutaway is left as it is");
	assert.equal(JSON.stringify(rowOf(projectOf(), "S5").cameraKeys), cutawayBefore, "the cutaway's camera is untouched");
	for (const [id, size, view] of [["S1", "WS", "front"], ["S2", "MS", "sider"], ["S3", "CU", "front34r"], ["S4", "MS", "back"], ["S6", "MS", "front"]]) {
		assert.equal(told.get(id).status, "framed", `${id}: ${JSON.stringify(told.get(id))}`);
		assert.equal(told.get(id).size, size); assert.equal(told.get(id).view, view);
		const at = cameraVsPlan(id, size);
		assert.ok(at.ratio > 0.87 && at.ratio < 1.18, `${id} keeps its ${size} (picture ${at.ratio.toFixed(2)} times the planned one)`);
		assert.ok(azOff(at.az, VIEW_AZ[view]) < 20, `${id} keeps its ${view} view (camera at ${at.az.toFixed(0)}° off the facing, ${VIEW_AZ[view]}° planned)`);
	}
	const framed = headShare("S2", { whole: true });
	assert.equal(framed, 1, `the framed camera keeps the whole walking head from the first frame to the last (${framed.toFixed(2)})`);
	assert.match(told.get("S2").headInPicture.before, /^\d+ %$/);
	assert.equal(told.get("S2").headInPicture.after, "100 %");
	// two shots in a row left with one camera are told
	assert.ok(all.sameFraming?.some((line) => line.startsWith("S6 and S7 follow each other with the same framing")), JSON.stringify(all.sameFraming));
	assert.ok(!all.sameFraming.some((line) => /\bS[1-5] and /.test(line)), "shots of other sizes or views are not told");

	// the motion installed again on a framed shot: no camera line
	const again = await animateEpisodeShot({ slug, shotId: "S2", rootDir: tmpRoot, spec: walk });
	assert.equal(again.camera, undefined, `no camera line once framed: ${again.camera}`);

	// C. a view the plan leaves sideless keeps the side the camera films from; a view and a height asked for are kept
	frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S3", view: "front three-quarter left" });
	assert.ok(azOff(cameraVsPlan("S3", "CU").az, -35) < 20, "S3 asked from the left");
	frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S3" });
	const kept = cameraVsPlan("S3", "CU");
	assert.ok(azOff(kept.az, -35) < 20, `S3 on its plan ("front three-quarter") stays on the left it is filmed from (${kept.az.toFixed(0)}°)`);
	const asked = frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S3", view: "profile right", height: 2.3 });
	const s3 = cameraVsPlan("S3", "CU");
	assert.equal(asked.shots[0].view, "sider");
	assert.ok(azOff(s3.az, 85) < 20, `S3 seen in profile (${s3.az.toFixed(0)}°)`);
	assert.ok(Math.abs(s3.height - 2.3) < 0.05, `S3's camera at 2.3 m (${s3.height.toFixed(2)})`);
	assert.ok(s3.ratio > 0.87 && s3.ratio < 1.18, `S3 still a close-up (${s3.ratio.toFixed(2)})`);
	assert.equal(headShare("S3", { whole: true }), 1, "the whole head stays in the picture from above");
	assert.match(asked.shots[0].notes?.join(" ") ?? "", /The plan says view "front three-quarter"/);

	// D. a wall or a piece of furniture between the camera and the head: told, nothing written, the clear side given
	const keysOf = (id) => JSON.stringify(rowOf(projectOf(), id).cameraKeys);
	const s6 = keysOf("S6");
	const walled = frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S6", offset: -2.2 });
	// the tool tries the nearby views itself (frame-clear-view.mjs; test/verify-video-studio-p34.mjs): a clear one is written and told
	assert.equal(walled.ok, true);
	assert.equal(walled.shots[0].status, "framed");
	assert.equal(walled.shots[0].changed.from.view, "front");
	assert.match(walled.shots[0].changed.because, /a wall \("Mur"\) hides char-a's head/);
	assert.notEqual(keysOf("S6"), s6, "the clear view is written");
	const furnished = projectOf();
	sceneOf(furnished).objects.push(CABINET);
	writeProject(furnished);
	const s4 = keysOf("S4"), hidden = frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S4" });
	assert.equal(hidden.shots[0].status, "framed");
	assert.match(hidden.shots[0].changed.because, /a piece of furniture \("Armoire"\) hides char-a's head/);
	assert.notEqual(keysOf("S4"), s4, "the clear view is written");

	// E. the tool on both sides: MCP (its answer, an error when blocked) and the Studio's agent
	const mcp = new Map(createToolHandlers().map((h) => [h.name, h])).get("video_frame_shot");
	const viaMcp = await mcp.handler({ slug, shotId: "S1", dry: true, rootDir: tmpRoot });
	assert.equal(viaMcp.isError, undefined);
	assert.equal(JSON.parse(viaMcp.content[0].text).shots[0].status, "framed");
	const unringed = projectOf(), ringed = projectOf(); // four walls round the subject: no view is clear, so the answer is blocked, an error by MCP
	sceneOf(ringed).objects.push(...[[0, 1.5, 6, 0.2], [0, -1.5, 6, 0.2], [1.5, 0, 0.2, 6], [-1.5, 0, 0.2, 6]].map(([x, z, w, d], i) => ({ ...WALL, id: `cube-ring${i}`, name: `Cloison ${i}`, x, z, scaleX: w, scaleZ: d })));
	writeProject(ringed);
	assert.equal((await mcp.handler({ slug, shotId: "S4", rootDir: tmpRoot })).isError, true, "blocked is an error by MCP");
	writeProject(unringed);
	const studio = createVideoStudioAgentTools({ rootDir: tmpRoot }).find((t) => t.name === "video_frame_shot");
	assert.ok(studio, "the Studio's agent has video_frame_shot");
	const viaStudio = await studio.handler({ slug, shotId: "S2", dry: true });
	assert.equal(viaStudio.shots[0].status, "framed");
	assert.equal(viaStudio.written, false);
	assert.throws(() => frameEpisodeShots({ slug, rootDir: tmpRoot, shots: ["S1", "S2"], view: "back" }), /with one shotId/);
	// a cutaway given a focus is aimed at that object of the set, never at the character
	assert.equal(frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S5", focus: "la table" }).shots[0].status, "framed");
	const cut = rowOf(projectOf(), "S5").cameraKeys[0].framing, toTable = Math.atan2(-(TABLE.x - cut.pos.x), -(TABLE.z - cut.pos.z));
	assert.ok(Math.abs(Math.atan2(Math.sin(cut.yaw - toTable), Math.cos(cut.yaw - toTable))) < 0.1, "the cutaway looks at the table");
	const manual = (await new Map(createToolHandlers().map((h) => [h.name, h])).get("motion_manual").handler({})).content[0].text;
	assert.match(manual, /call video_frame_shot \{ slug, shotId \}/, "the episode-shot manual says to frame again after moving a character");

	// F. Imposed view / size are written back into timeline.json (never on dry: true) so checks read the played value
	const tlAfterS3 = JSON.parse(readFileSync(paths().timelineFile, "utf8"));
	assert.equal(tlAfterS3.shots.find((s) => s.id === "S3").view, "profile right", "imposed view written to timeline.json");
	const drySize = frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S3", size: "medium shot", dry: true });
	assert.equal(drySize.shots[0].size, "MS");
	assert.equal(JSON.parse(readFileSync(paths().timelineFile, "utf8")).shots.find((s) => s.id === "S3").size, "close-up", "dry does not rewrite timeline.json");
	const wetSize = frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S3", size: "medium shot" });
	assert.deepEqual(wetSize.shots[0].timelineUpdated, { size: "medium shot" });
	assert.equal(JSON.parse(readFileSync(paths().timelineFile, "utf8")).shots.find((s) => s.id === "S3").size, "medium shot", "imposed size written to timeline.json");

	// G. Entry/exit shots (ENTERS / LEAVES) do not nag about head leaving the picture on intentional entry/exit frames
	const s6Scene = await lowvisSceneForShot({ slug, shotId: "S6", rootDir: tmpRoot }), who6 = s6Scene.scene.characters[0].id;
	const longWalk = await animateEpisodeShot({ slug, shotId: "S6", rootDir: tmpRoot, spec: { [who6]: [[0, "idle", {}], [14, "walk", { to: [2.8, 0] }]] } });
	assert.equal(longWalk.ok, true, longWalk.text);
	const stayWarn = frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S6", size: "close-up", dry: true });
	assert.match(stayWarn.shots[0].notes?.join(" ") ?? "", /head still leaves the picture/, `non-exit long travel warns: ${JSON.stringify(stayWarn.shots[0].notes)}`);
	const tlExit = JSON.parse(readFileSync(paths().timelineFile, "utf8"));
	tlExit.shots.find((s) => s.id === "S6").action = "Il quitte le salon en marchant";
	writeFileSync(paths().timelineFile, `${JSON.stringify(tlExit, null, 2)}\n`);
	const exitOk = frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S6", size: "close-up", dry: true });
	assert.doesNotMatch(exitOk.shots[0].notes?.join(" ") ?? "", /head still leaves the picture/, `exit shot does not force 100 %: ${JSON.stringify(exitOk.shots[0].notes)}`);
	assert.match(exitOk.shots[0].notes?.join(" ") ?? "", /Entry\/exit allowed/, "exit note reports allowed exit");
	const enterWalk = await animateEpisodeShot({ slug, shotId: "S6", rootDir: tmpRoot, spec: { [who6]: [[0, "walk", { to: [1.5, 0] }]] } });
	assert.equal(enterWalk.ok, true, enterWalk.text);
	tlExit.shots.find((s) => s.id === "S6").action = "Il attend";
	writeFileSync(paths().timelineFile, `${JSON.stringify(tlExit, null, 2)}\n`);
	assert.match(frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S6", size: "close-up", view: "profile right", dry: true }).shots[0].notes?.join(" ") ?? "", /head still leaves the picture/, "cross-frame walk without entrance warns");
	tlExit.shots.find((s) => s.id === "S6").action = "Il entre dans le salon et s'arrête";
	writeFileSync(paths().timelineFile, `${JSON.stringify(tlExit, null, 2)}\n`);
	const enterOk = frameEpisodeShots({ slug, rootDir: tmpRoot, shotId: "S6", size: "close-up", view: "profile right", dry: true });
	assert.doesNotMatch(enterOk.shots[0].notes?.join(" ") ?? "", /head still leaves the picture/, `entrance shot does not force 100 %: ${JSON.stringify(enterOk.shots[0].notes)}`);
	assert.match(enterOk.shots[0].notes?.join(" ") ?? "", /Entry\/exit allowed/, `entrance note reports allowed entrance: ${JSON.stringify(enterOk.shots[0])}`);

	// H. Open Studio video_frame_shot saves live work before framing and reopens with nothing lost; Studio frameDraft uses whole-shot envelope
	const liveCalls = [];
	const liveDoc = JSON.parse(readFileSync(paths().projectFile, "utf8"));
	liveDoc.scenes.scenes[0].objects.push({ ...ROW, id: "cube-live-lamp", name: "Lampe live", renderer: "cube", x: 1.5, z: 1.5, scaleX: 0.3, scaleY: 0.5, scaleZ: 0.3 });
	let reopenedDoc = null;
	const liveHub = {
		command: async (name, args) => {
			liveCalls.push(name);
			if (name === "export_project_text") return { ok: true, text: JSON.stringify(liveDoc) };
			if (name === "open_project_text") { reopenedDoc = JSON.parse(args.text); return { ok: true, activeSceneId: args.activeSceneId, scenes: [] }; }
			throw new Error(`unexpected live command: ${name}`);
		},
	};
	const liveTool = createVideoStudioAgentTools({ rootDir: tmpRoot, liveHub, workspaceHandle: "ws-1" }).find((t) => t.name === "video_frame_shot");
	await liveTool.handler({ slug, shotId: "S1", dry: true });
	assert.deepEqual(liveCalls, [], "dry mode never touches open Studio");
	const liveRes = await liveTool.handler({ slug, shotId: "S1" });
	assert.equal(liveRes.written, true);
	assert.deepEqual(liveCalls, ["export_project_text", "open_project_text"], "saves before framing and reopens after");
	assert.ok(reopenedDoc.scenes.scenes[0].objects.some((o) => o.id === "cube-live-lamp"), "unsaved live work survives video_frame_shot");

	// Studio frameDraft: whole-shot envelope keeps a walking subject inside the frame from start to end
	const charAt = (x) => ({ id: "c1", model: "proxy-figure", x, y: 0, z: 0, rot: 0, scale: 1, hidden: false });
	const boxOf = (e) => ({ min: { x: e.x - 0.25, y: e.y, z: e.z - 0.15 }, max: { x: e.x + 0.25, y: e.y + 1.8, z: e.z + 0.15 } });
	const cornersOf = (b) => [b.min.x, b.max.x].flatMap((x) => [b.min.y, b.max.y].flatMap((y) => [b.min.z, b.max.z].map((z) => new Vector3(x, y, z))));
	const shotRow = { id: "shot-1", name: "Shot 1", startFrame: 0, endFrame: 47, cameraKeys: [], camera: { mode: "keys" }, subjectIds: ["c1"] };
	const baseState = { frame: 0, frameCount: 48, characters: [charAt(0)], objects: [], shotDocument: { shots: [shotRow] }, filmback: { sensorId: "fullFrame", aspectRatio: 9 / 16 }, camera: { position: { x: 0, y: 1.5, z: 3 }, lookAt: { x: 0, y: 1.3, z: 0 }, focalMm: 35 } };
	const sampleStateAt = (f, st) => ({ ...st, frame: f, characters: [charAt((1.4 * f) / 47)] });
	const cmd = validateStudioCommand({ name: "frame_shot", args: { shotId: "shot-1", subjectIds: ["c1"], framing: { intent: { size: "medium shot", level: "eye", view: "front", side: "left", focalMm: 35 } } } });
	const singleDraft = frameDraft(cmd, baseState, { bounds: ({ entity }) => boxOf(entity) });
	const wholeDraft = frameDraft(cmd, baseState, { bounds: ({ entity }) => boxOf(entity), sampleStateAt });
	assert.ok(Math.abs(wholeDraft.draft.camera.lookAt.x - 0.7) < 0.05, `whole-shot frameDraft aims at travel midpoint (${wholeDraft.draft.camera.lookAt.x.toFixed(2)})`);
	assert.ok(Math.abs(singleDraft.draft.camera.lookAt.x) < 0.05, "without sampleStateAt stays at frame 0");
	const fov = focalMmToFov(wholeDraft.draft.camera.focalMm, "fullFrame", 9 / 16);
	for (const f of [0, 24, 47]) {
		const proj = projectSubject(cornersOf(boxOf(charAt((1.4 * f) / 47))), wholeDraft.draft.camera, fov, 9 / 16);
		assert.equal(proj.checks.clipped, false, `frame ${f} stays unclipped in whole-shot frameDraft`);
	}
	// Symmetric widening (2 -> 10 without center shift), Z widening, narrowing, vertical growth, and static compatibility
	const aabbOf = (pts) => ({ x: { min: Math.min(...pts.map((p) => p.x)), max: Math.max(...pts.map((p) => p.x)) }, y: { min: Math.min(...pts.map((p) => p.y)), max: Math.max(...pts.map((p) => p.y)) }, z: { min: Math.min(...pts.map((p) => p.z)), max: Math.max(...pts.map((p) => p.z)) } });
	const symBox = (hw, h = 1.8, hd = 0.2) => ({ min: { x: -hw, y: 0, z: -hd }, max: { x: hw, y: h, z: hd } });
	const symWiden = shotEnvelope([charAt(0)], [cornersOf(symBox(1))], shotRow, baseState, { sampleStateAt: (f, st) => ({ ...st, frame: f, characters: [{ ...charAt(0), hw: f >= 24 ? 5 : 1 }] }) }, (e) => cornersOf(symBox(e.hw ?? 1)), aabbOf);
	const symWidenBox = aabbOf(symWiden.points);
	assert.equal(symWidenBox.x.max - symWidenBox.x.min, 10, "symmetric X widening 2 -> 10 keeps full width 10");
	assert.equal(symWiden.spanned, true, "symmetric X widening sets spanned: true");
	const wideCmd = validateStudioCommand({ name: "frame_shot", args: { shotId: "shot-1", subjectIds: ["c1"], framing: { intent: { size: "wide shot", level: "eye", view: "front", side: "left", focalMm: 35 } } } });
	const wideFixed = frameDraft(wideCmd, baseState, { bounds: ({ entity }) => symBox(entity.hw ?? 1) });
	const wideGrown = frameDraft(wideCmd, baseState, { bounds: ({ entity }) => symBox(entity.hw ?? 1), sampleStateAt: (f, st) => ({ ...st, frame: f, characters: [{ ...charAt(0), hw: f >= 24 ? 5 : 1 }] }) });
	assert.ok(wideGrown.draft.camera.position.z > wideFixed.draft.camera.position.z * 2, `symmetric widening pulls camera back (${wideFixed.draft.camera.position.z.toFixed(2)} -> ${wideGrown.draft.camera.position.z.toFixed(2)})`);
	assert.equal(projectSubject(cornersOf(symBox(5)), wideGrown.draft.camera, fov, 9 / 16).checks.clipped, false, "widened width-10 pose stays unclipped");
	const symDepth = shotEnvelope([charAt(0)], [cornersOf(symBox(0.3, 1.8, 1))], shotRow, baseState, { sampleStateAt: (f, st) => ({ ...st, frame: f, characters: [{ ...charAt(0), hd: f >= 24 ? 5 : 1 }] }) }, (e) => cornersOf(symBox(0.3, 1.8, e.hd ?? 1)), aabbOf);
	assert.equal(aabbOf(symDepth.points).z.max - aabbOf(symDepth.points).z.min, 10, "symmetric Z widening 2 -> 10 keeps depth 10");
	assert.equal(symDepth.spanned, true);
	const symNarrow = shotEnvelope([charAt(0)], [cornersOf(symBox(5))], shotRow, baseState, { sampleStateAt: (f, st) => ({ ...st, frame: f, characters: [{ ...charAt(0), hw: f >= 24 ? 1 : 5 }] }) }, (e) => cornersOf(symBox(e.hw ?? 5)), aabbOf);
	assert.equal(aabbOf(symNarrow.points).x.max - aabbOf(symNarrow.points).x.min, 10, "narrowing 10 -> 2 keeps width 10");
	assert.equal(symNarrow.spanned, true, "narrowing 10 -> 2 keeps spanned: true so frameDraft frames the wide start");
	const vertJump = shotEnvelope([charAt(0)], [cornersOf(symBox(0.3, 1.8))], shotRow, baseState, { sampleStateAt: (f, st) => ({ ...st, frame: f, characters: [{ ...charAt(0), h: f >= 24 ? 2.8 : 1.8 }] }) }, (e) => cornersOf(symBox(0.3, e.h ?? 1.8)), aabbOf);
	assert.equal(aabbOf(vertJump.points).y.max, 2.8, "vertical growth captures jump apex");
	assert.equal(vertJump.spanned, false, "pure vertical growth does not trigger multi-subject horizontal span");
	const staticEnv = shotEnvelope([charAt(0)], [cornersOf(symBox(0.3, 1.8))], shotRow, baseState, { sampleStateAt: (f, st) => ({ ...st, frame: f, characters: [charAt(0)] }) }, () => cornersOf(symBox(0.3, 1.8)), aabbOf);
	assert.equal(staticEnv.spanned, false, "static single subject stays unspanned");
	assert.equal(staticEnv.points.length, 8, "static single subject keeps single-frame points");

	console.log(`PASS verify-video-studio-p29 (walking head ${Math.round(seeded * 100)} % -> 100 %, sizes and views kept on 5 shots, cutaway untouched, S6/S7 told, view/size persisted in timeline, entry/exit allowed, open-Studio save/reopen, whole-shot frameDraft)`);
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
