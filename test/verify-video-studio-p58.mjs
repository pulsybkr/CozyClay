#!/usr/bin/env node
// Lot A point 2 (bin/video-studio/plan.mjs, plan-words.mjs): unnumbered word cues in video_plan pick the first
// occurrence strictly after the previous shot's frame instead of failing on an earlier occurrence (real ujwhn9ajzkk
// edit[5] S6 at="Il" case), and refuse with all found occurrences when none follows the previous shot.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { planEpisode, resolveCue } from "../bin/video-studio/plan.mjs";
import { videoStudioTools } from "../mcp/video-studio.mjs";

// Miniature words.json matching ujwhn9ajzkk's repeated "Il" (f15, f121, f207, f286) and earlier cues.
const words = [
	{ i: 0, w: "Il", s: 0.0, e: 0.1, fs: 0, fe: 2 },
	{ i: 1, w: "adore", s: 0.2, e: 0.5, fs: 5, fe: 12 },
	{ i: 2, w: "les", s: 0.5, e: 0.6, fs: 12, fe: 15 },
	{ i: 3, w: "il", s: 0.625, e: 0.75, fs: 15, fe: 18 },
	{ i: 4, w: "commentaires", s: 1.5, e: 2.0, fs: 36, fe: 48 },
	{ i: 5, w: "Gianni", s: 2.5, e: 3.0, fs: 60, fe: 72 },
	{ i: 6, w: "tape", s: 4.0, e: 4.5, fs: 96, fe: 108 },
	{ i: 7, w: "il", s: 5.04, e: 5.16, fs: 121, fe: 124 },
	{ i: 8, w: "commentaire", s: 7.125, e: 7.5, fs: 171, fe: 180 },
	{ i: 9, w: "Il", s: 8.625, e: 8.75, fs: 207, fe: 210 },
	{ i: 10, w: "Mais", s: 10.0, e: 10.3, fs: 240, fe: 247 },
	{ i: 11, w: "il", s: 11.92, e: 12.04, fs: 286, fe: 289 },
	{ i: 12, w: "gagne.", s: 13.0, e: 13.5, fs: 312, fe: 324 },
];

// 1. Direct resolveCue behavior
assert.equal(resolveCue("Il", words, { prevFrame: 0, lead: 0 }), 0, "first occurrence when no prior shot");
assert.equal(resolveCue("Il", words, { prevFrame: 0, lead: 2, afterFrame: 0 }), 13, "edit[1] skips frame 0 and picks next occurrence");
assert.equal(resolveCue("Il", words, { prevFrame: 169, lead: 2 }), 205, "picks occurrence #4 (w:9, fs 207 - lead 2 = 205) after frame 169");
assert.equal(resolveCue("Il", words, { prevFrame: 205, lead: 2 }), 284, "advances to next occurrence (w:11, fs 286 - lead 2 = 284)");
assert.equal(resolveCue("Il#2", words, { prevFrame: 169, lead: 2 }), 13, "explicit #N keeps exact occurrence N");

assert.throws(
	() => resolveCue("Il", words, { prevFrame: 290, lead: 2 }),
	(err) => /no occurrence after frame 290/i.test(err.message) && /w:0 "Il" @f0/.test(err.message) && /w:9 "Il" @f205/.test(err.message) && /w:11 "il" @f284/.test(err.message),
	"refuses citing all found occurrences when none follows prevFrame",
);
assert.throws(
	() => resolveCue("Il#9", words, { prevFrame: 0, lead: 0 }),
	(err) => /did not match occurrence #9/i.test(err.message) && /found 5:/.test(err.message) && /w:9 "Il" @f207/.test(err.message),
	"explicit out-of-range #N cites found occurrences",
);
assert.throws(() => resolveCue("absent", words), /did not match/, "missing word still reports did not match");

// 2. End-to-end planEpisode on the ujwhn9ajzkk edit[5] S6 at="Il" scenario
const root = mkdtempSync(join(tmpdir(), "cozyclay-p58-"));
try {
	const slug = "p58-word-cues";
	const { paths } = createEpisode({ rootDir: root, slug, title: "Word cues", lang: "fr", aspect: "9:16", script: ["Test"] });
	writeFileSync(paths.wordsFile, `${JSON.stringify(words, null, 2)}\n`);
	const { episode } = readEpisode(slug, { rootDir: root });
	episode.sets = { chambre: { name: "Chambre" } };
	episode.shots = ["S1", "S2", "S3", "S4", "S5", "S6", "S7"].map((id) => ({ id, set: "chambre", size: "MS", view: "front", action: "stands" }));
	episode.edit = [
		{ at: "start", shot: "S1" },
		{ at: "commentaires", shot: "S2" },
		{ at: "Gianni", shot: "S3" },
		{ at: "tape", shot: "S4" },
		{ at: "commentaire", shot: "S5" },
		{ at: "Il", shot: "S6" },
		{ at: "Il", shot: "S7" },
	];
	writeEpisode(slug, episode, { rootDir: root });

	const { timeline } = planEpisode({ slug, rootDir: root });
	const starts = Object.fromEntries(timeline.segments.map((s) => [s.shot, s.startFrame]));
	assert.deepEqual(starts, { S1: 0, S2: 34, S3: 58, S4: 94, S5: 169, S6: 205, S7: 284 }, "repeated unnumbered 'Il' advances monotonically across S6 and S7");

	// Refusal when no occurrence follows the previous shot, listing the found occurrences
	episode.edit.push({ at: "commentaires", shot: "S2" });
	writeEpisode(slug, episode, { rootDir: root });
	assert.throws(
		() => planEpisode({ slug, rootDir: root }),
		(err) => /no occurrence after frame 284/i.test(err.message) && /#1 w:4 "commentaires" @f34/.test(err.message),
		"planEpisode refuses when no later occurrence exists and cites occurrences found",
	);

	// Explicit #1 after frame 169 still triggers non-monotonic error
	episode.edit[episode.edit.length - 1] = { at: "Il#1", shot: "S2" };
	writeEpisode(slug, episode, { rootDir: root });
	assert.throws(() => planEpisode({ slug, rootDir: root }), /Non-monotonic cue/, "explicit #1 before prevFrame still throws Non-monotonic cue");
} finally {
	rmSync(root, { recursive: true, force: true });
}

// 3. MCP video_plan tool description documents the monotonic word-cue rule
const mcpTools = videoStudioTools({ tool: (name, meta) => ({ name, ...meta }), text: (t) => t });
const planTool = mcpTools.find((t) => t.name === "video_plan");
assert.match(planTool.description, /unnumbered word cues pick the first occurrence after the previous shot/i, "MCP video_plan documents monotonic word cues");

console.log("PASS verify-video-studio-p58 (monotonic unnumbered word cues in video_plan, occurrences cited on refusal, MCP docs)");
