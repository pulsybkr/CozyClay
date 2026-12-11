#!/usr/bin/env node
/**
 * Several CLIs on one live port, each on its own project: the first MCP server owns the hub; a later one finds the
 * port taken and drives that hub as a controller (live-relay.mjs), reaching only the editor tab of its lane
 * (COZYCLAY_LIVE_LANE=<slug>; the tab opened with ?lane=<slug>). A lane with no tab stays memory-only.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { liveControlUrl } from "../src/live-control.js";
import { resolveLiveLane } from "../src/live-lane.js";
import { liveLaneFromEnv } from "./live-relay.mjs";

const configHome = mkdtempSync(join(tmpdir(), "cozyclay-live-relay-"));
const serverPath = fileURLToPath(new URL("./server.mjs", import.meta.url));

const reservePort = () => new Promise((resolve, reject) => {
	const server = createServer();
	server.once("error", reject);
	server.listen(0, "127.0.0.1", () => {
		const { port } = server.address();
		server.close((error) => (error ? reject(error) : resolve(port)));
	});
});

const withTimeout = (promise, label, ms = 15_000) => {
	let timer;
	return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), ms); })])
		.finally(() => clearTimeout(timer));
};

/** A tab on one lane that answers `describe` with its own scene name. */
const openTab = async (port, lane, sceneName) => {
	// Node's own WebSocket (as bin/live/client.mjs): a local tab without a browser Origin is admitted as an editor.
	const socket = new WebSocket(liveControlUrl(String(port), lane));
	const received = [];
	const welcome = new Promise((resolve) => socket.addEventListener("message", (event) => {
		const frame = JSON.parse(String(event.data));
		if (frame.type === "workspace") return resolve(frame);
		if (frame.type !== "cmd") return;
		received.push(frame.name);
		const value = frame.name === "describe" ? { sceneName } : {};
		socket.send(JSON.stringify({ type: "result", id: frame.id, ok: true, value }));
	}));
	await withTimeout(new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve, { once: true });
		socket.addEventListener("error", () => reject(new Error(`${lane} tab could not connect`)), { once: true });
	}), `${lane} tab open`);
	socket.send(JSON.stringify({ type: "hello", role: "editor", version: 1, workspaceId: `tab-${lane}`, meta: { project: lane } }));
	const frame = await withTimeout(welcome, `${lane} workspace`);
	return { socket, received, handle: frame.handle };
};

const clients = [];
const startMcp = async (port, lane = null) => {
	const env = { ...process.env, XDG_CONFIG_HOME: configHome, COZYCLAY_LIVE_LANE: lane ?? "" };
	const client = new Client({ name: `relay-verify-${lane ?? "owner"}`, version: "1.0.0" });
	await withTimeout(client.connect(new StdioClientTransport({ command: process.execPath, args: [serverPath, "--live-port", String(port)], env })), "MCP start", 30_000);
	clients.push(client);
	return client;
};
const textOf = async (client, name, args = {}) => (await client.callTool({ name, arguments: args })).content?.[0]?.text ?? "";

const tabs = [];
try {
	// 1. The pieces: a lane from the Studio URL, from the environment, and the URL a laned tab dials.
	assert.equal(resolveLiveLane("?lane=EP-A"), "ep-a");
	assert.equal(resolveLiveLane("?lane=../x"), null, "a lane that is not a slug joins no lane");
	assert.equal(resolveLiveLane(""), null);
	assert.equal(liveControlUrl("5184", "ep-a"), "ws://127.0.0.1:5184/live/ep-a");
	assert.equal(liveControlUrl("5184", null), "ws://127.0.0.1:5184/live");
	assert.equal(liveLaneFromEnv({ COZYCLAY_LIVE_LANE: "Speed-Pari" }), "speed-pari");
	assert.equal(liveLaneFromEnv({}), null);
	assert.throws(() => liveLaneFromEnv({ COZYCLAY_LIVE_LANE: "a/b" }), /not a lane slug/);

	// 2. One port: the owner, then one tab per project.
	const port = await reservePort();
	await startMcp(port);
	const tabA = await openTab(port, "ep-a", "Plateau A");
	const tabB = await openTab(port, "ep-b", "Plateau B");
	tabs.push(tabA, tabB);

	// 3. Two more CLIs on the same port, each on its lane, reach only their own tab through the owner's hub.
	const cliA = await startMcp(port, "ep-a");
	const cliB = await startMcp(port, "ep-b");
	assert.match(await textOf(cliA, "describe_scene"), /Plateau A/, "the ep-a session sees the ep-a tab");
	assert.match(await textOf(cliB, "describe_scene"), /Plateau B/, "the ep-b session sees the ep-b tab");
	assert.ok(tabA.received.includes("describe") && tabB.received.includes("describe"));
	const statusA = await textOf(cliA, "live_status");
	assert.match(statusA, /tab-ep-a/);
	assert.doesNotMatch(statusA, /tab-ep-b/, "live_status lists only this session's lane");

	// 4. A lane with no tab stays memory-only: no error, its own scene, the reason given.
	const cliZ = await startMcp(port, "ep-z");
	const before = tabA.received.length + tabB.received.length;
	assert.doesNotMatch(await textOf(cliZ, "describe_scene"), /Plateau/, "an empty lane never borrows another project's tab");
	assert.match(await textOf(cliZ, "live_status"), /owned by another session[\s\S]*memory-only/);
	assert.equal(tabA.received.length + tabB.received.length, before, "an empty lane sends nothing to the other tabs");

	console.log("PASS verify-live-relay: one live port, several MCP sessions, each on its lane (relay through the owner's hub; empty lane stays memory-only)");
} finally {
	for (const tab of tabs) tab.socket.close();
	for (const client of clients.reverse()) await client.close().catch(() => {});
	rmSync(configHome, { recursive: true, force: true });
}
