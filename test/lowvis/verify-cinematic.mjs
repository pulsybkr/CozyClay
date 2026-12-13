import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVideoStudioAgentTools } from "../../bin/agent/video-studio-tools.mjs";
import { planEpisode } from "../../bin/video-studio/plan.mjs";
import { directionMarkdown, validateDirection } from "../../bin/video-studio/cinematic.mjs";
import { runVideoCli } from "../../bin/video-studio/cli.mjs";
import { stillTarget } from "../../bin/video-studio/stills.mjs";
import { cutReleases } from "../../bin/video-studio/cut-releases.mjs";

const rootDir = mkdtempSync(join(tmpdir(), "cinematic-"));
try {
	const slug = "test", dir = join(rootDir, "episodes", slug);
	mkdirSync(dir, { recursive: true });
	const shot = { id: "A", set: "entry", subject: "Lucas", action: "Saluer",
		blocking: { kind: "handshake", partner: "Eva", frame: 5 }, direction: { goal: "Sceller un accord" } };
	writeFileSync(join(dir, "episode.json"), JSON.stringify({ slug, fps: 24, aspect: "9:16",
		sets: { entry: { cast: ["Lucas", "Eva"] } }, shots: [shot], edit: [{ at: "s:0", shot: "A" }] }));
	const plan = () => planEpisode({ slug, rootDir }).timeline;
	const original = plan();
	assert.equal(original.shots[0].direction, undefined);
	const tool = createVideoStudioAgentTools({ rootDir }).find(t => t.name === "video_plan");
	const result = await tool.handler({ slug, cinematic: true });
	assert.equal(result.sequenceCount, 1);
	const directed = plan();
	assert.equal(directed.shots[0].direction.edit.frame, 5);
	assert.equal(result.directionNoteCount, directed.directionNotes.length);
	const capture = { scene: {}, shotRow: { startFrame: 40, endFrame: 80 }, shot: directed.shots[0] };
	assert.equal(stillTarget(capture).frame, 45);
	assert.equal(stillTarget({ ...capture, sample: 0.75 }).frame, 70);
	assert.equal(stillTarget({ ...capture, shot: original.shots[0] }).frame, 54);
	assert.equal(directed.shots[0].direction.focus, "hands");
	assert.equal(directed.shots[0].direction.partner, "Eva");
	assert.match(directionMarkdown(directed).join("\n"), /Sceller un accord/);
	assert.deepEqual(directed.segments.map(s => s.startFrame), original.segments.map(s => s.startFrame));
	assert.throws(() => validateDirection({ cinematic: true, shots: [{ ...shot, blocking: { kind: "hug", frame: -1 } }] }), /blocking.frame/);
	await runVideoCli(["plan", slug, "--no-cinematic"], { rootDir });
	assert.deepEqual(plan().shots, original.shots);
	const release = (frame, tracks) => cutReleases([{ shotRow: { startFrame: 12 }, data: {
		tracks, spec: { char_a: [[frame, "release", { prop: "photo" }]] }, propIds: { photo: "obj" },
	} }]);
	assert.equal(release(0, { "char-a": {} }).get("obj").get(12), "char-a");
	assert.equal(release(1, { "char-a": {} }).size, 0);
	assert.equal(release(0, { "char-b": {} }).size, 0);
} finally {
	rmSync(rootDir, { recursive: true, force: true });
}
