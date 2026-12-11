#!/usr/bin/env node
// Long-lived GPU Chrome daemon started once per Modal container in @modal.enter().
// Keeps headless Chrome and the local dist/ server warm across calls (render_share, stills, motion_grid)
// and reuses an already-open (slug, projectHash) scene to cut warm-call latency.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { openHeadlessStudio } from "./headless-studio.mjs";
import { renderClipTasks, shotFraming } from "./clip-frames.mjs";
import { makeSlugTmpDir } from "./episode-io.mjs";
import { finishLookExpr } from "./finish-look.mjs";

const RENDERER_EXPR = `(() => { const gl = document.createElement("canvas").getContext("webgl2"); if (!gl) return "no webgl2";
	const info = gl.getExtension("WEBGL_debug_renderer_info"); return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); })()`;
const SOFTWARE_RE = /swiftshader|llvmpipe|software/i;

let studio = null;
let webgl = "";
let activeProjectKey = null;
let activeSceneId = null;
let activeLook = null; // the finish look expression the open project was put under (finish-look.mjs)

async function ensureStudio() {
	if (studio) return studio;
	studio = await openHeadlessStudio({ timeoutMs: 120_000, slug: "_modal-worker" });
	webgl = await studio.evaluate(RENDERER_EXPR);
	return studio;
}

async function ensureProject({ slug, projectHash, projectPath, occlusion = false, line = "color" }) {
	const key = `${slug || "_"}:${projectHash || projectPath}`, look = finishLookExpr({ occlusion, line });
	const warmProject = activeProjectKey === key && activeLook === look;
	if (!warmProject) {
		await studio.openProject(readFileSync(projectPath, "utf8"));
		await studio.evaluate(look);
		activeProjectKey = key;
		activeSceneId = null;
		activeLook = look;
	}
	return warmProject;
}

async function handle(req) {
	const t0 = Date.now();
	await ensureStudio();
	if (req.cmd === "probe") {
		return { ok: true, webgl, software: SOFTWARE_RE.test(webgl), totalS: (Date.now() - t0) / 1000 };
	}
	if (req.requireGpu !== false && SOFTWARE_RE.test(webgl)) {
		return { ok: false, error: `software WebGL renderer (${webgl}): no hardware GPU in container` };
	}
	if (req.cmd === "render_share") {
		const warmProject = await ensureProject({ slug: req.slug, projectHash: req.projectHash, projectPath: req.project, occlusion: req.occlusion, line: req.line ?? "color" });
		mkdirSync(req.outDir, { recursive: true });
		const scratch = makeSlugTmpDir(req.slug || "_modal", "job-");
		try {
			const tasks = req.tasks.map((task) => ({ ...task, outMp4: join(req.outDir, `${task.id}.mp4`) }));
			const started = Date.now();
			await renderClipTasks(studio, tasks, { fps: req.fps, captureOut: req.captureOut ?? null, scratch });
			activeSceneId = tasks.at(-1)?.sceneId ?? activeSceneId;
			const frames = tasks.reduce((n, task) => n + task.frameCount, 0);
			return { ok: true, webgl, frames, warmProject, renderS: (Date.now() - started) / 1000, totalS: (Date.now() - t0) / 1000 };
		} finally {
			rmSync(scratch, { recursive: true, force: true });
		}
	}
	if (req.cmd === "stills") {
		const warmProject = await ensureProject({ slug: req.slug, projectHash: req.projectHash, projectPath: req.project, occlusion: req.occlusion, line: req.line ?? "color" });
		mkdirSync(req.outDir, { recursive: true });
		const started = Date.now();
		for (const task of req.tasks) {
			if (activeSceneId !== task.sceneId) {
				await studio.switchScene(task.sceneId);
				activeSceneId = task.sceneId;
			}
			await studio.scrub(task.frame);
			const png = await studio.captureFraming(await shotFraming(studio, task.shotRow, task.frame), task.output);
			writeFileSync(join(req.outDir, `${task.id}.png`), png);
		}
		return { ok: true, webgl, count: req.tasks.length, warmProject, renderS: (Date.now() - started) / 1000, totalS: (Date.now() - t0) / 1000 };
	}
	if (req.cmd === "motion_grid_frames") {
		const warmProject = await ensureProject({ slug: req.slug, projectHash: req.projectHash, projectPath: req.project, occlusion: false });
		mkdirSync(req.outDir, { recursive: true });
		const started = Date.now();
		let frames = 0;
		for (const item of req.targets) {
			if (activeSceneId !== item.sceneId) {
				await studio.switchScene(item.sceneId);
				activeSceneId = item.sceneId;
			}
			for (const smp of item.samples) {
				await studio.scrub(smp.frame);
				const png = await studio.captureFraming(await shotFraming(studio, item.shotRow, smp.frame), req.captureOut);
				writeFileSync(join(req.outDir, `${item.id}_${smp.index}.png`), png);
				frames += 1;
			}
		}
		return { ok: true, webgl, frames, warmProject, renderS: (Date.now() - started) / 1000, totalS: (Date.now() - t0) / 1000 };
	}
	return { ok: false, error: `unknown modal-gpu-daemon command: ${req.cmd}` };
}

if (process.argv.includes("--probe")) {
	try {
		const res = await handle({ cmd: "probe" });
		process.stdout.write(`${JSON.stringify(res)}\n`);
	} catch (error) {
		process.stdout.write(`${JSON.stringify({ ok: false, error: String(error?.message || error) })}\n`);
		process.exitCode = 1;
	} finally {
		await studio?.close();
	}
} else {
	// SIGTERM (sent by gpu_daemon_link.py when a call is abandoned) exits through the process-guard hook that kills Chrome.
	process.once("SIGTERM", () => process.exit(143));
	await ensureStudio();
	process.stdout.write(`${JSON.stringify({ ready: true, webgl, software: SOFTWARE_RE.test(webgl) })}\n`);
	const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
	for await (const line of rl) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		if (trimmed === '{"cmd":"shutdown"}') break;
		let id = null; // every reply echoes its request id so the caller never takes a late reply for its own
		try {
			const req = JSON.parse(trimmed);
			id = req.id ?? null;
			process.stdout.write(`${JSON.stringify({ ...(await handle(req)), id })}\n`);
		} catch (error) {
			activeProjectKey = null;
			activeSceneId = null;
			process.stdout.write(`${JSON.stringify({ ok: false, error: String(error?.message || error), id })}\n`);
		}
	}
	await studio?.close();
}
