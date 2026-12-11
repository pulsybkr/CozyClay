#!/usr/bin/env node
// Lot V4 point 1-2 (p77): the opening hook is a catalogue, not always a close-up + impact. The MCP manual, the skill and
// the director list every hook; video_plan { hook } is recorded in timeline.json; the answer advises (never refuses)
// when the same hook opened one of the folder's last 3 episodes (an old timeline without hook counts as close-impact
// when it opens on a CU/MCU with an impact), and when a set has no wide shot (EWS/WS/MWS).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode } from "../bin/video-studio/episode.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { HOOK_HISTORY, HOOK_TYPES } from "../bin/video-studio/hook-catalogue.mjs";
import { setsWithoutWide, timelineHook } from "../bin/video-studio/plan-staging.mjs";
import { videoStudioTools } from "../mcp/video-studio.mjs";

// 1. the catalogue rides in the MCP manual (and the agent's), the skill and the director's plan step
for (const surface of ["mcp", "agent"]) {
	const manual = videoManual({ surface });
	for (const id of HOOK_TYPES) assert.ok(manual.includes(`${id} (`), `${surface} manual lists hook ${id}`);
	assert.match(manual, /video_plan \{ hook: "<type>" \}/, `${surface} manual: declare the hook in video_plan`);
	assert.match(manual, /The close-up with an impact is one option among them/, `${surface} manual: close-up + impact is one option`);
	assert.doesNotMatch(manual, /tight and moving, an impact on the first word/, `${surface} manual no longer imposes one hook`);
	assert.match(manual, /No title card before 3 s/, `${surface} manual keeps the title-card rule`);
	assert.match(manual, /at least one wide shot \(EWS, WS or MWS\)/, `${surface} manual: a wide shot per set`);
	assert.match(manual, /location B-roll \(kind "broll": the facade, a detail of the place, the exterior\)/, `${surface} manual: location B-roll`);
	assert.match(manual, /view "high" \| "low"/, `${surface} manual: high and low angles`);
}
const skill = readFileSync(new URL("../plugins/cozyclay/skills/cozyclay-video/SKILL.md", import.meta.url), "utf8");
const director = readFileSync(new URL("../bin/video-studio/director-messages.mjs", import.meta.url), "utf8");
for (const id of HOOK_TYPES) {
	assert.ok(skill.includes(`\`${id}\``), `SKILL.md lists hook ${id}`);
	assert.ok(director.includes(`${id} (`), `director plan step lists hook ${id}`);
}
assert.doesNotMatch(skill, /tight and moving, an impact or crash_zoom on the first word/, "SKILL.md no longer imposes one hook");

// 2. an old timeline without a hook field: a CU/MCU first shot with an impact in its first 2 s reads as close-impact
assert.equal(timelineHook({ fps: 24, segments: [{ size: "MCU" }], fx: [{ type: "impact", frame: 0 }] }), "close-impact");
assert.equal(timelineHook({ fps: 24, segments: [{ size: "close-up" }], fx: [{ type: "crash_zoom", frame: 12 }] }), "close-impact");
assert.equal(timelineHook({ fps: 24, segments: [{ size: "MCU" }], fx: [{ type: "impact", frame: 90 }] }), null, "an impact after 2 s is not the hook");
assert.equal(timelineHook({ fps: 24, segments: [{ size: "WS" }], fx: [{ type: "impact", frame: 0 }] }), null, "a wide first shot is not a close-up hook");
assert.equal(timelineHook({ hook: { type: "pov" }, segments: [{ size: "CU" }], fx: [{ type: "impact", frame: 0 }] }), "pov", "a declared hook wins");

// 3. sets with no wide shot: scene sets only (an insert-only set and a graphic plate are not judged)
assert.deepEqual(setsWithoutWide([
	{ set: "couloir", size: "MCU" }, { set: "couloir", size: "CU", kind: "scene" }, { set: "salon", size: "MS" }, { set: "salon", size: "wide shot" },
	{ set: "table", size: "ECU", kind: "insert" }, { set: "main", size: null, kind: "schematic" },
]), [{ set: "couloir", segments: 2 }]);

// 4. end to end through the MCP video_plan tool, in a folder holding earlier episodes
const root = mkdtempSync(join(tmpdir(), "cozyclay-p77-"));
const episodesDir = join(root, "episodes");
const sibling = (slug, timeline, ageSec) => {
	mkdirSync(join(episodesDir, slug), { recursive: true });
	const file = join(episodesDir, slug, "timeline.json");
	writeFileSync(file, JSON.stringify({ fps: 24, ...timeline }));
	const at = new Date(Date.now() - ageSec * 1000);
	utimesSync(file, at, at);
};
try {
	sibling("ep-a", { hook: { type: "close-impact", source: "declared" }, segments: [{ size: "MCU" }], fx: [] }, 100);
	sibling("ep-b", { segments: [{ size: "close-up" }], fx: [{ type: "impact", frame: 0 }] }, 200); // no hook field: inferred
	sibling("ep-c", { hook: { type: "pov", source: "declared" }, segments: [{ size: "WS" }], fx: [] }, 300);
	sibling("ep-old", { hook: { type: "close-impact" }, segments: [], fx: [] }, 9000); // older than the last 3: not counted
	const slug = "p77-hook";
	const { paths } = createEpisode({ rootDir: root, slug, title: "Hook", lang: "fr", aspect: "9:16", script: ["Test"] });
	writeFileSync(paths.wordsFile, JSON.stringify([{ i: 0, w: "Il", s: 0, e: 0.4, fs: 0, fe: 10 }, { i: 1, w: "court", s: 2, e: 2.4, fs: 48, fe: 58 }, { i: 2, w: "vite", s: 4, e: 4.4, fs: 96, fe: 106 }]));
	const tools = videoStudioTools({ tool: (name, meta, handler) => ({ name, ...meta, handler }), text: (t) => t });
	const plan = tools.find((t) => t.name === "video_plan");
	assert.ok(plan.inputSchema.hook, "video_plan takes a hook");
	assert.match(plan.description, /never a refusal/, "video_plan's description says the advice never refuses");
	const call = async (args) => { const raw = await plan.handler({ slug, rootDir: root, ...args }); assert.equal(typeof raw, "string", `video_plan answered: ${JSON.stringify(raw)}`); return JSON.parse(raw); };
	const sets = { couloir: { name: "Couloir" }, salon: { name: "Salon" } };
	const shots = [
		{ id: "S1", set: "couloir", size: "MCU", view: "front", subject: "Léa", action: "tient son téléphone devant elle" },
		{ id: "S2", set: "couloir", size: "CU", view: "front", subject: "Léa", action: "lève la main ouverte" },
		{ id: "S3", set: "salon", size: "WS", view: "high", subject: "Léa", action: "pose le sac sur la chaise" },
	];
	const edit = [{ at: "start", shot: "S1" }, { at: "court", shot: "S2" }, { at: "vite", shot: "S3" }];

	// 4a. a declared hook already used by 2 of the last 3 episodes: recorded, and advised, never refused
	const repeated = await call({ sets, shots, edit, fx: [{ at: "S1", type: "impact" }], hook: "close-impact" });
	assert.equal(repeated.ok, true, "the plan is compiled whatever the advice");
	assert.deepEqual(repeated.hook, { type: "close-impact", source: "declared" });
	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	assert.deepEqual(timeline.hook, { type: "close-impact", source: "declared" }, "timeline.json records the hook");
	assert.equal(readEpisode(slug, { rootDir: root }).episode.hook, "close-impact", "episode.json keeps the declared hook");
	const hookTip = repeated.advice.find((a) => a.startsWith("Conseil (hook)"));
	assert.ok(hookTip, `hook advice given: ${JSON.stringify(repeated.advice)}`);
	assert.match(hookTip, new RegExp(`2 des ${HOOK_HISTORY} derniers épisodes du dossier \\(ep-a, ep-b\\)`), "names the episodes that opened the same way (inferred one included, the old one left out)");
	assert.doesNotMatch(hookTip.split("varie avec un autre hook")[1], /\bpov\b|close-impact/, "proposes hooks the last episodes did not use");
	assert.deepEqual(timeline.advice, repeated.advice, "the advice is in timeline.json too");

	// 4b. the couloir set has no wide shot: advice with location B-roll and angles; salon has one
	const variety = repeated.advice.filter((a) => a.startsWith("Conseil (variété)"));
	assert.equal(variety.length, 1, `one set without a wide shot: ${JSON.stringify(variety)}`);
	assert.match(variety[0], /« couloir »/);
	assert.match(variety[0], /kind "broll" : la façade, un détail du lieu, l'extérieur/);
	assert.match(variety[0], /plongée \/ contre-plongée \(view "high" \| "low"\)/);

	// 4c. a fresh hook ({ type, note }) gives no hook advice; the note is kept
	const fresh = await call({ hook: { type: "pull-back", note: "du téléphone vers le couloir" } });
	assert.deepEqual(fresh.hook, { type: "pull-back", note: "du téléphone vers le couloir", source: "declared" });
	assert.equal(fresh.advice.filter((a) => a.startsWith("Conseil (hook)")).length, 0, "a hook the last episodes did not use: no hook advice");

	// 4d. no hook declared: inferred from the opening, and the agent is asked to declare it
	const { episode } = readEpisode(slug, { rootDir: root });
	delete episode.hook;
	writeFileSync(paths.episodeFile, JSON.stringify(episode));
	const undeclared = await call({});
	assert.deepEqual(undeclared.hook, { type: "close-impact", source: "inferred" });
	assert.ok(undeclared.advice.some((a) => /aucun hook déclaré/.test(a)), "asks to declare the hook");

	// 4e. an unknown hook type is refused by the MCP schema only (the advice path stays a note)
	assert.equal(plan.inputSchema.hook.safeParse("generic").success, false);
	assert.equal(plan.inputSchema.hook.safeParse("sound-first").success, true);
} finally {
	rmSync(root, { recursive: true, force: true });
}

console.log("PASS verify-video-studio-p77 (hook catalogue in the MCP manual, hook recorded in timeline.json, repeat and wide-shot advice, never a refusal)");
