#!/usr/bin/env node
// p72: video_animate_shot goes to Modal CPU by default (no COZYCLAY_RENDER), like stills / clips / master.
// COZYCLAY_RENDER=local keeps it local; a Modal error fails clearly without local fallback; the journal keeps provider/warm/totalS.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, episodePaths, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { summarizeResult } from "../bin/video-studio/journal.mjs";

const root = mkdtempSync(join(tmpdir(), "cozyclay-p72-"));
try {
	const slug = "anim-p72";
	createEpisode({ rootDir: root, slug, title: "Anim p72", script: ["Léo salue la caméra doucement."] });
	await generateEpisodeVoice({ slug, rootDir: root, mock: true });
	const paths = episodePaths(slug, { rootDir: root });
	const ep = JSON.parse(readFileSync(paths.episodeFile, "utf8"));
	ep.sets = { salon: { name: "Salon", environment: "un salon simple", cast: "Léo" } };
	ep.shots = [{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", subject: "Léo", present: ["Léo"], action: "hoche la tête" }];
	ep.edit = [{ at: "start", shot: "S1" }];
	writeEpisode(slug, ep, { rootDir: root });
	planEpisode({ slug, rootDir: root });
	syncEpisodeScene({ slug, rootDir: root });
	const info = await lowvisSceneForShot({ slug, shotId: "S1", rootDir: root });
	const spec = { [info.scene.characters[0].id]: [[0, "idle", { over: 0 }]] };
	const run = (env, onModal) => animateEpisodeShot({ slug, shotId: "S1", spec, rootDir: root, env, onModal });

	// 1. Without COZYCLAY_RENDER: the fake Modal is called, the result carries provider/warm/totalS.
	let calls = 0;
	const fake = async (opts) => {
		calls += 1;
		const { createCompileTool } = await import("../src/lowvis/pi/compile-tool.mjs");
		const tool = createCompileTool({ name: opts.job.name, outDir: opts.outDir, clipFile: join(opts.outDir, "clip.json"), variant: opts.job.variant, figure: opts.job.figure, shapes: opts.job.shapes, bodies: opts.job.bodies, camera: null });
		return { ok: true, result: await tool.call({ scene: opts.job.scene, spec: opts.job.spec }), warm: false, compileS: 1.5, totalS: 9.5 };
	};
	const res = await run({}, fake);
	assert.equal(calls, 1, "no COZYCLAY_RENDER -> Modal");
	assert.equal(res.ok, true, res.text);
	assert.equal(res.provider, "modal-cpu");
	assert.equal(res.warm, false);
	const sum = summarizeResult(res);
	assert.equal(sum.provider, "modal-cpu");
	assert.equal(sum.warm, false);
	assert.equal(sum.totalS, 9.5);
	assert.equal(sum.compileS, 1.5);

	// 2. COZYCLAY_RENDER=local stays local.
	calls = 0;
	const local = await run({ COZYCLAY_RENDER: "local" }, async () => { calls += 1; throw new Error("no Modal"); });
	assert.equal(local.ok, true);
	assert.equal(calls, 0);
	assert.equal(local.provider, undefined);

	// 3. Modal error: clear error, no local fallback.
	calls = 0;
	await assert.rejects(
		() => run({}, async () => { calls += 1; throw Object.assign(new Error("Modal CPU container OOM"), { code: "MODAL_CALL_FAILED" }); }),
		(err) => err.code === "MODAL_CALL_FAILED" && /OOM/.test(err.message),
	);
	assert.equal(calls, 1);

	console.log("PASS verify-video-studio-p72 (animate on Modal by default, local override, clear error, journal keeps provider/warm/totalS)");
} finally {
	rmSync(root, { recursive: true, force: true });
}
