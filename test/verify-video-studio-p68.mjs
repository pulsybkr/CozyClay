#!/usr/bin/env node
// Lot B point 4 (p68): paper overlay defaults follow episode.lang (fr/en) with no invented score ("15 / 20"),
// plus end-to-end verification that the 2D overlay layer still composites into the final MP4 both locally and via fake Modal.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createEpisode, episodePaths, writeEpisode } from "../bin/video-studio/episode.mjs";
import { collectMasterInputs, masterEpisodeAuto, masterEpisodeOnModal } from "../bin/video-studio/modal-master.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { frameSvg } from "../bin/video-studio/overlay-frame.mjs";
import { paperSurfaceSvg } from "../bin/video-studio/overlay-paper.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const MASTER_JOB = join(REPO, "bin", "video-studio", "modal-master-job.mjs");
const meanRgb = (file, sec) => [...execFileSync("ffmpeg", ["-v", "error", "-ss", String(sec), "-i", file, "-frames:v", "1", "-vf", "format=rgb24,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer" })];

// 1. Standalone paperSurfaceSvg: no invented score ("15 / 20") and localized defaults (fr / en)
{
	const gradeFrNoScore = paperSurfaceSvg({ style: "grade", note: "Bien travaillé", lang: "fr" });
	assert.ok(!gradeFrNoScore.includes("15 / 20") && !gradeFrNoScore.includes("15/20"), "must never invent 15/20 when score/grade is absent");
	assert.ok(!gradeFrNoScore.includes('data-zone="paper-score"'), "no score badge rendered without score/grade");
	assert.ok(gradeFrNoScore.includes("Devoir surveillé"), "fr grade default subject");

	const gradeEnNoScore = paperSurfaceSvg({ style: "grade", note: "Good effort", lang: "en" });
	assert.ok(!gradeEnNoScore.includes("15 / 20") && !gradeEnNoScore.includes("Devoir surveillé"), "en grade has no French default and no invented score");
	assert.ok(gradeEnNoScore.includes("Exam paper"), "en grade default subject");

	const gradeExplicit = paperSurfaceSvg({ style: "grade", score: "18 / 20", lang: "fr" });
	assert.ok(gradeExplicit.includes('data-zone="paper-score"') && gradeExplicit.includes("18 / 20"), "explicit score is rendered");
	const gradeLetter = paperSurfaceSvg({ style: "grade", grade: "A+", lang: "en" });
	assert.ok(gradeLetter.includes('data-zone="paper-score"') && gradeLetter.includes("A+"), "explicit letter grade is rendered");

	const cardFr = paperSurfaceSvg({ style: "card", title: "Dr Patel", lang: "fr" });
	const cardEn = paperSurfaceSvg({ style: "card", title: "Dr Patel", lang: "en" });
	assert.ok(cardFr.includes("CARTE") && cardEn.includes("CARD") && !cardEn.includes("CARTE"), "card header follows lang");

	const posterFr = paperSurfaceSvg({ style: "poster", title: "Auditions", lang: "fr" });
	const posterEn = paperSurfaceSvg({ style: "poster", title: "Tryouts", lang: "en" });
	assert.ok(posterFr.includes("ANNONCE") && posterEn.includes("NOTICE") && !posterEn.includes("ANNONCE"), "poster header follows lang");

	// Options lang fallback works when props.lang is omitted
	assert.ok(paperSurfaceSvg({ style: "card", title: "Clinic" }, { lang: "en" }).includes("CARD"));
}

// 2. End-to-end episode.lang inheritance + local and fake Modal mastering with 2D overlay layer
const root = mkdtempSync(join(tmpdir(), "cozyclay-p68-"));
try {
	const slug = "paper-lang-master";
	createEpisode({
		rootDir: root, slug, title: "Paper Lang & Overlay Master", lang: "en", aspect: "9:16", fps: 24,
		script: [
			"Emma opens her exam sheet on the desk in silence.",
			"Then a new WhatsApp message lights up her phone screen.",
		],
	});
	await generateEpisodeVoice({ slug, rootDir: root, mock: true });
	const paths = episodePaths(slug, { rootDir: root });
	const ep = JSON.parse(readFileSync(paths.episodeFile, "utf8"));
	ep.finish = false; // exact RGB verification of composited overlay veil
	ep.sets = { room: { name: "Room" } };
	ep.shots = [
		{ id: "S1", set: "room", size: "MS", view: "front", move: "static", action: "looks at desk" },
		{ id: "S2", kind: "screen" },
	];
	ep.edit = [{ at: "start", shot: "S1" }, { at: "Then", shot: "S2" }];
	ep.overlays = [
		{ type: "paper", at: "start", dur: 2, style: "grade", note: "Keep going!" },
		{ type: "screen", at: "S2", device: "phone", view: "thread", app: "WhatsApp", title: "Julie", items: [{ from: "Julie", text: "Ready?" }] },
	];
	writeEpisode(slug, ep, { rootDir: root });

	const { timeline } = planEpisode({ slug, rootDir: root });
	assert.equal(timeline.lang, "en");
	assert.equal(timeline.overlays.length, 2);
	assert.equal(timeline.overlays[0].props.lang, "en", "paper overlay inherits episode.lang=en");
	assert.equal(timeline.overlays[1].props.lang, "en", "screen overlay inherits episode.lang=en");

	// Render SVGs from planned timeline overlays and verify English defaults + no invented 15/20
	const paperSvg = frameSvg(timeline.overlays, 12, { width: 1080, height: 1920, fps: 24 });
	assert.ok(paperSvg.includes("Exam paper") && !paperSvg.includes("Devoir surveillé") && !paperSvg.includes("15 / 20"), "planned en paper uses English default and no 15/20");
	const screenStart = timeline.overlays[1].startFrame;
	const screenSvg = frameSvg(timeline.overlays, screenStart + 12, { width: 1080, height: 1920, fps: 24 });
	assert.ok(screenSvg.includes('data-screen-style="messaging"') && screenSvg.includes("Today") && screenSvg.includes("online"), "planned en WhatsApp screen inherits English labels");

	// Render mock clips + mock overlay frames
	syncEpisodeScene({ slug, rootDir: root });
	const rendered = await renderEpisodeClips({ slug, rootDir: root, scale: 0.25, mock: true });
	assert.equal(rendered.overlays.count, 2);
	assert.ok(existsSync(join(paths.outDir, "overlays", "manifest.json")), "overlay manifest written");

	const collected = collectMasterInputs(paths);
	assert.ok(collected.files["out/overlays/manifest.json"], "collectMasterInputs includes overlay manifest for Modal");
	assert.ok(Object.keys(collected.files).some((k) => k.startsWith("out/overlays/run") && k.endsWith(".png")), "collectMasterInputs includes overlay PNG frames for Modal");

	const screenMidSec = (timeline.segments[1].startSec + timeline.segments[1].endSec) / 2;

	// 2a. Local master (COZYCLAY_RENDER=local): overlay composites over graphic base
	const localRes = await masterEpisodeAuto({ slug, rootDir: root, subtitles: false, env: { COZYCLAY_RENDER: "local" } });
	assert.equal(localRes.ok, true);
	assert.equal(localRes.overlayCount, 2, "local master reports both overlays");
	assert.ok(existsSync(paths.finalMp4) && statSync(paths.finalMp4).size > 1000);
	const [lr, , lb] = meanRgb(paths.finalMp4, screenMidSec);
	assert.ok(lr > 110 && lb < 45, `local master composites mock red overlay veil over dark graphic base (got rgb ${lr}, ${lb})`);

	// 2b. Fake Modal master (COZYCLAY_RENDER=modal -> modal-master-job.mjs in isolated container root)
	rmSync(paths.finalMp4, { force: true });
	let modalOverlayFiles = 0;
	const fakeModalBridge = async (args) => {
		const spec = JSON.parse(readFileSync(args[args.indexOf("--spec") + 1], "utf8"));
		modalOverlayFiles = Object.keys(spec.files).filter((k) => k.startsWith("out/overlays/")).length;
		const containerRoot = join(root, "modal-container");
		rmSync(containerRoot, { recursive: true, force: true });
		const containerEp = join(containerRoot, "episodes", slug);
		for (const [rel, src] of Object.entries({ ...spec.files, ...spec.clipFiles })) {
			const dst = join(containerEp, rel);
			mkdirSync(join(dst, ".."), { recursive: true });
			cpSync(src, dst);
		}
		const jobFile = join(containerRoot, "master-job.json");
		writeFileSync(jobFile, JSON.stringify({ rootDir: containerRoot, slug, ...spec.options }), "utf8");
		const worker = spawnSync(process.execPath, [MASTER_JOB, jobFile], { encoding: "utf8", timeout: 60_000 });
		assert.equal(worker.status, 0, `modal-master-job.mjs failed: ${worker.stderr}`);
		const res = JSON.parse(worker.stdout.trim().split("\n").pop());
		cpSync(res.finalMp4, spec.outMp4);
		const report = JSON.parse(readFileSync(res.reportFile, "utf8"));
		return { code: 0, err: "", out: `RESULT ${JSON.stringify({ ok: true, result: { durationSec: res.durationSec, sizeMb: res.sizeMb, overlayCount: report.overlayCount }, report, warm: true })}\n` };
	};

	const modalRes = await masterEpisodeAuto({
		slug, rootDir: root, subtitles: false,
		env: { COZYCLAY_RENDER: "modal" },
		onModal: (opts) => masterEpisodeOnModal({ ...opts, run: fakeModalBridge, version: "v-p68" }),
	});
	assert.equal(modalRes.ok, true);
	assert.equal(modalRes.provider, "modal-cpu");
	assert.equal(modalRes.overlayCount, 2, "fake Modal master reports both overlays");
	assert.ok(modalOverlayFiles >= 2, `fake Modal bridge received overlay manifest & frames (got ${modalOverlayFiles})`);
	assert.ok(existsSync(paths.finalMp4) && statSync(paths.finalMp4).size > 1000);
	const [mr, , mb] = meanRgb(paths.finalMp4, screenMidSec);
	assert.ok(mr > 110 && mb < 45, `fake Modal master composites mock red overlay veil over dark graphic base (got rgb ${mr}, ${mb})`);
} finally {
	rmSync(root, { recursive: true, force: true });
}

console.log("PASS verify-video-studio-p68 (paper lang fr/en, no invented 15/20, overlay layer verified in local & fake Modal master)");
