#!/usr/bin/env node
// Step 1 (p60): slug-scoped storage, per-episode lock, atomic writes, /live/<slug> lane on live hub,
// and versioned MCP runtime directory with atomic symlink switch (never updated in place).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeSlugTmpDir, slugTmpRoot, withEpisodeLock, withEpisodeLockSync, writeJsonAtomic } from "../bin/video-studio/episode-io.mjs";
import { createEpisode, episodePaths } from "../bin/video-studio/episode.mjs";
import { publishLiveEndpoint, readLiveEndpoint, removeLiveEndpoint } from "../bin/live-endpoint.mjs";
import { startLiveHub } from "../mcp/live-hub.mjs";
import { liveLaneUrl, parseLiveLane } from "../mcp/live-lane.mjs";

const requireMcp = createRequire(new URL("../mcp/package.json", import.meta.url));
const { WebSocket } = requireMcp("ws");

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const root = mkdtempSync(join(tmpdir(), "cozyclay-p60-"));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function openWs(url) {
	return new Promise((res, rej) => {
		const ws = new WebSocket(url);
		ws.once("open", () => res(ws));
		ws.once("error", rej);
	});
}

function nextMsg(ws, predicate = () => true, timeoutMs = 4000) {
	return new Promise((res, rej) => {
		const timer = setTimeout(() => rej(new Error("WebSocket message timeout")), timeoutMs);
		const onMsg = (raw) => {
			const msg = JSON.parse(raw.toString());
			if (!predicate(msg)) return;
			clearTimeout(timer);
			ws.off("message", onMsg);
			res(msg);
		};
		ws.on("message", onMsg);
	});
}

try {
	// 1. Slug-scoped tmp dirs live under <tmp>/cozyclay/<slug>/
	const baseTmp = join(root, "tmp");
	const dirA = makeSlugTmpDir("ep-alpha", "chrome-", { baseTmp });
	const dirB = makeSlugTmpDir("ep-beta", "clips-", { baseTmp });
	assert.equal(dirA.startsWith(join(baseTmp, "cozyclay", "ep-alpha", "chrome-")), true, `expected slug tmp path, got ${dirA}`);
	assert.equal(dirB.startsWith(join(baseTmp, "cozyclay", "ep-beta", "clips-")), true, `expected slug tmp path, got ${dirB}`);
	assert.equal(slugTmpRoot("ep-alpha", { baseTmp }), join(baseTmp, "cozyclay", "ep-alpha"));

	// 2. Per-episode lock: 2 different episodes run in parallel (not blocked by each other)
	createEpisode({ rootDir: root, slug: "ep-a", title: "A", script: ["Un."] });
	createEpisode({ rootDir: root, slug: "ep-b", title: "B", script: ["Deux."] });
	const events = [];
	const tParallel = Date.now();
	await Promise.all([
		withEpisodeLock("ep-a", async () => {
			events.push("a:start");
			await delay(140);
			events.push("a:end");
		}, { rootDir: root }),
		withEpisodeLock("ep-b", async () => {
			events.push("b:start");
			await delay(140);
			events.push("b:end");
		}, { rootDir: root }),
	]);
	const parallelMs = Date.now() - tParallel;
	assert.ok(events.indexOf("b:start") < events.indexOf("a:end") && events.indexOf("a:start") < events.indexOf("b:end"), `different episodes must overlap: ${events.join(", ")}`);
	assert.ok(parallelMs < 260, `different episodes must not serialize (took ${parallelMs}ms)`);

	// 3. Per-episode lock + atomic write: 2 concurrent updates on the SAME episode lose zero updates
	const pathsA = episodePaths("ep-a", { rootDir: root });
	writeJsonAtomic(pathsA.timelineFile, { updates: [] });
	writeJsonAtomic(pathsA.projectFile, { scenes: [], edits: [] });
	writeJsonAtomic(join(pathsA.dir, "cast", "cast.json"), { members: {} });
	const rmw = (tag, file, mutate) => withEpisodeLock(pathsA, async () => {
		const doc = JSON.parse(readFileSync(file, "utf8"));
		await delay(40);
		mutate(doc, tag);
		writeJsonAtomic(file, doc);
	});
	await Promise.all([
		rmw("call-1", pathsA.timelineFile, (d, t) => d.updates.push(t)),
		rmw("call-2", pathsA.timelineFile, (d, t) => d.updates.push(t)),
	]);
	const timelineAfter = JSON.parse(readFileSync(pathsA.timelineFile, "utf8"));
	assert.deepEqual(timelineAfter.updates.sort(), ["call-1", "call-2"], "same-episode updates must serialize without lost writes");
	assert.equal(readdirSync(pathsA.dir).some((name) => name.includes(".tmp-")), false, "atomic write leaves no temp files");

	// Re-entrant sync lock inside async lock does not deadlock, and stale dead-PID lock is recovered
	await withEpisodeLock(pathsA, () => withEpisodeLockSync(pathsA, () => true));
	const staleLock = join(pathsA.dir, ".episode.lock");
	mkdirSync(staleLock, { recursive: true });
	writeFileSync(join(staleLock, "owner.json"), JSON.stringify({ pid: 999_999_999, at: Date.now() - 10_000, token: "dead" }), "utf8");
	assert.equal(withEpisodeLockSync(pathsA, () => "recovered"), "recovered");

	// Atomic live-endpoint write
	const prevXdg = process.env.XDG_CONFIG_HOME;
	process.env.XDG_CONFIG_HOME = join(root, "xdg");
	try {
		publishLiveEndpoint({ port: 5999, token: "tok-atomic", owner: "mcp" });
		assert.equal(readLiveEndpoint(5999)?.token, "tok-atomic");
		removeLiveEndpoint(5999);
		assert.equal(readLiveEndpoint(5999), null);
	} finally {
		if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = prevXdg;
	}

	// 4. Live hub /live/<slug> lanes on one shared port
	assert.deepEqual(parseLiveLane("/live"), { ok: true, lane: null });
	assert.deepEqual(parseLiveLane("/live/ep-a"), { ok: true, lane: "ep-a" });
	assert.equal(parseLiveLane("/live/ep-a/extra").ok, false);
	assert.equal(parseLiveLane("/wrong").ok, false);
	const hub = await startLiveHub(0, { token: "secret-lane-token", owner: "mcp" });
	assert.ok(hub, "live hub started on ephemeral port");
	const sockets = [];
	try {
		// Reject invalid path
		await assert.rejects(() => openWs(`ws://127.0.0.1:${hub.port}/not-live`), "invalid path rejected");

		const edA = await openWs(liveLaneUrl(hub.port, "ep-a"));
		const edB = await openWs(liveLaneUrl(hub.port, "ep-b"));
		sockets.push(edA, edB);
		edA.send(JSON.stringify({ type: "hello", version: 1, role: "editor", workspaceId: "ws-a" }));
		edB.send(JSON.stringify({ type: "hello", version: 1, role: "editor", workspaceId: "ws-b" }));
		const wsAckA = await nextMsg(edA, (m) => m.type === "workspace");
		const wsAckB = await nextMsg(edB, (m) => m.type === "workspace");
		assert.equal(wsAckA.lane, "ep-a");
		assert.equal(wsAckB.lane, "ep-b");

		// Respond to commands on each editor with its own lane tag
		for (const [ed, tag] of [[edA, "from-a"], [edB, "from-b"]]) {
			ed.on("message", (raw) => {
				const frame = JSON.parse(raw.toString());
				if (frame.type === "cmd") ed.send(JSON.stringify({ type: "result", id: frame.id, ok: true, value: { tag } }));
			});
		}

		// Controllers on /live/ep-a and /live/ep-b see ONLY their own lane and route unambiguously
		const ctrlA = await openWs(liveLaneUrl(hub.port, "ep-a"));
		const ctrlB = await openWs(liveLaneUrl(hub.port, "ep-b"));
		const ctrlAll = await openWs(liveLaneUrl(hub.port));
		sockets.push(ctrlA, ctrlB, ctrlAll);
		for (const ctrl of [ctrlA, ctrlB, ctrlAll]) ctrl.send(JSON.stringify({ type: "hello", version: 1, role: "controller", token: "secret-lane-token" }));
		assert.equal((await nextMsg(ctrlA, (m) => m.type === "ready")).lane, "ep-a");
		assert.equal((await nextMsg(ctrlB, (m) => m.type === "ready")).lane, "ep-b");
		assert.equal((await nextMsg(ctrlAll, (m) => m.type === "ready")).lane, null);

		ctrlA.send(JSON.stringify({ type: "status", id: "st-a" }));
		const stA = await nextMsg(ctrlA, (m) => m.id === "st-a");
		assert.deepEqual(stA.value.editors.map((e) => e.handle), ["ws-a"]);

		ctrlB.send(JSON.stringify({ type: "status", id: "st-b" }));
		const stB = await nextMsg(ctrlB, (m) => m.id === "st-b");
		assert.deepEqual(stB.value.editors.map((e) => e.handle), ["ws-b"]);

		ctrlAll.send(JSON.stringify({ type: "status", id: "st-all" }));
		const stAll = await nextMsg(ctrlAll, (m) => m.id === "st-all");
		assert.deepEqual(stAll.value.editors.map((e) => e.handle).sort(), ["ws-a", "ws-b"]);

		// Unambiguous command routing per lane without passing workspaceHandle
		ctrlA.send(JSON.stringify({ type: "cmd", id: "c-a", name: "describe", args: {} }));
		ctrlB.send(JSON.stringify({ type: "cmd", id: "c-b", name: "describe", args: {} }));
		const [resA, resB] = await Promise.all([nextMsg(ctrlA, (m) => m.id === "c-a"), nextMsg(ctrlB, (m) => m.id === "c-b")]);
		assert.deepEqual([resA.ok, resA.value.tag, resB.ok, resB.value.tag], [true, "from-a", true, "from-b"]);
	} finally {
		for (const ws of sockets) try { ws.close(); } catch { /* ignore */ }
		hub.server.close();
	}

	// 5. MCP runtime: versioned folder per build + atomic symlink switch, never updated in place
	const fakePkg = join(root, "pkg");
	const fakeCache = join(root, "rt-cache");
	mkdirSync(join(fakePkg, "bin"), { recursive: true });
	mkdirSync(join(fakePkg, "mcp", "runtime"), { recursive: true });
	mkdirSync(join(fakePkg, "src"), { recursive: true });
	mkdirSync(join(fakePkg, "dist", "app"), { recursive: true });
	cpSync(join(REPO, "bin", "mcp-runtime.mjs"), join(fakePkg, "bin", "mcp-runtime.mjs"));
	writeFileSync(join(fakePkg, "package.json"), JSON.stringify({ name: "cozyclay", version: "3.3.7", type: "module" }));
	writeFileSync(join(fakePkg, "mcp", "server.mjs"), "// v1\n");
	writeFileSync(join(fakePkg, "mcp", "package.json"), JSON.stringify({ type: "module" }));
	writeFileSync(join(fakePkg, "src", "x.js"), "export const v = 1;\n");
	writeFileSync(join(fakePkg, "dist", "app", "index.html"), "<html>build-1</html>");
	writeFileSync(join(fakePkg, "mcp", "runtime", "package.json"), JSON.stringify({ name: "rt", version: "0.1.0", type: "module", dependencies: {} }));
	writeFileSync(join(fakePkg, "mcp", "runtime", "package-lock.json"), JSON.stringify({ name: "rt", version: "0.1.0", lockfileVersion: 3, packages: { "": { name: "rt", version: "0.1.0" } } }));
	// Pre-populate donor node_modules so ensureMcpRuntime runs completely offline
	mkdirSync(join(fakeCache, "node_modules"), { recursive: true });
	writeFileSync(join(fakeCache, "package.json"), JSON.stringify({ name: "rt", version: "0.1.0", type: "module" }));
	for (const mod of ["@modelcontextprotocol/sdk/server/mcp.js", "jpeg-js", "three", "three-mesh-bvh", "three-bvh-csg", "ws", "zod"]) {
		const parts = mod.startsWith("@") ? mod.split("/").slice(0, 2) : [mod];
		const dir = join(fakeCache, "node_modules", ...parts);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "package.json"), JSON.stringify({ name: parts.join("/"), main: "index.js" }));
		writeFileSync(join(dir, "index.js"), "module.exports = {};\n");
		if (mod.includes("/server/mcp.js")) { mkdirSync(join(dir, "server"), { recursive: true }); writeFileSync(join(dir, "server", "mcp.js"), "module.exports = {};\n"); }
	}
	const runEnsure = () => spawnSync(
		process.execPath,
		["--input-type=module", "-e", `import { ensureMcpRuntime } from ${JSON.stringify(join(fakePkg, "bin", "mcp-runtime.mjs"))}; console.log(await ensureMcpRuntime());`],
		{ cwd: fakePkg, env: { ...process.env, COZYCLAY_MCP_RUNTIME_DIR: fakeCache }, encoding: "utf8", timeout: 15_000 },
	);
	const r1 = runEnsure();
	assert.equal(r1.status, 0, r1.stderr);
	const dir1 = r1.stdout.trim();
	writeFileSync(join(fakePkg, "dist", "app", "index.html"), "<html>build-2</html>");
	const r2 = runEnsure();
	assert.equal(r2.status, 0, r2.stderr);
	const dir2 = r2.stdout.trim();
	assert.notEqual(dir1, dir2, "new build gets its own revision folder");
	assert.equal(readFileSync(join(dir1, "dist", "app", "index.html"), "utf8"), "<html>build-1</html>", "old revision stays immutable");
	assert.equal(readFileSync(join(dir2, "dist", "app", "index.html"), "utf8"), "<html>build-2</html>", "new revision has new build");
	const link = join(fakeCache, "current");
	assert.equal(lstatSync(link).isSymbolicLink(), true, "current is a symlink");
	assert.equal(realpathSync(link), realpathSync(dir2), "current points to latest revision");

	console.log(`PASS verify-video-studio-p60 (slug tmp, parallel locks ${parallelMs}ms, atomic RMW, /live/<slug> lanes, versioned MCP runtime)`);
} finally {
	rmSync(root, { recursive: true, force: true });
}
