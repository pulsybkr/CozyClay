#!/usr/bin/env node
// Runs inside the Modal CPU-only `animate` container: compiles one lowvis shot spec and renders its PNG sheets.
import { mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createCompileTool } from "../../src/lowvis/pi/compile-tool.mjs";
import { shotCameraFor } from "../../src/lowvis/pi/sheet-camera.mjs";
import { sampleFraming } from "./clip-frames.mjs";

const jobPath = process.argv[2];
if (!jobPath) throw new Error("Usage: node modal-animate-job.mjs <job.json>");
const job = JSON.parse(readFileSync(jobPath, "utf8"));
mkdirSync(job.outDir, { recursive: true });
const clipFile = join(job.outDir, "clip.json");
const camera = job.shotRow ? shotCameraFor(job.shotRow, sampleFraming, job.aspect) : null;
const compileTool = createCompileTool({
	name: job.name,
	outDir: job.outDir,
	clipFile,
	variant: job.variant,
	figure: job.figure,
	shapes: job.shapes,
	bodies: job.bodies,
	camera,
});
const result = await compileTool.call({ scene: job.scene, spec: job.spec });
const files = (result.files ?? []).map((f) => basename(f));
process.stdout.write(`${JSON.stringify({
	ok: result.status === "ok",
	status: result.status,
	text: result.text ?? "",
	error: result.error ?? null,
	rows: result.rows ?? [],
	scene: result.scene ?? null,
	spec: result.spec ?? null,
	files,
})}\n`);
