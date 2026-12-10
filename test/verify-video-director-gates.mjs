#!/usr/bin/env node
// The director's checks that hold: (1) a planned camera move a reframe left still is given back at render time, in memory
// only, and its old still clip is not served again; (2) a planned particle with no emitter in the set is a shoot defect;
// (3) the finish wants a music track (or sound.music === false) and a fresh, passing video_mixcheck, and the master warns
// when the mix fails; (4) the finish and the build get two correction turns; (5) the VRoid service is asked again, a creation never
// twice, and a service away is said at setup; (6) the director's last word is a report on disk and a sentence naming it.
// No real service: mock voice, mock clips, a fake fetch and a fake Modal runner.
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nextDirectorStep, readDirector, startDirector, writeDirector } from "../bin/video-studio/director.mjs";
import { episodeFacts, gate } from "../bin/video-studio/director-gate.mjs";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { renderOnModal } from "../bin/video-studio/render-remote.mjs";
import { masterEpisode, mixStatus } from "../bin/video-studio/master.mjs";
import { catalogLines, generateFigure, vroidAvailable } from "../bin/video-studio/vroid.mjs";
import { createVideoCastTool } from "../bin/agent/video-cast-tool.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-director-gates-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json"); // never the user's own choices
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
process.env.COZYCLAY_JUDGE = "off";
const later = (file, sec) => { const t = Date.now() / 1000 + sec; utimesSync(file, t, t); };

try {
	const slug = startDirector({ rootDir: tmpRoot, idea: "Une tasse qui fume", slug: "gates", mp4: true }).slug;
	assert.equal(slug, "gates");
	createEpisode({ rootDir: tmpRoot, slug, title: "Tasse", lang: "fr", aspect: "9:16", script: ["Léo pose sa tasse sur la table.", "La vapeur monte doucement dans le salon."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon", environment: "un salon chaleureux, un canapé vert, une table basse en bois et une lampe", cast: "Léo, 12 ans, sweat jaune" } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "MS", view: "front", move: "push", subject: "Léo", action: "pose la tasse sur la table", effects: [{ preset: "steam", at: 4, durationFrames: 20, target: "la tasse" }] },
		{ id: "S2", set: "salon", size: "CU", view: "front34L", move: "static", subject: "Léo", action: "regarde la vapeur" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "La", shot: "S2" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const paths = episodePaths(slug, { rootDir: tmpRoot });

	// 1. A planned move given back at render time, in memory: the project file is not written, the old still clip not reused.
	{
		const doc = JSON.parse(readFileSync(paths.projectFile, "utf8"));
		const row = doc.scenes.scenes.find((sc) => sc.id === "set-salon").shotDocument.shots.find((s) => s.id === "S1");
		row.cameraKeys = [row.cameraKeys[0]]; // a corrective reframe left one key: the push is gone from the project
		writeFileSync(paths.projectFile, JSON.stringify(doc), "utf8");
		const projectBytes = readFileSync(paths.projectFile, "utf8");
		const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
		const planned = structuredClone(timeline);
		timeline.shots.find((s) => s.id === "S1").move = "static";
		writeFileSync(paths.timelineFile, JSON.stringify(timeline), "utf8");
		const still = await renderEpisodeClips({ slug, rootDir: tmpRoot, mock: true, scale: 0.25 });
		assert.deepEqual(still.restoredMoves, [], "a shot planned still is left still");
		const stillHash = JSON.parse(readFileSync(join(paths.clipsDir, "manifest.json"), "utf8")).clips.S1.hash;
		writeFileSync(paths.timelineFile, JSON.stringify(planned), "utf8");
		const moved = await renderEpisodeClips({ slug, rootDir: tmpRoot, mock: true, scale: 0.25 });
		assert.deepEqual(moved.restoredMoves, ["S1"], "the push the plan asked for is given back");
		assert.ok(Array.isArray(moved.skippedMoves) && moved.skippedMoves.every((s) => s.id && s.why), "the shots left are listed with why");
		assert.equal(moved.clips.find((c) => c.shot === "S1").cached, false, "the still clip is not served for the moving shot");
		const manifest = JSON.parse(readFileSync(join(paths.clipsDir, "manifest.json"), "utf8"));
		assert.notEqual(manifest.clips.S1.hash, stillHash, "the clip's hash follows the restored keys");
		assert.deepEqual(manifest.moves.restored, ["S1"], "the last render's moves are kept for the director's report");
		assert.equal(readFileSync(paths.projectFile, "utf8"), projectBytes, "project.cclayproject is not written");
		// the cloud GPU gets the task's keys and its camera mode (a rail with keys is placed as the local render places it)
		let job = null;
		const run = async (args) => { job = JSON.parse(readFileSync(args[args.indexOf("--spec") + 1], "utf8")); return { code: 0, err: "", out: `RESULT ${JSON.stringify({ ok: true, done: ["S1"], failed: [] })}` }; };
		const keys = [{ frame: 0, framing: { pos: { x: 0, y: 1, z: 2 }, yaw: 0, pitch: 0, fovDeg: 40 } }, { frame: 9, framing: { pos: { x: 0, y: 1, z: 1 }, yaw: 0, pitch: 0, fovDeg: 40 } }];
		await renderOnModal({ projectFile: paths.projectFile, tasks: [{ id: "S1", sceneId: "set-salon", frameCount: 10, startF: 0, outMp4: join(tmpRoot, "S1.mp4"), shotRow: { cameraKeys: keys, camera: { mode: "rail" } } }], fps: 24, version: "v-test", env: {}, run });
		assert.deepEqual(job.shares[0].tasks[0].shotRow, { cameraKeys: keys, camera: { mode: "rail" } });
	}

	// 2. A planned particle with no emitter in the set is a shoot defect; an emitter of its preset answers it.
	{
		const shoot = { kind: "shoot", set: "salon" };
		const particles = (issues) => issues.filter((issue) => issue.includes("particule"));
		const missing = particles(gate(shoot, episodeFacts(slug, tmpRoot), null));
		assert.equal(missing.length, 1, "one defect for the one planned steam");
		assert.ok(missing[0].startsWith("S1") && missing[0].includes("steam") && missing[0].includes("sur la tasse") && missing[0].includes('object.add kind "effect"'), missing[0]);
		const doc = JSON.parse(readFileSync(paths.projectFile, "utf8"));
		const scene = doc.scenes.scenes.find((sc) => sc.id === "set-salon");
		scene.objects.push({ id: "fx-smoke", renderer: "effect", effect: { preset: "smoke" }, x: 0, y: 1, z: 0 });
		writeFileSync(paths.projectFile, JSON.stringify(doc), "utf8");
		assert.equal(particles(gate(shoot, episodeFacts(slug, tmpRoot), null)).length, 1, "an emitter of another preset does not count");
		scene.objects.push({ id: "fx-steam", renderer: "effect", effect: { preset: "steam" }, hidden: true, x: 0, y: 1, z: 0 });
		writeFileSync(paths.projectFile, JSON.stringify(doc), "utf8");
		assert.deepEqual(particles(gate(shoot, episodeFacts(slug, tmpRoot), null)), [], "a steam emitter (hidden outside its window) answers it");
	}

	// 2b. The shoot's room check frames with the episode's aspect: one high plunging camera in an 8 x 8 m room sees
	// ~20 % of the floor through a 9:16 frame (oversized room) but over 45 % through a 16:9 frame (no defect).
	{
		const projectBytes = readFileSync(paths.projectFile, "utf8"), timelineBytes = readFileSync(paths.timelineFile, "utf8");
		const doc = JSON.parse(projectBytes);
		const scene = doc.scenes.scenes.find((sc) => sc.id === "set-salon");
		const wall = (id, x, z, scaleX, scaleZ) => ({ id, renderer: "cube", x, y: 1.25, z, scaleX, scaleY: 2.5, scaleZ });
		scene.objects = [wall("w-n", 0, -4, 8, 0.2), wall("w-s", 0, 4, 8, 0.2), wall("w-e", 4, 0, 0.2, 8), wall("w-w", -4, 0, 0.2, 8), { id: "sofa", renderer: "cube", x: 0, y: 0.4, z: -2, scaleX: 2, scaleY: 0.8, scaleZ: 1 }];
		scene.stage.characters = [{ id: "a", x: -2.5, z: -2.5 }, { id: "b", x: 2.5, z: -2.5 }, { id: "c", x: 0, z: 2.5 }];
		const key = { frame: 0, framing: { pos: { x: 0, y: 2.5, z: 0.3 }, yaw: 0, pitch: -0.9, fovDeg: 75 } };
		for (const row of scene.shotDocument.shots) row.cameraKeys = [key];
		writeFileSync(paths.projectFile, JSON.stringify(doc), "utf8");
		const oversized = () => gate({ kind: "shoot", set: "salon" }, episodeFacts(slug, tmpRoot), null).filter((i) => i.startsWith("le décor fait"));
		assert.equal(oversized().length, 1, "9:16: the narrow frame leaves most of the room unseen");
		writeFileSync(paths.timelineFile, JSON.stringify({ ...JSON.parse(timelineBytes), aspect: "16:9" }), "utf8");
		assert.deepEqual(oversized(), [], "16:9: the same camera sees enough of the room");
		writeFileSync(paths.projectFile, projectBytes, "utf8");
		writeFileSync(paths.timelineFile, timelineBytes, "utf8");
	}

	// 3. The finish: a music track (or music === false) and a fresh video_mixcheck that passed. The master warns, never refuses.
	{
		const finish = (sentAt = null) => gate({ kind: "finish" }, episodeFacts(slug, tmpRoot), sentAt);
		mkdirSync(paths.outDir, { recursive: true });
		writeFileSync(paths.finalMp4, "mp4");
		copyFileSync(paths.voiceWav, paths.sfxWav);
		const mixFile = join(paths.outDir, "mixcheck.json");
		const writeMix = (report) => { writeFileSync(mixFile, JSON.stringify(report)); later(mixFile, 5); };
		let issues = finish();
		assert.ok(issues.some((i) => i.includes("aucune musique") && i.includes("sound.music.clip")), "no music: a defect");
		assert.ok(issues.some((i) => i.includes("video_mixcheck n'a pas été lancé")), "no mix check: a defect");
		const ep = readEpisode(slug, { rootDir: tmpRoot }).episode;
		ep.sound = { music: { clip: "doux", gain: 0.06 } };
		writeEpisode(slug, ep, { rootDir: tmpRoot });
		assert.ok(finish().some((i) => i.includes("pas mixée")), "a music planned but never mixed");
		ep.sound = { music: false };
		writeEpisode(slug, ep, { rootDir: tmpRoot });
		writeMix({ ok: true, flags: [] });
		assert.deepEqual(finish(), [], "music: false and a passing, fresh check: the finish passes");
		const flags = [{ timeSec: 2.4, shot: "S1", stem: "sfx" }, { timeSec: 2.6, shot: "S1", stem: "sfx" }, { timeSec: 4.1, shot: "S2", stem: "music" }];
		writeMix({ ok: false, flagCount: 3, flags });
		issues = finish();
		assert.equal(issues.length, 1);
		assert.ok(issues[0].includes("3 passages") && issues[0].includes("sfx : S1 à 2,4 s, 2,6 s") && issues[0].includes("music : S2 à 4,1 s") && issues[0].includes("baisse"), issues[0]);
		writeMix({ ok: true, flags: [] });
		later(paths.sfxWav, 60); // mixed again after the check
		assert.equal(mixStatus(paths).state, "stale");
		assert.ok(finish().some((i) => i.includes("date d'avant le dernier mixage")), "a check older than the mix: a defect");
		// the master makes the MP4 all the same, and says the mix failed
		writeMix({ ok: false, flagCount: 3, flags });
		later(mixFile, 120);
		const mastered = masterEpisode({ slug, rootDir: tmpRoot, subtitles: false });
		assert.equal(mastered.ok, true);
		assert.ok(mastered.mixWarning?.includes("en échec") && mastered.mixWarning.includes("sfx : S1"), `master warning: ${mastered.mixWarning}`);
		writeMix({ ok: true, flags: [] });
		later(mixFile, 180);
		assert.equal(masterEpisode({ slug, rootDir: tmpRoot, subtitles: false }).mixWarning, undefined, "a passing mix: no warning");
	}

	// 4. The finish gets two correction turns before what stays unmet goes to the notes; then the director is done.
	{
		const ep = readEpisode(slug, { rootDir: tmpRoot }).episode;
		delete ep.sound; // no music: the finish keeps a defect through every turn
		writeEpisode(slug, ep, { rootDir: tmpRoot });
		const state = readDirector({ slug, rootDir: tmpRoot });
		Object.assign(state, { steps: [{ id: "setup", kind: "setup" }, { id: "finish", kind: "finish" }], index: 1, pending: { id: "finish", fixes: 0, sentAt: new Date(Date.now() - 1000).toISOString() } });
		writeDirector(state, tmpRoot);
		const first = nextDirectorStep({ slug, rootDir: tmpRoot });
		assert.equal(first.step?.fix, true, "first correction");
		assert.ok(first.step.message.includes("aucune musique") && first.step.message.includes("video_mixcheck réponde ok"));
		const second = nextDirectorStep({ slug, rootDir: tmpRoot });
		assert.equal(second.step?.fix, true, "second correction for the finish");
		const done = nextDirectorStep({ slug, rootDir: tmpRoot });
		assert.equal(done.done, true);
		assert.ok(done.notes.some((note) => note.step === "finish" && note.issues.some((i) => i.includes("aucune musique"))), "what stayed unmet is noted");

		// 6. The report: on disk, per step, with the moves the render gave back and the shots no judge passed; one sentence names it.
		const report = join(paths.outDir, "director-report.md");
		assert.equal(done.report, report);
		assert.ok(existsSync(report), "out/director-report.md is written");
		const text = readFileSync(report, "utf8");
		assert.ok(text.includes("### Son et export MP4") && text.includes("aucune musique"), "the finish's unmet points, under its step");
		assert.ok(/redonnés au rendu[\s\S]*S1/.test(text), "the moves given back at render time");
		assert.ok(done.summary.includes(report) && done.summary.includes("non corrigé") && done.summary.includes("1 mouvement"), done.summary);
		assert.deepEqual(nextDirectorStep({ slug, rootDir: tmpRoot }).summary, done.summary, "a done director answers the same sentence");
	}

	// 4b. The build gets two correction turns too: the decor check never ran, so the defect stays through every turn.
	{
		const other = startDirector({ rootDir: tmpRoot, idea: "decor", slug: "gates-build", mp4: false }).slug;
		const st = readDirector({ slug: other, rootDir: tmpRoot });
		const p = episodePaths(other, { rootDir: tmpRoot });
		writeFileSync(p.timelineFile, readFileSync(paths.timelineFile));
		mkdirSync(join(p.dir, "out"), { recursive: true });
		copyFileSync(paths.projectFile, p.projectFile);
		Object.assign(st, { steps: [{ id: "setup", kind: "setup" }, { id: "build:salon", kind: "build", set: "salon" }, { id: "shoot:salon", kind: "shoot", set: "salon" }], index: 1, pending: { id: "build:salon", fixes: 0, sentAt: new Date(Date.now() - 1000).toISOString() } });
		writeDirector(st, tmpRoot);
		const first = nextDirectorStep({ slug: other, rootDir: tmpRoot });
		assert.equal(first.step?.fix, true, "first correction for the build");
		assert.ok(first.step.message.includes("decor: true"), "the unrun decor check is the defect sent");
		const second = nextDirectorStep({ slug: other, rootDir: tmpRoot });
		assert.equal(second.step?.fix, true, "second correction for the build");
		const next = nextDirectorStep({ slug: other, rootDir: tmpRoot });
		assert.equal(next.step?.id, "shoot:salon", "then the next step arrives");
		assert.equal(next.step.fix, false);
		assert.ok(readDirector({ slug: other, rootDir: tmpRoot }).notes.some((note) => note.step === "build:salon" && note.issues.some((i) => i.includes("decor: true"))), "what stayed unmet is noted");
	}

	// 6b. The unjudged shots of a set's last check reach the report.
	{
		const other = startDirector({ rootDir: tmpRoot, idea: "autre", slug: "gates-judge", mp4: false }).slug;
		const st = readDirector({ slug: other, rootDir: tmpRoot });
		const p = episodePaths(other, { rootDir: tmpRoot });
		// the same plan under another slug, with a check that left S2 unjudged
		mkdirSync(join(p.outDir, "checks"), { recursive: true });
		writeFileSync(p.timelineFile, readFileSync(paths.timelineFile));
		writeFileSync(join(p.outDir, "checks", "set-salon.json"), JSON.stringify({ at: new Date().toISOString(), shots: ["S1", "S2"], judged: "partiel", unjudged: [{ id: "S2", reason: "délai dépassé" }], fix: [] }));
		Object.assign(st, { steps: [{ id: "review", kind: "review" }], index: 1, pending: null });
		writeDirector(st, tmpRoot);
		const end = nextDirectorStep({ slug: other, rootDir: tmpRoot });
		const text = readFileSync(end.report, "utf8");
		assert.ok(text.includes("« Salon » : S2 (délai dépassé)"), text);
		assert.ok(end.summary.includes("1 plan(s) non jugé(s)") && end.summary.includes("Réalisation terminée"), end.summary);
	}

	// 5. VRoid: availability asked three times; a read once more after a 5xx; a creation never again after a 500, again
	// only when the connection was refused; the cast tool and the setup check say the service was away.
	{
		const refusedError = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
		let asks = 0;
		assert.equal(await vroidAvailable({ env: {}, pauseMs: 0, fetchImpl: async () => { asks += 1; if (asks < 2) throw refusedError(); return new Response("{}"); } }), true, "up at the second try");
		assert.equal(asks, 2);
		asks = 0;
		assert.equal(await vroidAvailable({ env: {}, pauseMs: 0, fetchImpl: async () => { asks += 1; throw refusedError(); } }), false);
		assert.equal(asks, 3, "three tries, then away");
		let reads = 0;
		const lines = await catalogLines("tops", { env: {}, pauseMs: 0, fetchImpl: async () => { reads += 1; return reads === 1 ? new Response("busy", { status: 503 }) : new Response(JSON.stringify([{ id: "t1", label: "Tee" }])); } });
		assert.deepEqual(lines, ["t1 | Tee"], "a read is asked again after a 5xx");
		const posts = [];
		const failing = async (url, init = {}) => { posts.push(init.method ?? "GET"); return new Response("Target crashed", { status: 500 }); };
		await assert.rejects(generateFigure({ name: "Léo", recipe: {} }, { env: {}, pauseMs: 0, fetchImpl: failing }), /HTTP 500/);
		assert.deepEqual(posts, ["POST"], "a creation answered 500 is not sent again");
		posts.length = 0;
		const refusedOnce = async (url, init = {}) => {
			posts.push(`${init.method ?? "GET"} ${new URL(url).pathname}`);
			if (posts.length === 1) throw refusedError();
			if (new URL(url).pathname === "/api/characters") return new Response(JSON.stringify({ id: "leo" }), { status: 201 });
			return new Response("x", { status: 404 });
		};
		await assert.rejects(generateFigure({ name: "Léo", recipe: {} }, { env: {}, pauseMs: 0, fetchImpl: refusedOnce }), /download\.vrm: HTTP 404/);
		assert.deepEqual(posts.slice(0, 2), ["POST /api/characters", "POST /api/characters"], "a refused connection made nothing: asked again once");
		// the cast tool says the service is away (COZYCLAY_VROID=off: no network), and the setup check says it too
		process.env.COZYCLAY_VROID = "off";
		const tool = createVideoCastTool({ fn: (name, description, props, required, handler) => ({ name, handler }), rootDir: tmpRoot });
		const answer = await tool.handler({ slug });
		assert.equal(answer.reason, "vroid_unavailable");
		assert.ok(answer.note.includes("n'a pas répondu") && answer.note.includes("Dis-le à l'utilisateur"), answer.note);
		delete process.env.COZYCLAY_VROID;
		const setup = gate({ kind: "setup" }, episodeFacts(slug, tmpRoot), null);
		assert.ok(setup.some((i) => i.includes("VRoid n'a pas répondu") && i.includes("Léo")), "a service away is said at setup, not passed in silence");
		process.env.COZYCLAY_VROID = "off";
		assert.ok(!gate({ kind: "setup" }, episodeFacts(slug, tmpRoot), null).some((i) => i.includes("VRoid")), "COZYCLAY_VROID=off: the cast is off on purpose");
		delete process.env.COZYCLAY_VROID;
	}

	console.log("verify-video-director-gates: ok");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
