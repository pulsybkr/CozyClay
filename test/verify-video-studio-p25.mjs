#!/usr/bin/env node
// Video Studio face check (face-view.mjs), by geometry, no picture and no judge: the acting character's face against the
// camera. Face on: nothing; from behind, in profile (when the plan did not ask for one) or the head bowed under a camera
// at eye level: one French line; the same bowed head under a low camera looking up: nothing. A wide shot, a cutaway, a
// shot without a character and an action that turns the back are not measured. The still decides, else most of the
// shot's start, middle and end. The line reaches both video_check_shots (MCP and Studio agent), judge or not, and the
// director's shoot gate. On nr8ztv7qdv8's real data when present: S2 (bowed head) flagged, S4 (three-quarter) not.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { mul, quatFromMat, rx, ry, T } from "../src/motion3/compiler/math.js";
import { encodeRawTrack } from "../src/motion-v4/track/codec.js";
import { readProjectDocument } from "../src/project.js";
import { faceViewIssues, shotFace } from "../bin/video-studio/face-view.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";
import { setsToCheck } from "../bin/video-studio/check-stills.mjs";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { episodeFacts, gate } from "../bin/video-studio/director-gate.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";

const sk = skeletonFor("x-bot-tpose"), B = sk.names.length, HIPS = sk.index.Hips, HEAD = sk.index.Head, FRAMES = 48;
const HEAD_Y = 1.6; // about where the X Bot's head stands

/** A raw take (codec.js) standing at (x, z), turned yawDeg (0 faces +Z), the head bowed bowAt(frame) degrees. */
function rawTake({ x = 0, z = 0, yawDeg = 0, bowAt = () => 0 }) {
	const rot = new Float32Array(FRAMES * B * 4), hips = new Float32Array(FRAMES * 3);
	for (let f = 0; f < FRAMES; f++) {
		for (let b = 0; b < B; b++) {
			let local = sk.restLocalRot[b];
			if (b === HIPS) local = mul(ry(yawDeg), local);
			// the head turned about the world's X axis at bind (forward goes down), carried in its own frame
			if (b === HEAD) local = mul(local, mul(T(sk.restWorldRot[HEAD]), mul(rx(bowAt(f)), sk.restWorldRot[HEAD])));
			rot.set(quatFromMat(local), (f * B + b) * 4);
		}
		hips.set([x, sk.restWorldPos[HIPS][1], z], f * 3);
	}
	return encodeRawTrack({ rig: sk.model, frameCount: FRAMES, bones: sk.names, rot, hips, objects: {} });
}

/** Léo standing at the origin with that take, as the Studio saves a character. */
const leo = (pose = {}) => ({ id: "char-a", subject: "Léo", model: "x-bot-tpose", x: 0, y: 0, z: 0, rot: pose.yawDeg ?? 0, scale: 1,
	motionTake: { schema: "cozyclay.take.v3", rig: "x-bot-tpose", spec: { schema: "cozyclay.motion-spec.v1", fps: 24, frames: FRAMES, raw: rawTake(pose) }, placement: { position: [0, 0, 0], yaw: pose.yawDeg ?? 0 } } });
/** One still camera key at `pos`, aimed at Léo's head. */
const keyAt = (pos) => [{ id: "k1", frame: 0, framing: { pos, ...lookAngles(pos, { x: 0, y: HEAD_Y, z: 0 }), fovDeg: 36 } }];
const EYE_LEVEL = { x: 0, y: HEAD_Y, z: 2 };
const LOW = { x: 0, y: HEAD_Y - 1.4, z: 1.4 }; // 45° under the head, looking up

const scene = (character, row = {}) => ({ id: "set-salon", objects: [], stage: { sensorId: "fullFrame", shotAspect: "9:16", characters: character ? [character] : [] },
	shotDocument: { shots: [{ id: "S1", name: "S1", startFrame: 0, endFrame: FRAMES - 1, cameraKeys: keyAt(EYE_LEVEL), camera: { mode: "keys" }, ...row }] } });
const shot = (fields = {}) => ({ id: "S1", set: "salon", size: "MCU", view: "front", subject: "Léo", action: "Léo lit une lettre.", ...fields });
const lines = (sc, planned = shot(), frame = null) => faceViewIssues(sc, [{ shot: planned, row: sc.shotDocument.shots[0], frame }]).fix;

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p25-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json"); // never the user's own choices
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const realFetch = globalThis.fetch;

try {
	// 1. Face on at eye level: nothing. The angles say so: 0° turned, 0° bowed.
	const faceOn = scene(leo());
	assert.deepEqual(lines(faceOn), [], "a face turned to the camera is not flagged");
	const measured = shotFace(faceOn, { shot: shot(), row: faceOn.shotDocument.shots[0] });
	assert.ok(measured.view.turn <= 2 && Math.abs(measured.view.bow) <= 2, `face on: ${JSON.stringify(measured.view)}`);

	// 2. From behind, in profile: one line each, saying where the camera goes.
	const back = lines(scene(leo({ yawDeg: 180 })));
	assert.equal(back.length, 1);
	assert.match(back[0], /^S1 : on voit Léo de dos .*place la caméra du côté de son visage/);
	const side = lines(scene(leo({ yawDeg: 90 })));
	assert.equal(side.length, 1);
	assert.match(side[0], /^S1 : on voit Léo de profil \(visage tourné à 90° /);
	assert.deepEqual(lines(scene(leo({ yawDeg: 40 }))), [], "a three-quarter reads");
	assert.deepEqual(lines(scene(leo({ yawDeg: 90 })), shot({ view: "profile" })), [], "a profile the plan asked for is not flagged");
	assert.match(lines(scene(leo({ yawDeg: 180 })), shot({ view: "profile" }))[0] ?? "", /de dos/, "but the back of the head still is");

	// 3. The head bowed 45° under a camera at eye level: flagged; under a low camera that looks up at it: not.
	const bowed = lines(scene(leo({ bowAt: () => 45 })));
	assert.equal(bowed.length, 1);
	assert.match(bowed[0], /^S1 : Léo a la tête baissée \(visage 4[4-6]° sous l'axe de la caméra\) .*relève la tête du personnage .*baisse la caméra/);
	assert.deepEqual(lines(scene(leo({ bowAt: () => 45 }), { cameraKeys: keyAt(LOW) })), [], "a camera low enough sees the bowed face");
	assert.deepEqual(lines(scene(leo({ bowAt: () => 20 }))), [], "a slight bow reads");

	// 4. Not measured: a wide shot, a cutaway on an object, no character, a subject not on the stage, an action that turns the back.
	const away = scene(leo({ yawDeg: 180 }));
	assert.deepEqual(lines(away, shot({ size: "WS" })), [], "a wide shot shows the place, not a face");
	assert.deepEqual(lines(away, shot({ kind: "insert", focus: "la lettre" })), [], "a cutaway is about its focus");
	assert.deepEqual(lines(scene(null), shot()), [], "no character on the stage");
	assert.deepEqual(lines(away, shot({ subject: null })), [], "a shot without a subject");
	assert.deepEqual(lines(away, shot({ subject: "Mia" })), [], "a subject that is not on the stage");
	assert.deepEqual(lines(away, shot({ action: "Léo s'éloigne vers la porte." })), [], "the action walks away");
	assert.deepEqual(lines(away, shot({ action: "Léo, de dos, regarde par la fenêtre." })), [], "the action says from behind");
	assert.deepEqual(lines(away, shot({ view: "over the shoulder" })), [], "the plan asks for the back");

	// 5. The still decides (35% of the shot); else most of its start, middle and end.
	const still = Math.round((FRAMES - 1) * 0.35);
	assert.equal(lines(scene(leo({ bowAt: (f) => (f === still ? 0 : 50) }))).length, 1, "hidden at the start, middle and end: flagged");
	assert.deepEqual(lines(scene(leo({ bowAt: (f) => (f === FRAMES - 1 ? 50 : 0) }))), [], "hidden at the end only: not flagged");
	assert.match(lines(scene(leo({ bowAt: (f) => (f === 10 ? 50 : 0) })), shot(), 10)[0] ?? "", /image 10\)/, "hidden on the still given: flagged, on that frame");

	// 6. A rail camera (the Studio's own track, camera-travel.js) sees the back too.
	const rail = { mode: "rail", cameraRail: [{ x: 0, z: 2 }, { x: 0.05, z: 2 }], craneHeight: { points: [{ t: 0, height: 1.55 }, { t: 1, height: 1.55 }] }, aim: { ids: ["char-a"], height: 1.5 }, focalMm: 35 };
	assert.match(lines(scene(leo({ yawDeg: 180 }), { camera: rail, cameraKeys: [] }))[0] ?? "", /de dos/, "a rail camera behind the character");
	assert.deepEqual(lines(scene(leo(), { camera: rail, cameraKeys: [] })), [], "a rail camera before the face");

	// 7. A broken take is a note, never a fix.
	const broken = leo();
	broken.motionTake.spec.raw = { ...broken.motionTake.spec.raw, rot: "AAAA" };
	const brokenOut = faceViewIssues(scene(broken), [{ shot: shot(), row: scene(broken).shotDocument.shots[0] }]);
	assert.deepEqual(brokenOut.fix, []);
	assert.match(brokenOut.notes[0], /^S1 : visage non mesuré/);

	// 8. Both video_check_shots, the judge off and the judge refusing: the line comes out, reaches the record and the shoot gate.
	const slug = "visage";
	createEpisode({ rootDir: tmpRoot, slug, title: "Visage", lang: "fr", aspect: "9:16", script: ["Léo entre dans le salon.", "Il lit la lettre."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon", environment: "un salon intérieur", cast: ["Léo, 30 ans"] } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front", subject: "Léo", action: "Léo entre dans le salon." },
		{ id: "S2", set: "salon", size: "MCU", view: "front", subject: "Léo", action: "Léo lit la lettre.", props: ["lettre"] },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "lit", shot: "S2" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const paths = episodePaths(slug, { rootDir: tmpRoot });
	const doc = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	doc.scenes.activeSceneId = "set-salon";
	const salon = doc.scenes.scenes.find((sc) => sc.id === "set-salon");
	salon.objects = []; // nothing for the view measure to open a headless Studio for
	salon.stage.characters = [leo({ bowAt: () => 50 })];
	const s2 = salon.shotDocument.shots.find((row) => row.id === "S2");
	Object.assign(s2, { cameraKeys: keyAt(EYE_LEVEL).map((key) => ({ ...key, frame: s2.startFrame })), camera: { ...s2.camera, mode: "keys" } });
	writeFileSync(paths.projectFile, JSON.stringify(doc));
	const record = () => JSON.parse(readFileSync(join(paths.outDir, "checks", "set-salon.json"), "utf8"));
	const isFace = (line) => line.startsWith("S2 : Léo a la tête baissée");
	// the prop the action takes and the set does not hold (action-props.mjs) rides the same two checks
	const isProp = (line) => line.startsWith("S2 : l'action demande « lettre », aucun objet de ce nom dans le décor « Salon »");
	const shootGate = () => gate({ kind: "shoot", set: "salon" }, episodeFacts(slug, tmpRoot), null);

	process.env.COZYCLAY_JUDGE = "off";
	globalThis.fetch = async (url) => { throw new Error(`no network in this test: ${url}`); };
	const mcp = new Map(createToolHandlers({}).map((t) => [t.name, t]));
	const mcpAnswer = JSON.parse((await mcp.get("video_check_shots").handler({ rootDir: tmpRoot, slug })).content[0].text);
	assert.equal(mcpAnswer.judged, false, "no judge");
	assert.equal(mcpAnswer.issues.filter(isFace).length, 1, `MCP, no judge, no still: ${mcpAnswer.issues.join(" | ")}`);
	assert.ok(!mcpAnswer.issues.some((line) => line.startsWith("S1 :") && line.includes("visage")), "the wide shot is not measured");
	assert.ok(record().fix.some(isFace), "the MCP record carries it");
	assert.equal(mcpAnswer.issues.filter(isProp).length, 1, `MCP: the missing prop is said: ${mcpAnswer.issues.join(" | ")}`);
	assert.ok(shootGate().some(isProp), "and the shoot gate sends it back");
	assert.ok(shootGate().some(isFace), "the director's shoot gate sends it back");

	const color = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x9a9a9a:s=1080x1920", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);
	const liveHub = { command: async (name, args) => {
		if (name === "export_project_text") return { ok: true, text: JSON.stringify(doc) };
		if (name === "capture_framing_png") return { dataUrl: `data:image/png;base64,${color.toString("base64")}`, frame: args.frame };
		throw new Error(name);
	} };
	const agentCheck = createVideoStudioAgentTools({ rootDir: tmpRoot, liveHub, workspaceHandle: "ws" }).find((tool) => tool.name === "video_check_shots");
	const agentAnswer = await agentCheck.handler({ slug });
	assert.equal(agentAnswer.issues.filter(isFace).length, 1, `agent, no judge: ${agentAnswer.issues.join(" | ")}`);
	assert.match(agentAnswer.next, /Corrige ces plans/);
	assert.equal(agentAnswer.issues.filter(isProp).length, 1, `agent: the missing prop is said: ${agentAnswer.issues.join(" | ")}`);
	assert.ok(record().fix.some(isFace) && shootGate().some(isFace), "the agent's record carries it to the gate");

	delete process.env.COZYCLAY_JUDGE;
	process.env.TYPESAFE_API_KEY = "test";
	globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: "bad key" }) });
	assert.equal((await agentCheck.handler({ slug })).issues.filter(isFace).length, 1, "the judge in error: the face line still comes out");
	assert.equal(JSON.parse((await mcp.get("video_check_shots").handler({ rootDir: tmpRoot, slug })).content[0].text).issues.filter(isFace).length, 1, "over MCP too");

	// 9. The real episode the limits were measured on, when it is on this machine.
	const nr8 = process.env.COZYCLAY_NR8_DIR || "/private/tmp/claude-502/s/627771434294/scratchpad/nouveaux-episodes/nr8ztv7qdv8";
	if (existsSync(join(nr8, "project.cclayproject")) && existsSync(join(nr8, "timeline.json"))) {
		const parsed = readProjectDocument(readFileSync(join(nr8, "project.cclayproject"), "utf8"));
		const timeline = JSON.parse(readFileSync(join(nr8, "timeline.json"), "utf8"));
		const flagged = setsToCheck({ timeline, scenes: parsed.project.scenesDocument.scenes }).flatMap((entry) => faceViewIssues(entry.scene, entry.shots).fix);
		assert.ok(flagged.some((line) => line.startsWith("S2 : Seth a la tête baissée")), `nr8 S2 is flagged: ${flagged.join(" | ")}`);
		assert.ok(!flagged.some((line) => line.startsWith("S4 ")), `nr8 S4 is not: ${flagged.join(" | ")}`);
		console.log(`nr8ztv7qdv8: ${flagged.map((line) => line.split(" ")[0]).join(", ")} flagged`);
	} else console.log("SKIP nr8ztv7qdv8 (real data not on this machine)");

	console.log("PASS verify-video-studio-p25 (face check: back, profile and bowed head flagged, low camera, wide, cutaway, no character and a back the action asks for not; both video_check_shots and the shoot gate, judge or not)");
} finally {
	globalThis.fetch = realFetch;
	rmSync(tmpRoot, { recursive: true, force: true });
}
