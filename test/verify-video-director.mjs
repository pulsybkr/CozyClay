#!/usr/bin/env node
// The video director: set quality gate, camera framing relative to the subject and its walls, the director's step loop
// (messages, one correction, notes, expansion per set), its HTTP routes, and the Studio Agent box reachable from the page.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assessSet, isWallLike, MIN_SET_OBJECTS } from "../bin/video-studio/set-quality.mjs";
import { judgeStills, richnessIssues, verdictIssues } from "../bin/video-studio/judge.mjs";
import { stepAgent, writeVideoSettings } from "../bin/video-studio/settings.mjs";
import { computeShotFraming } from "../bin/video-studio/framing.mjs";
import { nextDirectorStep, readDirector, startDirector, stopDirector } from "../bin/video-studio/director.mjs";
import { episodeFacts, gate, openFixes } from "../bin/video-studio/director-gate.mjs";
import { finishMessage, reviewMessage } from "../bin/video-studio/director-messages.mjs";
import { assertVideoFound } from "../bin/video-studio/video-source.mjs";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { renderEpisodeStills } from "../bin/video-studio/stills.mjs";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { handleVideoStudioRoute } from "../bin/agent/video-studio-routes.mjs";
import { createMessageQueue } from "../src/workflow/agent-queue.js";
import { studioAgent } from "../src/workflow/agent-bus.js";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-director-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json"); // never the user's own choices
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off"; // the routes never ask a real :8005
const wall = (x, z, sx, sz) => ({ renderer: "cube", x, y: 0, z, scaleX: sx, scaleY: 2.6, scaleZ: sz });

try {
	// 1. Set quality: a bare, flat, copied room with its cast at the origin says so; a dressed one passes.
	assert.equal(isWallLike(wall(0, -3, 6, 0.2)), true);
	assert.equal(isWallLike({ renderer: "cube", scaleX: 1, scaleY: 0.8, scaleZ: 0.6 }), false);
	const shell = [wall(0, -3, 6, 0.2), wall(-3, 0, 0.2, 6), wall(3, 0, 0.2, 6), { renderer: "cube", x: 0, y: 0, z: 0, scaleX: 6, scaleY: 0.1, scaleZ: 6 }];
	const salon = { id: "set-salon", name: "Salon", objects: shell, stage: { keyLight: { intensity: 1.4 }, characters: [{ id: "a", x: 0, z: 0 }, { id: "b", x: 0.2, z: 0.1 }] } };
	const cuisine = { id: "set-cuisine", name: "Cuisine", objects: [...shell], stage: { characters: [] } };
	const bare = assessSet(salon, [salon, cuisine]);
	assert.equal(bare.interior, true);
	assert.ok(bare.issues.some((issue) => issue.includes(`${MIN_SET_OBJECTS}`)), "too few objects");
	assert.ok(bare.issues.some((issue) => issue.includes("Cuisine")), "shell copied from the other set");
	assert.ok(bare.issues.some((issue) => issue.includes("origine")), "cast left at the origin");
	assert.ok(bare.issues.some((issue) => issue.includes("lumière pratique")), "no practical light");
	assert.ok(bare.issues.some((issue) => issue.includes("murs sont restés gris")), "walls left the default grey clay");
	assert.ok(!bare.issues.some((issue) => issue.includes("stage.lighting.ambient")), "a bright ambient is the light guide's rule, not a flaw (director-light.mjs lightGuide)");
	assert.ok(bare.issues.some((issue) => issue.includes("sans couleur de tenue : a, b")), "people without their clothes' colour");
	const props = Array.from({ length: 12 }, (_, i) => ({ renderer: "asset", x: i * 0.3 - 2, z: -2 }));
	const lamps = [{ renderer: "light", light: { type: "point", range: 3 } }, { renderer: "light", light: { type: "spot", range: 4 } }];
	const dressed = { ...salon, objects: [...shell.map((o) => ({ ...o, material: "wood" })), ...props, ...lamps], stage: { keyLight: { intensity: 0.5 }, lighting: { ambient: 0.4 }, characters: [{ id: "a", x: -1.5, z: 0, tint: "#286471" }, { id: "b", x: 1, z: -1, tint: "#a75542" }] } };
	assert.deepEqual(assessSet(dressed, [{ id: "set-rue", objects: [] }]).issues, []);

	// 2. Framing: "front" faces the subject's face, and a wall behind the camera pulls it in with a wider lens.
	const facingEast = computeShotFraming({ size: "MS", view: "front", target: { x: 0, y: 1, z: 0 }, facingDeg: 90 });
	assert.ok(facingEast.start.pos.x > 1 && Math.abs(facingEast.start.pos.z) < 0.01, "front of a subject turned to +X is on +X");
	const open = computeShotFraming({ size: "WS", view: "front", target: { x: 0, y: 1, z: 0 } });
	const walled = computeShotFraming({ size: "WS", view: "front", target: { x: 0, y: 1, z: 0 }, obstacles: [{ minX: -3, maxX: 3, minZ: 1.5, maxZ: 1.7 }] });
	assert.ok(open.start.pos.z > 1.7, "the open camera stands past where the wall would be");
	assert.ok(walled.start.pos.z < 1.5, "the walled camera stays in front of the wall");
	assert.ok(walled.start.fovDeg > open.start.fovDeg, "and widens its lens");

	// 3. Director: setup -> one correction -> expansion into build/shoot per set -> review -> finish.
	const director = startDirector({ rootDir: tmpRoot, idea: "Et si la gravité disparaissait ?", aspect: "9:16", mp4: true });
	const slug = director.slug;
	assert.equal(slug, "et-si-la-gravite-disparaissait");
	assert.equal(startDirector({ rootDir: tmpRoot, idea: "Et si la gravité disparaissait ?" }).slug, `${slug}-v2`, "a taken slug gets a version");
	const setup = nextDirectorStep({ slug, rootDir: tmpRoot });
	assert.equal(setup.step.kind, "setup");
	assert.ok(setup.step.message.includes(`slug: "${slug}"`) && setup.step.message.includes("gravité"));

	createEpisode({ rootDir: tmpRoot, slug, title: "Gravité", lang: "fr", aspect: "9:16", script: ["Et si la gravité disparaissait ?", "Tout s'envole dans le salon, puis dans la rue !"] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon", environment: "un salon" }, rue: { name: "Rue", environment: "une rue" } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front", subject: "Léo", action: "lâche sa tasse sur la table basse" },
		{ id: "S2", set: "rue", size: "MS", view: "front34L", subject: "Léo", action: "s'accroche au lampadaire" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "rue", shot: "S2" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });

	const setupFix = nextDirectorStep({ slug, rootDir: tmpRoot });
	assert.equal(setupFix.step.fix, true);
	assert.ok(setupFix.step.message.includes("sets.salon.environment"), "short environments come back as a correction");
	assert.ok(setupFix.step.message.includes("milieu d'une phrase"), "a cut inside a sentence comes back too");
	// 3a. Models per role: the chef prepares and reviews, the worker builds and shoots, the motion writer reads the env.
	const settings = writeVideoSettings({ chef: { model: "openai-codex/gpt-6.1-sol", effort: "high" }, worker: { model: "openai-codex/gpt-6.1-terra" }, motion: { model: "openai-codex/gpt-6.1-sol", effort: "high" }, bogus: 1 });
	assert.deepEqual(Object.keys(settings), ["chef", "worker", "motion"]);
	assert.equal(process.env.COZYCLAY_MOTION_MODEL, "gpt-6.1-sol");
	assert.equal(process.env.COZYCLAY_MOTION_EFFORT, "high");
	assert.deepEqual(stepAgent("build", settings), { model: "openai-codex/gpt-6.1-terra" });
	assert.deepEqual(stepAgent("review", settings), { model: "openai-codex/gpt-6.1-sol", effort: "high" });

	const build = nextDirectorStep({ slug, rootDir: tmpRoot, reply: "Décors : Salon, Rue.\n\nBible : style pâte à modeler pastel ; Léo, 12 ans, petit, sweat jaune, bouge vite." });
	assert.equal(build.step.id, "build:salon");
	assert.equal(build.step.total, 7, "setup + 2 steps x 2 sets + review + finish");
	assert.equal(build.step.fresh, true, "each set starts a new conversation");
	assert.deepEqual(build.step.agent, { model: "openai-codex/gpt-6.1-terra" }, "the set's turn runs on the worker");
	assert.ok(build.step.message.includes("Bible de l'épisode") && build.step.message.includes("sweat jaune"), "the chef's bible reaches each set");
	assert.ok(build.step.message.includes("decor: true") && build.step.message.includes("bibliothèque"));
	assert.ok(build.step.message.includes("N'utilise pas video_dress_set"));
	assert.ok(setup.step.message.includes("même pièce vue sous un autre angle"), "soft rule on the number of sets");
	assert.ok(setup.step.message.includes("« Bible : »") && setup.step.message.includes("plier ou déplier un tissu"), "a bible and gestures the engine can play");
	assert.ok(build.step.message.includes('sceneId: "set-salon"') && build.step.message.includes("« Rue »"));
	assert.ok(build.step.message.includes("S1") && build.step.message.includes("tasse"));
	assert.equal(readDirector({ slug, rootDir: tmpRoot }).notes[0].step, "setup", "what the correction left unmet is noted");

	const buildFix = nextDirectorStep({ slug, rootDir: tmpRoot });
	assert.equal(buildFix.step.fix, true);
	assert.ok(buildFix.step.message.includes("objets") && buildFix.step.message.includes("decor: true"), "the decor check was not run");
	const buildFix2 = nextDirectorStep({ slug, rootDir: tmpRoot });
	assert.equal(buildFix2.step.fix, true, "the build gets a second correction");
	assert.ok(buildFix2.step.message.includes("objets") && buildFix2.step.message.includes("decor: true"));
	// 3c. The worker's corrections fell short: the chef's model takes it once, in the same conversation.
	const chef = nextDirectorStep({ slug, rootDir: tmpRoot });
	assert.equal(chef.step.id, "build:salon");
	assert.ok(chef.step.label.includes("reprise par le chef") && chef.step.fix && chef.step.fresh === false);
	assert.deepEqual(chef.step.agent, { model: "openai-codex/gpt-6.1-sol", effort: "high" });
	const shoot = nextDirectorStep({ slug, rootDir: tmpRoot });
	assert.equal(shoot.step.id, "shoot:salon");
	assert.equal(shoot.step.fresh, false, "the shoot step goes on in the set's conversation");
	assert.ok(shoot.step.message.includes("outil motion") && shoot.step.message.includes("frame_shot") && shoot.step.message.includes("video_check_shots"));
	const again = nextDirectorStep({ slug, rootDir: tmpRoot, retry: true });
	assert.equal(again.step.id, "shoot:salon", "retry: the cut-off step again");
	assert.ok(again.step.label.includes("reprise") && again.step.fresh === true && again.step.fix === false);
	const shootFix = nextDirectorStep({ slug, rootDir: tmpRoot, reply: "Animation posée.\nNon réalisé : l'assise sur le canapé" });
	assert.equal(shootFix.step.fix, true);
	assert.ok(shootFix.step.message.includes("sans animation") && shootFix.step.message.includes("video_check_shots n'a pas été lancé"));
	assert.ok(readDirector({ slug, rootDir: tmpRoot }).notes.some((note) => note.issues[0].includes("l'assise sur le canapé")), "« Non réalisé » is kept");
	assert.equal(stopDirector({ slug, rootDir: tmpRoot }).status, "stopped");

	// 3d. A preparation that left no plan fails the director (no bible from its answer), and it stays failed.
	const lost = startDirector({ rootDir: tmpRoot, videoId: "inconnu-404" }).slug;
	nextDirectorStep({ slug: lost, rootDir: tmpRoot });
	assert.equal(nextDirectorStep({ slug: lost, rootDir: tmpRoot, reply: "404 : sans inventer l'histoire" }).step.fix, true);
	const failed = nextDirectorStep({ slug: lost, rootDir: tmpRoot, reply: "La bible ne peut pas être écrite sans script." });
	assert.equal(failed.failed, true);
	assert.ok(failed.error.includes("timeline.json"));
	assert.equal(readDirector({ slug: lost, rootDir: tmpRoot }).bible, undefined);
	assert.equal(nextDirectorStep({ slug: lost, rootDir: tmpRoot }).failed, true);
	await assert.rejects(assertVideoFound("custom-v3", { env: {}, fetchImpl: async () => ({ status: 404 }) }), /n'existe pas sur :8005/);
	await assertVideoFound("abc", { env: {}, fetchImpl: async () => { throw new Error("ECONNREFUSED"); } }); // :8005 down: goes on

	// 3b. The shot judge: Jev's answers become per-shot sentences (a fake Jev: no picture leaves the machine).
	const answers = { s01: { problem: "foreground_blocker", any: 0.89, read: 2.6 }, s03: { problem: "empty", any: 0.66, read: 0.8 }, s07: { problem: "foreground_blocker", any: 0.69, read: 1.9 }, s11: { problem: "none", any: 0.25, read: 2.6 } };
	const fakeJev = async (url, init) => {
		const body = JSON.parse(init.body), id = Object.keys(body.assets)[0].replace("-frame", "");
		assert.equal(init.headers["TypeSafe-Danger-Zone-Images"], "true");
		assert.ok(body.state.style.includes("blocky"), "the style is described");
		const a = answers[id];
		return { ok: true, json: async () => ({ model: "jev-test", answers: { problem: { choice: a.problem, confidence: 0.8 }, any_problem: { noul: a.any }, readability: { score: a.read } } }) };
	};
	const judged = await judgeStills(Object.keys(answers).map((id) => ({ id, png: Buffer.from(id) })), { env: { TYPESAFE_API_KEY: "test" }, fetchImpl: fakeJev });
	assert.equal(judged.available, true);
	const { fix, notes } = verdictIssues(judged.verdicts);
	assert.deepEqual(fix.map((line) => line.split(" ")[0]), ["s01", "s03"], "sure problems and unreadable shots are fixed");
	assert.deepEqual(notes.map((line) => line.split(" ")[0]), ["s07"], "likely problems are noted");
	assert.ok(fix[0].includes("premier") || fix[0].includes("près de la caméra"));
	const bareSet = richnessIssues({ s02: { richness: 1.04, bare: 0.8 }, s09: { richness: 2.8, bare: 0.37 }, s06: { richness: 1.55, bare: 0.68 } });
	assert.equal(bareSet.length, 1, "only the bare shot (calibrated: a small bathroom of the richer run stays under the line)");
	assert.ok(bareSet[0].includes("s02") && bareSet[0].includes("asset_library_search"));

	// 4. Routes: start, read, next, stop.
	const server = createServer(async (req, res) => {
		const path = new URL(req.url, "http://127.0.0.1").pathname;
		if (!(await handleVideoStudioRoute(req, res, path, { rootDir: tmpRoot }))) res.writeHead(404).end();
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	try {
		const base = `http://127.0.0.1:${server.address().port}/agent/video`;
		const started = await (await fetch(`${base}/director/start`, { method: "POST", body: JSON.stringify({ videoId: "abc123", mp4: false }) })).json();
		assert.equal(started.slug, "abc123");
		const first = await (await fetch(`${base}/episodes/abc123/director/next`, { method: "POST" })).json();
		assert.ok(first.step.message.includes('videoId: "abc123"'));
		assert.equal((await (await fetch(`${base}/episodes/abc123/director`)).json()).director.pending.id, "setup");
		assert.equal((await (await fetch(`${base}/episodes/abc123/director/stop`, { method: "POST" })).json()).director.status, "stopped");
		assert.equal((await fetch(`${base}/director/start`, { method: "POST", body: "{}" })).status, 500, "no videoId and no idea");
	} finally { server.close(); }

	// 5. The Studio's queue registers the Agent box for the page; a director turn goes with the composer's options.
	const store = { getState: () => ({ streaming: false, sessionId: "s1" }), subscribe: () => () => {} };
	const queue = createMessageQueue({ store, surface: "studio", storage: null, newId: () => "row-1" });
	const sent = [];
	const disconnect = queue.connect((row) => sent.push(row));
	assert.equal(studioAgent()?.store, store);
	studioAgent().send("[Réalisateur · test]");
	assert.deepEqual(sent, [{ id: "row-1", text: "[Réalisateur · test]", options: null }]);
	disconnect();
	assert.equal(studioAgent(), null);
	createMessageQueue({ store, storage: null }).connect(() => {});
	assert.equal(studioAgent(), null, "a workflow panel's queue does not register");

	// 6. video_check_shots against a fake Studio: captures at the still frame, cached for video_stills, checks file written.
	process.env.COZYCLAY_JUDGE = "off";
	const gray = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=gray:s=1080x1920", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);
	const paths = episodePaths(slug, { rootDir: tmpRoot });
	const projectText = readFileSync(paths.projectFile, "utf8");
	const doc = JSON.parse(projectText);
	doc.scenes.activeSceneId = "set-salon";
	const asked = [];
	const liveHub = { command: async (name, args) => {
		asked.push([name, args]);
		if (name === "export_project_text") return { ok: true, text: JSON.stringify(doc) };
		if (name === "capture_framing_png") return { dataUrl: `data:image/png;base64,${gray.toString("base64")}`, frame: args.frame };
		throw new Error(name);
	} };
	const check = createVideoStudioAgentTools({ rootDir: tmpRoot, liveHub, workspaceHandle: "ws" }).find((tool) => tool.name === "video_check_shots");
	const checked = await check.handler({ slug });
	assert.equal(checked.ok, true);
	assert.deepEqual(checked.shots, ["S1"], "only the open set's shots");
	assert.equal(checked.judged, false);
	assert.equal(asked.filter(([name]) => name === "capture_framing_png").length, 1);
	assert.ok(existsSync(join(paths.outDir, "checks", "set-salon.json")));
	const stills = await renderEpisodeStills({ slug, rootDir: tmpRoot, shots: ["S1"] });
	assert.equal(stills.cached, 1, "the live capture is the still video_stills would draw");
	const decor = await check.handler({ slug, decor: true });
	assert.equal(decor.ok, true);
	assert.deepEqual(decor.shots, ["S1"], "the set's widest shots");
	assert.ok(existsSync(join(paths.outDir, "checks", "set-salon.decor.json")));

	// 7. Review and finish: the checks' open fixes reach the review; no final MP4 keeps the finish step open.
	const facts = episodeFacts(slug, tmpRoot);
	assert.deepEqual(openFixes(facts).map((set) => [set.sceneId, set.fixes]), [["set-salon", []], ["set-rue", []]]);
	const review = reviewMessage({ slug, sets: [{ name: "Salon", sceneId: "set-salon", fixes: ["s03 : un objet masque le sujet"] }] });
	assert.ok(review.includes("encore signalé") && review.includes("s03 : un objet masque le sujet"));
	assert.ok(gate({ kind: "finish" }, facts, null)[0].includes("jamais dans script"));
	assert.ok(finishMessage({ slug }).includes("ambiences") && finishMessage({ slug }).includes("jamais dans script"));

	console.log("verify-video-director: ok");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
