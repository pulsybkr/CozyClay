#!/usr/bin/env node
// Episode timing (bin/video-studio/timing.mjs): wall time vs tool time, slowest tools, failures with a readable reason,
// long pauses between calls, and the timing.md / timing.json written from a real journal file.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { episodeTiming, timingMarkdown, writeEpisodeTiming } from "../bin/video-studio/timing.mjs";

const at = (min) => new Date(Date.UTC(2026, 11, 9, 10, 0) + min * 60_000).toISOString();
const events = [
	{ at: at(0), kind: "session", surface: "mcp", actor: "agy" },
	{ at: at(1), kind: "tool", surface: "mcp", actor: "agy", name: "video_stills", ms: 4 * 60_000, ok: true },
	{ at: at(5), kind: "tool", surface: "mcp", actor: "agy", name: "video_frame_shot", ms: 30_000, ok: false, error: JSON.stringify({ ok: false, shots: [{ id: "S2", text: "A wall stands between the camera and Noé" }] }, null, 2) },
	{ at: at(20), kind: "tool", surface: "mcp", actor: "agy", name: "video_frame_shot", ms: 30_000, ok: false, error: '{ "ok": false, "refused": [ { "kind": "inside", "who": "theo", "prop": "bouquet", "text": "theo is 131 mm inside bouquet' },
	{ at: at(30), kind: "tool", surface: "mcp", actor: "agy", name: "video_master", ms: 10 * 60_000, ok: true },
];

const s = episodeTiming(events);
assert.equal(s.totalMinutes, 30, "wall time from first to last event");
assert.equal(s.toolMinutes, 15, "time inside tools");
assert.equal(s.toolShare, 50);
assert.equal(s.calls, 4); assert.equal(s.failures, 2);
assert.deepEqual(s.tools.map((t) => t.name), ["video_master", "video_stills", "video_frame_shot"], "slowest tool first");
assert.deepEqual(s.tools[2].errors, ["A wall stands between the camera and Noé", "theo is 131 mm inside bouquet"], "readable reasons, from whole and cut-short JSON receipts");
assert.deepEqual(s.longPauses.map((g) => g.minutes), [14.5, 9.5], "pauses of 5 min or more after the end of the previous tool");
assert.equal(episodeTiming([]), null);
const md = timingMarkdown("demo", s);
assert.match(md, /\*\*30 min\*\* au total, dont \*\*15 min dans les outils \(50 %\)\*\*/);
assert.match(md, /## Échecs[\s\S]*video_frame_shot/);

// From a real journal file: out/timing.md and out/timing.json.
const root = mkdtempSync(join(tmpdir(), "cozyclay-p56-"));
try {
	const dir = join(root, "episodes", "demo");
	mkdirSync(join(dir, "log"), { recursive: true });
	writeFileSync(join(dir, "episode.json"), "{}\n");
	writeFileSync(join(dir, "log", "journal.jsonl"), `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
	const out = writeEpisodeTiming({ slug: "demo", rootDir: root });
	assert.deepEqual({ total: out.totalMinutes, tools: out.toolMinutes, failures: out.failures }, { total: 30, tools: 15, failures: 2 });
	assert.match(readFileSync(join(dir, "out", "timing.md"), "utf8"), /# Minutage — demo/);
	assert.equal(JSON.parse(readFileSync(join(dir, "out", "timing.json"), "utf8")).calls, 4);
} finally {
	rmSync(root, { recursive: true, force: true });
}
console.log("PASS verify-video-studio-p56 (episode timing: tool time, failures, long pauses, timing.md)");
