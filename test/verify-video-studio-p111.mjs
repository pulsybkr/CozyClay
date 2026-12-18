#!/usr/bin/env node
// Storyboard: the asked page ("page N/M") and the overlay text on a graphics tile. Pillow is replaced by a python3 stub
// that records what the composer would draw, so the test runs on a workstation without Pillow.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { buildEpisodeStoryboard } from "../bin/video-studio/board.mjs";
import { graphicText } from "../bin/video-studio/board-text.mjs";
import { createEpisode, episodePaths } from "../bin/video-studio/episode.mjs";

const rootDir = mkdtempSync(join(tmpdir(), "cozyclay-board-"));
const bin = mkdtempSync(join(tmpdir(), "cozyclay-board-bin-"));
const log = join(bin, "sheets.jsonl");
writeFileSync(join(bin, "python3"), `#!/bin/sh\ncase "$2" in *cfg*) cat >> "${log}"; echo >> "${log}"; echo '{"width":1,"height":1,"tiles":1,"rows":1,"cols":1}';; *) exit 0;; esac\n`);
chmodSync(join(bin, "python3"), 0o755);
const path = process.env.PATH;
process.env.PATH = `${bin}${delimiter}${path}`;

try {
	createEpisode({ rootDir, slug: "pages", title: "Pages", script: ["Une phrase."] });
	const segments = Array.from({ length: 95 }, (_, i) => ({
		id: `s${i + 1}`, shot: `G${i + 1}`, kind: "screen", set: "main", cue: "start", subtitleText: "", startSec: i, endSec: i + 1, durationSec: 1, startFrame: i * 30, endFrame: (i + 1) * 30,
	}));
	const overlays = [
		{ id: "ov01", type: "screen", startFrame: 0, endFrame: 30, props: { lang: "fr", full: true, title: "Note finale", text: "17/20" } },
		{ id: "ov02", type: "paper", startFrame: 30, endFrame: 60, props: { lang: "fr", lines: ["Et ta sœur ?", "Elle ne répond pas."] } },
		{ id: "ov03", type: "screen", startFrame: 60, endFrame: 90, props: { lang: "fr", body: "mot ".repeat(120).trim() } },
	];
	const timeline = { slug: "pages", title: "Pages", aspect: "9:16", fps: 30, durationSec: 95, segments, shots: [], overlays, pace: { warnings: [] } };
	writeFileSync(episodePaths("pages", { rootDir }).timelineFile, JSON.stringify(timeline));
	const sheets = () => readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));

	// 1. page N/M: 95 tiles = 3 pages of 40; the asked page is the one to attach
	const p1 = buildEpisodeStoryboard({ slug: "pages", rootDir });
	assert.equal(p1.pageCount, 3);
	assert.equal(p1.page, 1);
	assert.equal(p1.pageNote.startsWith("page 1/3"), true, p1.pageNote);
	assert.match(p1.pageNote, /page: 2/);
	assert.equal(p1.pageFile, p1.storyboardFile);
	const p3 = buildEpisodeStoryboard({ slug: "pages", rootDir, page: 3 });
	assert.equal(p3.page, 3);
	assert.equal(p3.pageNote, "page 3/3");
	assert.match(p3.pageFile, /storyboard-p3\.jpg$/);
	assert.throws(() => buildEpisodeStoryboard({ slug: "pages", rootDir, page: 4 }), /page 4 does not exist.*3 page/);
	assert.equal(buildEpisodeStoryboard({ slug: "pages", rootDir, page: "x" }).page, 1, "an invalid page falls back to 1");

	// 2. a graphics tile carries the readable overlay text, cut cleanly when long
	const tiles = sheets()[0].tiles;
	assert.equal(tiles[0].graphic, "GRAPHIQUE · screen");
	assert.match(tiles[0].graphicText, /Note finale/);
	assert.match(tiles[0].graphicText, /17\/20/);
	assert.doesNotMatch(tiles[0].graphicText, /fr|true/, "lang and full are not text");
	assert.match(tiles[1].graphicText, /Et ta sœur \?.*Elle ne répond pas/);
	assert.ok(Array.from(tiles[2].graphicText).length <= 181 && tiles[2].graphicText.endsWith("…"), "a long text is truncated with an ellipsis");
	assert.equal(tiles[3].graphicText, "", "no overlay, no text");
	assert.equal(graphicText({ startFrame: 0, endFrame: 10 }, [{ on: "tv", startFrame: 0, endFrame: 10, props: { text: "sur un objet" } }]), "", "a screen on a 3D object is not on the graphics tile");
	console.log("verify-video-studio-p111: ok");
} finally {
	process.env.PATH = path;
	rmSync(rootDir, { recursive: true, force: true });
	rmSync(bin, { recursive: true, force: true });
}
