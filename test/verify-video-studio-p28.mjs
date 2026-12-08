#!/usr/bin/env node
// Video Studio action check (action-view.mjs, action-target.mjs), by geometry, no picture, no judge, no network: on a
// scene shot with a subject and an action, the hand far from the object it touches, the body inside a piece of furniture
// and the head out of the picture are fixes; a late contact and a deeply bent chest are notes. Each rule has a flagged
// case and a close case that is not. Cutaways and inserts are never measured; a varied episode (one shot in three a
// cutaway, scene shots from behind, in profile, wide and from above) whose actions are done gets no line; no sentence
// asks to recentre or tighten. The still of an action shot is drawn at the contact. The lines reach both
// video_check_shots (MCP and Studio agent) and the director's shoot gate. On the real episodes when present: nr8ztv7qdv8
// S2, ep-7670745188280601886 S6, S14 and S20 are flagged.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { mul, quatFromMat, rx, T } from "../src/motion3/compiler/math.js";
import { encodeRawTrack } from "../src/motion-v4/track/codec.js";
import { readProjectDocument } from "../src/project.js";
import { actionMoment, actionViewIssues, BEND_DEG, INSIDE_MM, LATE_SHARE, OUT_SHARE, REACH_MM, SAMPLES, shotAction, unexpectedOut } from "../bin/video-studio/action-view.mjs";
import { propIssues } from "../bin/video-studio/action-props.mjs";
import { lookAngles } from "../bin/video-studio/framing.mjs";
import { setsToCheck, stillState } from "../bin/video-studio/check-stills.mjs";
import { stillTarget } from "../bin/video-studio/stills.mjs";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { episodeFacts, gate } from "../bin/video-studio/director-gate.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";

const sk = skeletonFor("x-bot-tpose"), B = sk.names.length, HIPS = sk.index.Hips, SPINE = sk.index.Spine, FRAMES = 48, END = FRAMES - 1;
const HAND = { x: -0.76, y: 1.441, z: -0.05 }; // where the X Bot's right palm is at rest (T-pose), standing at the origin
const HIPS_Y = sk.restWorldPos[HIPS][1];

/** A raw take (codec.js) of the X Bot, its hips moved by at(frame) -> [dx, dy, dz], its chest bent bendAt(frame) degrees forward. */
function rawTake({ at = () => [0, 0, 0], bendAt = () => 0 } = {}) {
	const rot = new Float32Array(FRAMES * B * 4), hips = new Float32Array(FRAMES * 3);
	for (let f = 0; f < FRAMES; f++) {
		for (let b = 0; b < B; b++) {
			let local = sk.restLocalRot[b];
			if (b === SPINE) local = mul(local, mul(T(sk.restWorldRot[SPINE]), mul(rx(bendAt(f)), sk.restWorldRot[SPINE])));
			rot.set(quatFromMat(local), (f * B + b) * 4);
		}
		const [dx, dy, dz] = at(f);
		hips.set([dx, HIPS_Y + dy, sk.restWorldPos[HIPS][2] + dz], f * 3);
	}
	return encodeRawTrack({ rig: sk.model, frameCount: FRAMES, bones: sk.names, rot, hips, objects: {} });
}
const leo = (take = {}) => ({ id: "char-a", subject: "Léo", model: "x-bot-tpose", x: 0, y: 0, z: 0, rot: 0, scale: 1,
	motionTake: { schema: "cozyclay.take.v3", rig: "x-bot-tpose", spec: { schema: "cozyclay.motion-spec.v1", fps: 24, frames: FRAMES, raw: rawTake(take) }, placement: { position: [0, 0, 0], yaw: 0 } } });
/** A box of the set: its base centre at (x, y, z), w x h x d metres. */
const box = (id, name, { x = 0, y = 0, z = 0, w = 0.3, h = 0.1, d = 0.3 }) => ({ id, name, renderer: "cube", x, y, z, rot: 0, scaleX: w, scaleY: h, scaleZ: d, footprint: { width: 1, depth: 1 }, height: 1 });
/** The notebook under the right palm, its top `gap` metres below it. */
const carnet = (gap, at = {}) => box("cube-carnet", "Carnet", { x: HAND.x + (at.dx ?? 0), y: HAND.y - gap - 0.1, z: HAND.z });
const keyAt = (pos, target = { x: 0, y: 1.5, z: 0 }, fovDeg = 36) => [{ id: "k1", frame: 0, framing: { pos, ...lookAngles(pos, target), fovDeg } }];
const FRONT = { x: 0, y: 1.6, z: 2.5 };
const scene = (character, objects = [], rows = [{}]) => ({ id: "set-salon", objects, stage: { sensorId: "fullFrame", shotAspect: "9:16", characters: [character] },
	shotDocument: { shots: rows.map((row, i) => ({ id: `S${i + 1}`, startFrame: 0, endFrame: END, cameraKeys: keyAt(FRONT), camera: { mode: "keys" }, ...row })) } });
const shot = (fields = {}) => ({ id: "S1", set: "salon", size: "MS", view: "front", subject: "Léo", action: "Léo pose la main sur le carnet.", ...fields });
const check = (sc, planned = shot()) => actionViewIssues(sc, [{ shot: planned, row: sc.shotDocument.shots[0] }]);
const allLines = []; // every sentence the check wrote in this test: none asks to recentre or tighten
const fixOf = (...args) => { const out = check(...args); allLines.push(...out.fix, ...out.notes); return out.fix; };
const notesOf = (...args) => { const out = check(...args); allLines.push(...out.fix, ...out.notes); return out.notes; };

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p28-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const realFetch = globalThis.fetch;

try {
	// 0. The thresholds are named, and the ones the user set.
	assert.deepEqual({ REACH_MM, INSIDE_MM, OUT_SHARE, BEND_DEG, LATE_SHARE }, { REACH_MM: 150, INSIDE_MM: 50, OUT_SHARE: 0.25, BEND_DEG: 45, LATE_SHARE: 2 / 3 });
	assert.ok(SAMPLES >= 8 && SAMPLES <= 12, "8 to 12 frames a shot");

	// 1. The hand: 4 cm past REACH_MM from the notebook the action names is a fix; 4 cm inside it is not.
	const far = fixOf(scene(leo(), [carnet(REACH_MM / 1000 + 0.04)]));
	assert.equal(far.length, 1, far.join(" | "));
	assert.match(far[0], /^S1 : la main de Léo reste à 1[89] cm de « Carnet » au plus près \(objet nommé par l'action, image \d+\) : l'action n'est pas réalisée ; place Léo à portée de bras de l'objet .*vise l'objet par son nom .*premier tiers du plan/);
	assert.deepEqual(fixOf(scene(leo(), [carnet(REACH_MM / 1000 - 0.04)])), [], "the hand within reach");
	// which object: the plan's props first, then the action's words right after a hand verb, never a look or a pointing
	const both = [carnet(0.4), box("cube-tel", "Téléphone", { x: HAND.x, y: HAND.y - 0.01 - 0.1, z: HAND.z })];
	assert.match(fixOf(scene(leo(), both), shot({ props: ["carnet"] }))[0] ?? "", /« Carnet » au plus près \(accessoire déclaré par le plan/, "the declared prop wins");
	assert.deepEqual(fixOf(scene(leo(), both), shot({ action: "Léo prend son téléphone." })), [], "the phone the action takes is in hand");
	assert.deepEqual(fixOf(scene(leo(), [carnet(0.6)]), shot({ action: "Léo regarde le carnet." })), [], "a look is not a touch");
	const desk = box("cube-pupitre", "Pupitre droit", { x: 2, y: 0.7 });
	assert.match(fixOf(scene(leo(), [desk]), shot({ action: "Léo touche le pupitre droit." }))[0] ?? "", /« Pupitre droit »/);
	assert.deepEqual(fixOf(scene(leo(), [desk]), shot({ action: "Léo se tient droit devant le pupitre." })), [], "« se tient » is standing");
	const mat = box("cube-tapis-danse", "Tapis de danse", { x: 2, h: 0.02, w: 1, d: 1 });
	assert.deepEqual(fixOf(scene(leo(), [mat]), shot({ action: "Léo prend un cours de danse." })), [], "the first word after the verb names no object");
	assert.deepEqual(fixOf(scene(leo(), [carnet(0.6)]), shot({ size: "CU" })), [], "a close-up on the face shows no hand");
	// the object the installed take puts the hand on (the lowvis spec the Studio keeps), by its tie
	const aimed = leo();
	aimed.motionTake.spec.lowvis = { as: "char_a", ties: { Bloc: "cube-carnet" }, spec: { char_a: [[0, "idle", {}], [10, "pose", { R: { on: "Bloc", part: "top" } }]] } };
	assert.match(fixOf(scene(aimed, [carnet(0.4)]), shot({ action: "Léo réfléchit." }))[0] ?? "", /« Carnet » au plus près \(objet visé par la prise/);
	// a hold made before the shot still counts, unless the prop was put down before it starts
	const later = [{ startFrame: 10 }];
	aimed.motionTake.spec.lowvis.spec.char_a = [[0, "hold", { prop: "Bloc" }]];
	assert.match(fixOf(scene(aimed, [carnet(0.4)], later), shot({ action: "Léo réfléchit." }))[0] ?? "", /objet visé par la prise/, "still held");
	aimed.motionTake.spec.lowvis.spec.char_a = [[0, "hold", { prop: "Bloc" }], [5, "place", { prop: "Bloc" }]];
	assert.deepEqual(fixOf(scene(aimed, [carnet(0.4)], later), shot({ action: "Léo réfléchit." })), [], "put down before the shot: no longer the hand's");

	// 1b. Drawn parts (F4.1): a hollow upper bounding box with solid base part at y=0..0.2 flags a hand hovering at y=0.75 (55 cm above drawn part), passes at y=0.25
	const shapedBox = { ...box("cube-etagere", "Étagère", { x: HAND.x, y: HAND.y - 0.75, z: HAND.z, w: 0.6, h: 1.0, d: 0.6 }), parts: [{ at: [0, 0.1, 0], size: [0.6, 0.2, 0.6] }] };
	assert.match(fixOf(scene(leo(), [shapedBox]), shot({ action: "Léo pose la main sur l'étagère." }))[0] ?? "", /reste à 5[0-9] cm de « Étagère »/, "drawn part distance catches hand hovering in empty upper box");
	const shapedNear = { ...shapedBox, y: HAND.y - 0.25 };
	assert.deepEqual(fixOf(scene(leo(), [shapedNear]), shot({ action: "Léo pose la main sur l'étagère." })), [], "hand near drawn part passes");

	// 1c. MCP motions/<shot>.json target (F4.2): read even when character.motionTake.spec.lowvis is absent
	const mcpMotion = { frameCount: FRAMES, scene: { studioIds: { Carnet: "cube-carnet" } }, spec: { char_a: [[0, "hold", { prop: "Carnet" }]] } };
	const fromMcpMotion = actionViewIssues(scene(leo(), [carnet(0.4)]), [{ shot: shot({ action: "Léo réfléchit." }), row: scene(leo(), [carnet(0.4)]).shotDocument.shots[0], motion: mcpMotion }]);
	allLines.push(...fromMcpMotion.fix, ...fromMcpMotion.notes);
	assert.match(fromMcpMotion.fix[0] ?? "", /« Carnet » au plus près \(objet visé par la prise/, "MCP motion file target flagged when far");
	const fromMcpClose = actionViewIssues(scene(leo(), [carnet(0.05)]), [{ shot: shot({ action: "Léo réfléchit." }), row: scene(leo(), [carnet(0.05)]).shotDocument.shots[0], motion: mcpMotion }]);
	assert.deepEqual(fromMcpClose.fix, [], "MCP motion file target passes when close");

	// 1d. "tend la main vers X" (F4.3): must finish closer to X than at start, without requiring contact
	const farBook = box("cube-carnet", "Carnet", { x: HAND.x, y: HAND.y - 0.1, z: HAND.z + 0.85 });
	const stillToward = fixOf(scene(leo(), [farBook]), shot({ action: "Léo tend la main vers le carnet." }));
	assert.equal(stillToward.length, 1, stillToward.join(" | "));
	assert.match(stillToward[0], /doit tendre la main vers « Carnet », mais sa main ne s'en rapproche pas/);
	const reaching = leo({ at: (f) => [0, 0, (0.35 * f) / END] }); // moves 35 cm closer (still ~40 cm away, no contact)
	assert.deepEqual(fixOf(scene(reaching, [farBook]), shot({ action: "Léo tend la main vers le carnet." })), [], "reaching closer passes without requiring contact");

	// 1e. Glass / low-opacity prop check (F4.5): flagged on glass or opacity < 0.5, untouched on opaque material
	const tlGlass = { sets: { salon: { name: "Salon" } }, shots: [{ id: "S1", set: "salon", props: ["téléphone"] }] };
	const glassScene = { id: "set-salon", objects: [{ ...box("cube-tel", "Téléphone", {}), material: "glass" }] };
	const lowOpScene = { id: "set-salon", objects: [{ ...box("cube-tel", "Téléphone", {}), material: "plastic", opacity: 0.25 }] };
	const opaqueScene = { id: "set-salon", objects: [{ ...box("cube-tel", "Téléphone", {}), material: "plastic", opacity: 1 }] };
	assert.match(propIssues(tlGlass, [glassScene])[0] ?? "", /« téléphone » est en verre, il ne se verra pas en main : donne-lui une matière opaque/);
	assert.match(propIssues(tlGlass, [lowOpScene])[0] ?? "", /« téléphone » est transparent, il ne se verra pas en main : donne-lui une matière opaque/);
	assert.deepEqual(propIssues(tlGlass, [opaqueScene]), [], "opaque prop passes");

	// 2. The body in a piece of furniture: standing inside the wardrobe is a fix; next to it is not; the action's own object, a rug, a room-sized box, the seat it sits on are not furniture to stay out of.
	const wardrobe = (z) => box("cube-armoire", "Armoire", { z, w: 0.6, h: 2, d: 0.6 });
	const inside = fixOf(scene(leo(), [wardrobe(0)]), shot({ action: "Léo attend." }));
	assert.equal(inside.length, 1, inside.join(" | "));
	assert.match(inside[0], /^S1 : le corps de Léo entre de \d+ cm dans « Armoire » \(image \d+\) : déplace Léo hors du meuble, ou déplace le meuble gênant/);
	assert.deepEqual(fixOf(scene(leo(), [wardrobe(-0.55)]), shot({ action: "Léo attend." })), [], "next to the wardrobe");
	assert.deepEqual(fixOf(scene(leo(), [box("cube-armoire", "Armoire", { w: 1.8, h: 2, d: 0.6 })]), shot({ action: "Léo ouvre l'armoire." })), [], "the object the hands work on");
	assert.deepEqual(fixOf(scene(leo(), [box("cube-table", "Table et quatre chaises", { w: 2.2, h: 1.6, d: 2.2 })]), shot({ action: "Léo attend." })), [], "a group of furniture with room in it");
	assert.deepEqual(fixOf(scene(leo({ at: () => [0, -1, 0] }), [box("cube-tapis", "Tapis", { w: 2, h: 0.02, d: 1.5 })]), shot({ action: "Léo attend." })), [], "a rug (the hips on the floor)");
	const sofa = box("cube-canape", "Canapé", { w: 0.8, h: 1.5, d: 0.8 });
	assert.match(fixOf(scene(leo(), [sofa]), shot({ action: "Léo est assis sur le canapé." }))[0] ?? "", /dans « Canapé » .*s'il doit s'y asseoir, assieds-le dessus/, "standing in the sofa, feet on the floor inside it");
	assert.deepEqual(fixOf(scene(leo({ at: () => [0, 0.3, 0] }), [sofa]), shot({ action: "Léo est assis sur le canapé." })), [], "resting on it, feet off its floor");

	// 3. The head out of the picture: a camera that looks away is a fix; a head that enters at the start when the action says so is not; out at the contact is.
	const away = { cameraKeys: keyAt(FRONT, { x: 2, y: 1.5, z: 0 }) };
	const out = fixOf(scene(leo(), [], [away]), shot({ action: "Léo attend." }));
	assert.equal(out.length, 1, out.join(" | "));
	assert.match(out[0], new RegExp(`^S1 : la tête de Léo sort du cadre sur ${SAMPLES} des ${SAMPLES} images mesurées .*déplace la caméra pour garder sa tête dans l'image pendant tout le plan, en gardant la taille, la vue et le mouvement prévus du plan \\(MS, front\\)`));
	assert.deepEqual(fixOf(scene(leo(), [])), [], "a camera on the head");
	const walksIn = leo({ at: (f) => [f < 17 ? 3 : 0, 0, 0] }); // out of the picture on the first 40 % of the shot
	assert.equal(fixOf(scene(walksIn, []), shot({ action: "Léo attend." })).length, 1, "out on 40 % of the shot");
	assert.deepEqual(fixOf(scene(walksIn, []), shot({ action: "Léo entre dans le salon." })), [], "an entrance the action says");
	assert.deepEqual(fixOf(scene(walksIn, []), shot({ action: "Léo traverse la porte de la classe en courant." })), [], "crossing the doorway is an entrance (fbi-found-me S23)");
	assert.equal(fixOf(scene(leo(), [], [away]), shot({ action: "Léo entre dans le salon." })).length, 1, "an entrance shot whose subject is never in frame is still a fix");
	assert.equal(fixOf(scene(leo(), [], [away]), shot({ action: "Léo sort du salon." })).length, 1, "an exit shot whose subject is never in frame is still a fix");
	assert.equal(fixOf(scene(leo(), [], [away]), shot({ action: "Léo entre et sort du salon." })).length, 1, "an enter+exit shot whose subject is never in frame is still a fix");
	assert.deepEqual(unexpectedOut([true, true, true, true], "Léo entre dans le salon."), [0, 1, 2, 3], "all-out ENTERS flags every sample");
	assert.deepEqual(unexpectedOut([true, true, true, true], "Léo sort du salon."), [0, 1, 2, 3], "all-out LEAVES flags every sample");
	assert.deepEqual(unexpectedOut([true, false, false, true], "Léo entre et sort du salon."), [], "valid pass-through entrance+exit passes");
	assert.deepEqual(unexpectedOut([true, false, true, false, true], "Léo entre et sort du salon."), [2], "mid-shot dropout during pass-through is flagged");
	assert.deepEqual(unexpectedOut([true, false, false, true, true], "Léo entre dans le salon."), [3, 4], "trailing out on entrance-only shot is flagged");
	assert.deepEqual(unexpectedOut([true, true, false, false, true], "Léo sort du salon."), [0, 1], "leading out on exit-only shot is flagged");
	const leavesLate = leo({ at: (f) => [f >= 40 ? -0.9 : 0, 0, 0] }); // out on the last two measured frames only
	assert.deepEqual(fixOf(scene(leavesLate, []), shot({ action: "Léo attend." })), [], "out on 2 of 12 frames");
	assert.match(fixOf(scene(leavesLate, [carnet(0, { dx: -0.9 })]))[0] ?? "", /sort du cadre au moment du contact \(image 43\)/, "but out when the hand meets the notebook");
	assert.deepEqual(fixOf(scene(leo(), [], [away]), shot({ view: "over the shoulder", action: "Léo attend." })), [], "an over-the-shoulder shot may cut the head it looks past");
	const onHands = { cameraKeys: keyAt({ x: HAND.x, y: HAND.y, z: 1 }, HAND) };
	assert.deepEqual(fixOf(scene(leo(), [carnet(0)], [onHands]), shot({ size: "CU" })), [], "a close-up on the hands at work");
	assert.equal(fixOf(scene(leo(), [carnet(0)], [onHands]), shot({ size: "MCU" })).length, 1, "a medium close-up must hold the head");

	// 4. The chest bent past BEND_DEG: a note, not a fix; not when the action bends.
	const bent = check(scene(leo({ bendAt: () => BEND_DEG + 15 }), [carnet(0)]));
	assert.deepEqual(bent.fix, []);
	assert.match(bent.notes.join(" | "), /^S1 : Léo a le buste plié à \d+° \(image \d+\) : si ce n'est pas voulu, place-le plus près de l'objet de son action au lieu de plier le buste/);
	assert.ok(Number(/plié à (\d+)°/.exec(bent.notes[0])[1]) > BEND_DEG, bent.notes[0]); // the rest chest leans back a little: 60° bent reads 52°
	assert.deepEqual(notesOf(scene(leo({ bendAt: () => BEND_DEG - 15 }), [carnet(0)])), [], "a slight bend");
	assert.deepEqual(notesOf(scene(leo({ bendAt: () => BEND_DEG + 15 }), [carnet(0)]), shot({ action: "Léo se penche sur le carnet." })), [], "the action bends");

	// 5. The contact after LATE_SHARE of the shot: a note; early: none. The still of the shot is drawn at the contact.
	// the hand away from the notebook (the body 0.6 m nearer the camera), then on it from frame 38 (late) or 9 (early)
	const late = leo({ at: (f) => [0, 0, f < 38 ? 0.6 : 0] }), early = leo({ at: (f) => [0, 0, f < 9 ? 0.6 : 0] });
	const lateOut = check(scene(late, [carnet(0)]));
	assert.deepEqual(lateOut.fix, []);
	assert.match(lateOut.notes.join(" | "), /^S1 : le contact avec « Carnet » n'arrive qu'à 81 % du plan \(image 38\) : avance le moment clé dans le premier tiers du plan, puis tiens-le/);
	assert.deepEqual(notesOf(scene(early, [carnet(0)])), [], "an early contact");
	const lateScene = scene(late, [carnet(0)]), row = lateScene.shotDocument.shots[0], output = { width: 270, height: 480 };
	assert.equal(shotAction(lateScene, { shot: shot(), row }).contact.frame, 38);
	assert.equal(actionMoment(lateScene, shot(), row), 38);
	assert.equal(stillTarget({ scene: lateScene, shotRow: row, shot: shot(), output }).frame, 38, "the still at the contact");
	assert.equal(stillTarget({ scene: lateScene, shotRow: row, shot: shot({ action: "Léo attend." }), output }).frame, Math.round(END * 0.35), "no contact: a third of the way in");
	const earlyScene = scene(early, [carnet(0)]);
	assert.equal(actionMoment(earlyScene, shot(), earlyScene.shotDocument.shots[0]), null, "the hand already on its object a third of the way in");
	assert.equal(stillTarget({ scene: earlyScene, shotRow: earlyScene.shotDocument.shots[0], shot: shot(), output }).frame, Math.round(END * 0.35), "so its still stays there, and its cache with it");
	assert.equal(stillTarget({ scene: lateScene, shotRow: row, shot: shot(), output, sample: 0.8 }).frame, Math.round(END * 0.8), "a sample asked for is kept");
	const drawnAt = (frame) => ({ ...stillTarget({ scene: lateScene, shotRow: row, shot: shot(), output, sample: frame / END }), width: output.width, height: output.height, provider: "cozyclay-headless" });
	assert.equal(stillState({ scene: lateScene, row, shot: shot(), entry: drawnAt(Math.round(END * 0.35)), exists: true }), "moment", "a still drawn before the contact is drawn again");
	assert.equal(stillState({ scene: lateScene, row, shot: shot(), entry: drawnAt(38), exists: true }), "fresh", "the still at the contact stays cached");

	// 6. Never measured: a cutaway, an insert, a shot without a subject or an action, a subject not on the stage, a broken take (a note).
	const bad = scene(leo(), [wardrobe(0), carnet(0.6)], [away]);
	for (const fields of [{ kind: "broll", focus: "le salon" }, { kind: "insert", focus: "le carnet" }, { subject: null }, { action: "" }, { subject: "Mia" }]) {
		const res = check(bad, shot(fields));
		assert.deepEqual([...res.fix, ...res.notes], [], JSON.stringify(fields));
	}
	const broken = leo();
	broken.motionTake.spec.raw = { ...broken.motionTake.spec.raw, rot: "AAAA" };
	const brokenOut = check(scene(broken, [carnet(0.6)]));
	assert.deepEqual(brokenOut.fix, []);
	assert.match(brokenOut.notes[0] ?? "", /^S1 : action non mesurée/);

	// 7. Variety stands: one shot in three a cutaway, scene shots from behind, in profile, wide and from above, the action done: no line.
	const head = { x: 0, y: 1.6, z: 0 };
	const varied = scene(leo(), [carnet(0), box("cube-fenetre", "Fenêtre", { x: 1.5, y: 1, z: -2, w: 1, h: 1, d: 0.1 })], [
		{ cameraKeys: keyAt({ x: 1, y: 1.5, z: 3 }, { x: 1.5, y: 1.5, z: -2 }) },
		{ cameraKeys: keyAt({ x: 0, y: 1.7, z: -2.6 }, head) },
		{ cameraKeys: keyAt({ x: 2.4, y: 1.6, z: 0 }, head) },
		{ cameraKeys: keyAt({ x: HAND.x, y: 1.9, z: 0.6 }, HAND) },
		{ cameraKeys: keyAt({ x: 0, y: 1.8, z: 6 }, { x: 0, y: 1, z: 0 }, 50) },
		{ cameraKeys: keyAt({ x: 0, y: 3.6, z: 1.6 }, { x: 0, y: 1.2, z: 0 }, 50) },
	]);
	const plan = [
		shot({ id: "S1", kind: "broll", subject: null, focus: "la fenêtre", action: null, size: "WS" }),
		shot({ id: "S2", size: "MS", view: "back" }),
		shot({ id: "S3", size: "MCU", view: "profile" }),
		shot({ id: "S4", kind: "insert", subject: null, focus: "le carnet", size: "ECU", view: "high" }),
		shot({ id: "S5", size: "WS", view: "front" }),
		shot({ id: "S6", size: "MS", view: "high" }),
	];
	const variety = actionViewIssues(varied, plan.map((p, i) => ({ shot: p, row: varied.shotDocument.shots[i] })));
	allLines.push(...variety.fix, ...variety.notes);
	assert.deepEqual([...variety.fix, ...variety.notes], [], `a varied episode whose actions are done: ${[...variety.fix, ...variety.notes].join(" | ")}`);
	assert.equal(plan.filter((p) => p.kind).length * 3, plan.length, "one shot in three is a cutaway");
	assert.equal(plan.filter((p, i) => !p.kind && shotAction(varied, { shot: p, row: varied.shotDocument.shots[i] })?.contact).length, 4, "and every scene shot was measured, its contact found");
	assert.ok(allLines.length > 10 && !allLines.some((line) => /recentr|resserr|\bcentre\b|rapproche la caméra|plus serré/i.test(line)), "no sentence asks to recentre or tighten");

	// 8. Both video_check_shots, judge off: the action lines come out, reach the record and the director's shoot gate.
	const slug = "action";
	createEpisode({ rootDir: tmpRoot, slug, title: "Action", lang: "fr", aspect: "9:16", script: ["Léo entre dans le salon.", "Il pose la main sur son carnet."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon", environment: "un salon intérieur", cast: ["Léo, 30 ans"] } };
	episode.shots = [
		{ id: "S1", set: "salon", kind: "broll", size: "WS", view: "front", focus: "le salon", action: "Le salon au matin." },
		{ id: "S2", set: "salon", size: "MS", view: "front", subject: "Léo", action: "Léo pose la main sur son carnet." },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "pose", shot: "S2" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const paths = episodePaths(slug, { rootDir: tmpRoot });
	const doc = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	doc.scenes.activeSceneId = "set-salon";
	const salon = doc.scenes.scenes.find((sc) => sc.id === "set-salon");
	salon.objects = [carnet(0.45)];
	salon.stage.characters = [leo()];
	for (const r of salon.shotDocument.shots) Object.assign(r, { cameraKeys: keyAt(FRONT).map((key) => ({ ...key, frame: r.startFrame })), camera: { ...r.camera, mode: "keys" } });
	writeFileSync(paths.projectFile, JSON.stringify(doc));
	const record = () => JSON.parse(readFileSync(join(paths.outDir, "checks", "set-salon.json"), "utf8"));
	const isHand = (line) => /^S2 : la main de Léo reste à 4\d cm de « Carnet »/.test(line);
	const shootGate = () => gate({ kind: "shoot", set: "salon" }, episodeFacts(slug, tmpRoot), null);

	process.env.COZYCLAY_JUDGE = "off";
	globalThis.fetch = async (url) => { throw new Error(`no network in this test: ${url}`); };
	const mcp = new Map(createToolHandlers({}).map((t) => [t.name, t]));
	const mcpAnswer = JSON.parse((await mcp.get("video_check_shots").handler({ rootDir: tmpRoot, slug })).content[0].text);
	assert.equal(mcpAnswer.issues.filter(isHand).length, 1, `MCP: ${mcpAnswer.issues.join(" | ")}`);
	assert.ok(!mcpAnswer.issues.some((line) => line.startsWith("S1 :")), "the cutaway is not measured");
	assert.ok(record().fix.some(isHand), "the MCP record carries it");
	assert.ok(shootGate().some(isHand), "the director's shoot gate sends it back");
	// MCP video_check_shots also reads episodes/<slug>/motions/<shotId>.json when action text is neutral
	mkdirSync(join(paths.dir, "motions"), { recursive: true });
	writeFileSync(join(paths.dir, "motions", "S2.json"), JSON.stringify({ frameCount: FRAMES, scene: { studioIds: { Carnet: "cube-carnet" } }, spec: { char_a: [[0, "hold", { prop: "Carnet" }]] } }));
	const tlNeutral = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	tlNeutral.shots.find((s) => s.id === "S2").action = "Léo réfléchit.";
	writeFileSync(paths.timelineFile, JSON.stringify(tlNeutral));
	const mcpFromFile = JSON.parse((await mcp.get("video_check_shots").handler({ rootDir: tmpRoot, slug })).content[0].text);
	assert.ok(mcpFromFile.issues.some((line) => line.startsWith("S2 : la main de Léo reste à") && line.includes("objet visé par la prise")), `MCP reads motions/S2.json: ${mcpFromFile.issues.join(" | ")}`);
	tlNeutral.shots.find((s) => s.id === "S2").action = "Léo pose la main sur son carnet.";
	writeFileSync(paths.timelineFile, JSON.stringify(tlNeutral));

	const color = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x9a9a9a:s=1080x1920", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);
	const liveHub = { command: async (name, args) => {
		if (name === "export_project_text") return { ok: true, text: JSON.stringify(doc) };
		if (name === "capture_framing_png") return { dataUrl: `data:image/png;base64,${color.toString("base64")}`, frame: args.frame };
		throw new Error(name);
	} };
	writeFileSync(join(paths.outDir, "checks", "set-salon.json"), "{}"); // the agent's own record, not the MCP one
	const agentCheck = createVideoStudioAgentTools({ rootDir: tmpRoot, liveHub, workspaceHandle: "ws" }).find((tool) => tool.name === "video_check_shots");
	const agentAnswer = await agentCheck.handler({ slug });
	assert.equal(agentAnswer.issues.filter(isHand).length, 1, `agent: ${agentAnswer.issues.join(" | ")}`);
	assert.ok(record().fix.some(isHand) && shootGate().some(isHand), "the agent's record carries it to the gate");

	// 9. The real episodes the rules were calibrated on, when they are on this machine.
	const scratch = "/private/tmp/claude-502/s/627771434294/scratchpad/nouveaux-episodes";
	const real = (dir) => {
		if (!existsSync(join(dir, "project.cclayproject")) || !existsSync(join(dir, "timeline.json"))) return null;
		const parsed = readProjectDocument(readFileSync(join(dir, "project.cclayproject"), "utf8"));
		const timeline = JSON.parse(readFileSync(join(dir, "timeline.json"), "utf8"));
		return setsToCheck({ timeline, scenes: parsed.project.scenesDocument.scenes }).flatMap((entry) => actionViewIssues(entry.scene, entry.shots).fix);
	};
	const nr8 = real(process.env.COZYCLAY_NR8_DIR || join(scratch, "nr8ztv7qdv8"));
	if (nr8) {
		assert.ok(nr8.some((line) => line.startsWith("S2 : la tête de Seth sort du cadre au moment du contact")), `nr8 S2: ${nr8.join(" | ")}`);
		console.log(`nr8ztv7qdv8: ${nr8.map((line) => line.split(" ")[0]).join(", ")} flagged`);
	} else console.log("SKIP nr8ztv7qdv8 (real data not on this machine)");
	const ep767 = real(process.env.COZYCLAY_EP767_DIR || join(scratch, "ep-7670745188280601886"));
	if (ep767) {
		assert.ok(ep767.some((line) => line.startsWith("S6 : la main de Papa reste à") && line.includes("« Plan de travail cuisine »")), `ep-767 S6: ${ep767.join(" | ")}`);
		assert.ok(ep767.some((line) => line.startsWith("S14 : la tête de Papa sort du cadre")), "ep-767 S14");
		assert.ok(ep767.some((line) => line.startsWith("S20 : le corps de Papa entre de") && line.includes("« Canapé familial »")), "ep-767 S20");
		console.log(`ep-7670745188280601886: ${[...new Set(ep767.map((line) => line.split(" ")[0]))].join(", ")} flagged`);
	} else console.log("SKIP ep-7670745188280601886 (real data not on this machine)");

	console.log("PASS verify-video-studio-p28 (action check: hand far, body in furniture, head out of the picture are fixes, a bent chest and a late contact notes, each with its close case; cutaways and a varied episode untouched; the still at the contact; both video_check_shots and the shoot gate)");
} finally {
	globalThis.fetch = realFetch;
	rmSync(tmpRoot, { recursive: true, force: true });
}
