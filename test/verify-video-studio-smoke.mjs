#!/usr/bin/env node
// End-to-end Video Studio MCP smoke test (roadmap § Tests de non-régression):
// spawns the real MCP server over stdio with the official SDK client in a temp
// folder and runs a full mini-episode offline (no network, no Modal, no GPU,
// repo UE5 fixture served on loopback in place of VRoid).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readJournal } from "../bin/video-studio/journal.mjs";
import { buildUe5Glb } from "./fixtures/ue5-character-glb.mjs";

const requireMcp = createRequire(new URL("../mcp/package.json", import.meta.url));
const { Client } = requireMcp("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = requireMcp("@modelcontextprotocol/sdk/client/stdio.js");

const SERVER = fileURLToPath(new URL("../mcp/server.mjs", import.meta.url));
const EXPECTED_VIDEO_TOOLS = [
	"video_animate_shot", "video_cast", "video_check_shots", "video_create_episode", "video_dress_set",
	"video_frame_shot", "video_job_status", "video_journal", "video_manual", "video_master", "video_mixcheck",
	"video_motion_grid", "video_note", "video_plan", "video_render_clips", "video_sfx",
	"video_sfx_library", "video_shot_scene", "video_stills", "video_storyboard", "video_subtitles",
	"video_sync_scene", "video_voice",
];

function startFakeVroid() {
	const { bytes } = buildUe5Glb();
	const vrm = Buffer.from(bytes);
	const portrait = execFileSync("ffmpeg", [
		"-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x4488cc:s=64x64",
		"-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-",
	], { timeout: 15_000 });
	const server = createServer((req, res) => {
		const path = (req.url || "/").split("?")[0];
		if (path === "/api/schema") { res.writeHead(200, { "content-type": "application/json" }); res.end("{}"); return; }
		if (path === "/api/characters" && req.method === "POST") {
			req.resume();
			req.on("end", () => { res.writeHead(201, { "content-type": "application/json" }); res.end(JSON.stringify({ id: "leo_smoke" })); });
			return;
		}
		if (path.endsWith("/download.vrm")) { res.writeHead(200, { "content-type": "application/octet-stream" }); res.end(vrm); return; }
		if (path.endsWith("/preview_portrait.png")) { res.writeHead(200, { "content-type": "image/png" }); res.end(portrait); return; }
		res.writeHead(404);
		res.end("not found");
	});
	return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

const rootDir = mkdtempSync(join(tmpdir(), "cozyclay-video-smoke-"));
const vroid = await startFakeVroid();
const client = new Client({ name: "cozyclay-video-smoke", version: "1.0.0" });
const transport = new StdioClientTransport({
	command: process.execPath,
	args: [SERVER, "--live-port", String(5600 + (process.pid % 400))],
	env: {
		...process.env,
		COZYCLAY_PROJECT_ROOT: rootDir,
		COZYCLAY_VIDEO_SETTINGS: join(rootDir, "video-studio.json"),
		COZYCLAY_VIDEO_SOURCE_CHECK: "off",
		COZYCLAY_JUDGE: "off",
		COZYCLAY_RENDER: "local",
		COZYCLAY_VROID_URL: vroid.url,
	},
});

async function callJson(name, args) {
	const result = await client.callTool({ name, arguments: args });
	const raw = result.content?.find((item) => item.type === "text")?.text ?? "";
	assert.notEqual(result.isError, true, `${name} returned isError: ${raw.slice(0, 400)}`);
	const parsed = JSON.parse(raw);
	assert.equal(parsed.ok, true, `${name} returned ok !== true: ${raw.slice(0, 400)}`);
	return parsed;
}

// video_render_clips and video_master answer at once with a background job (bin/video-studio/jobs.mjs): follow it with
// video_job_status, as an agent does, and hand back the tool's full answer once done.
async function callJob(name, args) {
	const started = await callJson(name, args);
	assert.equal(started.job?.status, "running", `${name} starts a background job`);
	for (const until = Date.now() + 120_000; Date.now() < until;) {
		const { job } = await callJson("video_job_status", { slug: args.slug, rootDir: args.rootDir, jobId: started.job.id });
		if (job.status === "done") return job.result;
		assert.equal(job.status, "running", `${name} job failed: ${job.error}`);
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	throw new Error(`${name} job still running after 120 s`);
}

try {
	const t0 = Date.now();
	await client.connect(transport);

	const { tools } = await client.listTools();
	const videoNames = tools.map((t) => t.name).filter((n) => n.startsWith("video_")).sort();
	assert.deepEqual(videoNames, EXPECTED_VIDEO_TOOLS, `expected all ${EXPECTED_VIDEO_TOOLS.length} video_* tools`);

	const slug = "smoke-ep";
	await callJson("video_create_episode", {
		slug, rootDir, title: "Smoke Test", lang: "fr", aspect: "9:16", fps: 24,
		script: ["Léo regarde la table.", "La lampe éclaire la pièce."],
	});
	await callJson("video_voice", { slug, rootDir, mock: true });
	await callJson("video_plan", {
		slug, rootDir,
		sets: { salon: { name: "Salon", environment: "un salon simple", cast: "Léo, 14 ans" } },
		shots: [
			{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", subject: "Léo", present: ["Léo"], action: "se tient debout" },
			{ id: "S2", set: "salon", kind: "broll", size: "CU", view: "front", move: "static", focus: "table", action: "plan sur la table" },
		],
		edit: [{ at: "start", shot: "S1" }, { at: "La", shot: "S2" }],
	});
	await callJson("video_sync_scene", { slug, rootDir });
	await callJson("video_cast", {
		slug, rootDir, attachPortraits: false,
		characters: [{ name: "Léo", recipe: { schemaVersion: 2, gender: "male", skin: { tint: "#ffffff" }, hair: { hairSet: "h1", color: "#222222" }, face: { eyeTint: "#334455" }, outfit: { tops: "t1", bottoms: "b1", shoes: "s1" } } }],
	});
	const shotScene = await callJson("video_shot_scene", { slug, rootDir, shotId: "S1" });
	const chars = shotScene.scene.characters;
	const actorId = Array.isArray(chars) ? chars[0]?.id : Object.keys(chars ?? {})[0];
	assert.ok(actorId, "video_shot_scene exposes at least one character");
	await callJson("video_animate_shot", {
		slug, rootDir, shotId: "S1",
		spec: { [actorId]: [[0, "idle", { over: 0 }], [Math.max(1, Math.floor((shotScene.frameCount ?? 12) / 2)), "pose", { nod: 1 }]] },
	});
	await callJob("video_render_clips", { slug, rootDir, mock: true, skipChecks: true, reason: "smoke : rien n'est contrôlé", scale: 0.25 });
	const mastered = await callJob("video_master", { slug, rootDir, subtitles: false });

	const epDir = join(rootDir, "episodes", slug);
	const expectedFiles = [
		join(epDir, "timeline.json"),
		join(epDir, "project.cclayproject"),
		join(epDir, "cast", "cast.json"),
		join(epDir, "cast", "leo.vrm"),
		join(epDir, "motions", "S1.json"),
		join(epDir, "out", "clips", "S1.mp4"),
		join(epDir, "out", "clips", "S2.mp4"),
		mastered.finalMp4,
	];
	for (const file of expectedFiles) {
		assert.ok(existsSync(file) && statSync(file).size > 0, `expected non-empty output file: ${file}`);
	}

	const journalTools = readJournal({ rootDir, slug }).filter((e) => e.kind === "tool").map((e) => e.name);
	for (const needed of ["video_create_episode", "video_voice", "video_plan", "video_sync_scene", "video_cast", "video_animate_shot", "video_render_clips", "video_master"]) {
		assert.ok(journalTools.includes(needed), `journal missing tool call ${needed} (got: ${journalTools.join(", ")})`);
	}
	assert.ok(readFileSync(join(epDir, "timeline.json"), "utf8").includes("\"broll\""), "timeline preserves broll shot");
	console.log(`PASS verify-video-studio-smoke (${videoNames.length} tools, ${expectedFiles.length} artifacts, ${journalTools.length} journaled calls, ${Date.now() - t0} ms)`);
} finally {
	await client.close().catch(() => {});
	vroid.server.close();
	rmSync(rootDir, { recursive: true, force: true });
}
