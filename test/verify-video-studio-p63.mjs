#!/usr/bin/env node
// Step 4 (p63): CPU-only Modal `master` function (segments, assembly, mixing, final MP4 in place with clips on volume;
// only the final MP4 returns). Verifies CPU-only contract (no GPU), modal-master-job.mjs execution, volume clip reuse,
// COZYCLAY_MODAL_CPU/MEMORY without GPU, stale-version block, clear Modal error without silent local fallback, and local override.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createEpisode, episodePaths, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { collectMasterInputs, masterEpisodeAuto, masterEpisodeOnModal } from "../bin/video-studio/modal-master.mjs";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const MASTER_JOB = join(REPO, "bin", "video-studio", "modal-master-job.mjs");
const root = mkdtempSync(join(tmpdir(), "cozyclay-p63-"));

try {
	// 1. Contract check: modal_app.py defines `master` as CPU-only (no gpu=), max_containers=MAX_MASTER (2), mounted volume
	const appPy = readFileSync(join(REPO, "bin", "video-studio", "modal_app.py"), "utf8");
	const masterMatch = /@app\.function\(([^)]+)\)\s*\ndef master\(/m.exec(appPy);
	assert.ok(masterMatch, "modal_app.py must define @app.function def master(...)");
	assert.match(masterMatch[1], /image=cpu_image/, "master uses cpu_image");
	assert.match(masterMatch[1], /max_containers=MAX_MASTER/, "master uses MAX_MASTER (2)");
	assert.match(masterMatch[1], /scaledown_window=SCALEDOWN_WINDOW/, "master uses SCALEDOWN_WINDOW (300)");
	assert.match(masterMatch[1], /min_containers=MIN_CONTAINERS/, "master uses MIN_CONTAINERS (0)");
	assert.match(masterMatch[1], /volumes=\{"\/cache": volume\}/, "master mounts cozyclay-render volume");
	assert.doesNotMatch(masterMatch[1], /\bgpu\s*=/, "master must be CPU-only (no gpu= parameter)");

	// 1b. A partial re-render leaves only its own shots in the new projectHash folder; the bridge uploads the other
	// clips to out/clips, and the master must keep them (a "clips" ignore at every depth dropped them: "clip missing S2").
	const stage = join(root, "stage");
	mkdirSync(join(stage, "scope", "out", "clips"), { recursive: true });
	mkdirSync(join(stage, "scope", "clips"), { recursive: true });
	mkdirSync(join(stage, "vol"), { recursive: true });
	writeFileSync(join(stage, "scope", "out", "clips", "S2.mp4"), "uploaded S2");
	writeFileSync(join(stage, "scope", "clips", "render-output.mp4"), "render folder");
	writeFileSync(join(stage, "scope", ".files.json"), "{}");
	writeFileSync(join(stage, "vol", "S13.mp4"), "volume S13");
	writeFileSync(join(stage, "vol", "S2.mp4"), "older volume S2");
	const stageCheck = spawnSync("python3", ["-c", `
import ast, os, pathlib, shutil
mod = ast.parse(pathlib.Path(${JSON.stringify(join(REPO, "bin", "video-studio", "modal_app.py"))}).read_text("utf-8"))
fn = next(n for n in mod.body if isinstance(n, ast.FunctionDef) and n.name == "_stage_master_episode")
ns = {"pathlib": pathlib, "shutil": shutil, "os": os}
exec(compile(ast.Module(body=[fn], type_ignores=[]), "modal_app.py", "exec"), ns)
st = pathlib.Path(${JSON.stringify(stage)})
ep = st / "work" / "episodes" / "x"
linked = ns["_stage_master_episode"](st / "scope", ep, st / "vol")
clips = ep / "out" / "clips"
assert (clips / "S2.mp4").read_text() == "uploaded S2", "the uploaded clip is kept and wins over the volume"
assert (clips / "S13.mp4").read_text() == "volume S13" and linked == 1
assert not (ep / "clips").exists() and not (ep / ".files.json").exists()
print("STAGE_OK")
`], { encoding: "utf8" });
	assert.equal(stageCheck.status, 0, stageCheck.stderr || stageCheck.stdout);
	assert.match(stageCheck.stdout, /STAGE_OK/);

	// Prepare a mini episode with mock voice + mock clips
	const slug = "master-s4";
	createEpisode({ rootDir: root, slug, title: "Master S4", script: ["Premier plan.", "Second plan."] });
	await generateEpisodeVoice({ slug, rootDir: root, mock: true });
	const paths = episodePaths(slug, { rootDir: root });
	const ep = JSON.parse(readFileSync(paths.episodeFile, "utf8"));
	ep.sets = { salon: { name: "Salon" } };
	ep.shots = [
		{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", action: "parle" },
		{ id: "S2", set: "salon", size: "CU", view: "front", move: "static", action: "regarde" },
	];
	ep.edit = [{ at: "start", shot: "S1" }, { at: "Second", shot: "S2" }];
	writeEpisode(slug, ep, { rootDir: root });
	planEpisode({ slug, rootDir: root });
	syncEpisodeScene({ slug, rootDir: root });
	await renderEpisodeClips({ slug, rootDir: root, mock: true, scale: 0.25 });

	// Record a synthetic clips volume projectHash in manifest.json (simulating clips already rendered by RenderShare on Modal)
	const manifestPath = join(paths.clipsDir, "manifest.json");
	const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
	manifest.lastRender = { ...(manifest.lastRender ?? {}), projectHash: "projhash1234567890ab" };
	writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

	const collected = collectMasterInputs(paths);
	assert.equal(collected.clipsProjectHash, "projhash1234567890ab", "collectMasterInputs picks up clips volume projectHash");
	assert.ok(collected.files["timeline.json"] && collected.files["audio/voice.wav"] && collected.clipFiles["out/clips/S1.mp4"]);

	// 2. Fake Modal bridge runs the real modal-master-job.mjs in a separate container root (rewriting host audio paths!)
	let capturedSpec = null;
	const fakeMasterBridge = async (args) => {
		const specPath = args[args.indexOf("--spec") + 1];
		capturedSpec = JSON.parse(readFileSync(specPath, "utf8"));
		const containerRoot = join(root, "container-work");
		rmSync(containerRoot, { recursive: true, force: true });
		const containerEp = join(containerRoot, "episodes", slug);
		mkdirSync(join(containerEp, "out", "clips"), { recursive: true });
		mkdirSync(join(containerEp, "audio"), { recursive: true });
		for (const [rel, src] of Object.entries({ ...capturedSpec.files, ...capturedSpec.clipFiles })) {
			const dst = join(containerEp, rel);
			mkdirSync(join(dst, ".."), { recursive: true });
			cpSync(src, dst);
		}
		const jobFile = join(containerRoot, "master-job.json");
		writeFileSync(jobFile, JSON.stringify({ rootDir: containerRoot, slug, ...capturedSpec.options }), "utf8");
		const worker = spawnSync(process.execPath, [MASTER_JOB, jobFile], { encoding: "utf8", timeout: 60_000 });
		assert.equal(worker.status, 0, `modal-master-job.mjs failed: ${worker.stderr}`);
		const result = JSON.parse(worker.stdout.trim().split("\n").pop());
		// Only the final MP4 and report come back to host paths
		cpSync(result.finalMp4, capturedSpec.outMp4);
		const report = JSON.parse(readFileSync(result.reportFile, "utf8"));
		return {
			code: 0, err: "",
			out: `RESULT ${JSON.stringify({ ok: true, result: { durationSec: result.durationSec, sizeMb: result.sizeMb }, report, reusedVolumeClips: 2, warm: true, masterS: 0.7, totalS: 0.9 })}\n`,
		};
	};

	const remoteRes = await masterEpisodeAuto({
		slug, rootDir: root, subtitles: false,
		env: { COZYCLAY_RENDER: "modal", COZYCLAY_MODAL_GPU: "T4", COZYCLAY_MODAL_CPU: "4", COZYCLAY_MODAL_MEMORY: "8192" },
		onModal: (opts) => masterEpisodeOnModal({ ...opts, run: fakeMasterBridge, version: "v-master-123" }),
	});
	assert.equal(remoteRes.ok, true);
	assert.equal(remoteRes.provider, "modal-cpu");
	assert.equal(remoteRes.warm, true);
	assert.equal(remoteRes.reusedVolumeClips, 2);
	assert.deepEqual(capturedSpec.resources, { cpu: 4, memory: 8192 }, "master is CPU-only: omits gpu even when COZYCLAY_MODAL_GPU is set");
	assert.equal(capturedSpec.clipsProjectHash, "projhash1234567890ab");
	assert.equal(capturedSpec.expectedVersion, "v-master-123");
	assert.ok(existsSync(paths.finalMp4) && statSync(paths.finalMp4).size > 0, "final MP4 returned and written");
	assert.ok(existsSync(paths.reportFile) && statSync(paths.reportFile).size > 0, "report.json returned and written");

	// 3. Stale version stops cleanly without running local master
	rmSync(paths.finalMp4, { force: true });
	const staleBridge = async () => ({
		code: 1, err: "",
		out: `RESULT ${JSON.stringify({ ok: false, code: "MODAL_VERSION_STALE", error: "Version Modal périmée : lance `node tools/modal-deploy.mjs`." })}\n`,
	});
	await assert.rejects(
		() => masterEpisodeAuto({
			slug, rootDir: root, subtitles: false, env: { COZYCLAY_RENDER: "modal" },
			onModal: (opts) => masterEpisodeOnModal({ ...opts, run: staleBridge, version: "v-old" }),
		}),
		(err) => err?.code === "MODAL_VERSION_STALE" && err.message.includes("node tools/modal-deploy.mjs") && /do not retry/i.test(err.message),
		"stale version must fail clearly without local fallback",
	);
	assert.equal(existsSync(paths.finalMp4), false, "no local MP4 built on stale version");

	// 4. Generic Modal error fails clearly without silent local fallback
	await assert.rejects(
		() => masterEpisodeAuto({
			slug, rootDir: root, subtitles: false, env: { COZYCLAY_RENDER: "modal" },
			onModal: (opts) => masterEpisodeOnModal({ ...opts, run: async () => ({ code: 1, out: "", err: "Modal ffmpeg timeout" }), version: "v-ok" }),
		}),
		(err) => err?.code === "MODAL_CALL_FAILED" && /Modal ffmpeg timeout/.test(err.message),
		"Modal failure must not fall back silently to local master",
	);
	assert.equal(existsSync(paths.finalMp4), false, "no local MP4 built on Modal error");

	// 5. COZYCLAY_RENDER=local runs local masterEpisode without touching Modal
	let modalCalls = 0;
	const localRes = await masterEpisodeAuto({
		slug, rootDir: root, subtitles: false, env: { COZYCLAY_RENDER: "local" },
		onModal: async () => { modalCalls += 1; throw new Error("should not call Modal"); },
	});
	assert.equal(localRes.ok, true);
	assert.equal(modalCalls, 0);
	assert.ok(existsSync(paths.finalMp4) && statSync(paths.finalMp4).size > 0, "COZYCLAY_RENDER=local builds MP4 locally");

	console.log("PASS verify-video-studio-p63 (CPU-only master on Modal, modal-master-job worker, volume clip reuse, cpu/memory without GPU, stale block, no silent fallback, local override)");
} finally {
	rmSync(root, { recursive: true, force: true });
}
