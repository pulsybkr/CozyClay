#!/usr/bin/env node
// Lot V3a: layers over the 3D picture, declared as grades: viewfinder, live, cctv, phone_frame (fx-layers.mjs, overlay-hud.mjs).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { compileFxPlan } from "../bin/video-studio/fx-spec.mjs";
import { layerOverlays, phoneScreen } from "../bin/video-studio/fx-layers.mjs";
import { buildSegmentFilters } from "../bin/video-studio/master-fx.mjs";
import { frameSvg } from "../bin/video-studio/overlay-frame.mjs";
import { drawnOverlays, overlayHash } from "../bin/video-studio/overlay-composite.mjs";

const FPS = 24;
const segs = ["S1", "S2", "S3"].map((shot, i) => ({ id: `seg0${i + 1}`, shot, index: i, startFrame: i * 48, endFrame: (i + 1) * 48, durationFrames: 48, durationSec: 2, startSec: i * 2, fromSec: 0 }));
const resolveFrame = (cue) => {
	const c = String(cue ?? "start");
	if (c === "start") return 0;
	if (c.startsWith("f:")) return Number(c.slice(2));
	const m = /^S(\d)(?:\+(\d+))?$/.exec(c);
	if (m) return (Number(m[1]) - 1) * 48 + Number(m[2] ?? 0);
	throw new Error(`cue ${c}`);
};
const plan = (grades, lang = "fr") => compileFxPlan({ episode: { grades, lang }, segments: segs, resolved: segs.map(() => ({ entry: {} })), shotMap: new Map(), fps: FPS, totalFrames: 144, resolveFrame });
const P = { width: 1080, height: 1920, fps: FPS };
const L = { width: 1920, height: 1080, fps: FPS };
const svgAt = (grades, frame, size = P) => frameSvg(layerOverlays(grades), frame, size);
const textYs = (svg) => [...svg.matchAll(/<text x="[^"]+" y="([^"]+)"/g)].map((m) => Number(m[1]));
const BRANDS = /tiktok|instagram|youtube|twitch|facebook|snapchat|iphone|apple|samsung/i;

// 1. viewfinder: REC that blinks, a timer from `start`, corner marks, battery; no picture change (the base grade stays)
const vf = plan([{ look: "viewfinder", shots: ["S2"], start: 12 }]).grades;
assert.equal(vf.length, 1);
assert.deepEqual([vf[0].look, vf[0].startFrame, vf[0].endFrame], ["viewfinder", 48, 96]);
assert.deepEqual(vf[0].layer, { rec: "REC", start: 12, battery: 78, clock: 0, p0: 0, p1: 1 });
const vfOn = svgAt(vf, 72), vfOff = svgAt(vf, 60);
assert.match(vfOn, />REC</);
assert.match(vfOn, />00:00:13</, "1 s into the layer, the timer reads start + 1");
assert.match(vfOn, /<circle[^>]+fill="#E5322D"/, "the REC dot is lit on the even half-seconds");
assert.doesNotMatch(vfOff, /fill="#E5322D"/, "and off on the odd ones");
assert.equal((vfOn.match(/<path d="M [^"]+ L [^"]+ L /g) ?? []).length, 4, "four corner marks");
assert.equal(svgAt(vf, 30), "", "nothing drawn outside the layer");
assert.doesNotMatch(svgAt(plan([{ look: "viewfinder", shots: ["S2"], battery: false }]).grades, 50), /rx="6"/, "battery: false hides the battery");
const vfFilters = buildSegmentFilters(segs[1], { grades: vf }, P);
assert.match(vfFilters, /eq=saturation=1\.22:contrast=1\.06/, "a viewfinder is no colour grade: the base grade stays");
assert.doesNotMatch(vfFilters, /vignette|noise=alls=16|split=2/);
assert.ok(textYs(vfOn).every((y) => y < 1920 * 0.72), "9:16: every text above the captions");

// 2. live: French pill, a viewer count that climbs across the whole entry; English defaults when the episode is in English
const lv = plan([{ look: "live", from: "S1", to: "S3", viewers: 900, viewersTo: 15000 }]).grades;
assert.equal(lv[0].layer.label, "EN DIRECT");
assert.match(svgAt(lv, 0), />EN DIRECT</);
assert.match(svgAt(lv, 0), />900</);
assert.match(svgAt(lv, 95), />14,9 k</, "the count climbs to viewersTo");
const lvEn = plan([{ look: "live", shots: ["S1"], viewers: 1240 }], "en").grades;
assert.match(svgAt(lvEn, 0), />LIVE</);
assert.match(svgAt(lvEn, 0), />1,240</);
assert.match(svgAt(plan([{ look: "live", shots: ["S1"] }]).grades, 0), />1 240</, "French thousands");
assert.match(svgAt(plan([{ look: "live", shots: ["S1"], label: "DIRECT" }]).grades, 0), />DIRECT</);
assert.throws(() => plan([{ look: "live", shots: ["S1"], viewers: -3 }]), /Grade "live": viewers must be a number from 0/);
assert.ok(textYs(svgAt(lv, 10)).every((y) => y < 1920 * 0.72));

// 3. cctv: drained, noisy picture with scan lines (timed like a grade), a running timestamp, a CAM label
const cc = plan([{ look: "cctv", shots: ["S3"], label: "CAM 07", date: "2026-12-18", time: "02:14" }]).grades;
assert.match(svgAt(cc, 96), />18\/12\/2026 02:14:00</);
assert.match(svgAt(cc, 96 + 48 - 1), />18\/12\/2026 02:14:01</);
assert.match(svgAt(cc, 100), />CAM 07</);
assert.match(svgAt(plan([{ look: "cctv", shots: ["S3"], date: "2026-12-18" }], "en").grades, 96), />12\/18\/2026 23:41:07</, "English date order, default time");
assert.match(svgAt(plan([{ look: "cctv", shots: ["S3"] }]).grades, 96), />CAM 02</, "default label");
const ccF = buildSegmentFilters(segs[2], { grades: cc }, P);
for (const f of ["eq=saturation=0.1:contrast=1.1", "noise=alls=16:allf=t+u", "drawgrid=x=iw*3:y=0:w=iw*8:h=4:t=1:c=black@0.18", "colorbalance=gs=0.03"]) assert.ok(ccF.includes(f), `cctv filter ${f}`);
assert.doesNotMatch(ccF, /vignette/);
const ccPart = buildSegmentFilters(segs[2], { grades: plan([{ look: "cctv", from: "S3+24", to: "f:144", strength: 0.5 }]).grades }, P);
assert.match(ccPart, /noise=alls=8:allf=t\+u:all_seed=29:enable='between\(t,1,2\)'/, "a cctv over part of a shot is timed, strength scales it");
assert.throws(() => plan([{ look: "cctv", shots: ["S3"], date: "18/12" }]), /Grade "cctv": date must be YYYY-MM-DD/);
assert.throws(() => plan([{ look: "cctv", shots: ["S3"], time: "25:00" }]), /Grade "cctv": time must be HH:MM/);

// 4. phone_frame: whole shots, the picture shrunk onto its own blur (or a flat colour), a phone body drawn around it
const ph = plan([{ look: "phone_frame", from: "f:50", to: "f:140" }]).grades;
assert.deepEqual(ph.map((g) => [g.startFrame, g.endFrame]), [[48, 96], [96, 144]], "snapped to the shots it covers at least half of");
assert.deepEqual(phoneScreen(1080, 1920, 0.74, (n) => Math.max(2, Math.round(n / 2) * 2)), { x: 140, y: 250, w: 800, h: 1420 });
const phF = buildSegmentFilters(segs[1], { grades: ph }, P);
assert.match(phF, /split=2\[lyA\]\[lyB\];\[lyB\]scale=136:240,gblur=sigma=3,scale=1080:1920:flags=bilinear\[lyBg\];\[lyA\]scale=800:1420:flags=bicubic\[lyFg\];\[lyBg\]\[lyFg\]overlay=140:250,/);
assert.ok(phF.indexOf("overlay=140:250") > phF.indexOf("eq=saturation=1.22"), "after the grade and the effects");
const phHex = plan([{ look: "phone_frame", shots: ["S1"], background: "#D8CFC4", scale: 0.6 }]).grades;
assert.match(buildSegmentFilters(segs[0], { grades: phHex }, L), /scale=1152:648:flags=bicubic,pad=1920:1080:384:216:color=0xd8cfc4/, "16:9: a landscape phone");
const phSvg = svgAt(ph, 60);
assert.match(phSvg, /fill-rule="evenodd"/, "the phone body has a hole for the picture");
assert.match(phSvg, /<circle cx="540" cy="/, "9:16: the camera dot on the top edge, centred");
assert.match(svgAt(phHex, 10, L), /<circle cx="[^"]+" cy="540"/, "16:9: on the side edge");
assert.throws(() => plan([{ look: "phone_frame", from: "f:40", to: "f:56" }]), /covers whole shots/);
assert.throws(() => plan([{ look: "phone_frame", shots: ["S1"], background: "red" }]), /background must be "blur"/);
assert.throws(() => plan([{ look: "phone_frame", shots: ["S1"], scale: 0.2 }]), /scale must be a number from 0.5 to 0.9/);
assert.equal(plan([{ look: "flashback", shots: ["S2"] }, { look: "phone_frame", shots: ["S2"] }]).grades.length, 2, "a colour grade and a layer may share frames");

// 5. errors: an unknown look names the layers too; two layers over the same frames
assert.throws(() => plan([{ look: "found_footage", shots: ["S1"] }]), /Unknown grade look "found_footage" \(expected power, .*neon; layers over the picture: viewfinder, live, cctv, phone_frame\)/);
assert.throws(() => plan([{ look: "viewfinder", from: "S1", to: "S3" }, { look: "cctv", shots: ["S2"] }]), /Grades "viewfinder" and "cctv" are both layers over frames 48-96: one layer at a time/);

// 6. the on-screen layer draws them (hash, so the frames are drawn again) and nothing else changes for a plain timeline
const base = { overlays: [{ id: "ov01", type: "toast", startFrame: 0, endFrame: 24, durationFrames: 24, props: { text: "x" } }], grades: plan([{ look: "warm", shots: ["S1"] }]).grades };
assert.deepEqual(drawnOverlays(base).map((o) => o.type), ["toast"]);
const withLayer = { ...base, grades: [...base.grades, ...cc] };
assert.deepEqual(drawnOverlays(withLayer).map((o) => o.type), ["toast", "hud"]);
assert.notEqual(overlayHash(drawnOverlays(withLayer), P), overlayHash(drawnOverlays(base), P));
for (const svg of [vfOn, svgAt(lv, 0), svgAt(cc, 96), phSvg]) assert.doesNotMatch(svg, BRANDS, "no brand name");
for (const svg of [svgAt(vf, 72, L), svgAt(lv, 0, L), svgAt(cc, 96, L)]) assert.ok(svg.includes('viewBox="0 0 1920 1080"') && textYs(svg).every((y) => y < 1080 * 0.93), "16:9 drawn in its own space");

// 7. a short ffmpeg render of a flat picture through the segment filters (these filters exist on this machine)
const pixelsOf = (vfChain, size, at) => {
	const buf = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=0x3366CC:s=${size.width}x${size.height}:r=24:d=2`, "-vf", `${vfChain},scale=in_color_matrix=bt709:in_range=tv,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "-"], { maxBuffer: 64 << 20 });
	return at.map(([x, y]) => { const i = (y * size.width + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; });
};
const S = { width: 540, height: 960, fps: FPS };
const [corner, middle] = pixelsOf(buildSegmentFilters({ ...segs[0], fromSec: 0 }, { grades: phHex, finish: false }, S), S, [[4, 4], [270, 480]]);
assert.ok(Math.abs(corner[0] - 0xd8) < 12 && Math.abs(corner[2] - 0xc4) < 12, `phone background colour at the corner (${corner})`);
assert.ok(middle[2] > middle[0] + 80, `the picture in the phone's screen (${middle})`);
const [blurCorner] = pixelsOf(buildSegmentFilters(segs[0], { grades: plan([{ look: "phone_frame", shots: ["S1"] }]).grades, finish: false }, S), S, [[4, 4]]);
assert.ok(blurCorner[2] > blurCorner[0] + 80, `blurred copy of the picture around the phone (${blurCorner})`);
const [grey] = pixelsOf(buildSegmentFilters(segs[2], { grades: cc, finish: false }, S), S, [[270, 481]]);
assert.ok(Math.max(...grey) - Math.min(...grey) < 60, `cctv drains the colour (${grey})`);
console.log("video-studio-p115 OK");
