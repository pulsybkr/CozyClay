#!/usr/bin/env node
// The on-screen layer (bin/video-studio/overlay-*.mjs): cue resolution of `overlays`, the pure frame description, the
// SVG of a frame (French accents, no randomness), and the master's composite over a mock overlay stream + a
// pure-graphics shot. No Chrome here: the Chrome renderer is proved by hand; this drives everything around it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { masterEpisode } from "../bin/video-studio/master.mjs";
import { activeRuns, resolveOverlays } from "../bin/video-studio/overlay-cues.mjs";
import { describeFrame, drawingSpace, frameSvg } from "../bin/video-studio/overlay-frame.mjs";
import { overlayEditArgs } from "../bin/video-studio/overlay-composite.mjs";

const words = ["Imagine", "un", "monde", "sans", "énergie", "mais", "soudain", "tout", "repart"].map((w, i) => ({ i, w, fs: i * 12, e: (i + 1) * 0.5 }));
const ctx = { fps: 24, totalFrames: 240, segments: [], shotStarts: { S2: 48, G1: 96 } };
const resolve = (entries, extra = {}) => resolveOverlays(entries, words, { ...ctx, ...extra });

// 1. cues resolve like edit cues: words, occurrences, frames, seconds, shot starts; until by cue, "+N" after the start, or dur
{
	const [a, b, c, d, e] = resolve([
		{ type: "chip", at: "énergie", until: "+30", label: "Pouvoir" },
		{ type: "toast", at: "s:2", dur: 1, text: "OK" },
		{ type: "title", at: "f:0", until: "S2", props: { line1: "Et si", line2: "tout repartait ?" } },
		{ type: "gauge", at: "S2+6", label: "Énergie", position: "bottom-right" },
		{ type: "float", at: "w:7", text: "+1", position: { x: 0.3, y: 0.6 } },
	]);
	assert.equal(a.startFrame, 48); assert.equal(a.endFrame, 78); assert.equal(a.props.label, "Pouvoir");
	assert.equal(b.startFrame, 48); assert.equal(b.endFrame, 72);
	assert.equal(c.startFrame, 0); assert.equal(c.endFrame, 48); assert.equal(c.props.line1, "Et si");
	assert.equal(d.startFrame, 54); assert.equal(d.endFrame, 54 + Math.round(3.5 * 24)); assert.equal(d.position, "bottom-right");
	assert.equal(e.startFrame, 84); assert.deepEqual(e.position, { x: 0.3, y: 0.6 });
	assert.deepEqual(resolve([{ type: "toast", at: "f:200", dur: 9, text: "fin" }])[0].endFrame, 240, "an overlay never runs past the video");
	assert.deepEqual(activeRuns(resolve([{ type: "toast", at: "f:0", dur: 1, text: "a" }, { type: "toast", at: "f:26", dur: 1, text: "b" }, { type: "toast", at: "f:100", dur: 1, text: "c" }])), [{ start: 0, end: 50 }, { start: 100, end: 124 }]);
	assert.throws(() => resolve([{ type: "speech-bubble", at: "f:0" }]), /unknown type "speech-bubble"/);
	assert.throws(() => resolve([{ type: "toast", at: "f:0", position: "middle-ish" }]), /unknown position/);
	assert.throws(() => resolve([{ type: "toast", at: "f:30", until: "f:10" }]), /not after its start/);
	assert.throws(() => resolve([{ type: "chip", at: "inconnu" }]), /did not match/);
	// a schematic cued to a graphics shot lasts as long as the shot
	const seg = { kind: "schematic", startFrame: 96, endFrame: 168 };
	assert.equal(resolve([{ type: "schematic", at: "G1", items: [] }], { segments: [seg] })[0].endFrame, 168);
}

// 2. the frame description: the same numbers every time, each element's state at a frame
{
	const ov = resolve([
		{ type: "title", at: "f:0", dur: 3, line1: "Et si tu pouvais", line2: "remonter le temps ?", accent: "temps" },
		{ type: "dial", at: "f:0", dur: 10, mode: "countdown", from: 10, to: 0 },
		{ type: "gauge", at: "f:0", dur: 4, label: "Énergie", from: 0.1, to: 0.9 },
		{ type: "tag", at: "f:0", dur: 3, text: "x10", mark: "check" },
		{ type: "float", at: "f:0", dur: 3, text: "+1" },
		{ type: "toast", at: "f:0", dur: 2, text: "COPIÉ" },
		{ type: "rings", at: "f:0", dur: 1 },
		{ type: "marquee", at: "f:0", dur: 3, label: "Cible" },
		{ type: "chip", at: "f:0", dur: 3, label: "Rembobiner", icon: "rewind" },
		{ type: "schematic", at: "f:0", dur: 5, items: [{ k: "count", x: 0.5, y: 0.5, to: 1250000, dur: 2, suffix: " kWh" }, { k: "icon", icon: "wind", x: 0.3, y: 0.3, on: 1 }, { k: "arrow", from: [0.1, 0.1], to: [0.4, 0.1], at: 0.5 }] },
	]);
	const at = (f) => Object.fromEntries(describeFrame(ov, f, { fps: 24 }).map((p) => [p.type, p.state]));
	assert.deepEqual(at(40), at(40), "pure: same frame, same description");
	assert.deepEqual(describeFrame(ov, 700, { fps: 24 }), [], "nothing before or after");
	assert.equal(describeFrame(ov, 0, { fps: 24 })[0].type, "schematic", "full-frame sheets are drawn first (under the rest)");
	const s0 = at(0), s24 = at(24), s60 = at(60);
	assert.equal(s0.title.line2, 0); assert.ok(at(14).title.line2 > 0.99); assert.ok(at(40).title.pulse > 1.1, "the accent word pulses from frame 34");
	assert.equal(at(48).title.pulse, 1);
	assert.equal(s0.dial.readout, "0:10"); assert.equal(s24.dial.readout, "0:09"); assert.ok(s60.dial.p < s24.dial.p, "a countdown ring drains");
	assert.ok(s0.gauge.p <= 0.11 && s60.gauge.p > 0.85 && s60.gauge.alarm, "the gauge fills and turns red past 80%");
	assert.equal(s0.tag.markP, 0); assert.equal(s24.tag.markP, 1);
	assert.equal(s24.float.alive, true); assert.equal(s60.float.alive, false, "a floating label lives 24 frames");
	assert.equal(s24.toast.phase, "hold"); assert.equal(at(46).toast.phase, "out");
	assert.equal(s0.rings.alive, true); assert.equal(s60.rings, undefined);
	assert.equal(s0.marquee.draw, 0); assert.equal(s24.marquee.draw, 1); assert.notEqual(at(30).marquee.ants, at(31).marquee.ants, "marching ants");
	assert.equal(s0.chip.label, "REMBOBINER");
	const sch = (f) => at(f).schematic.items;
	assert.equal(sch(0)[0].shown, false); assert.equal(sch(24)[0].value > 0, true);
	assert.equal(sch(24)[0].text.endsWith(" kWh"), true);
	assert.equal(sch(100)[0].text, "1 250 000 kWh", "a count lands on its number, thousands spaced");
	assert.equal(sch(0)[1].shown, false); assert.equal(sch(30)[1].on, 0); assert.equal(sch(50)[1].on, 1, "an icon lights at its on time"); assert.equal(sch(6)[2].shown, false); assert.equal(sch(24)[2].shown, true);
	// 12 fps video: the animation clock stays in 24 fps frames (frame 12 at 12 fps is 1 s: the dial is at 9)
	assert.equal(describeFrame(ov.map((o) => ({ ...o, startFrame: 0, endFrame: 120, durationFrames: 120 })), 12, { fps: 12 }).find((p) => p.type === "dial").state.readout, "0:09");

	// the SVG: accents survive, caps are French, nothing random, two sizes of one format share one drawing space
	const origRandom = Math.random;
	Math.random = () => { throw new Error("Math.random is banned in the overlay layer"); };
	try {
		const svg = frameSvg(ov, 30, { width: 1920, height: 1080, fps: 24 });
		assert.equal(svg, frameSvg(ov, 30, { width: 1920, height: 1080, fps: 24 }));
		assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 1920 1080" width="1920" height="1080">/);
		assert.match(svg, /ÉNERGIE/); assert.match(svg, /COPIÉ/); assert.match(svg, /REMONTER<\/tspan>.*TEMPS/);
		assert.match(frameSvg(ov, 30, { width: 540, height: 960, fps: 24 }), /viewBox="0 0 1080 1920" width="540" height="960"/);
		assert.equal(frameSvg(ov, 900, { width: 1920, height: 1080 }), "");
		const evil = frameSvg(resolve([{ type: "toast", at: "f:0", dur: 2, text: "<script>&\"" }]), 10, { width: 1920, height: 1080, fps: 24 });
		assert.ok(!evil.includes("<script>") && evil.includes("&lt;script&gt;&amp;&quot;"), "text is escaped");
	} finally { Math.random = origRandom; }
	assert.deepEqual(drawingSpace(3840, 2160), { W: 1920, H: 1080, portrait: false, u: 1 });
}

// 3. the master: plan with a pure-graphics shot and overlays, mock clips (+ mock overlay stream), composite and mix
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p10-"));
const mean = (file, t) => execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", "format=rgb24,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer" });
try {
	createEpisode({ rootDir: tmpRoot, slug: "p10-overlays", title: "Surcouche", lang: "fr", aspect: "16:9", script: ["Imagine un monde sans énergie.", "Mais soudain tout repart dans un grand bruit.", "Voici comment ça marche vraiment."] });
	await generateEpisodeVoice({ slug: "p10-overlays", rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode("p10-overlays", { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [{ id: "S1", set: "salon", size: "WS", view: "front" }, { id: "S2", set: "salon", size: "CU", view: "low" }, { id: "G1", kind: "schematic" }];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "soudain", shot: "S2" }, { at: "Voici", shot: "G1" }];
	episode.overlays = [
		{ type: "title", at: "start", dur: 2, line1: "Et si", line2: "tout s'arrêtait ?", accent: "arrêtait" },
		{ type: "chip", at: "soudain", dur: 1.5, label: "Redémarrage", icon: "bolt" },
		{ type: "schematic", at: "G1", title: "Fig. 1", items: [{ k: "label", x: 0.5, y: 0.4, text: "Réseau" }] },
	];
	episode.finish = false; // exact colours below: the film finish (grain) is checked on its own after
	writeEpisode("p10-overlays", episode, { rootDir: tmpRoot });
	const { timeline } = planEpisode({ slug: "p10-overlays", rootDir: tmpRoot });
	assert.deepEqual(timeline.shots.map((s) => s.id), ["S1", "S2"], "a graphics shot has no 3D clip to make");
	assert.deepEqual(timeline.segments.map((s) => s.kind), [null, null, "schematic"]);
	assert.equal(timeline.overlays.length, 3);
	const g = timeline.segments[2];
	assert.equal(timeline.overlays[2].startFrame, g.startFrame); assert.equal(timeline.overlays[2].endFrame, g.endFrame);

	syncEpisodeScene({ slug: "p10-overlays", rootDir: tmpRoot });
	const rendered = await renderEpisodeClips({ slug: "p10-overlays", rootDir: tmpRoot, scale: 0.25, mock: true });
	assert.deepEqual(rendered.clips.map((c) => c.shot), ["S1", "S2"]);
	assert.equal(rendered.overlays.count, 3);
	assert.ok(existsSync(join(paths.outDir, "overlays", "manifest.json")));
	assert.equal((await renderEpisodeClips({ slug: "p10-overlays", rootDir: tmpRoot, scale: 0.25, mock: true })).overlays.cached, true, "same overlays, same frames: cached");

	const report = masterEpisode({ slug: "p10-overlays", rootDir: tmpRoot, subtitles: false });
	assert.equal(report.overlayCount, 3);
	assert.equal(report.width, 1920); assert.equal(report.height, 1080); // the 480x270 mock overlay stream is scaled up to the master
	const base = readFileSync(paths.finalMp4);
	assert.ok(base.length > 1000);
	// the schematic segment has the dark base (not the clips' test pattern), and the veil is over the title's first second
	const [r, gr, b] = mean(paths.finalMp4, g.startSec + 0.2);
	assert.ok(Math.abs(r - 135) < 10 && Math.abs(b - 21) < 10, `the half-red veil sits on the dark ground base 0F1B2B (${r},${gr},${b})`);
	assert.ok(mean(paths.finalMp4, 0.5)[0] > 100, "the red veil of the mock overlay is on the title");
	// with the film finish on (an older plan that still names a vignette, ignored): grain under the overlays (one pass), the veil still laid over the picture
	writeEpisode("p10-overlays", { ...readEpisode("p10-overlays", { rootDir: tmpRoot }).episode, finish: { grain: 0.5, vignette: 0.5 } }, { rootDir: tmpRoot });
	planEpisode({ slug: "p10-overlays", rootDir: tmpRoot });
	const finished = masterEpisode({ slug: "p10-overlays", rootDir: tmpRoot, subtitles: false });
	assert.deepEqual([finished.overlayCount, finished.finish?.grain], [3, 0.5]);
	assert.ok(mean(paths.finalMp4, 0.5)[0] > 100, "the veil is over the finished picture");
	writeEpisode("p10-overlays", { ...readEpisode("p10-overlays", { rootDir: tmpRoot }).episode, finish: false }, { rootDir: tmpRoot });
	planEpisode({ slug: "p10-overlays", rootDir: tmpRoot });

	// a stale overlay stream is refused rather than composited
	const stale = readEpisode("p10-overlays", { rootDir: tmpRoot });
	stale.episode.overlays[1].label = "Autre";
	writeEpisode("p10-overlays", stale.episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p10-overlays", rootDir: tmpRoot });
	assert.throws(() => masterEpisode({ slug: "p10-overlays", rootDir: tmpRoot, subtitles: false }), /out of date/);
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}

// 4. the composite itself, on lavfi: an overlay run starts at its frame and stops after its last (blue base, red veil)
{
	const dir = mkdtempSync(join(tmpdir(), "cozyclay-p10b-"));
	try {
		const fps = 24;
		const list = join(dir, "concat.txt"), base = join(dir, "base.mp4");
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=blue:s=64x36:r=${fps}:d=4`, "-pix_fmt", "yuv420p", "-c:v", "libx264", base]);
		writeFileSync(list, `file '${base}'\n`);
		const runDir = join(dir, "run01");
		execFileSync("mkdir", ["-p", runDir]);
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=red@1:s=64x36:r=${fps}:d=1,format=rgba`, "-frames:v", "24", join(runDir, "%05d.png")]);
		const out = join(dir, "out.mp4");
		execFileSync("ffmpeg", ["-y", "-v", "error", ...overlayEditArgs({ concatList: list, manifest: { width: 64, height: 36, runs: [{ start: 48, end: 72, dir: runDir, frames: 24 }] }, width: 64, height: 36, fps }), "-c:v", "libx264", "-pix_fmt", "yuv444p", "-crf", "5", out]);
		const px = (t) => [...mean(out, t)];
		assert.ok(px(1)[0] < 40 && px(1)[2] > 150, "before the run: the base");
		assert.ok(px(2.5)[0] > 150 && px(2.5)[2] < 90, "during the run: the overlay");
		assert.ok(px(3.5)[0] < 40 && px(3.5)[2] > 150, "after the run: the base again");
	} finally { rmSync(dir, { recursive: true, force: true }); }
}
console.log("verify-video-studio-p10: ok");
