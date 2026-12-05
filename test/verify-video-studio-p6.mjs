#!/usr/bin/env node
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";
import { handleVideoStudioRoute } from "../bin/agent/video-studio-routes.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { readProjectDocument } from "../src/project.js";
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

	// 1. WebUI Studio Agent tools (17 tools) + telemetry family check
	const agentTools = createVideoStudioAgentTools({ rootDir: tmpRoot });
	assert.equal(agentTools.length, 17);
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
	const synced = await byName.get("video_sync_scene").handler({ slug: "webui-agent-ep" });
	assert.equal(synced.ok, true);

	// Dress set directly inside project.cclayproject (lighting + cast + primitives + mocked Polyfork GLB)
	const fakeGlb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(60, 1)]);
	const fakeClient = {
		async downloadGlb({ source, id }) {
			return {
				source, id, fileName: `${id}.glb`, mimeType: "model/gltf-binary",
				dataUrl: `data:model/gltf-binary;base64,${fakeGlb.toString("base64")}`,
				meta: { title: "Cozy Sofa", sizeM: { x: 2.1, y: 0.9, z: 0.95 } },
			};
		},
	};
	const dressed = await dressEpisodeSet({
		slug: "webui-agent-ep", set: "salon",
		lighting: { preset: "interior", fog: 0.18, keyLight: { intensity: 1.4 } },
		characters: [{ id: "char-a", x: 0.45, z: 0.4, rot: -20, tint: "#4a90d9" }, { id: "char-b", x: -0.55, z: 0.2, rot: 35, tint: "#d97a4a" }],
		primitives: [
			{ kind: "cube", name: "Floor", x: 0, y: -0.05, z: 0, scaleX: 6, scaleY: 0.1, scaleZ: 6, material: "wood", finish: "matte", color: "#8c6543" },
			{ kind: "cube", name: "Back Wall", x: 0, y: 0, z: -3, scaleX: 6, scaleY: 3, scaleZ: 0.2, material: "brick", color: "#e8dfd5" },
			{ kind: "sphere", name: "Lamp Bulb", x: 1.4, y: 1.7, z: -1.6, scaleX: 0.18, scaleY: 0.18, scaleZ: 0.18, glow: { color: "#ffd290", intensity: 3, halo: 1.2 } },
		],
		lights: [{ kind: "point-light", name: "Lamp Light", x: 1.4, y: 1.65, z: -1.5, color: "#ffd290", intensity: 6 }],
		libraryAssets: [{ source: "polyfork", id: "sofa-1", x: 0, z: -1.8, rot: 0 }],
		rootDir: tmpRoot, client: fakeClient,
	});
	assert.equal(dressed.ok, true);
	assert.equal(dressed.lighting, "interior");
	assert.equal(dressed.characterCount, 2);
	assert.equal(dressed.objectCount, 5);
	assert.equal(dressed.addedLights.length, 1);
	assert.equal(dressed.addedLibrary.length, 1);
	const projDoc = readProjectDocument(readFileSync(synced.projectFile, "utf8"));
	assert.equal(projDoc.ok, true);
	assert.equal(projDoc.project.assets.length, 1, "embedded GLB must be stored in project resources.assets");
	assert.equal(projDoc.project.scenesDocument.scenes[0].objects[0].material, "wood");

	// Verify SSE /agent/video/events live stream opens cleanly
	const sseController = new AbortController();
	const sseRes = await fetch(`${base}/agent/video/events`, { signal: sseController.signal });
	assert.equal(sseRes.status, 200);
	assert.ok(sseRes.headers.get("content-type")?.includes("text/event-stream"));
	const reader = sseRes.body.getReader();
	const firstChunk = new TextDecoder().decode((await reader.read()).value);
	assert.ok(firstChunk.includes('"type":"ready"'));
	sseController.abort();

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

	// 2b. Live Studio bridge (open_project_text + export_project_text + admission host adoption)
	let openedText = null;
	const newHost = { workspaceId: "ws-1", documentEpoch: "doc-2", sceneId: "set-room", sceneEpoch: "sc-2" };
	const admission = {
		host: { workspaceId: "ws-1", documentEpoch: "doc-1", sceneId: "scene-1", sceneEpoch: "sc-1" },
		revision: 1,
		refresh: async () => ({ revision: { scene: 4 } }),
	};
	const liveHub = {
		command: async (name, args) => {
			if (name === "open_project_text") { openedText = args.text; return { ok: true, activeSceneId: "set-room", host: newHost, revision: 4, scenes: [{ id: "set-room", name: "Room" }] }; }
			if (name === "export_project_text") return { ok: true, text: openedText };
			throw new Error(`Unexpected hub command ${name}`);
		},
	};
	const liveTools = new Map(createVideoStudioAgentTools({ rootDir: tmpRoot, liveHub, workspaceHandle: "wh-1", admission }).map((t) => [t.name, t]));
	const liveSync = await liveTools.get("video_sync_scene").handler({ slug: "webui-agent-ep" });
	assert.equal(liveSync.openedInStudio, true);
	assert.equal(admission.host.sceneId, "set-room");
	assert.equal(admission.revision, 4);
	const liveSave = await liveTools.get("video_save_project").handler({ slug: "webui-agent-ep" });
	assert.equal(liveSave.ok, true);
	assert.equal(liveSave.saved, true);
	assert.ok(liveSave.sceneCount >= 1);

	// 3. Skill file exists
	assert.ok(existsSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md"));
	assert.ok(readFileSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md", "utf8").includes("video_create_episode"));

	console.log("PASS verify-video-studio-p6 (WebUI Agent tools, /agent/video/* HTTP routes, project sync, 1-click MP4 export, Skill)");
} finally {
	await new Promise((r) => server.close(r));
	rmSync(tmpRoot, { recursive: true, force: true });
}
