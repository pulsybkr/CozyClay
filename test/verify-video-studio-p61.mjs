#!/usr/bin/env node
// Step 2 (p61): unified Modal app `cozyclay`, manual deploy CLI (`tools/modal-deploy.mjs`),
// content-based versioning, GPU T4 `render_share` + `stills` (video_stills & video_motion_grid),
// runtime resource sizing (COZYCLAY_MODAL_GPU/CPU/MEMORY), stale-version block, and clear errors
// with zero silent local fallback — all tested offline with a fake Modal bridge.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { computeModalVersion, MODAL_APP_NAME, MODAL_DEFAULTS, MODAL_DEPLOY_CMD } from "../bin/video-studio/modal-version.mjs";
import { modalResourceOptions, renderMotionGridOnModal, renderStillsOnModal } from "../bin/video-studio/modal-client.mjs";
import { renderOnModal } from "../bin/video-studio/render-remote.mjs";
import { renderEpisodeStills } from "../bin/video-studio/stills.mjs";
import { renderMotionGrid } from "../bin/video-studio/motiongrid.mjs";
import { createEpisode, episodePaths, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { runModalDeployCli } from "../tools/modal-deploy.mjs";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const root = mkdtempSync(join(tmpdir(), "cozyclay-p61-"));

try {
	// 1. Content-based version: ignores git/docs, changes when dist/code/lowvis/fonts change
	const fakeRepo = join(root, "repo");
	for (const d of ["dist/app", "bin/video-studio", "src/lowvis", "public/fonts", "docs/notes", ".git"]) {
		mkdirSync(join(fakeRepo, d), { recursive: true });
	}
	writeFileSync(join(fakeRepo, "dist/app/index.html"), "<html>v1</html>");
	writeFileSync(join(fakeRepo, "bin/video-studio/modal_app.py"), "# app v1\n");
	writeFileSync(join(fakeRepo, "src/lowvis/a.js"), "export const a = 1;\n");
	writeFileSync(join(fakeRepo, "public/fonts/f.woff2"), "font-v1");
	writeFileSync(join(fakeRepo, "docs/notes/note.md"), "doc v1\n");
	writeFileSync(join(fakeRepo, ".git/HEAD"), "ref: refs/heads/a\n");

	const v1 = computeModalVersion({ root: fakeRepo, env: {} });
	writeFileSync(join(fakeRepo, "docs/notes/note.md"), "doc v2 changed\n");
	writeFileSync(join(fakeRepo, ".git/HEAD"), "ref: refs/heads/b\n");
	const vAfterDocs = computeModalVersion({ root: fakeRepo, env: {} });
	assert.equal(vAfterDocs.version, v1.version, "docs and git HEAD changes must NOT change Modal version");

	writeFileSync(join(fakeRepo, "src/lowvis/a.js"), "export const a = 2;\n");
	const vAfterLowvis = computeModalVersion({ root: fakeRepo, env: {} });
	assert.notEqual(vAfterLowvis.version, v1.version, "src/lowvis change must change Modal version");

	writeFileSync(join(fakeRepo, "public/fonts/f.woff2"), "font-v2");
	const vAfterFont = computeModalVersion({ root: fakeRepo, env: {} });
	assert.notEqual(vAfterFont.version, vAfterLowvis.version, "font change must change Modal version");

	// 2. Contract check on modal_app.py and modal_bridge.py
	const appPy = readFileSync(join(REPO, "bin/video-studio/modal_app.py"), "utf8");
	const bridgePy = readFileSync(join(REPO, "bin/video-studio/modal_bridge.py"), "utf8");
	assert.match(appPy, /APP_NAME = "cozyclay"/);
	assert.match(appPy, /VOLUME_NAME = "cozyclay-render"/);
	assert.match(appPy, /SCALEDOWN_WINDOW = 300\b/);
	assert.match(appPy, /MIN_CONTAINERS = 0\b/);
	assert.match(appPy, /MAX_RENDER_SHARE = 3\b/);
	assert.match(appPy, /MAX_STILLS = 3\b/);
	assert.match(appPy, /MAX_ANIMATE = 4\b/);
	assert.match(appPy, /MAX_MASTER = 2\b/);
	assert.match(appPy, /@modal\.enter\(\)/);
	assert.match(appPy, /class RenderShare\(_GpuChromeWorker\)/);
	assert.match(appPy, /class Stills\(_GpuChromeWorker\)/);
	assert.doesNotMatch(appPy, /modal\.Secret|MODAL_TOKEN/, "no secrets embedded in Modal image");

	// every module a Modal entry point imports is shipped in the image (bin/video-studio/, src/ and the listed extra files)
	{
		const listed = (text, re) => [...(text.match(re)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
		const extraPy = listed(appPy, /for rel in \(([^)]*)\):/);
		const extraJs = listed(readFileSync(join(REPO, "bin/video-studio/modal-version.mjs"), "utf8"), /for \(const rel of \[([^\]]*)\]\)/);
		assert.ok(extraPy.length > 0, "modal_app.py lists its extra files");
		assert.deepEqual(extraJs, extraPy, "modal-version.mjs hashes the extra files modal_app.py ships");
		const shipped = (rel) => rel.startsWith("bin/video-studio/") || rel.startsWith("src/") || extraPy.includes(rel);
		const seen = new Set(), missing = [];
		const visit = (rel, from) => {
			if (seen.has(rel)) return;
			seen.add(rel);
			if (!shipped(rel)) { missing.push(`${rel} (imported by ${from})`); return; }
			const code = readFileSync(join(REPO, rel), "utf8");
			for (const m of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["'](\.{1,2}\/[^"']+)["']/gm)) {
				visit(join(rel, "..", m[1]).replace(/\\/g, "/"), rel);
			}
		};
		for (const entry of ["modal-gpu-daemon.mjs", "modal-animate-job.mjs", "modal-master-job.mjs", "render-job.mjs"]) visit(`bin/video-studio/${entry}`, "modal_app.py");
		assert.deepEqual(missing, [], "a module a Modal job imports is missing from the image");
		assert.ok(seen.size > 20, `the import walk reached the jobs' modules (${seen.size})`);
	}
	assert.match(bridgePy, /modal\.Cls\.from_name/);
	assert.match(bridgePy, /modal\.Function\.from_name/);
	assert.match(bridgePy, /update_autoscaler/);
	assert.match(bridgePy, /\/episodes\/\{slug\}\/\{scope_hash\}/);
	assert.doesNotMatch(bridgePy, /subprocess\.|["']run["']/, "bridge never spawns ephemeral modal run");
	assert.deepEqual(MODAL_DEFAULTS, { scaledownWindow: 300, minContainers: 0, maxContainers: { stills: 3, render_share: 3, animate: 4, master: 2 } });

	// 3. Runtime resource sizing via env (GPU only on GPU functions, CPU/memory on all)
	const sizingEnv = { COZYCLAY_MODAL_GPU: "L4", COZYCLAY_MODAL_CPU: "4", COZYCLAY_MODAL_MEMORY: "8192" };
	assert.deepEqual(modalResourceOptions("stills", sizingEnv), { gpu: "L4", cpu: 4, memory: 8192 });
	assert.deepEqual(modalResourceOptions("render_share", sizingEnv), { gpu: "L4", cpu: 4, memory: 8192 });
	assert.deepEqual(modalResourceOptions("animate", sizingEnv), { cpu: 4, memory: 8192 }, "animate is CPU-only: never passes gpu");
	assert.deepEqual(modalResourceOptions("master", sizingEnv), { cpu: 4, memory: 8192 }, "master is CPU-only: never passes gpu");

	// 4. tools/modal-deploy.mjs: deploy -> --check up-to-date -> --check stale -> --scale
	let deployedVersion = "";
	let deployCount = 0;
	const scaleCalls = [];
	const logs = [];
	let currentVersion = "aaaa1111bbbb2222cccc3333dddd4444";
	const fakeDeps = {
		computeVersion: () => ({ version: currentVersion, short: currentVersion.slice(0, 16), fileCount: 42, distDir: join(fakeRepo, "dist"), hasDist: true }),
		runDeploy: (env) => {
			deployCount += 1;
			assert.equal(env.COZYCLAY_MODAL_VERSION, currentVersion);
			return { code: 0, out: "Deployed cozyclay", err: "" };
		},
		callBridge: async (action, spec) => {
			if (action === "record-deploy") { deployedVersion = spec.version; return { ok: true, version: spec.version, deployedAt: "2026-12-10T17:00:00Z" }; }
			if (action === "check") return { ok: true, deployed: Boolean(deployedVersion), upToDate: deployedVersion === spec.localVersion, deployedVersion, localVersion: spec.localVersion, deployedAt: "2026-12-10T17:00:00Z" };
			if (action === "scale") { scaleCalls.push(spec); return { ok: true, app: MODAL_APP_NAME, fn: spec.fn, max_containers: spec.maxContainers, scaledown_window: spec.scaledownWindow }; }
			throw new Error(`unexpected action ${action}`);
		},
		log: (line) => logs.push(line),
		errLog: (line) => logs.push(`ERR:${line}`),
	};

	const depRes = await runModalDeployCli([], fakeDeps);
	assert.equal(depRes.code, 0);
	assert.equal(deployCount, 1);
	assert.equal(depRes.version, currentVersion);
	assert.equal(typeof depRes.durationS, "number");

	const checkOk = await runModalDeployCli(["--check"], fakeDeps);
	assert.equal(checkOk.code, 0);
	assert.equal(checkOk.upToDate, true);
	assert.equal(deployCount, 1, "--check never deploys");

	currentVersion = "ffff9999eeee8888dddd7777cccc6666";
	const checkStale = await runModalDeployCli(["--check"], fakeDeps);
	assert.equal(checkStale.code, 2);
	assert.equal(checkStale.upToDate, false);
	assert.equal(deployCount, 1, "stale --check never deploys");
	assert.ok(logs.at(-1).includes(MODAL_DEPLOY_CMD), "stale --check prints manual deploy command");

	const scaleRes = await runModalDeployCli(["--scale", "stills", "--max", "5", "--window", "180"], fakeDeps);
	assert.equal(scaleRes.code, 0);
	assert.equal(deployCount, 1, "--scale never redeploys");
	assert.deepEqual(scaleCalls[0], { fn: "stills", maxContainers: 5, scaledownWindow: 180, minContainers: null });
	assert.match(logs.at(-1), /redéploiement.*remet.*code/i, "--scale reports that a redeploy resets code defaults");

	// 5. Stale version & Modal error on renderOnModal / stills / motion_grid (no auto-deploy, no silent local fallback)
	const epRoot = join(root, "ep-work");
	const slug = "modal-s2";
	createEpisode({ rootDir: epRoot, slug, title: "Modal S2", script: ["Bonjour.", "Au revoir."] });
	await generateEpisodeVoice({ slug, rootDir: epRoot, mock: true });
	const paths = episodePaths(slug, { rootDir: epRoot });
	const ep = JSON.parse(readFileSync(paths.episodeFile, "utf8"));
	ep.sets = { salon: { name: "Salon" } };
	ep.shots = [{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", action: "parle" }];
	ep.edit = [{ at: "start", shot: "S1" }];
	writeEpisode(slug, ep, { rootDir: epRoot });
	planEpisode({ slug, rootDir: epRoot });
	syncEpisodeScene({ slug, rootDir: epRoot });

	// Stale version via bridge returns clear error without calling remote
	const staleBridge = async () => ({
		code: 1, err: "",
		out: `RESULT ${JSON.stringify({ ok: false, code: "MODAL_VERSION_STALE", error: "Version Modal périmée : lance `node tools/modal-deploy.mjs`." })}\n`,
	});
	await assert.rejects(
		() => renderStillsOnModal({ slug, projectFile: paths.projectFile, tasks: [{ shot: { id: "S1" }, scene: { id: "set-salon" }, frame: 0, output: { width: 64, height: 64 }, outPath: join(root, "s1.png") }], run: staleBridge, version: "abc" }),
		(err) => err?.code === "MODAL_VERSION_STALE" && err.message.includes("node tools/modal-deploy.mjs") && /do not retry/i.test(err.message),
		"stale version stops with MODAL_VERSION_STALE and deploy command",
	);

	// renderEpisodeStills and renderMotionGrid route to Modal when COZYCLAY_RENDER=modal, fail clearly on error without opening local Studio
	let localStudioOpens = 0;
	const spyStudio = async () => {
		localStudioOpens += 1;
		return { openProject: async () => {}, switchScene: async () => {}, scrub: async () => {}, evaluate: async () => ({ pos: { x: 0, y: 1.5, z: 3 }, yaw: 0, pitch: 0, fovDeg: 40 }), captureFraming: async () => Buffer.from("PNG"), close: async () => {} };
	};
	await assert.rejects(
		() => renderEpisodeStills({
			slug, rootDir: epRoot, force: true, env: { COZYCLAY_RENDER: "modal" }, openStudio: spyStudio,
			onModal: (opts) => renderStillsOnModal({ ...opts, run: async () => ({ code: 1, out: "", err: "Modal quota exceeded" }), version: "abc" }),
		}),
		(err) => err?.code === "MODAL_CALL_FAILED" && /Modal quota exceeded/.test(err.message),
		"video_stills throws clear Modal error without silent local fallback",
	);
	assert.equal(localStudioOpens, 0, "video_stills must never fall back silently to local Chrome");

	await assert.rejects(
		() => renderMotionGrid({
			slug, rootDir: epRoot, env: { COZYCLAY_RENDER: "modal" }, openStudio: spyStudio,
			onModal: (opts) => renderMotionGridOnModal({ ...opts, run: staleBridge, version: "abc" }),
		}),
		(err) => err?.code === "MODAL_VERSION_STALE" && err.message.includes("node tools/modal-deploy.mjs") && /do not retry/i.test(err.message),
		"video_motion_grid throws MODAL_VERSION_STALE without local Chrome fallback",
	);
	assert.equal(localStudioOpens, 0, "video_motion_grid must never fall back silently to local Chrome");

	// Success path for stills & motion_grid via fake Modal bridge (inspects spec passed to bridge)
	let capturedSpec = null;
	const okStillsBridge = async (args) => {
		const specPath = args[args.indexOf("--spec") + 1];
		capturedSpec = JSON.parse(readFileSync(specPath, "utf8"));
		for (const outPath of Object.values(capturedSpec.files)) writeFileSync(outPath, Buffer.from("FAKE_IMAGE"));
		return { code: 0, err: "", out: `RESULT ${JSON.stringify({ ok: true, done: Object.keys(capturedSpec.files), grids: Object.fromEntries(Object.keys(capturedSpec.files).map((k) => [k, { width: 100, height: 100, frames: 6 }])), warm: true, renderS: 0.4, totalS: 0.5 })}\n` };
	};
	const stillsOk = await renderEpisodeStills({
		slug, rootDir: epRoot, force: true, env: { COZYCLAY_RENDER: "modal", COZYCLAY_MODAL_GPU: "L4", COZYCLAY_MODAL_CPU: "2" }, openStudio: spyStudio,
		onModal: (opts) => renderStillsOnModal({ ...opts, run: okStillsBridge, version: "v-test-123" }),
	});
	assert.equal(stillsOk.ok, true);
	assert.equal(capturedSpec.slug, slug);
	assert.equal(capturedSpec.expectedVersion, "v-test-123");
	assert.deepEqual(capturedSpec.resources, { gpu: "L4", cpu: 2 });
	assert.equal(localStudioOpens, 0);

	const gridOk = await renderMotionGrid({
		slug, rootDir: epRoot, env: { COZYCLAY_RENDER: "modal" }, openStudio: spyStudio,
		onModal: (opts) => renderMotionGridOnModal({ ...opts, run: okStillsBridge, version: "v-test-123" }),
	});
	assert.equal(gridOk.ok, true);
	assert.equal(gridOk.warm, true);
	assert.equal(capturedSpec.payload.kind, "motion_grid");

	// renderOnModal sends expectedVersion + GPU/CPU/memory resources via bridge
	const clipRes = await renderOnModal({
		slug, projectFile: paths.projectFile, fps: 24, version: "v-test-123",
		env: { COZYCLAY_MODAL_GPU: "T4", COZYCLAY_MODAL_MEMORY: "4096" },
		tasks: [{ id: "S1", sceneId: "set-salon", frameCount: 10, startF: 0, shotRow: { cameraKeys: [] }, outMp4: join(root, "s1.mp4") }],
		run: async (args) => {
			capturedSpec = JSON.parse(readFileSync(args[args.indexOf("--spec") + 1], "utf8"));
			return { code: 0, err: "", out: `SHARE ${JSON.stringify({ ok: true, shots: ["S1"], renderS: 1.1, totalS: 1.5, warm: true })}\nRESULT ${JSON.stringify({ ok: true, done: ["S1"], failed: [] })}\n` };
		},
	});
	assert.equal(clipRes.ok, true);
	assert.deepEqual(capturedSpec.resources, { gpu: "T4", memory: 4096 });
	assert.equal(capturedSpec.expectedVersion, "v-test-123");
	// A stale deployment on the clip render tells the agent to stop and ask the human, not to call again
	const staleClips = await renderOnModal({
		slug, projectFile: paths.projectFile, fps: 24, version: "v-test-123", env: {},
		tasks: [{ id: "S1", sceneId: "set-salon", frameCount: 10, startF: 0, shotRow: { cameraKeys: [] }, outMp4: join(root, "s1.mp4") }],
		run: staleBridge,
	});
	assert.equal(staleClips.code, "MODAL_VERSION_STALE");
	assert.match(staleClips.error, /do not retry[\s\S]*node tools\/modal-deploy\.mjs/i, "video_render_clips says not to retry on a stale deployment");

	// COZYCLAY_RENDER=local stays local
	const localStills = await renderEpisodeStills({ slug, rootDir: epRoot, force: true, env: { COZYCLAY_RENDER: "local" }, openStudio: spyStudio });
	assert.equal(localStills.ok, true);
	assert.equal(localStudioOpens, 1, "COZYCLAY_RENDER=local uses local Studio");

	console.log("PASS verify-video-studio-p61 (content version, modal_app/bridge contract, GPU/CPU sizing, deploy/--check/--scale, stale block, no silent fallback, local override)");
} finally {
	rmSync(root, { recursive: true, force: true });
}
