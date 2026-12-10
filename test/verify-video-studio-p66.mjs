#!/usr/bin/env node
// Lot B point 2 (p66): minimum reading duration for screen & paper overlays (3 words/s, 1.5s floor),
// enforced at resolveOverlays with required minimum duration in the error message.
// Replays the real xnlyioidv-e ov02 case (34 frames / 1.42s for 2 lines + text) as a small fixture.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MIN_READ_FLOOR_SEC, READ_WORDS_PER_SEC, countReadableWords, minReadDurationSec } from "../bin/video-studio/overlay-brands.mjs";
import { resolveOverlays } from "../bin/video-studio/overlay-cues.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";

const fps = 24;
const words = Array.from({ length: 20 }, (_, i) => ({ i, w: `mot${i}`, fs: i * 24, e: (i + 1) * 1.0 }));

// 1. Real case fixture from episodes/xnlyioidv-e (ov02 on graphic shot S8: frames 329..363 = 34 frames = 1.42s)
const xnlyOv02 = {
	type: "screen",
	at: "S8",
	device: "laptop",
	focus: "center",
	full: true,
	heart: 40000,
	lines: [
		"Le dessin de mon fils de 8 ans : Poulet Pané",
		"40 000 joueurs votent pour !",
	],
	text: "Forum Communauté · Fil viral",
	view: "page",
};

assert.equal(READ_WORDS_PER_SEC, 3);
assert.equal(MIN_READ_FLOOR_SEC, 1.5);
const ov02Words = countReadableWords(xnlyOv02);
const ov02MinSec = minReadDurationSec(xnlyOv02);
const ov02MinFrames = Math.round(ov02MinSec * fps);
assert.equal(ov02Words, 18, `xnlyioidv-e ov02 has 18 readable words (got ${ov02Words})`);
assert.equal(ov02MinSec, 6, `18 words at 3 words/s => 6.00s (got ${ov02MinSec})`);
assert.equal(ov02MinFrames, 144);

// Graphic shot S8 lasting only 34 frames (329..363) MUST be refused and state the required minimum duration
assert.throws(
	() => resolveOverlays([xnlyOv02], words, {
		fps, totalFrames: 598, shotStarts: { S8: 329 },
		segments: [{ kind: "screen", startFrame: 329, endFrame: 363 }],
	}),
	(err) => /1\.42s \(34 frames\)/.test(err.message) && /6\.00s \(144 frames/.test(err.message) && /18 words/.test(err.message),
	"xnlyioidv-e ov02 (34 frames) must be refused with the required minimum duration (6.00s / 144 frames)",
);

// Same ov02 passes when S8 lasts at least minFrames (144 frames)
const [acceptedOv02] = resolveOverlays([xnlyOv02], words, {
	fps, totalFrames: 600, shotStarts: { S8: 329 },
	segments: [{ kind: "screen", startFrame: 329, endFrame: 329 + ov02MinFrames }],
});
assert.equal(acceptedOv02.durationFrames, ov02MinFrames);

// Even 1 frame under minFrames is refused
assert.throws(
	() => resolveOverlays([xnlyOv02], words, {
		fps, totalFrames: 600, shotStarts: { S8: 329 },
		segments: [{ kind: "screen", startFrame: 329, endFrame: 329 + ov02MinFrames - 1 }],
	}),
	/6\.00s \(144 frames/,
);

// 2. Explicit dur, until, and totalFrames truncation are all checked for both screen and paper
const paperNote = { type: "paper", at: "f:0", style: "letter", title: "Cher Fortnite,", lines: ["Ajoutez un skin appelé Poulet Pané s'il vous plaît."] };
const noteMinSec = minReadDurationSec(paperNote); // 11 words => 3.67s
assert.equal(countReadableWords(paperNote), 11);
assert.equal(noteMinSec, 3.67);

assert.throws(
	() => resolveOverlays([{ ...paperNote, dur: 1.5 }], words, { fps, totalFrames: 480, shotStarts: {}, segments: [] }),
	/3\.67s \(88 frames/,
	"explicit short dur on paper must be refused",
);
assert.throws(
	() => resolveOverlays([{ ...paperNote, until: "f:40" }], words, { fps, totalFrames: 480, shotStarts: {}, segments: [] }),
	/3\.67s \(88 frames/,
	"explicit short until on paper must be refused",
);
assert.throws(
	() => resolveOverlays([{ ...paperNote, at: "f:450" }], words, { fps, totalFrames: 480, shotStarts: {}, segments: [] }),
	/3\.67s \(88 frames/,
	"overlay truncated by totalFrames below reading floor must be refused",
);

// Exact boundary: passing dur: minReadDurationSec(props) is accepted
const [exactPaper] = resolveOverlays([{ ...paperNote, dur: noteMinSec }], words, { fps, totalFrames: 480, shotStarts: {}, segments: [] });
assert.equal(exactPaper.durationFrames, Math.round(noteMinSec * fps));

// Omitting dur/until auto-sizes to minReadDurationSec and succeeds
const [autoPaper] = resolveOverlays([paperNote], words, { fps, totalFrames: 480, shotStarts: {}, segments: [] });
assert.equal(autoPaper.durationFrames, Math.round(noteMinSec * fps));

// 3. Floor check (1.5s) on short text & non-screen/paper overlays unaffected
assert.equal(minReadDurationSec({ text: "OK" }), 1.5);
assert.throws(
	() => resolveOverlays([{ type: "screen", at: "f:0", dur: 1.0, device: "phone", view: "lock", text: "OK" }], words, { fps, totalFrames: 240, shotStarts: {}, segments: [] }),
	/1\.50s \(36 frames/,
	"short screen text still respects 1.5s floor",
);
assert.doesNotThrow(() => resolveOverlays([
	{ type: "screen", at: "f:0", dur: 1.5, device: "phone", view: "lock", text: "OK" },
	{ type: "float", at: "f:0", dur: 0.8, text: "+40 000" },
	{ type: "rings", at: "f:0", dur: 0.5 },
	{ type: "toast", at: "f:0", dur: 1.0, text: "Bref" },
], words, { fps, totalFrames: 240, shotStarts: {}, segments: [] }));

// 4. Instructions reflect the 3 words/s rule on MCP manual, video_plan, and SKILL.md
for (const [name, src] of [
	["MCP manual", videoManual({ surface: "mcp" })],
	["mcp/video-studio.mjs", readFileSync("mcp/video-studio.mjs", "utf8")],
	["SKILL.md", readFileSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md", "utf8")],
]) {
	assert.match(src, /words\s*\/\s*3/i, `${name} must document words/3 reading time`);
}

console.log(`PASS verify-video-studio-p66 (xnlyioidv-e ov02 34f refused -> min ${ov02MinSec}s/${ov02MinFrames}f, paper/dur/until/truncation/floor checked)`);
