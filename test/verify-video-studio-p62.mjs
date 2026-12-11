#!/usr/bin/env node
// Step 3 (p62): CPU-only Modal `animate` function (lowvis compilation + contact sheets for video_animate_shot).
// Verifies CPU-only contract (no GPU), modal-animate-job.mjs execution, COZYCLAY_MODAL_CPU/MEMORY without GPU,
// stale-version rejection, clear Modal error without silent local fallback, and COZYCLAY_RENDER=local local path.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createEpisode, episodePaths, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { compileShotOnModal } from "../bin/video-studio/modal-client.mjs";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const ANIMATE_JOB = join(REPO, "bin", "video-studio", "modal-animate-job.mjs");
const root = mkdtempSync(join(tmpdir(), "cozyclay-p62-"));

try {
	// 1. Contract check: modal_app.py defines `animate` as CPU-only (no gpu=), max_containers=MAX_ANIMATE
	const appPy = readFileSync(join(REPO, "bin", "video-studio", "modal_app.py"), "utf8");
	const animMatch = /@app\.function\(([^)]+)\)\s*\ndef animate\(/m.exec(appPy);
	assert.ok(animMatch, "modal_app.py must define @app.function def animate(...)");
	assert.match(animMatch[1], /image=cpu_image/, "animate uses cpu_image");
	assert.match(animMatch[1], /max_containers=MAX_ANIMATE/, "animate uses MAX_ANIMATE (4)");
	assert.match(animMatch[1], /scaledown_window=SCALEDOWN_WINDOW/, "animate uses SCALEDOWN_WINDOW (300)");
	assert.match(animMatch[1], /min_containers=MIN_CONTAINERS/, "animate uses MIN_CONTAINERS (0)");
	assert.doesNotMatch(animMatch[1], /\bgpu\s*=/, "animate must be CPU-only (no gpu= parameter)");

	// Prepare a tiny episode
	const slug = "anim-s3";
	createEpisode({ rootDir: root, slug, title: "Anim S3", script: ["Léo salue la caméra doucement."] });
	await generateEpisodeVoice({ slug, rootDir: root, mock: true });
	const paths = episodePaths(slug, { rootDir: root });
	const ep = JSON.parse(readFileSync(paths.episodeFile, "utf8"));
	ep.sets = { salon: { name: "Salon", environment: "un salon simple", cast: "Léo" } };
	ep.shots = [{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", subject: "Léo", present: ["Léo"], action: "hoche la tête" }];
	ep.edit = [{ at: "start", shot: "S1" }];
	writeEpisode(slug, ep, { rootDir: root });
	planEpisode({ slug, rootDir: root });
	syncEpisodeScene({ slug, rootDir: root });

	const shotInfo = await lowvisSceneForShot({ slug, shotId: "S1", rootDir: root });
	const actorId = shotInfo.scene.characters[0].id;
	const spec = { [actorId]: [[0, "idle", { over: 0 }], [Math.max(1, Math.floor(shotInfo.frameCount / 2)), "pose", { nod: 1 }]] };

	// 2. Fake Modal bridge executes real modal-animate-job.mjs (the exact container worker!) and inspects CPU-only resources
	let capturedSpec = null;
	const fakeAnimateBridge = async (args) => {
		const specPath = args[args.indexOf("--spec") + 1];
		capturedSpec = JSON.parse(readFileSync(specPath, "utf8"));
		mkdirSync(capturedSpec.outDir, { recursive: true });
		const jobFile = join(root, "worker-job.json");
		writeFileSync(jobFile, JSON.stringify({ ...capturedSpec.job, outDir: capturedSpec.outDir }), "utf8");
		const worker = spawnSync(process.execPath, [ANIMATE_JOB, jobFile], { encoding: "utf8", timeout: 60_000 });
		assert.equal(worker.status, 0, `modal-animate-job.mjs failed: ${worker.stderr}`);
		const report = JSON.parse(worker.stdout.trim().split("\n").pop());
		report.files = (report.files ?? []).map((f) => join(capturedSpec.outDir, f));
		return { code: 0, err: "", out: `RESULT ${JSON.stringify({ ok: true, result: report, warm: true, compileS: 0.4, totalS: 0.5 })}\n` };
	};

	const remoteRes = await animateEpisodeShot({
		slug, shotId: "S1", spec, rootDir: root,
		env: { COZYCLAY_RENDER: "modal", COZYCLAY_MODAL_GPU: "T4", COZYCLAY_MODAL_CPU: "4", COZYCLAY_MODAL_MEMORY: "4096" },
		onModal: (opts) => compileShotOnModal({ ...opts, run: fakeAnimateBridge, version: "v-anim-123" }),
	});
	assert.equal(remoteRes.ok, true, `remote animate failed: ${remoteRes.text ?? ""}`);
	assert.equal(remoteRes.provider, "modal-cpu");
	assert.equal(remoteRes.warm, true);
	assert.equal(remoteRes.installed, true);
	assert.deepEqual(capturedSpec.resources, { cpu: 4, memory: 4096 }, "CPU-only animate passes cpu/memory and omits gpu even when COZYCLAY_MODAL_GPU is set");
	assert.equal(capturedSpec.expectedVersion, "v-anim-123");
	assert.ok(existsSync(join(paths.dir, "motions", "S1.json")), "motions/S1.json written");
	assert.ok(existsSync(join(paths.dir, "motions", "S1", "clip.json")), "clip.json written");
	assert.ok(remoteRes.shotSheetFile && existsSync(remoteRes.shotSheetFile), "contact sheet PNG returned from worker");

	// 3. Stale version stops cleanly without compiling locally
	const staleBridge = async () => ({
		code: 1, err: "",
		out: `RESULT ${JSON.stringify({ ok: false, code: "MODAL_VERSION_STALE", error: "Version Modal périmée : lance `node tools/modal-deploy.mjs`." })}\n`,
	});
	await assert.rejects(
		() => animateEpisodeShot({
			slug, shotId: "S1", spec, rootDir: root, env: { COZYCLAY_RENDER: "modal" },
			onModal: (opts) => compileShotOnModal({ ...opts, run: staleBridge, version: "v-old" }),
		}),
		(err) => err?.code === "MODAL_VERSION_STALE" && err.message.includes("node tools/modal-deploy.mjs") && /do not retry/i.test(err.message),
		"stale version must fail clearly without local fallback",
	);

	// 4. Generic Modal error fails clearly without silent local fallback
	await assert.rejects(
		() => animateEpisodeShot({
			slug, shotId: "S1", spec, rootDir: root, env: { COZYCLAY_RENDER: "modal" },
			onModal: (opts) => compileShotOnModal({ ...opts, run: async () => ({ code: 1, out: "", err: "Modal CPU container OOM" }), version: "v-ok" }),
		}),
		(err) => err?.code === "MODAL_CALL_FAILED" && /Modal CPU container OOM/.test(err.message),
		"Modal failure must not fall back silently to local",
	);

	// 5. COZYCLAY_RENDER=local stays local and never calls onModal
	let modalCalls = 0;
	const localRes = await animateEpisodeShot({
		slug, shotId: "S1", spec, rootDir: root,
		env: { COZYCLAY_RENDER: "local" },
		onModal: async () => { modalCalls += 1; throw new Error("should not call Modal"); },
	});
	assert.equal(localRes.ok, true);
	assert.equal(modalCalls, 0, "COZYCLAY_RENDER=local compiles locally without touching Modal");

	console.log("PASS verify-video-studio-p62 (CPU-only animate on Modal, modal-animate-job worker, cpu/memory sizing without GPU, stale block, no silent fallback, local override)");
} finally {
	rmSync(root, { recursive: true, force: true });
}
