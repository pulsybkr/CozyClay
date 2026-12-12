#!/usr/bin/env node
// Lot 6 (Couleurs B): CIELAB colour fade check on wide/medium stills and final MP4 (color-fade.mjs, check-stills.mjs, master-luma.mjs).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	FADE_EXEMPT_LOOKS, FADE_SIZES, FADE_THRESHOLDS,
	colorFadeIssues, finalColor, framesColor, isFadeExempt, measureColorPng, measureColorRgb,
} from "../bin/video-studio/color-fade.mjs";
import { checkFrames, frameOf } from "../bin/video-studio/check-stills.mjs";
import { finalLight, lumaWarning } from "../bin/video-studio/master-luma.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p51-"));

/** Encode exact packed RGB24 stripes into a real PNG buffer via ffmpeg (no BT.601 conversion). */
function stripedPng(colors, w = 96, h = 96) {
	const raw = Buffer.alloc(w * h * 3);
	for (let y = 0; y < h; y += 1) {
		for (let x = 0; x < w; x += 1) {
			const [r, g, b] = colors[Math.floor((x * colors.length) / w)];
			const off = (y * w + x) * 3;
			raw[off] = r; raw[off + 1] = g; raw[off + 2] = b;
		}
	}
	return execFileSync("ffmpeg", ["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${w}x${h}`, "-i", "-", "-f", "image2pipe", "-vcodec", "png", "-"], { input: raw });
}

try {
	// 1. Constants & thresholds (exact audit § C.5 values)
	assert.deepEqual(FADE_SIZES, ["EWS", "WS", "MWS", "MS"]);
	assert.deepEqual(FADE_EXEMPT_LOOKS, ["noir", "dread", "flashback"]);
	assert.deepEqual(FADE_THRESHOLDS, { minChroma: 22, maxNeutral: 0.30, maxDominantHue: 0.90 });

	// 2. Real PNG CIELAB measurements: neutral gray, vivid multi-hue, monochrome orange
	const grayPng = stripedPng([[160, 160, 160]]);
	const vividPng = stripedPng([[217, 54, 68], [79, 157, 52], [58, 120, 214]]);
	const orangePng = stripedPng([[224, 122, 36]]);

	const mGray = measureColorPng(grayPng);
	assert.ok(mGray.meanChroma < 2, `neutral gray chroma ${mGray.meanChroma}`);
	assert.equal(mGray.neutralShare, 1, "neutral gray is 100 % neutral");
	assert.equal(mGray.dominantHueShare, 0, "pure neutral has 0 dominant hue share");

	const mVivid = measureColorPng(vividPng);
	assert.ok(mVivid.meanChroma > 35, `vivid multi-hue chroma ${mVivid.meanChroma}`);
	assert.equal(mVivid.neutralShare, 0, "vivid multi-hue has 0 % neutral");
	assert.ok(mVivid.dominantHueShare < 0.55, `vivid multi-hue dominant share ${mVivid.dominantHueShare}`);

	const mOrange = measureColorPng(orangePng);
	assert.ok(mOrange.meanChroma > 35, `monochrome orange chroma ${mOrange.meanChroma}`);
	assert.equal(mOrange.neutralShare, 0);
	assert.ok(mOrange.dominantHueShare > 0.90, `monochrome orange dominant share ${mOrange.dominantHueShare}`);

	assert.deepEqual(measureColorRgb(Buffer.alloc(0)), { meanChroma: 0, neutralShare: 0, dominantHueShare: 0, dominantHueDeg: 0 });

	// 3. colorFadeIssues: wide & medium flagged; close-ups skipped; 85 % hue passes, 95 % triggers; exempt looks skipped
	const sizeFrames = ["EWS", "WS", "MWS", "MS", "MCU", "CU", "ECU"].map((size, i) => ({ id: `S${i + 1}`, size, png: grayPng }));
	const sizeNotes = colorFadeIssues(sizeFrames);
	assert.deepEqual(sizeNotes.map((n) => n.split(" ")[0]), ["S1", "S2", "S3", "S4"], "only EWS/WS/MWS/MS are flagged, never MCU/CU/ECU");
	assert.match(sizeNotes[0], /0,25 à 0,50.*ambient au moins 0,4 à 0,5.*spot-light/s, "phrase recommends richer palette, neutral ambient and spot key");
	assert.doesNotMatch(sizeNotes[0], /vignette|plan serré|réduire les plans larges/i, "never suggests vignette or shrinking wide shots");

	const hueBoundary = colorFadeIssues([
		{ id: "H85", size: "WS", png: Buffer.from("85") },
		{ id: "H95", size: "WS", png: Buffer.from("95") },
	], {
		measure: (buf) => ({
			meanChroma: 28,
			neutralShare: 0.10,
			dominantHueShare: buf.toString() === "85" ? 0.85 : 0.95,
			dominantHueDeg: 45,
		}),
	});
	assert.deepEqual(hueBoundary.map((n) => n.split(" ")[0]), ["H95"], "dominant hue > 90 % triggers (85 % passes, 95 % fails)");
	assert.match(hueBoundary[0], /95 % sur une seule teinte/);

	assert.equal(isFadeExempt(["noir"]), true);
	assert.equal(isFadeExempt([{ look: "dread" }]), true);
	assert.equal(isFadeExempt("flashback"), true);
	assert.equal(isFadeExempt(["warm", "neon"]), false);

	const exemptNotes = colorFadeIssues([
		{ id: "N1", size: "WS", png: grayPng, looks: ["noir"] },
		{ id: "D1", size: "WS", png: grayPng, looks: ["dread"] },
		{ id: "F1", size: "MS", png: grayPng, looks: ["flashback"] },
		{ id: "W1", size: "WS", png: grayPng, looks: ["warm"] },
		{ id: "L1", size: "WS", png: grayPng },
	], { looksOf: (f) => (f.id === "L1" ? ["dread"] : []) });
	assert.deepEqual(exemptNotes.map((n) => n.split(" ")[0]), ["W1"], "noir, dread and flashback are exempt; warm is not");

	// 4. checkFrames integration: non-blocking notes, frameOf carries timeline looks
	const timelineForCheck = {
		segments: [
			{ id: "seg01", shot: "S1", startFrame: 0, endFrame: 24 },
			{ id: "seg02", shot: "S2", startFrame: 24, endFrame: 48, look: "noir" },
			{ id: "seg03", shot: "S3", startFrame: 48, endFrame: 72 },
		],
		grades: [{ look: "flashback", startFrame: 48, endFrame: 72, strength: 0.8 }],
	};
	const checked = await checkFrames([
		frameOf({ id: "S1", size: "WS" }, grayPng, timelineForCheck),
		frameOf({ id: "S2", size: "WS" }, grayPng, timelineForCheck),
		frameOf({ id: "S3", size: "MS" }, grayPng, timelineForCheck),
		frameOf({ id: "S4", size: "WS" }, vividPng, timelineForCheck),
		frameOf({ id: "S5", size: "CU" }, grayPng, timelineForCheck),
	], { judge: { env: { COZYCLAY_JUDGE: "off" } } });
	assert.deepEqual(checked.fix, [], "fade check is advisory (notes only, never fix)");
	assert.deepEqual(checked.notes.map((n) => n.split(" ")[0]), ["S1"], "S1 flagged; S2 noir & S3 flashback exempt; S4 vivid passes; S5 CU skipped");

	// 5. Real MP4 framesColor + finalColor + finalLight integration + updated ambient 0,4 à 0,5 wording
	const grayFile = join(tmpRoot, "gray.png");
	const vividFile = join(tmpRoot, "vivid.png");
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "png_pipe", "-i", "-", grayFile], { input: grayPng });
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "png_pipe", "-i", "-", vividFile], { input: vividPng });
	const video = join(tmpRoot, "four.mp4");
	execFileSync("ffmpeg", [
		"-y", "-v", "error",
		"-loop", "1", "-framerate", "24", "-t", "1", "-i", grayFile,
		"-loop", "1", "-framerate", "24", "-t", "1", "-i", vividFile,
		"-loop", "1", "-framerate", "24", "-t", "1", "-i", grayFile,
		"-loop", "1", "-framerate", "24", "-t", "1", "-i", grayFile,
		"-filter_complex", "[0:v][1:v][2:v][3:v]concat=n=4:v=1[v]",
		"-map", "[v]", "-pix_fmt", "yuv420p", video,
	]);
	const sampled = framesColor(video, [12, 36]);
	assert.ok(sampled[0].meanChroma < 3 && sampled[1].meanChroma > 30, `framesColor real MP4: ${JSON.stringify(sampled)}`);

	const tl = {
		fps: 24,
		shots: [
			{ id: "S1", size: "WS" },
			{ id: "S2", size: "WS" },
			{ id: "S3", size: "CU" },
			{ id: "S4", size: "MS" },
		],
		segments: [
			{ id: "seg01", shot: "S1", startFrame: 0, endFrame: 24 },
			{ id: "seg02", shot: "S2", startFrame: 24, endFrame: 48 },
			{ id: "seg03", shot: "S3", startFrame: 48, endFrame: 72 },
			{ id: "seg04", shot: "S4", startFrame: 72, endFrame: 96 },
		],
		grades: [{ look: "dread", startFrame: 72, endFrame: 96, strength: 0.7 }],
	};
	const fc = finalColor(video, tl);
	assert.equal(fc.finalColor.measured, true);
	assert.deepEqual(fc.finalColor.shots.map((s) => s.shot), ["S1", "S2", "S4"], "CU S3 skipped in finalColor");
	assert.equal(fc.finalColor.shots.find((s) => s.shot === "S4").deliberate, true, "dread shot marked deliberate");
	assert.deepEqual(fc.finalColor.fade.map((s) => s.shot), ["S1"], "only non-exempt faded wide shot S1 triggers alert");
	assert.match(fc.colorWarning, /^Attention : dans la vidéo finale, un plan large ou moyen paraît fade : S1 à /);
	assert.doesNotMatch(fc.colorWarning, /S2|S3|S4/);

	const fl = finalLight(video, tl);
	assert.equal(fl.finalLuma.measured, true);
	assert.equal(fl.finalColor.measured, true);
	assert.equal(fl.colorWarning, fc.colorWarning, "finalLight exposes finalColor and colorWarning");
	const darkWarn = lumaWarning({ measured: true, dark: [{ shot: "S1", sec: 0.5, luma: 30, grades: [], deliberate: false }] });
	assert.match(darkWarn, /ambient remonté à 0,9 à 1,4/, "master-luma raises a low ambient, never lowers it");
	assert.doesNotMatch(darkWarn, /0,4 à 0,5/);
	assert.doesNotMatch(darkWarn, /0,7 à 0,9/, "stale 0,7 à 0,9 wording removed");

	console.log("PASS verify-video-studio-p51 (CIELAB fade check on PNGs/MP4, size/hue/look rules, checkFrames & finalLight)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
