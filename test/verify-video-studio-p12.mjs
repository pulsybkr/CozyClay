#!/usr/bin/env node
// The director's readability checks: a dark shot (measured), a light that stops short of its target, a prop left as a
// primitive, a title card over the opening hook; the soft vignette; the final resolution carried from the launch.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DARK_LUMA, exposureIssues, meanLuma } from "../bin/video-studio/exposure.mjs";
import { lightGuide, lightIssues } from "../bin/video-studio/director-light.mjs";
import { propIssues } from "../bin/video-studio/director-props.mjs";
import { openingIssues } from "../bin/video-studio/video-cues.mjs";
import { joinPass } from "../bin/video-studio/master-fx.mjs";
import { clipLuma, liftFilter, shotLifts } from "../bin/video-studio/exposure-lift.mjs";
import { finishMessage, shootMessage } from "../bin/video-studio/director-messages.mjs";
import { summarizeView, viewFillIssues } from "../bin/video-studio/view-fill.mjs";
import { startDirector } from "../bin/video-studio/director.mjs";

const png = (color) => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=64x64`, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);

// 1. exposure: measured mean luma, a dark shot named, a lit one not
assert.ok(meanLuma(png("0x101010")) < 20 && meanLuma(png("0x909090")) > 120);
const dark = exposureIssues([{ id: "S1", png: png("0x181818") }, { id: "S2", png: png("0x8a8a8a") }]);
assert.equal(dark.length, 1);
assert.match(dark[0], /^S1 est trop sombre .*exposure/);
assert.ok(DARK_LUMA > 40 && DARK_LUMA < 90);

// 2. lights: a stage spot whose range barely reaches its mark is named; range 0 (no limit) and a long range are not
const spot = (name, range, aim) => ({ id: name, name, renderer: "light", x: 0, y: 3.5, z: 0, light: { type: "spot", range, aim } });
const lights = lightIssues({ objects: [spot("Poursuite", 4, { x: 0, y: 0.8, z: 0 }), spot("Libre", 0, { x: 0, y: 0, z: 0 }), spot("Longue", 12, { x: 0, y: 0, z: 0 }), { id: "lamp", renderer: "light", x: 0, y: 2.7, z: 0, light: { type: "point", range: 5 } }] });
assert.deepEqual(lights.length, 1);
assert.match(lights[0], /Poursuite.*range 5 ou 0/);
assert.match(lightGuide({ interior: true }), /range 0/);
assert.doesNotMatch(lightGuide({ interior: false }), /lumières pratiques/);

// 3. props: a primitive a motion made, or one an action names, is named; a wall the action names ("du plafond") is not
const scene = { objects: [
	{ id: "c1", name: "Telecommande", renderer: "cube", scaleX: 0.13, scaleY: 0.04, scaleZ: 0.08 },
	{ id: "s1", name: "Beignet_1", renderer: "sphere", scaleX: 0.17, scaleY: 0.17, scaleZ: 0.17, made: { by: "agent", prop: "Beignet_1" } },
	{ id: "w1", name: "Plafond", renderer: "cube", scaleX: 24, scaleY: 0.1, scaleZ: 16 },
	{ id: "m1", name: "Micro", renderer: "mesh", scaleX: 1, scaleY: 1, scaleZ: 1 },
] };
const props = propIssues(scene, [{ action: "serre la télécommande, la pluie tombe du plafond" }]);
assert.deepEqual(props.map((p) => p.match(/« (.+?) »/)[1]), ["Telecommande", "Beignet_1"]);
assert.match(shootMessage({ slug: "x", set: { name: "Salle", sceneId: "set-a" }, k: 1, n: 1, shots: [{ id: "S1", start: 0, end: 47, subject: "Lina", action: "prend le sac" }], frameCount: 48 }), /Avant l'appel à motion/);

// 4. the opening: a title card before 3 s is named, one after the hook is not
assert.equal(openingIssues({ fps: 24, overlays: [{ id: "ov01", type: "title", startFrame: 0 }, { id: "ov02", type: "chip", startFrame: 0 }] }).length, 1);
assert.equal(openingIssues({ fps: 24, overlays: [{ id: "ov01", type: "title", startFrame: 80 }] }).length, 0);

// 5. the finish: a soft vignette at the default, stronger as asked (it was inverted and dark)
const angle = (v) => Number(/vignette=angle=([\d.]+)/.exec(joinPass({ finish: { grain: 0, vignette: v } }, { width: 1080, height: 1920, fps: 24, durationSec: 4 }).output.join(" "))[1]);
assert.ok(angle(0.5) < 0.5 && angle(1) > angle(0.5), `vignette angles ${angle(0.5)} / ${angle(1)}`);

// 5b. the exposure floor: a dark shot is lifted by a gamma (black stays black), a bright one is not, finish false or lift false keeps it
assert.equal(liftFilter(120), null);
const lifted = /eq=gamma=([\d.]+)/.exec(liftFilter(45));
assert.ok(lifted && Number(lifted[1]) > 1.3 && Number(lifted[1]) <= 1.7, `lift ${lifted?.[1]}`);
assert.ok(Number(/gamma=([\d.]+)/.exec(liftFilter(80))[1]) < Number(lifted[1]));
const measured = [];
const lifts = shotLifts({ finish: { grain: 0.5, vignette: 0.5 } }, (s) => s, { measure: (s) => (measured.push(s), s === "S1" ? 40 : 120) });
assert.ok(lifts.get("S1") && lifts.get("S1") === lifts.get("S1") && lifts.get("S2") === null && measured.length === 2);
assert.equal(shotLifts({ finish: null }, (s) => s, { measure: () => 10 }).get("S1"), null);
assert.equal(shotLifts({ finish: { grain: 0.5, vignette: 0.5, lift: false } }, (s) => s, { measure: () => 10 }).get("S1"), null);
assert.equal(shotLifts({}, (s) => s, { measure: () => 10 }).get("S1") !== null, true, "the finish is on by default, its lift too");
const darkClip = join(mkdtempSync(join(tmpdir(), "cozyclay-p12-clip-")), "dark.mp4");
execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=0x202020:s=64x64:d=1:r=8", "-pix_fmt", "yuv420p", darkClip]);
assert.ok(clipLuma(darkClip) < 45);

// 5c. what a camera sees: shares by class, the bare wall located, floor and props are not "empty"
const ray = (cls, x = 0, z = 0, d = 5) => ({ cls, d, x, z });
const wallView = summarizeView({ rays: [...Array(7).fill(0).map((_, i) => ray("shell", i - 3, -8)), ray("floor"), ray("prop"), ray("character")] });
assert.equal(wallView.shell, 0.7);
assert.deepEqual(wallView.bare.x, [-3, 3]);
const looks = viewFillIssues([{ id: "S3", summary: wallView }, { id: "S4", summary: summarizeView({ rays: [ray("floor"), ray("prop"), ray("prop"), ray("shell")] }) }]);
assert.equal(looks.length, 1);
assert.match(looks[0], /^S3 regarde surtout du mur nu, 70 %.*x -3 à 3, z -8 à -8/);
assert.match(viewFillIssues([{ id: "S5", summary: summarizeView({ rays: [ray("void"), ray("void"), ray("shell"), ray("prop")] }) }])[0], /50 % de vide/);

// 6. the final resolution: chosen at the launch, asked of video_render_clips in the finish turn
const root = mkdtempSync(join(tmpdir(), "cozyclay-p12-"));
try {
	const director = startDirector({ rootDir: root, idea: "Un test", resolution: "4k" });
	assert.equal(director.input.resolution, "4k");
	assert.throws(() => startDirector({ rootDir: root, idea: "Un test", resolution: "8k" }), /Unsupported resolution/);
	assert.match(finishMessage({ slug: "x", resolution: "4k" }), /video_render_clips \{ slug: "x", resolution: "4k" \}/);
	assert.match(finishMessage({ slug: "x" }), /video_render_clips \{ slug: "x" \}/);
} finally {
	rmSync(root, { recursive: true, force: true });
}

console.log("verify-video-studio-p12: ok");
