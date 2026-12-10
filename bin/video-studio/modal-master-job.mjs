#!/usr/bin/env node
// Runs inside the Modal CPU-only `master` container: rewrites host-local audio/overlay paths to the
// container episode directory and executes masterEpisode() in place with the clips on the volume.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { masterEpisode } from "./master.mjs";

const jobPath = process.argv[2];
if (!jobPath) throw new Error("Usage: node modal-master-job.mjs <job.json>");
const job = JSON.parse(readFileSync(jobPath, "utf8"));
const epDir = join(job.rootDir, "episodes", job.slug);
const timelineFile = join(epDir, "timeline.json");

if (existsSync(timelineFile)) {
	const timeline = JSON.parse(readFileSync(timelineFile, "utf8"));
	if (timeline.audio && typeof timeline.audio === "object") {
		for (const key of ["voicePath", "sfxPath", "musicPath"]) {
			if (typeof timeline.audio[key] === "string" && timeline.audio[key]) {
				const local = join(epDir, "audio", basename(timeline.audio[key]));
				if (existsSync(local)) timeline.audio[key] = local;
			}
		}
	}
	writeFileSync(timelineFile, `${JSON.stringify(timeline, null, 2)}\n`, "utf8");
}

const ovManifest = join(epDir, "out", "overlays", "manifest.json");
if (existsSync(ovManifest)) {
	const ov = JSON.parse(readFileSync(ovManifest, "utf8"));
	for (const run of ov.runs ?? []) {
		if (typeof run?.dir === "string") run.dir = join(epDir, "out", "overlays", basename(run.dir));
	}
	writeFileSync(ovManifest, `${JSON.stringify(ov, null, 2)}\n`, "utf8");
}

const result = masterEpisode({
	slug: job.slug,
	rootDir: job.rootDir,
	subtitles: job.subtitles !== false,
	targetLufs: job.targetLufs ?? -14,
	truePeak: job.truePeak ?? -1.5,
});
process.stdout.write(`${JSON.stringify(result)}\n`);
