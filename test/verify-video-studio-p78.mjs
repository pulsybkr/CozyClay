#!/usr/bin/env node
// Lot V4 point 3 (p78): small readouts readable on a phone. In 9:16, tag, toast, chip and dial draw their main text at
// least MIN_TEXT_FRAC of the frame's height (they used to shrink to 0.8), stay inside the frame and above the captions,
// and 16:9 is unchanged. The dial of speed-pari (countdown 0 -> 45, suffix " jours") reads "41 jours", not "0:41".
import assert from "node:assert/strict";
import { describeFrame, frameSvg } from "../bin/video-studio/overlay-frame.mjs";
import { CAPTION_TOP, EDGE, MIN_TEXT_FRAC } from "../bin/video-studio/overlay-svg.mjs";

const ov = (id, type, props, position, frames = 48) => ({ id, type, startFrame: 0, endFrame: frames, durationFrames: frames, position, props });
const PORTRAIT = { width: 1080, height: 1920, fps: 24 };
const LANDSCAPE = { width: 1920, height: 1080, fps: 24 };
/** The element group's translate and scale, and the font sizes it draws. */
function layout(svg) {
	const g = /<g transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)"/.exec(svg);
	assert.ok(g, `an element group in ${svg.slice(0, 200)}`);
	return { cx: Number(g[1]), cy: Number(g[2]), k: Number(g[3]), fonts: [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1])) };
}

// 1. the speed-pari dial: a count with its unit, the word under the number
const dial = ov("ov02", "dial", { mode: "countdown", from: 0, to: 45, suffix: " jours" }, "top", 36);
const st = describeFrame([dial], 33)[0].state;
assert.equal(st.readout, "41 jours", "countdown 0 -> 45 with suffix \" jours\" reads 41 jours at 33/36");
assert.equal(st.main, "41");
const dialSvg = frameSvg([dial], 20, PORTRAIT);
assert.match(dialSvg, />\d+<\/text><text[^>]*>jours<\/text>/, "the number, then the unit under it");
assert.doesNotMatch(dialSvg, />\d:\d\d</, "never a clock reading");
assert.equal(describeFrame([ov("d", "dial", { mode: "countdown", from: 10, to: 0 }, "top", 240)], 24)[0].state.readout, "0:09", "without a suffix a countdown stays a clock");
assert.equal(describeFrame([ov("d", "dial", { mode: "stopwatch", from: 0, to: 60, suffix: " s", format: "clock" }, "top", 240)], 120)[0].state.readout, "0:30", "format clock keeps the clock");
assert.equal(describeFrame([ov("d", "dial", { mode: "battery" }, "top", 240)], 120)[0].state.readout, "50%", "battery unchanged");

// 2. minimum size in 9:16, proportional to the frame's height (the drawing space is 1920 high at any pixel size)
const minPx = MIN_TEXT_FRAC * 1920;
const cases = [
	["tag", ov("t", "tag", { text: "1 100 km" }, "top"), 56],
	["toast", ov("o", "toast", { text: "Les musiciens annulent !" }, "top"), 48],
	["chip", ov("c", "chip", { label: "ULTIMATUM", icon: "bolt" }, "top-left"), 44],
	["dial", dial, 62],
];
for (const [name, item, mainFont] of cases) {
	const portrait = layout(frameSvg([item], 20, PORTRAIT));
	assert.ok(portrait.fonts.includes(mainFont), `${name} draws its main text at ${mainFont} units (${portrait.fonts})`);
	assert.ok(mainFont * portrait.k >= minPx - 0.5, `${name}: main text ${(mainFont * portrait.k).toFixed(1)} px >= ${minPx.toFixed(1)} px of a 1920 px frame`);
	assert.ok(mainFont * portrait.k >= 1.3 * mainFont * 0.8, `${name}: at least 30 % larger than the old 0.8 scale`);
	assert.equal(layout(frameSvg([item], 20, { width: 540, height: 960, fps: 24 })).k, portrait.k, `${name}: same proportion at 540x960`);
	assert.ok(layout(frameSvg([item], 20, LANDSCAPE)).k <= 1.0001, `${name}: 16:9 keeps its own scale`);
}

// 3. stronger style: an opaque pill with an outline, thickened text
const tagSvg = frameSvg([cases[0][1]], 20, PORTRAIT);
assert.match(tagSvg, /opacity="0\.88" stroke="#F5ECDD" stroke-width="4"/, "the tag pill is opaque and outlined");
assert.match(tagSvg, /fill="#F5ECDD" stroke="#F5ECDD" stroke-width="1\.6"/, "the tag text is thickened");

// 4. above the captions in 9:16: a tag asked at the bottom is lifted over CAPTION_TOP
const low = layout(frameSvg([ov("b", "tag", { text: "1 100 km" }, "bottom")], 20, PORTRAIT));
assert.ok(low.cy + 46 * low.k <= CAPTION_TOP * 1920 + 0.5, `bottom of the tag ${(low.cy + 46 * low.k).toFixed(0)} <= ${CAPTION_TOP * 1920}`);
const land = layout(frameSvg([ov("b", "tag", { text: "1 100 km" }, "bottom")], 20, LANDSCAPE));
assert.equal(land.cy, 0.78 * 1080, "16:9 placement unchanged");

// 5. long texts stay in the frame: a long tag wraps (with its mark), a long chip label shrinks to the room left
const longTag = frameSvg([ov("l", "tag", { text: "PROTÉINES DE CONTREBANDE", mark: "x", markAt: 2 }, "top")], 20, PORTRAIT);
const lines = [...longTag.matchAll(/font-size="56"[^>]*>([^<]+)</g)].map((m) => m[1]);
assert.deepEqual(lines, ["PROTÉINES DE", "CONTREBANDE"], "the long tag wraps on two lines");
const lt = layout(longTag), pill = 12 * 34 + 70;
assert.ok(lt.cx - (pill / 2) * lt.k >= EDGE - 0.5 && lt.cx + (pill / 2 + 82) * lt.k <= 1080 - EDGE + 0.5, "the pill and its cross stay inside the frame");
const longChip = layout(frameSvg([ov("c", "chip", { label: "LE TEMPS EST SUSPENDU POUR TOUS", icon: "pause" }, "top-left")], 20, PORTRAIT));
const chipW = 136 + 31 * 32;
assert.ok(longChip.cx + (chipW - 30) * longChip.k <= 1080 - EDGE + 0.5, "a long chip label stays inside the frame");
const longToast = layout(frameSvg([ov("o", "toast", { text: "Trois jours plus tard, personne ne se souvient de rien du tout" }, "top")], 20, PORTRAIT));
assert.ok(longToast.k * 48 >= minPx - 0.5, "a long toast wraps rather than shrink");

console.log("PASS verify-video-studio-p78 (readouts readable in 9:16, above the captions, dial with a unit reads 41 jours)");
