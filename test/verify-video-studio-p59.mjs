#!/usr/bin/env node
// Lot A point 3 (journal completeness across all paths + timing.mjs warning on journals without construction):
// - CLI (bin/video-studio/cli.mjs), Studio WebUI routes (bin/agent/video-studio-routes.mjs), live-hub serveTool
//   (mcp/server.mjs + bin/agent/agent-routes.mjs), and MCP video_create_episode without explicit slug all log tool events.
// - bin/video-studio/timing.mjs flags a journal with only phases/notes (euhkkl4uvoa case) or only render/master calls
//   as "Journal sans construction" instead of misleadingly printing "0 appels d'outils".
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { runVideoCli } from "../bin/video-studio/cli.mjs";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { readJournal } from "../bin/video-studio/journal.mjs";
import { episodeTiming, timingMarkdown, writeEpisodeTiming } from "../bin/video-studio/timing.mjs";
import { handleVideoStudioRoute } from "../bin/agent/video-studio-routes.mjs";
import { createJournalHook, videoJournalTools } from "../mcp/journal-hook.mjs";

const root = mkdtempSync(join(tmpdir(), "cozyclay-p59-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(root, "video-studio.json");
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";

const mockHttp = (method, path, body = null) => {
	const chunks = body ? [Buffer.from(JSON.stringify(body), "utf8")] : [];
	const req = Readable.from(chunks);
	req.method = method;
	req.url = path;
	req.headers = { host: "127.0.0.1:5180" };
	let status = 0, raw = "";
	const res = {
		writeHead(code) { status = code; },
		end(text = "") { raw += String(text); },
	};
	return { req, res, read: () => ({ status, body: JSON.parse(raw) }) };
};

try {
	// 1. CLI path logs every command under surface "cli"
	const created = await runVideoCli(["create", "cli-ep", "--title", "CLI Test", "--script", "Bonjour le monde entier."], { rootDir: root });
	assert.equal(created.ok, true);
	await runVideoCli(["voice", "cli-ep", "--mock"], { rootDir: root });
	const { episode } = readEpisode("cli-ep", { rootDir: root });
	episode.sets = { salon: { name: "Salon" } };
	episode.shots = [{ id: "S1", set: "salon", size: "MS", view: "front", action: "stands" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode("cli-ep", episode, { rootDir: root });
	await runVideoCli(["plan", "cli-ep"], { rootDir: root });
	await runVideoCli(["sync", "cli-ep"], { rootDir: root });

	const cliEvents = readJournal({ rootDir: root, slug: "cli-ep" });
	assert.deepEqual(
		cliEvents.filter((e) => e.kind === "tool").map((e) => [e.surface, e.actor, e.name, e.ok]),
		[
			["cli", "cli", "video_create_episode", true],
			["cli", "cli", "video_voice", true],
			["cli", "cli", "video_plan", true],
			["cli", "cli", "video_sync_scene", true],
		],
		"CLI commands write tool events with surface 'cli'",
	);
	const cliTiming = episodeTiming(cliEvents);
	assert.equal(cliTiming.incomplete, false, "CLI journal with build steps is complete");
	assert.equal(cliTiming.calls, 4);

	// 2. Studio WebUI HTTP routes log create + run steps under surface "studio", actor "webui"
	const r1 = mockHttp("POST", "/agent/video/episodes", { slug: "web-ep", title: "WebUI", script: ["Salut tout le monde."] });
	assert.equal(await handleVideoStudioRoute(r1.req, r1.res, "/agent/video/episodes", { rootDir: root }), true);
	assert.equal(r1.read().status, 201);
	const r2 = mockHttp("POST", "/agent/video/episodes/web-ep/run", { step: "voice", mock: true });
	assert.equal(await handleVideoStudioRoute(r2.req, r2.res, "/agent/video/episodes/web-ep/run", { rootDir: root }), true);
	assert.equal(r2.read().status, 200);

	const webEvents = readJournal({ rootDir: root, slug: "web-ep" });
	assert.deepEqual(
		webEvents.filter((e) => e.kind === "tool").map((e) => [e.surface, e.actor, e.name, e.ok]),
		[
			["studio", "webui", "video_create_episode", true],
			["studio", "webui", "video_voice", true],
		],
		"Studio WebUI routes log create and run steps",
	);

	// 3. MCP/live hook logs video_create_episode even when slug is omitted in args (derived from videoId)
	let tick = Date.UTC(2026, 11, 10, 12, 0);
	const hook = createJournalHook({ now: () => (tick += 100), surface: "mcp", actor: "cclay-live" });
	const wrappedCreate = hook.wrap("video_create_episode", async ({ rootDir }) => {
		createEpisode({ rootDir, slug: "mcp-vid", title: "From videoId", script: ["Un mot."] });
		return { content: [{ type: "text", text: JSON.stringify({ ok: true, slug: "mcp-vid" }) }] };
	});
	await wrappedCreate({ videoId: "Vid1", rootDir: root });
	const wrappedLive = hook.wrap("place_object", async () => ({ content: [{ type: "text", text: JSON.stringify({ ok: true }) }] }));
	await wrappedLive({ name: "table" });

	const mcpEvents = readJournal({ rootDir: root, slug: "mcp-vid" });
	assert.deepEqual(
		mcpEvents.map((e) => [e.kind, e.surface, e.actor, e.name ?? null, e.inferred ?? false]),
		[
			["session", "mcp", "cclay-live", null, false],
			["tool", "mcp", "cclay-live", "video_create_episode", false],
			["tool", "mcp", "cclay-live", "place_object", true],
		],
		"MCP/live hook logs slug-less video_create_episode from result and infers following live calls",
	);

	// 4. Server and Studio live-hub entrypoints wire journal wrapping on serveTool
	assert.match(readFileSync(new URL("../mcp/server.mjs", import.meta.url), "utf8"), /const wrapped = mcpJournal\.wrap\([\s\S]*toolRuntime\.set\(name, \{ inputSchema, run: wrapped \}\)/, "mcp/server.mjs wraps toolRuntime (serveRegistryTool) with mcpJournal");
	assert.match(readFileSync(new URL("../bin/agent/agent-routes.mjs", import.meta.url), "utf8"), /createJournalHook\(\{ surface: "studio", actor: "cclay-live" \}\)/, "agent-routes.mjs wraps liveHub.serveTool with createJournalHook");

	// 5. timing.mjs signals a journal without construction (euhkkl4uvoa shape: note + phases only)
	const at = (min) => new Date(Date.UTC(2026, 11, 9, 21, 13) + min * 60_000).toISOString();
	const phasesOnly = [
		{ at: at(0), surface: "mcp", actor: null, kind: "note", decision: "Plan 13 shots", about: "plan" },
		{ at: at(56), surface: "mcp", actor: null, kind: "phase", tool: "video_render_clips", name: "rendu Modal", ms: 199_000 },
		{ at: at(61), surface: "mcp", actor: null, kind: "phase", tool: "video_master", name: "assemblage", ms: 48_000 },
	];
	const sPhase = episodeTiming(phasesOnly);
	assert.equal(sPhase.incomplete, true, "phases/note-only journal is flagged incomplete");
	assert.match(sPhase.warning, /Journal sans construction/i);
	const mdPhase = timingMarkdown("euhkkl4uvoa", sPhase);
	assert.match(mdPhase, /Attention.*Journal sans construction/i, "markdown displays warning");
	assert.doesNotMatch(mdPhase, /0 appels d'outils/, "markdown does not mislead with '0 appels d'outils'");

	// Write timing files from an incomplete journal on disk
	const incDir = join(root, "episodes", "euh-fixture");
	mkdirSync(join(incDir, "log"), { recursive: true });
	writeFileSync(join(incDir, "episode.json"), "{}\n");
	writeFileSync(join(incDir, "log", "journal.jsonl"), `${phasesOnly.map((e) => JSON.stringify(e)).join("\n")}\n`);
	const written = writeEpisodeTiming({ slug: "euh-fixture", rootDir: root });
	assert.equal(written.incomplete, true);
	assert.match(written.warning, /Journal sans construction/i);
	assert.equal(JSON.parse(readFileSync(join(incDir, "out", "timing.json"), "utf8")).incomplete, true);

	// Master-only tool journal (no build tools) is also flagged
	const masterOnly = [
		{ at: at(0), surface: "mcp", actor: "agy", kind: "tool", name: "video_render_clips", ms: 60_000, ok: true },
		{ at: at(2), surface: "mcp", actor: "agy", kind: "tool", name: "video_master", ms: 30_000, ok: true },
	];
	const sMaster = episodeTiming(masterOnly);
	assert.equal(sMaster.incomplete, true, "master/render-only tool journal is flagged incomplete");
	assert.match(sMaster.warning, /Journal sans construction/i);

	// 6. MCP video_journal description states all paths are journaled
	const jTools = videoJournalTools({ tool: (name, meta) => ({ name, ...meta }), text: (t) => t });
	const journalTool = jTools.find((t) => t.name === "video_journal");
	assert.match(journalTool.description, /MCP, contrôleur live, Studio, CLI/i, "MCP video_journal documents all logged surfaces");

	console.log("PASS verify-video-studio-p59 (journal completeness across CLI, Studio routes, live-hub, slug-less MCP create; timing.mjs incomplete-journal warning)");
} finally {
	rmSync(root, { recursive: true, force: true });
}
