#!/usr/bin/env node
// Video Studio episode journal, second wave: the Studio agent's tools through the real runner (bin/agent/agent-runner.mjs
// with a scripted model): a tool line per call, in success and in failure, attached by slug, by the director's turn, by the
// Studio's open episode or by the session's last episode (inferred), nothing without an episode; the turn's answer;
// video_note's note and no tool line; the director's turns (step lines fix 0, 1, 2, issues and notes; the instructions;
// out/journal.md at the end); the project saves (projectChanges, the PUT route); the phases of the render (mock, local
// with a stand-in Studio, Modal with a stand-in runner) and of the master; the report's phases; a log/ folder that cannot be
// written stops nothing; a secret never reaches the file. Temp folder, frozen clock for the agent, no server, no browser.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";

const rootDir = mkdtempSync(join(tmpdir(), "cozyclay-p22-"));
process.env.COZYCLAY_AGENT_SESSIONS_DIR = join(rootDir, "sessions");
process.env.COZYCLAY_VIDEO_SETTINGS = join(rootDir, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
process.env.COZYCLAY_JUDGE = "off";
process.env.COZYCLAY_VROID = "off";
const { createEpisode, episodePaths, readEpisode, writeEpisode } = await import("../bin/video-studio/episode.mjs");
const { journalFile, readJournal } = await import("../bin/video-studio/journal.mjs");
const { journalReport, writeJournalReport } = await import("../bin/video-studio/journal-report.mjs");
const { createJournalHook } = await import("../mcp/journal-hook.mjs");
const { createAgentRunner } = await import("../bin/agent/agent-runner.mjs");
const { journalScoped, noteDirectorTurn, noteStudioEpisode, projectChanges, studioJournal } = await import("../bin/agent/video-journal.mjs");
const { createVideoStudioAgentTools } = await import("../bin/agent/video-studio-tools.mjs");
const { agentToolCategory } = await import("../bin/agent/turn-telemetry.mjs");
const { handleVideoStudioRoute } = await import("../bin/agent/video-studio-routes.mjs");
const { nextDirectorStep, readDirector, startDirector, writeDirector } = await import("../bin/video-studio/director.mjs");
const { generateEpisodeVoice } = await import("../bin/video-studio/nouveau-voice.mjs");
const { planEpisode } = await import("../bin/video-studio/plan.mjs");
const { syncEpisodeScene } = await import("../bin/video-studio/sync-scene.mjs");
const { renderEpisodeClips } = await import("../bin/video-studio/render-clips.mjs");
const { masterEpisode } = await import("../bin/video-studio/master.mjs");

const T0 = Date.parse("2026-12-08T09:00:00.000Z");
let t = T0;
const tick = (ms) => { t += ms; };
studioJournal.rootDir = rootDir;
studioJournal.now = () => t;
const episode = (slug) => createEpisode({ rootDir, slug, title: slug, script: ["Léo entre dans le salon.", "Il pose sa tasse."] });
const events = (slug) => readJournal({ rootDir, slug });
const param = (properties) => ({ type: "object", properties, additionalProperties: false });
const tool = (name, properties, handler) => ({ name, parameters: param(properties), handler });
const SECRETS = ["sk-RAWagentSecret123456", "zzzRAWtoken12345678", "aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI"];

/** One Studio session on a scripted model: each turn answers the calls given, then the text. Frames per turn. */
function scriptedSession(tools, id) {
	const models = createModels();
	const faux = fauxProvider({ provider: "faux", models: [{ id: "scripted", name: "Scripted", input: ["text"], contextWindow: 200_000 }] });
	models.setProvider(faux.provider);
	const runner = createAgentRunner({ models, tools });
	let session = null;
	return {
		async turn(text, calls, answer) {
			faux.setResponses([...calls.map((call) => fauxAssistantMessage([fauxToolCall(call.name, call.args)], { stopReason: "toolUse" })), fauxAssistantMessage([fauxText(answer)])]);
			session ??= await runner.openSession(id, { surface: "studio" });
			const frames = [];
			for await (const frame of session.start({ text, model: "faux/scripted", surface: "studio", contextText: "" })) frames.push(frame);
			return frames;
		},
		close: () => runner.close(),
	};
}
/** run() with the episode's log/ folder and journal not writable (as a full disk or a read-only copy would leave them). */
async function readOnlyLog(slug, run) {
	const dir = join(rootDir, "episodes", slug, "log"), file = join(dir, "journal.jsonl");
	mkdirSync(dir, { recursive: true });
	if (existsSync(file)) chmodSync(file, 0o400);
	chmodSync(dir, 0o500);
	try { return await run(); } finally { chmodSync(dir, 0o700); if (existsSync(file)) chmodSync(file, 0o600); }
}
const doneFrames = (frames) => frames.filter((frame) => frame.type === "tool.done").map((frame) => (frame.ok ? { ok: true, result: frame.result } : { ok: false, error: frame.error }));

try {
	episode("ep");
	episode("ep2");
	const journalTools = createVideoStudioAgentTools({ rootDir }).filter((entry) => entry.name === "video_note" || entry.name === "video_journal");
	assert.deepEqual(journalTools.map((entry) => entry.name), ["video_note", "video_journal"], "the Studio agent registers video_note and video_journal");
	assert.deepEqual([agentToolCategory("video_note"), agentToolCategory("video_journal")], ["planning", "scene_read"], "their telemetry families");
	const tools = [
		tool("video_stills", { slug: { type: "string" }, shots: { type: "array", items: { type: "string" } } }, async () => { tick(1500); return { ok: true, issues: ["S1 : trop sombre"], next: "Éclaire S1." }; }),
		tool("arrange_objects", { kind: { type: "string" } }, async ({ kind }) => { tick(300); return { ok: true, placed: kind }; }),
		tool("frame_shot", { shotId: { type: "string" } }, async () => { tick(200); throw Object.assign(new Error("Studio absent"), { code: "NO_EDITOR" }); }),
		tool("studio_secret", { slug: { type: "string" }, apiKey: { type: "string" }, headers: { type: "object" }, prompt: { type: "string" } }, async () => ({ ok: true })),
		...journalTools,
	];

	// 1. A Studio session: nothing before an episode is known; a slug call; calls without slug attached to it, inferred; a
	// failing call; video_note (its note, no tool line); a secret masked; the turn's answer. The frames are those of before.
	noteStudioEpisode(null);
	const one = scriptedSession(tools, "p22-one");
	const frames = await one.turn("Éclaire le salon.", [
		{ name: "arrange_objects", args: { kind: "lamp" } },
		{ name: "video_stills", args: { slug: "ep", shots: ["S1"] } },
		{ name: "arrange_objects", args: { kind: "sofa" } },
		{ name: "frame_shot", args: { shotId: "S2" } },
		{ name: "studio_secret", args: { slug: "ep", apiKey: SECRETS[0], headers: { Authorization: `Bearer ${SECRETS[1]}` }, prompt: `clé ${SECRETS[2]}` } },
		{ name: "video_note", args: { slug: "ep", decision: "Lampe gardée à gauche", why: "elle éclaire le visage", about: "set salon" } },
	], "J'ai éclairé le salon : lampe à gauche, parce que le visage était sombre.");
	await one.close();
	const done = doneFrames(frames);
	assert.deepEqual(done.slice(0, 3), [{ ok: true, result: { ok: true, placed: "lamp" } }, { ok: true, result: { ok: true, issues: ["S1 : trop sombre"], next: "Éclaire S1." } }, { ok: true, result: { ok: true, placed: "sofa" } }], "the tools answer as before");
	assert.equal(done[3].ok, false);
	assert.match(done[3].error, /Studio absent/, "the failure reaches the panel as before");
	const ep = events("ep");
	assert.deepEqual(ep.map((e) => [e.kind, e.name ?? e.role ?? e.model ?? e.decision, e.surface, e.actor, e.inferred ?? false]), [
		["session", "faux/scripted", "studio", "scripted", false],
		["tool", "video_stills", "studio", "scripted", false],
		["tool", "arrange_objects", "studio", "scripted", true],
		["tool", "frame_shot", "studio", "scripted", true],
		["tool", "studio_secret", "studio", "scripted", false],
		["note", "Lampe gardée à gauche", "studio", "scripted", false],
		["message", "answer", "studio", "scripted", false],
	], "the first arrange_objects (no episode yet) is nowhere; video_note writes its note and no tool line");
	const [, stills, sofa, framed, secret, note, answer] = ep;
	assert.deepEqual([stills.at, stills.ms, stills.ok, stills.args, stills.result], ["2026-12-08T09:00:01.800Z", 1500, true, { slug: "ep", shots: ["S1"] }, { issues: { count: 1, first: ["S1 : trop sombre"] }, next: "Éclaire S1." }]);
	assert.deepEqual([sofa.ms, sofa.args], [300, { kind: "sofa" }]);
	assert.deepEqual([framed.ok, framed.ms], [false, 200]);
	assert.match(framed.error, /Studio absent/);
	assert.deepEqual([note.why, note.about], ["elle éclaire le visage", "set salon"]);
	assert.equal(answer.text, "J'ai éclairé le salon : lampe à gauche, parce que le visage était sombre.");
	const raw = readFileSync(journalFile({ rootDir, slug: "ep" }), "utf8");
	for (const value of SECRETS) assert.ok(!raw.includes(value), `the secret ${value} is not in the journal`);
	assert.deepEqual([secret.args.apiKey, secret.args.headers.Authorization], ["***", "***"]);
	assert.equal(events("ep2").length, 0, "the other episode gets nothing");

	// 2. A director's turn: tools without slug belong to its episode (not inferred); its answer names the step. The
	// Studio's open episode, then nothing at all.
	noteDirectorTurn({ slug: "ep2", rootDir, step: { id: "build:salon", message: "[Réalisateur · Décor « Salon » · construction] Construis le salon." } });
	const two = scriptedSession(tools, "p22-two");
	await two.turn("[Réalisateur · Décor « Salon » · construction] Construis le salon.", [{ name: "arrange_objects", args: { kind: "table" } }], "Salon construit.");
	noteStudioEpisode({ slug: "ep", rootDir });
	await two.turn("Ajoute une chaise.", [{ name: "arrange_objects", args: { kind: "chair" } }], "Chaise ajoutée.");
	noteStudioEpisode(null);
	await two.close();
	assert.deepEqual(events("ep2").map((e) => [e.kind, e.name ?? e.role ?? e.model, e.step ?? null, e.inferred ?? false]), [
		["session", "faux/scripted", null, false], ["tool", "arrange_objects", null, false], ["message", "answer", "build:salon", false],
	], "the director's turn: its episode, not inferred, the answer under its step");
	assert.deepEqual(events("ep").slice(7).map((e) => [e.kind, e.name ?? e.role ?? e.model, e.inferred ?? false]), [
		["session", "faux/scripted", false], ["tool", "arrange_objects", true], ["message", "answer", true],
	], "the Studio's open episode, inferred");
	const three = scriptedSession(tools, "p22-three");
	const before = [events("ep").length, events("ep2").length];
	await three.turn("Une question.", [{ name: "arrange_objects", args: { kind: "rug" } }], "Voilà.");
	await three.close();
	assert.deepEqual([events("ep").length, events("ep2").length], before, "no episode known: nothing is written, not even the answer");

	// 3. A log/ folder that cannot be written: the turn runs and answers as before.
	await readOnlyLog("ep2", async () => {
		const four = scriptedSession(tools, "p22-four");
		const kept = doneFrames(await four.turn("Encore.", [{ name: "video_stills", args: { slug: "ep2", shots: ["S1"] } }], "Fait."));
		await four.close();
		assert.deepEqual(kept, [{ ok: true, result: { ok: true, issues: ["S1 : trop sombre"], next: "Éclaire S1." } }], "read-only log/: the tool's answer is unchanged");
	});
	assert.equal(events("ep2").length, 3, "and nothing was written");

	// 4. projectChanges: added, removed, changed object; a shot's camera; a light; the scene's light; no change.
	const scene = (id, extra = {}) => ({ id, objects: [{ id: "o1", renderer: "cube", x: 0 }, { id: "o2", renderer: "mesh", x: 1 }, { id: "l1", renderer: "light", intensity: 1 }], stage: { lighting: { exposure: 1.3 }, characters: [{ id: "c1", x: 0 }] }, shotDocument: { shots: [{ id: "S1", cameraKeys: [{ frame: 0 }], camera: null }, { id: "S2", cameraKeys: [] }] }, ...extra });
	const base = { scenesDocument: { scenes: [scene("set-a"), scene("set-b")] } };
	assert.deepEqual(projectChanges(base, structuredClone(base)), {}, "no change: nothing");
	const edited = structuredClone(base);
	const [a, b] = edited.scenesDocument.scenes;
	a.objects.push({ id: "o3", renderer: "cube" });
	a.objects = a.objects.filter((o) => o.id !== "o2");
	a.objects[0].x = 5;
	a.shotDocument.shots[0].cameraKeys = [{ frame: 0 }, { frame: 10 }];
	b.objects.find((o) => o.id === "l1").intensity = 4;
	b.stage.lighting.exposure = 1.1;
	b.stage.characters.push({ id: "c2" });
	assert.deepEqual(projectChanges(base, edited), {
		"set-a": { objects: { added: 1, removed: 1, changed: 1 }, shots: { added: 0, removed: 0, changed: 1 }, cameras: ["S1"] },
		"set-b": { lights: { added: 0, removed: 0, changed: 1 }, characters: { added: 1, removed: 0, changed: 0 }, lighting: true },
	});
	const raw2 = { scenes: { scenes: [scene("set-a")] } };
	assert.deepEqual(projectChanges(raw2, { scenesDocument: { scenes: [scene("set-a"), scene("set-c")] } }), { "set-c": { added: true, objects: { added: 2, removed: 0, changed: 0 }, lights: { added: 1, removed: 0, changed: 0 }, characters: { added: 1, removed: 0, changed: 0 }, shots: { added: 2, removed: 0, changed: 0 } } }, "a file on disk against a parsed project; a scene added");
	assert.deepEqual(projectChanges(base, { scenesDocument: { scenes: [scene("set-a")] } }), { "set-b": { removed: true } });

	// from here the Studio's lines take the real clock, as the director's do
	studioJournal.now = () => Date.now();

	// 5. The director on a small episode: step lines fix 0, 1, 2 with their issues and notes; the instructions; at the end
	// out/journal.md. Its answers are those of before.
	const slug = startDirector({ rootDir, idea: "Une tasse", slug: "dir", mp4: false }).slug;
	createEpisode({ rootDir, slug, title: "Tasse", lang: "fr", aspect: "9:16", script: ["Léo pose sa tasse sur la table.", "La vapeur monte doucement."] });
	await generateEpisodeVoice({ slug, rootDir, mock: true });
	const plan = readEpisode(slug, { rootDir }).episode;
	plan.sets = { salon: { name: "Salon", environment: "un salon, une table basse en bois", cast: "Léo, 12 ans" } };
	plan.shots = [{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", subject: "Léo", action: "pose la tasse" }, { id: "S2", set: "salon", size: "CU", view: "front34L", move: "static", subject: "Léo", action: "regarde la vapeur" }];
	plan.edit = [{ at: "start", shot: "S1" }, { at: "La", shot: "S2" }];
	writeEpisode(slug, plan, { rootDir });
	planEpisode({ slug, rootDir });
	syncEpisodeScene({ slug, rootDir });
	const state = readDirector({ slug, rootDir });
	Object.assign(state, { steps: [{ id: "setup", kind: "setup" }, { id: "build:salon", kind: "build", set: "salon" }, { id: "shoot:salon", kind: "shoot", set: "salon" }], index: 1, pending: { id: "build:salon", fixes: 0, sentAt: new Date(Date.now() - 1000).toISOString() } });
	writeDirector(state, rootDir);
	const turns = [nextDirectorStep({ slug, rootDir }), nextDirectorStep({ slug, rootDir }), nextDirectorStep({ slug, rootDir, reply: "Non réalisé : la tasse tenue en main" })];
	assert.deepEqual(turns.map((turn) => [turn.step?.id, turn.step?.fix]), [["build:salon", true], ["build:salon", true], ["shoot:salon", false]], "the director goes on as before");
	const directed = events(slug);
	const steps = directed.filter((e) => e.kind === "step");
	assert.deepEqual(steps.map((e) => [e.surface, e.actor, e.id, e.fix]), [["director", "réalisateur", "build:salon", 0], ["director", "réalisateur", "build:salon", 1], ["director", "réalisateur", "build:salon", 2]]);
	assert.ok(steps.every((e) => e.issues.length && e.issues.some((issue) => issue.includes("decor: true"))), "each turn's issues are the gate's");
	assert.deepEqual(steps.slice(0, 2).map((e) => e.noted), [[], []], "nothing goes to notes while turns remain");
	assert.deepEqual(steps[2].noted, ["non réalisé : la tasse tenue en main", ...steps[2].issues], "the last turn's issues go to notes, with what the agent could not make");
	assert.ok(steps[0].ms >= 1000 && steps[0].ms < 60_000, `the first turn lasted since it was sent (${steps[0].ms} ms)`);
	const instructions = directed.filter((e) => e.kind === "message");
	assert.deepEqual(instructions.map((e) => [e.role, e.step, e.surface]), [["instruction", "build:salon", "director"], ["instruction", "build:salon", "director"], ["instruction", "shoot:salon", "director"]]);
	assert.ok(instructions[0].text.startsWith(turns[0].step.message.slice(0, 200)), "the message sent, as sent (cut past 2,000 characters)");
	const ending = readDirector({ slug, rootDir });
	Object.assign(ending, { steps: [{ id: "review", kind: "review" }], index: 1, pending: null });
	writeDirector(ending, rootDir);
	const end = nextDirectorStep({ slug, rootDir });
	assert.equal(end.done, true);
	const journalMd = join(episodePaths(slug, { rootDir }).outDir, "journal.md");
	assert.ok(existsSync(journalMd) && readFileSync(journalMd, "utf8").includes("### Par étape du réalisateur"), "the director writes out/journal.md when it ends");
	// the setup's message, sent before its episode existed, is written when its turn ends, dated when it was sent
	const fresh = startDirector({ rootDir, idea: "Une autre tasse", slug: "dset", mp4: false }).slug;
	const setup = nextDirectorStep({ slug: fresh, rootDir });
	assert.equal(setup.step.id, "setup");
	createEpisode({ rootDir, slug: fresh, title: "Tasse", lang: "fr", aspect: "9:16", script: ["Léo pose sa tasse."] });
	const sentAt = readDirector({ slug: fresh, rootDir }).pending.sentAt;
	nextDirectorStep({ slug: fresh, rootDir });
	const setupLines = events(fresh);
	assert.deepEqual(setupLines.slice(0, 2).map((e) => [e.kind, e.role ?? e.id, e.at]), [["message", "instruction", sentAt], ["step", "setup", setupLines[1].at]]);
	assert.ok(setupLines[0].text.startsWith(setup.step.message.slice(0, 1500)) && setupLines[0].text.includes("[coupé, "), "the setup's message as sent, cut near 2,000 characters");
	// read-only log/: the director answers the same
	const directorLines = events(slug).length;
	await readOnlyLog(slug, () => {
		const st = readDirector({ slug, rootDir });
		Object.assign(st, { status: "running", steps: [{ id: "setup", kind: "setup" }, { id: "build:salon", kind: "build", set: "salon" }], index: 1, pending: { id: "build:salon", fixes: 0, sentAt: new Date().toISOString() } });
		writeDirector(st, rootDir);
		const blocked = nextDirectorStep({ slug, rootDir });
		assert.equal(blocked.step?.fix, true, "read-only log/: the correction is sent all the same");
	});
	assert.equal(events(slug).length, directorLines, "and nothing was written");

	// 6. The Studio's save (PUT …/project): one save line with what changed; none when nothing did; never a failed save.
	const paths = episodePaths(slug, { rootDir });
	const put = async (text) => {
		const req = { method: "PUT", url: `/agent/video/episodes/${slug}/project`, async *[Symbol.asyncIterator]() { yield Buffer.from(text); } };
		const res = { status: 0, body: "", writeHead(status) { this.status = status; return this; }, end(body) { this.body = String(body ?? ""); } };
		await handleVideoStudioRoute(req, res, req.url, { rootDir });
		return { status: res.status, body: JSON.parse(res.body) };
	};
	const doc = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	const saves = () => events(slug).filter((e) => e.kind === "save");
	assert.equal((await put(JSON.stringify(doc))).status, 200);
	assert.equal(saves().length, 0, "a save that changed nothing writes no line");
	const salon = doc.scenes.scenes.find((sc) => sc.id === "set-salon");
	salon.objects.push({ id: "lamp-1", renderer: "light", intensity: 2, x: 0, y: 2, z: 0 }, { id: "box-1", renderer: "cube", x: 1, y: 0, z: 0 });
	salon.shotDocument.shots[0].cameraKeys = [...salon.shotDocument.shots[0].cameraKeys, { frame: 20, framing: { pos: { x: 0, y: 1.5, z: 3 }, yaw: 0, pitch: 0, fovDeg: 40 } }];
	const answered = await put(JSON.stringify(doc));
	assert.deepEqual([answered.status, answered.body.ok], [200, true]);
	assert.deepEqual(saves().map((e) => [e.surface, e.changes]), [["studio", { "set-salon": { objects: { added: 1, removed: 0, changed: 0 }, lights: { added: 1, removed: 0, changed: 0 }, shots: { added: 0, removed: 0, changed: 1 }, cameras: ["S1"] } }]]);
	await readOnlyLog(slug, async () => {
		salon.objects.pop();
		const blocked = await put(JSON.stringify(doc));
		assert.deepEqual([blocked.status, blocked.body.ok], [200, true], "read-only log/: the save is made");
		assert.equal(JSON.parse(readFileSync(paths.projectFile, "utf8")).scenes.scenes.find((sc) => sc.id === "set-salon").objects.some((o) => o.id === "box-1"), false);
	});
	assert.equal(saves().length, 1, "and no line");

	// 7. The render's phases: mock (one per clip), local with a stand-in Studio (capture, then writing and encoding, per
	// clip), Modal with a stand-in runner (the run, then each share as the GPU reported it); the surface of the caller.
	const phases = (tool) => events(slug).filter((e) => e.kind === "phase" && e.tool === tool);
	const seen = phases("video_render_clips").length;
	await renderEpisodeClips({ slug, rootDir, mock: true, scale: 0.25 });
	assert.deepEqual(phases("video_render_clips").slice(seen).map((e) => [e.surface, e.name, e.clip ?? null]), [["mcp", "préparation (projet, poses, plans à rendre)", null], ["mcp", "clip factice (ffmpeg)", "S1"], ["mcp", "clip factice (ffmpeg)", "S2"]], "mock: MCP's by default");
	const png = join(rootDir, "frame.png");
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=orange:s=64x64", "-frames:v", "1", png]);
	const picture = readFileSync(png);
	const calls = [];
	const openStudio = async () => ({
		openProject: async () => { calls.push("open"); },
		switchScene: async (id) => { calls.push(`switch ${id}`); await new Promise((r) => setTimeout(r, 5)); },
		scrub: async () => {},
		evaluate: async () => ({ pos: { x: 0, y: 1.5, z: 3 }, yaw: 0, pitch: 0, fovDeg: 40 }),
		captureFraming: async () => { await new Promise((r) => setTimeout(r, 1)); return picture; },
		close: async () => { calls.push("close"); },
	});
	const renderMode = process.env.COZYCLAY_RENDER;
	process.env.COZYCLAY_RENDER = "local";
	const from = phases("video_render_clips").length;
	const local = await journalScoped(() => renderEpisodeClips({ slug, rootDir, scale: 0.25, force: true, openStudio }))({}, { toolCallId: "none" });
	assert.deepEqual([local.rendered, calls[0], calls.at(-1)], [2, "open", "close"], "the stand-in Studio rendered both clips");
	const localPhases = phases("video_render_clips").slice(from);
	assert.deepEqual(localPhases.map((e) => [e.surface, e.name, e.clip ?? null]), [
		["studio", "préparation (projet, poses, plans à rendre)", null], ["studio", "ouverture du Studio headless et du projet", null],
		["studio", "changement de scène", "S1"], ["studio", "capture des images", "S1"], ["studio", "écriture des images et encodage", "S1"],
		["studio", "capture des images", "S2"], ["studio", "écriture des images et encodage", "S2"],
	], "local: per clip, in the Studio agent's scope");
	assert.ok(localPhases.find((e) => e.name === "changement de scène").ms >= 4 && localPhases.filter((e) => e.name === "capture des images").every((e) => e.ms > 0), "the Studio's calls are timed");
	process.env.COZYCLAY_RENDER = "modal";
	const onModal = async ({ tasks }) => ({ ok: true, done: tasks.map((task) => task.id), failed: [], shares: [{ ok: true, shots: tasks.map((task) => task.id), webgl: "ok", frames: 60, renderS: 2.5, totalS: 4 }] });
	const fromModal = phases("video_render_clips").length;
	await renderEpisodeClips({ slug, rootDir, scale: 0.25, force: true, onModal, journal: { surface: "studio" } });
	assert.deepEqual(phases("video_render_clips").slice(fromModal).map((e) => [e.surface, e.name, e.clip ?? null, e.name.startsWith("GPU") ? e.ms : null]), [
		["studio", "préparation (projet, poses, plans à rendre)", null, null], ["studio", "rendu Modal (envoi du projet, rendu sur GPU, retour des clips)", null, null],
		["studio", "GPU : rendu de la part", "S1+S2", 2500], ["studio", "GPU : part entière, démarrage compris", "S1+S2", 4000],
	], "Modal: the run, then the share as the GPU reported it; the route's surface");
	if (renderMode === undefined) delete process.env.COZYCLAY_RENDER; else process.env.COZYCLAY_RENDER = renderMode;
	await renderEpisodeClips({ slug, rootDir, mock: true, scale: 0.25, force: true });

	// 8. The master's phases.
	const fromMaster = phases("video_master").length;
	const mastered = masterEpisode({ slug, rootDir, subtitles: false });
	assert.equal(mastered.ok, true);
	assert.deepEqual(phases("video_master").slice(fromMaster).map((e) => [e.surface, e.name]), [
		["mcp", "contrôle des clips"], ["mcp", "segments (effets, étalonnage, encodage)"], ["mcp", "assemblage (raccords, transitions, sous-titres et calques incrustés)"],
		["mcp", "mixage et normalisation du son"], ["mcp", "multiplexage du MP4 final"], ["mcp", "luminosité de la vidéo finale"], ["mcp", "contrôle du MP4 et rapport"],
	]);
	const beforeBlocked = events(slug).length;
	await readOnlyLog(slug, async () => {
		assert.equal(masterEpisode({ slug, rootDir, subtitles: false }).ok, true, "read-only log/: the master is made");
		assert.equal((await renderEpisodeClips({ slug, rootDir, mock: true, scale: 0.25, force: true })).rendered, 2, "and the clips");
	});
	assert.equal(events(slug).length, beforeBlocked, "and nothing was written");

	// 9. The report shows the phases (time per phase, the longest clip, the longest GPU share) and the three surfaces.
	const at = (sec) => new Date(T0 + sec * 1000).toISOString();
	const made = [
		{ at: at(10), surface: "mcp", actor: "codex", kind: "tool", name: "video_render_clips", ms: 9000, ok: true, args: {} },
		{ at: at(3), surface: "mcp", actor: null, kind: "phase", tool: "video_render_clips", name: "capture des images", ms: 2000, clip: "S1" },
		{ at: at(4), surface: "mcp", actor: null, kind: "phase", tool: "video_render_clips", name: "écriture des images et encodage", ms: 1000, clip: "S1" },
		{ at: at(8), surface: "mcp", actor: null, kind: "phase", tool: "video_render_clips", name: "capture des images", ms: 3000, clip: "S2" },
		{ at: at(9), surface: "mcp", actor: null, kind: "phase", tool: "video_render_clips", name: "écriture des images et encodage", ms: 1500, clip: "S2" },
		{ at: at(9), surface: "mcp", actor: null, kind: "phase", tool: "video_render_clips", name: "GPU : part entière, démarrage compris", ms: 7000, clip: "S3+S4" },
	];
	const md = journalReport(made, { slug: "x", timeZone: "UTC" }).markdown;
	assert.match(md, /### Phases des outils longs/);
	assert.match(md, /\| video_render_clips \| capture des images \| 2 \| 5 s \| 3 s \|/);
	assert.match(md, /Clip le plus long : S2, 4,5 s \(capture des images 3 s, écriture des images et encodage 1,5 s\)\./);
	assert.match(md, /Part GPU la plus longue : S3\+S4, 7 s\./);
	// the same episode worked on through MCP and in the Studio too: the three surfaces in one report
	const mcp = createJournalHook();
	mcp.setClient({ name: "codex", version: "1.0" });
	await mcp.wrap("video_check_shots", async () => ({ content: [{ type: "text", text: JSON.stringify({ ok: true, issues: ["S2 : sujet coupé"] }) }] }))({ slug, rootDir, set: "salon" });
	const five = scriptedSession(tools, "p22-five");
	await five.turn("Corrige S2.", [{ name: "video_stills", args: { slug, shots: ["S2"] } }, { name: "video_note", args: { slug, decision: "S2 recadré plus large", why: "la tête était coupée" } }], "S2 recadré.");
	await five.close();
	const report = writeJournalReport({ rootDir, slug, timeZone: "UTC" });
	if (process.env.P22_SHOW) writeFileSync(process.env.P22_SHOW, report.markdown);
	assert.ok(/### Phases des outils longs/.test(report.markdown) && /\| director \| 0 \| 0 ms \| 3 \|/.test(report.markdown) && /\| studio \| 1 \|/.test(report.markdown) && /\| mcp \| 1 \|/.test(report.markdown), "three surfaces and the phases in the episode's report");

	console.log("PASS verify-video-studio-p22 (Studio agent tools, answers and notes, director turns, project saves, render and master phases, report phases, never blocking, secrets)");
} finally {
	rmSync(rootDir, { recursive: true, force: true });
}
