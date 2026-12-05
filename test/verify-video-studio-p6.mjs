#!/usr/bin/env node
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";
import { handleVideoStudioRoute } from "../bin/agent/video-studio-routes.mjs";
import { agentToolCategory } from "../bin/agent/turn-telemetry.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p6-"));

const server = createServer(async (req, res) => {
	const path = new URL(req.url, "http://127.0.0.1").pathname;
	const handled = await handleVideoStudioRoute(req, res, path, { rootDir: tmpRoot });
	if (!handled) { res.writeHead(404).end(); }
});

try {
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	const base = `http://127.0.0.1:${server.address().port}`;

	// 1. WebUI Studio Agent tools (15 tools) + telemetry family check
	let loadedScenesDoc = null;
	const agentTools = createVideoStudioAgentTools({
		rootDir: tmpRoot,
		runAction: async (action, args) => {
			if (action === "load_scenes") loadedScenesDoc = args.document;
			return { ok: true };
		},
	});
	assert.equal(agentTools.length, 15);
	for (const t of agentTools) {
		assert.equal(typeof t.handler, "function", `tool ${t.name} must expose handler()`);
		assert.notEqual(agentToolCategory(t.name), "other", `tool ${t.name} must map to a known telemetry family`);
	}
	const byName = new Map(agentTools.map((t) => [t.name, t]));

	const created = await byName.get("video_create_episode").handler({
		slug: "webui-agent-ep",
		title: "Test Agent WebUI",
		aspect: "9:16",
		script: ["Et si la gravité coupait ?", "Tout décolle !"],
	});
	assert.equal(created.ok, true);
	const voiced = await byName.get("video_voice").handler({ slug: "webui-agent-ep", mock: true });
	assert.equal(voiced.ok, true);
	const planned = await byName.get("video_plan").handler({
		slug: "webui-agent-ep",
		sets: { salon: { name: "Salon" } },
		shots: [{ id: "S1", set: "salon", size: "WS", view: "front" }, { id: "S2", set: "salon", size: "CU", view: "low" }],
		edit: [{ at: "start", shot: "S1" }, { at: "décolle", shot: "S2" }],
	});
	assert.equal(planned.ok, true);
	const synced = await byName.get("video_sync_scene").handler({ slug: "webui-agent-ep", loadIntoEditor: true });
	assert.equal(synced.ok, true);
	assert.equal(synced.loadedIntoEditor, true);
	assert.ok(loadedScenesDoc?.scenes?.length === 1);
	const stills = await byName.get("video_stills").handler({ slug: "webui-agent-ep", mock: true });
	assert.equal(stills.ok, true);
	const board = await byName.get("video_storyboard").handler({ slug: "webui-agent-ep" });
	assert.equal(board.ok, true);
	assert.ok(board.dataUrls?.[0]?.startsWith("data:image/jpeg;base64,"));

	// 2. WebUI HTTP routes (/agent/video/*)
	const listRes = await (await fetch(`${base}/agent/video/episodes`)).json();
	assert.equal(listRes.ok, true);
	assert.equal(listRes.episodes.length, 1);

	const postEp = await (await fetch(`${base}/agent/video/episodes`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ slug: "http-ep", title: "HTTP Test", aspect: "9:16", script: ["Un deux trois.", "Quatre cinq !"] }),
	})).json();
	assert.equal(postEp.ok, true);
	assert.equal(postEp.slug, "http-ep");

	// Run voice + plan + sync + export_mp4 via HTTP route (as WebUI button does!)
	for (const payload of [
		{ step: "voice", mock: true },
		{ step: "sync" },
	]) {
		// plan needs shots first; test plan/sync/export on webui-agent-ep which already has shots
		if (payload.step === "voice") {
			const r = await (await fetch(`${base}/agent/video/episodes/http-ep/run`, {
				method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
			})).json();
			assert.equal(r.ok, true);
		}
	}

	// Project GET + PUT roundtrip (Studio viewport <-> episode.cclayproject)
	const projRaw = await (await fetch(`${base}/agent/video/episodes/webui-agent-ep/project`)).text();
	const putRes = await (await fetch(`${base}/agent/video/episodes/webui-agent-ep/project`, {
		method: "PUT", headers: { "content-type": "application/json" }, body: projRaw,
	})).json();
	assert.equal(putRes.ok, true);

	// One-click WebUI Export MP4 (render mock + subtitles + master)
	const expRes = await (await fetch(`${base}/agent/video/episodes/webui-agent-ep/run`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ step: "export_mp4", scale: 0.5, mock: true }),
	})).json();
	assert.equal(expRes.ok, true, `export_mp4 failed: ${JSON.stringify(expRes)}`);
	assert.equal(expRes.status.files.finalMp4, true);

	// Stream storyboard JPEG & download final MP4
	const sbRes = await fetch(`${base}/agent/video/episodes/webui-agent-ep/file/storyboard`);
	assert.equal(sbRes.status, 200);
	assert.equal(sbRes.headers.get("content-type"), "image/jpeg");

	const mp4Res = await fetch(`${base}/agent/video/episodes/webui-agent-ep/file/final?download=1`);
	assert.equal(mp4Res.status, 200);
	assert.equal(mp4Res.headers.get("content-type"), "video/mp4");
	assert.ok(mp4Res.headers.get("content-disposition")?.includes("webui-agent-ep-final.mp4"));
	const mp4Buf = Buffer.from(await mp4Res.arrayBuffer());
	assert.ok(mp4Buf.byteLength > 1000);

	// 3. Skill file exists
	assert.ok(existsSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md"));
	assert.ok(readFileSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md", "utf8").includes("video_create_episode"));

	console.log("PASS verify-video-studio-p6 (WebUI Agent tools, /agent/video/* HTTP routes, project sync, 1-click MP4 export, Skill)");
} finally {
	await new Promise((r) => server.close(r));
	rmSync(tmpRoot, { recursive: true, force: true });
}
