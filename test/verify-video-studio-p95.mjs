#!/usr/bin/env node
// p95: the gate before the expensive render. video_render_clips (MCP, agent tool) refuses at once (ok:false, CHECKS_OPEN)
// while a set with scene shots was never checked, the last check of a set has fixes, or scene shots have no motion;
// it passes when clean, with skipChecks + reason (journaled), and for a B-roll-only episode. The render itself is injected.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode } from "../bin/video-studio/episode.mjs";
import { readJournal } from "../bin/video-studio/journal.mjs";
import { renderGate } from "../bin/video-studio/render-gate.mjs";
import { videoRenderTools } from "../mcp/video-studio-render.mjs";
import { createVideoStudioFinishTools } from "../bin/agent/video-studio-finish-tools.mjs";

const rootDir = mkdtempSync(join(tmpdir(), "cozyclay-p95-"));
const text = (value) => ({ content: [{ type: "text", text: value }] });
const tool = (name, _meta, handler) => ({ name, handler });
let rendered = 0;
const render = async () => { rendered += 1; return { ok: true, clips: [] }; };
const mcp = videoRenderTools({ tool, text, render }).find((t) => t.name === "video_render_clips");
const call = async (args) => JSON.parse((await mcp.handler({ rootDir, wait: true, mock: true, ...args }, {})).content[0].text);

function episode(slug, shots) {
	createEpisode({ rootDir, slug, title: "Gate", lang: "fr", aspect: "16:9", script: ["Un."] });
	const { paths } = readEpisode(slug, { rootDir });
	writeFileSync(paths.timelineFile, JSON.stringify({ title: "Gate", aspect: "16:9", fps: 24, shots, segments: [] }));
	return paths;
}
const motion = (paths, ...ids) => { mkdirSync(join(paths.dir, "motions"), { recursive: true }); for (const id of ids) writeFileSync(join(paths.dir, "motions", `${id}.json`), "{}"); };
const check = (paths, id, fix) => { mkdirSync(join(paths.outDir, "checks"), { recursive: true }); writeFileSync(join(paths.outDir, "checks", `${id}.json`), JSON.stringify({ sceneId: id, at: "2026-01-01", fix })); };
const S = (id, set, extra = {}) => ({ id, set, subject: "Lea", action: "walks", neededFrames: 24, ...extra });

try {
	const paths = episode("gate", [S("S1", "a"), S("S2", "a"), S("B1", "a", { kind: "broll", focus: "rue" })]);
	// 1. never checked and nothing animated
	let r = await call({ slug: "gate" });
	assert.equal(r.ok, false); assert.equal(r.code, "CHECKS_OPEN"); assert.equal(rendered, 0);
	assert.deepEqual(r.unchecked.map((u) => u.set), ["a"]); assert.deepEqual(r.unanimated.shots, ["S1", "S2"]);
	assert.match(r.note, /video_check_shots/); assert.match(r.note, /skipChecks/);
	// 2. animated, still never checked
	motion(paths, "S1", "S2");
	r = await call({ slug: "gate" });
	assert.equal(r.code, "CHECKS_OPEN"); assert.ok(r.unchecked && !r.unanimated && !r.openFixes);
	// 3. checked with open fixes: count and the first two texts
	check(paths, "set-a", ["F1 dos à la caméra", "F2 main dans le vide", "F3 trop près"]);
	r = await call({ slug: "gate" });
	assert.equal(r.code, "CHECKS_OPEN"); assert.equal(r.openFixes.count, 3); assert.match(r.note, /F1 dos/); assert.match(r.note, /F2 main/); assert.doesNotMatch(r.note, /F3/);
	// 4. skipChecks without a reason is refused, with a reason it passes and is journaled
	r = await call({ slug: "gate", skipChecks: true });
	assert.equal(r.code, "CHECKS_OPEN"); assert.match(r.note, /sans reason/);
	r = await call({ slug: "gate", skipChecks: true, reason: "plan de dos voulu" });
	assert.equal(r.ok, true); assert.equal(rendered, 1);
	const note = readJournal({ rootDir, slug: "gate" }).find((e) => e.kind === "note" && e.why === "plan de dos voulu");
	assert.ok(note && /malgré/.test(note.decision), "the reason is in the journal");
	// force alone is the cache bypass, not a way through
	r = await call({ slug: "gate", force: true });
	assert.equal(r.code, "CHECKS_OPEN");
	// 5. clean (decor check files are ignored)
	check(paths, "set-a", []); check(paths, "set-a.decor", ["decor fix"]);
	r = await call({ slug: "gate" });
	assert.equal(r.ok, true); assert.equal(rendered, 2);
	// 6. B-roll-only and graphics-only episodes are not blocked
	episode("broll", [S("B1", "a", { kind: "broll", focus: "rue" }), { id: "G1", set: "a", kind: "screen", neededFrames: 24 }]);
	assert.equal(renderGate({ slug: "broll", rootDir }), null);
	// 7. the agent tool answers the refusal as a plain object
	const finish = createVideoStudioFinishTools({ fn: (name, _d, _p, _r, handler) => ({ name, handler }), rootDir, syncFromStudio: async () => {} });
	const agent = finish.find((t) => t.name === "video_render_clips");
	episode("agent", [S("S1", "a")]);
	assert.equal((await agent.handler({ slug: "agent" })).code, "CHECKS_OPEN");
	// 8. a character left a block mannequin after video_cast: refused, skipChecks + reason lets it through, skinned passes
	const dressed = episode("figures", [S("S1", "a")]);
	motion(dressed, "S1"); check(dressed, "set-a", []);
	const project = (characters) => writeFileSync(dressed.projectFile, JSON.stringify({ scenes: { scenes: [{ id: "set-a", stage: { characters } }] } }));
	project([{ id: "c1", subject: "Rein-patron" }, { id: "c2", subject: "Léo", skin: { rigImport: { assetId: "x" } } }, { id: "c3", hidden: true }]);
	assert.equal(renderGate({ slug: "figures", rootDir }), null, "no cast made: nothing to wait for");
	mkdirSync(join(dressed.dir, "cast"), { recursive: true });
	writeFileSync(join(dressed.dir, "cast", "cast.json"), JSON.stringify({ schema: "cozyclay.cast.v1", members: { "Léo": { key: "leo" } } }));
	r = await call({ slug: "figures" });
	assert.equal(r.code, "CHECKS_OPEN"); assert.equal(r.mannequins.count, 1); assert.deepEqual(r.mannequins.scenes[0].characters, ["Rein-patron"]);
	assert.match(r.note, /mannequin de blocs/);
	r = await call({ slug: "figures", skipChecks: true });
	assert.equal(r.code, "CHECKS_OPEN", "skipChecks without a reason is refused");
	r = await call({ slug: "figures", skipChecks: true, reason: "figurant de fond voulu en blocs" });
	assert.equal(r.ok, true);
	assert.ok(readJournal({ rootDir, slug: "figures" }).some((e) => e.why === "figurant de fond voulu en blocs" && /mannequin/.test(e.decision)), "journaled");
	project([{ id: "c1", subject: "Rein-patron", skin: { rigImport: { assetId: "y" } } }]);
	assert.equal(renderGate({ slug: "figures", rootDir }), null, "every character skinned: passes");
	console.log("verify-video-studio-p95: OK");
} finally {
	rmSync(rootDir, { recursive: true, force: true });
}
