#!/usr/bin/env node
// One cloud GPU's share of an episode's clips (modal_render.py runs it in its container; it also runs here, for a test):
//   node render-job.mjs <job.json>   job: { project, fps, captureOut, tasks: [{ id, sceneId, shotRow, startF, frameCount }], outDir, requireGpu }
//   node render-job.mjs --probe      the Studio opens empty and says which WebGL renderer draws it
// Prints one JSON line: { ok, webgl, frames, renderS, totalS }. A software renderer (SwiftShader, llvmpipe) refuses the
// job when requireGpu: a cloud GPU that draws on its CPU would be paid for nothing, ten times slower.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { makeSlugTmpDir } from "./episode-io.mjs";
import { finishLookExpr } from "./finish-look.mjs";
import { openHeadlessStudio } from "./headless-studio.mjs";
import { renderClipTasks } from "./clip-frames.mjs";

const RENDERER = `(() => { const gl = document.createElement("canvas").getContext("webgl2"); if (!gl) return "no webgl2";
	const info = gl.getExtension("WEBGL_debug_renderer_info"); return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); })()`;
const SOFTWARE = /swiftshader|llvmpipe|software/i;

const t0 = Date.now();
const arg = process.argv[2];
const job = arg === "--probe" ? null : JSON.parse(readFileSync(arg, "utf8"));
const studio = await openHeadlessStudio({ timeoutMs: 120_000, slug: job?.slug ?? null });
const scratch = makeSlugTmpDir(job?.slug ?? null, "job-");
try {
	const webgl = await studio.evaluate(RENDERER);
	if (!job) {
		console.log(JSON.stringify({ ok: true, webgl, software: SOFTWARE.test(webgl), totalS: (Date.now() - t0) / 1000 }));
	} else {
		if (job.requireGpu && SOFTWARE.test(webgl)) throw new Error(`software WebGL renderer (${webgl}): no GPU in this container`);
		await studio.openProject(readFileSync(job.project, "utf8"));
		await studio.evaluate(finishLookExpr({ occlusion: job.occlusion === true, line: job.line ?? "color" }));
		const tasks = job.tasks.map((task) => ({ ...task, outMp4: join(job.outDir, `${task.id}.mp4`) }));
		const started = Date.now();
		await renderClipTasks(studio, tasks, { fps: job.fps, captureOut: job.captureOut ?? null, scratch });
		const frames = tasks.reduce((n, task) => n + task.frameCount, 0);
		console.log(JSON.stringify({ ok: true, webgl, frames, renderS: (Date.now() - started) / 1000, totalS: (Date.now() - t0) / 1000 }));
	}
} finally {
	await studio.close();
	rmSync(scratch, { recursive: true, force: true });
}
