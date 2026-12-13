import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixTake, saveCorrections } from "../../bin/video-studio/visual-fix.mjs";

const image = color => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=64x64" + color, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);
const original = image(""), changed = image(",negate");
const row = { id: "A", camera: { mode: "keys" }, cameraKeys: [] };
const scene = { id: "room", shotDocument: { shots: [row] } };
const shot = { id: row.id, direction: { focus: "face", camera: { locked: false } } };
const timeline = { cinematic: true, fps: 24, segments: [{ shot: "A", durationFrames: 1 }] };
const issue = { code: "outside", message: "hors cadre" };
const take = (png, issues = []) => ({ id: "A", frames: [{ local: 0, png }], issues });
const propose = () => [1, 2, 3, 4].map(n => ({ cameraKeys: [{ frame: 0, framing: { yaw: n } }] }));
const options = { shot, row, timeline, scene, index: 0, propose };
const results = [take(original, [issue])];
const change = await fixTake({ ...options, results, capture: async (trial, next) => {
	assert.equal(trial.shotDocument.shots[0], next);
	const n = next.cameraKeys[0].framing.yaw;
	if (n === 1) return take(changed, [{ code: "blank", message: "vide" }]);
	return take(n === 2 ? original : changed);
} });
assert.equal(change.patch.cameraKeys[0].framing.yaw, 3);
assert.equal(results[0].correction.accepted, true);
assert.equal(results[0].correction.attempts[1].rejected, "unchanged");
assert.deepEqual(row.cameraKeys, []);
for (const override of [{ shot: { ...shot, direction: { focus: "face", camera: { locked: true } } } }, { row: { ...row, camera: { mode: "rail" } } }, { timeline: { cinematic: false } }]) {
	assert.equal(await fixTake({ ...options, ...override, results: [take(original, [issue])], capture: () => assert.fail() }), null);
}
const repeated = [take(original, [issue]), { ...take(changed), id: "B" }];
const cut = { ...timeline, segments: [...timeline.segments, { shot: "B", durationFrames: 1 }] };
assert.equal(await fixTake({ ...options, results: repeated, timeline: cut, capture: () => take(changed) }), null);
assert.equal(repeated[0].correction.attempts.length, 3);
assert.equal(repeated[0].correction.attempts[0].rejected, "same-cut");
const dir = mkdtempSync(join(tmpdir(), "visual-fix-"));
try {
	const paths = { dir, outDir: dir, projectFile: join(dir, "project.cclayproject"), timelineFile: join(dir, "timeline.json") };
	const source = JSON.stringify({ scenes: { scenes: [scene] }, extra: "kept" }), plan = JSON.stringify(timeline);
	writeFileSync(paths.projectFile, source);
	writeFileSync(paths.timelineFile, plan);
	const backup = saveCorrections(paths, source, plan, [change]);
	assert.equal(readFileSync(backup, "utf8"), source);
	const saved = JSON.parse(readFileSync(paths.projectFile));
	assert.equal(saved.extra, "kept");
	assert.deepEqual(saved.scenes.scenes[0].shotDocument.shots[0].cameraKeys, change.patch.cameraKeys);
	assert.throws(() => saveCorrections(paths, source, plan, [change]), /changé/);
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log("PASS visual correction acceptance, rejection, locks, cut continuity and backup");
