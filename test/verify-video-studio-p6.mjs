#!/usr/bin/env node
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";
import { handleVideoStudioRoute, readTextBody } from "../bin/agent/video-studio-routes.mjs";
import { saveEpisodeFromLiveStudio } from "../bin/agent/video-studio-live-bridge.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { createProjectDocument, readProjectDocument } from "../src/project.js";
import { createSceneDocument } from "../src/scenes.js";
import { liveSyncAction, openLiveProject } from "../src/panels/video-live-sync.js";
import { agentToolCategory } from "../bin/agent/turn-telemetry.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p6-"));

const server = createServer(async (req, res) => {
	const path = new URL(req.url, "http://127.0.0.1").pathname;
	const handled = await handleVideoStudioRoute(req, res, path, { rootDir: tmpRoot });
	if (!handled) { res.writeHead(404).end(); }
});

try {
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	const base = `http://127.0.0.1:${server.address().port}`;

	// 1. WebUI Studio Agent tools (24 tools, video_note, video_journal and video_frame_shot included) + telemetry family check
	const agentTools = createVideoStudioAgentTools({ rootDir: tmpRoot });
	assert.equal(agentTools.length, 24);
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
	const createdAgain = await byName.get("video_create_episode").handler({ slug: "webui-agent-ep", title: "Autre", script: ["Un."] });
	assert.deepEqual([createdAgain.ok, createdAgain.code], [false, "EPISODE_EXISTS"], "the agent tool refuses to recreate an episode");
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
	const postAgain = await fetch(`${base}/agent/video/episodes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: "http-ep", title: "Autre" }) });
	const postAgainBody = await postAgain.json();
	assert.equal(postAgain.status, 409);
	assert.deepEqual([postAgainBody.ok, postAgainBody.code, typeof postAgainBody.error], [false, "EPISODE_EXISTS", "string"]);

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
	const freshStudio = JSON.stringify(createProjectDocument({ scenesDocument: createSceneDocument(), name: "Untitled" })); // a new Studio: one empty scene
	const liveHub = {
		command: async (name, args) => {
			if (name === "open_project_text") { openedText = args.text; return { ok: true, activeSceneId: "set-room", host: newHost, revision: 4, scenes: [{ id: "set-room", name: "Room" }] }; }
			if (name === "export_project_text") return { ok: true, text: openedText ?? freshStudio };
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

	// 2c. Saving the Studio into an episode: an export marked with another episode is refused even when both share set-salon.
	const makeEpisode = async (slug) => {
		await byName.get("video_create_episode").handler({ slug, title: slug, script: ["Un salon calme.", "Puis tout bouge !"] });
		await byName.get("video_voice").handler({ slug, mock: true });
		await byName.get("video_plan").handler({ slug, sets: { salon: { name: "Salon" } }, shots: [{ id: "S1", set: "salon", size: "WS", view: "front" }], edit: [{ at: "start", shot: "S1" }] });
		return syncEpisodeScene({ slug, rootDir: tmpRoot }).projectFile;
	};
	const fileA = await makeEpisode("mark-a"), fileB = await makeEpisode("mark-b");
	const textA = readFileSync(fileA, "utf8"), textB = readFileSync(fileB, "utf8");
	assert.equal(JSON.parse(textB).workspace.videoEpisode, "mark-b", "sync marks the project with its episode");
	const exportOnly = (text) => ({ command: async (name) => { assert.equal(name, "export_project_text"); return { ok: true, text }; } });
	const saveInto = (slug, text) => saveEpisodeFromLiveStudio({ slug, rootDir: tmpRoot, liveHub: exportOnly(text), workspaceHandle: "w" });
	const intoB = await saveInto("mark-b", textA);
	assert.deepEqual([intoB.saved, intoB.reason, intoB.openEpisode], [false, "other_project", "mark-a"]);
	assert.equal(readFileSync(fileB, "utf8"), textB, "the other episode's file is untouched");
	assert.equal(existsSync(`${fileB}.bak`), false);
	await byName.get("video_create_episode").handler({ slug: "mark-c", title: "Sans projet", script: ["Un."] });
	assert.equal((await saveInto("mark-c", textA)).reason, "other_project", "an episode without a project file is guarded too");
	assert.equal(existsSync(join(dirname(fileA), "..", "mark-c", "project.cclayproject")), false);
	const liveA = JSON.parse(textA);
	liveA.scenes.scenes[0].name = "Salon (Studio)";
	const intoA = await saveInto("mark-a", JSON.stringify(liveA));
	assert.equal(intoA.saved, true, "the same mark is written");
	assert.equal(JSON.parse(readFileSync(fileA, "utf8")).scenes.scenes[0].name, "Salon (Studio)");
	assert.equal(readFileSync(`${fileA}.bak`, "utf8"), textA, "the previous file is kept as .bak");
	assert.deepEqual(readdirSync(dirname(fileA)).filter((name) => name.endsWith(".tmp")), [], "no temporary file left");
	// Without a mark (projects made before it), the shared-scene rule stays: no shared scene is refused, a shared one is written.
	const unmarked = JSON.parse(textA);
	delete unmarked.workspace.videoEpisode;
	const foreign = structuredClone(unmarked);
	foreign.scenes.scenes.forEach((sc, i) => { sc.id = `scene-${i}`; });
	foreign.scenes.activeSceneId = "scene-0";
	assert.equal((await saveInto("mark-b", JSON.stringify(foreign))).reason, "other_project");
	assert.equal(readFileSync(fileB, "utf8"), textB);
	assert.equal((await saveInto("mark-b", JSON.stringify(unmarked))).saved, true);

	// 2d. video_sync_scene keeps the Studio's work: this episode's is saved first; another project with work is not replaced.
	const studioHolding = (text) => {
		const calls = [];
		return { calls, command: async (name, args) => {
			calls.push(name);
			if (name === "export_project_text") return { ok: true, text };
			if (name === "open_project_text") return { ok: true, activeSceneId: args.activeSceneId ?? null };
			throw new Error(name);
		} };
	};
	const syncWith = (hub) => createVideoStudioAgentTools({ rootDir: tmpRoot, liveHub: hub, workspaceHandle: "w" }).find((t) => t.name === "video_sync_scene").handler;
	const busy = studioHolding(textB); // mark-b as synced, with its seeded character: work
	const fileANow = readFileSync(fileA, "utf8");
	await assert.rejects(syncWith(busy)({ slug: "mark-a" }), (error) => error.code === "OTHER_PROJECT_OPEN" && error.message.includes("replaceOpenProject: true"));
	assert.deepEqual(busy.calls, ["export_project_text"], "nothing opened over it");
	assert.equal(readFileSync(fileA, "utf8"), fileANow, "nothing synced");
	assert.equal((await syncWith(busy)({ slug: "mark-a", replaceOpenProject: true })).openedInStudio, true);
	assert.equal((await syncWith(studioHolding(freshStudio))({ slug: "mark-a" })).openedInStudio, true, "an empty Studio is replaced as before");
	const working = JSON.parse(readFileSync(fileA, "utf8"));
	working.scenes.scenes[0].objects.push({ id: "obj-live", renderer: "cube", name: "Fait dans le Studio", x: 0, y: 0, z: 0 });
	const sameEpisode = studioHolding(JSON.stringify(working));
	await syncWith(sameEpisode)({ slug: "mark-a" });
	assert.deepEqual(sameEpisode.calls, ["export_project_text", "open_project_text"]);
	assert.ok(JSON.parse(readFileSync(fileA, "utf8")).scenes.scenes[0].objects.some((o) => o.id === "obj-live"), "the Studio's work on this episode survives the sync");

	// 2e. The panel's live sync: only the panel open on that episode reloads it; a failed open is an error.
	const updated = (slug) => ({ type: "project.updated", slug, sceneId: "set-salon" });
	assert.deepEqual(liveSyncAction({ open: true, slug: "a", ev: updated("a") }), { kind: "open", slug: "a", sceneId: "set-salon" });
	assert.equal(liveSyncAction({ open: false, slug: "a", ev: updated("a") }).kind, "ignore", "a closed panel never reloads");
	assert.equal(liveSyncAction({ open: true, slug: "b", ev: updated("a") }).kind, "ignore", "nor one showing another episode");
	assert.equal(liveSyncAction({ open: true, slug: "", ev: updated("a") }).kind, "ignore");
	const savedEv = { type: "episode.saved", slug: "a" };
	assert.deepEqual(liveSyncAction({ open: true, slug: "b", ev: savedEv }), { kind: "refresh", select: null });
	assert.deepEqual(liveSyncAction({ open: false, slug: "", ev: savedEv }), { kind: "refresh", select: null });
	assert.deepEqual(liveSyncAction({ open: true, slug: "", ev: savedEv }), { kind: "refresh", select: "a" });
	const served = (project) => async () => ({ ok: true, json: async () => project });
	await assert.rejects(openLiveProject({ slug: "a", studio: { open: async () => ({ ok: false, reason: "future" }) }, fetchImpl: served({ scenes: {} }) }), /future/);
	await assert.rejects(openLiveProject({ slug: "a", studio: { open: async () => ({ ok: true }) }, fetchImpl: async () => ({ ok: false, status: 404 }) }), /404/);
	const openedTexts = [];
	await openLiveProject({ slug: "a", sceneId: "set-rue", studio: { open: async (text) => { openedTexts.push(JSON.parse(text)); return { ok: true }; } }, fetchImpl: served({ scenes: { activeSceneId: "set-salon" } }) });
	assert.equal(openedTexts[0].scenes.activeSceneId, "set-rue");

	// 2f. Request bodies: bytes are decoded once (« été » cut inside a character stays whole), and a body over the limit is refused.
	const ete = Buffer.from("été", "utf8");
	const cut = async function* () { yield ete.subarray(0, 1); yield ete.subarray(1, 4); yield ete.subarray(4); };
	assert.equal(await readTextBody(cut(), 1024), "été");
	await assert.rejects(readTextBody(cut(), ete.length - 1), (error) => error.code === "PAYLOAD_TOO_LARGE");

	// 2g. video_manual: the video rules are served on demand, one text per surface, instead of riding in every Studio turn's
	// system prompt (which an MCP client never sees). Each surface's manual names only tools that surface registers.
	const { STUDIO_SYSTEM_PROMPT } = await import("../bin/agent/studio-prompt.mjs");
	const { lightGuide } = await import("../bin/video-studio/director-light.mjs");
	const { createToolHandlers } = await import("../mcp/tool-handlers.mjs");
	const { createAssetLibraryStudioTools } = await import("../bin/agent/asset-library/studio-tools.mjs");
	const { AGENT_TOOL_NAMES } = await import("../src/analytics-values.js");
	assert.doesNotMatch(STUDIO_SYSTEM_PROMPT, /Video Studio|storyboard/i, "the video rules left the Studio prompt");
	const mcpTools = createToolHandlers({});
	const mcpManualTool = mcpTools.find((t) => t.name === "video_manual");
	assert.ok(mcpManualTool, "MCP registers video_manual");
	assert.deepEqual([mcpManualTool.annotations.readOnlyHint, mcpManualTool.annotations.destructiveHint], [true, false], "video_manual is read-only");
	const agentManual = (await byName.get("video_manual").handler({})).manual;
	const mcpManual = (await mcpManualTool.handler({})).content[0].text;
	const registries = {
		agent: new Set([...AGENT_TOOL_NAMES, ...createAssetLibraryStudioTools({ env: {} }).map((t) => t.name), ...agentTools.map((t) => t.name)]),
		mcp: new Set(mcpTools.map((t) => t.name)),
	};
	// lightGuide's own figures (French decimals), so the manual cannot drift from the build turn's light rule
	const guide = lightGuide({ interior: true }).replace(/(\d),(\d)/g, "$1.$2");
	const [, exposure, ambient] = guide.match(/exposure (\d\.\d à \d\.\d) et ambient (\d\.\d à \d\.\d)/) ?? [];
	const [, reach] = guide.match(/range au moins (\d\.\d) fois/) ?? [];
	assert.ok(exposure && ambient && reach, "lightGuide still states exposure, ambient and reach");
	for (const [surface, manual] of [["agent", agentManual], ["mcp", mcpManual]]) {
		assert.ok(typeof manual === "string" && manual.length > 2000, `${surface}: video_manual answers the manual`);
		assert.doesNotMatch(manual, /\b(lower|reduce|dim)\b[^.]{0,40}\b(ambient|exposure)\b|0\.65|0\.3-0\.5/i, `${surface}: no advice to darken the picture`);
		assert.ok(manual.includes(`exposure ${exposure.replace(" à ", " to ")} and ambient ${ambient.replace(" à ", " to ")}`), `${surface}: the light rule of lightGuide`);
		assert.ok(manual.includes(`range at least ${reach} times its distance to its target, or 0`), `${surface}: a light reaches what it lights`);
		assert.match(manual, /gain 0\.05 to 0\.08/);
		assert.match(manual, /15 to 20 a minute, gain 0\.1 to 0\.25/);
		assert.match(manual, /ambience bed per set, gain 0\.03 to 0\.1/);
		assert.match(manual, /video_mixcheck must answer ok: true before the master/);
		assert.doesNotMatch(manual, /2-4 (distinct )?sets|6-10 (coherent )?props/, `${surface}: no frozen short-form counts`);
		const cited = [...new Set(manual.match(/\b[a-z]+(?:_[a-z]+)+\b/g))];
		assert.deepEqual(cited.filter((name) => !registries[surface].has(name)), [], `${surface}: the manual cites only tools of its surface`);
		assert.ok(cited.includes("video_mixcheck") && cited.includes("video_sfx"), `${surface}: the manual names the checks`);
	}
	for (const name of ["video_direct", "video_check_shots", "video_cast"]) assert.ok(agentManual.includes(name), `agent manual cites ${name}`);
	assert.ok(agentManual.indexOf("video_direct") < agentManual.indexOf("video_create_episode"), "the director comes before the manual steps");
	assert.throws(() => videoManual({ surface: "web" }), /unknown surface/);
	for (const description of [byName.get("video_create_episode").description, mcpTools.find((t) => t.name === "video_create_episode").description]) {
		assert.match(description, /call video_manual first/);
	}
	assert.match(byName.get("video_manual").description, /call it first/);
	assert.match(mcpManualTool.description, /call it first/);

	// 3. Skill file exists
	assert.ok(existsSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md"));
	assert.ok(readFileSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md", "utf8").includes("video_create_episode"));

	console.log("PASS verify-video-studio-p6 (WebUI Agent tools, /agent/video/* HTTP routes, project sync, 1-click MP4 export, Skill)");
} finally {
	await new Promise((r) => server.close(r));
	rmSync(tmpRoot, { recursive: true, force: true });
}
