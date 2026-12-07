#!/usr/bin/env node
// Video Studio P18: the guard against overwriting an episode's project. The episode mark (workspace.videoEpisode) is set on
// every open of an episode in the Studio (a project without workspace would keep the tab's previous mark), PUT .../project
// carries the same guard and the safe write, and `create --overwrite` is the only way to recreate an episode from the CLI.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";
import { handleVideoStudioRoute } from "../bin/agent/video-studio-routes.mjs";
import { markProjectText, openEpisodeInLiveStudio, saveEpisodeFromLiveStudio } from "../bin/agent/video-studio-live-bridge.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { episodePaths } from "../bin/video-studio/episode.mjs";
import { runVideoCli } from "../bin/video-studio/cli.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p18-"));
const cliSlug = `p18-cli-${process.pid}`;
const server = createServer(async (req, res) => {
	const handled = await handleVideoStudioRoute(req, res, new URL(req.url, "http://127.0.0.1").pathname, { rootDir: tmpRoot });
	if (!handled) res.writeHead(404).end();
});

try {
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	const base = `http://127.0.0.1:${server.address().port}`;
	const tools = new Map(createVideoStudioAgentTools({ rootDir: tmpRoot }).map((t) => [t.name, t]));
	const makeEpisode = async (slug, workspace) => {
		await tools.get("video_create_episode").handler({ slug, title: slug, script: ["Un salon calme.", "Puis tout bouge !"] });
		await tools.get("video_voice").handler({ slug, mock: true });
		await tools.get("video_plan").handler({ slug, sets: { salon: { name: "Salon" } }, shots: [{ id: "S1", set: "salon", size: "WS", view: "front" }], edit: [{ at: "start", shot: "S1" }] });
		const file = syncEpisodeScene({ slug, rootDir: tmpRoot }).projectFile;
		const doc = JSON.parse(readFileSync(file, "utf8"));
		doc.workspace = workspace; // an episode made before the mark existed: workspace null
		writeFileSync(file, JSON.stringify(doc));
		return file;
	};
	const hubOpening = () => {
		const opened = [];
		return { opened, command: async (name, args) => { assert.equal(name, "open_project_text"); opened.push(args.text); return { ok: true }; } };
	};
	const open = (slug, hub) => openEpisodeInLiveStudio({ slug, rootDir: tmpRoot, liveHub: hub, workspaceHandle: "w" });

	// 1. An episode whose file has workspace null: the Studio gets the mark; the file stays byte for byte.
	const fileX = await makeEpisode("old-x", null);
	const bytesX = readFileSync(fileX);
	const hub1 = hubOpening();
	assert.equal((await open("old-x", hub1)).openedInStudio, true);
	assert.deepEqual(JSON.parse(hub1.opened[0]).workspace, { videoEpisode: "old-x" }, "the Studio is given the mark");
	const got = await fetch(`${base}/agent/video/episodes/old-x/project`);
	assert.equal(got.status, 200);
	assert.equal((await got.json()).workspace.videoEpisode, "old-x", "GET .../project carries the mark");
	assert.ok(readFileSync(fileX).equals(bytesX), "the file on disk is unchanged");

	// 2. Other workspace fields are kept; a right mark returns the very same text (no parse).
	const fileY = await makeEpisode("old-y", { panels: { left: true }, videoEpisode: "someone-else" });
	const hub2 = hubOpening();
	await open("old-y", hub2);
	assert.deepEqual(JSON.parse(hub2.opened[0]).workspace, { panels: { left: true }, videoEpisode: "old-y" });
	const withMark = hub1.opened[0];
	assert.ok(markProjectText(withMark, "old-x") === withMark, "an already right mark: the very same text back");
	assert.ok(markProjectText(withMark, "old-z") !== withMark, "another episode's mark is replaced");
	assert.ok(readFileSync(fileY).length > 0);

	// 3. The leak: the Studio holds episode K's mark; opening X (workspace null in its file) must not keep K.
	let studioWorkspace = { videoEpisode: "ep-k" };
	let studioProject = null;
	const studio = {
		command: async (name, args) => {
			if (name === "open_project_text") {
				studioProject = JSON.parse(args.text);
				if (studioProject.workspace) studioWorkspace = studioProject.workspace; // the Studio replaces its layout only when the project has one
				return { ok: true };
			}
			return { ok: true, text: JSON.stringify({ ...studioProject, workspace: studioWorkspace }) };
		},
	};
	await open("old-x", studio);
	const save = await saveEpisodeFromLiveStudio({ slug: "old-x", rootDir: tmpRoot, liveHub: studio, workspaceHandle: "w" });
	assert.deepEqual([save.saved, save.reason], [true, undefined], "the export after opening X is accepted in X");
	assert.equal(JSON.parse(readFileSync(fileX, "utf8")).workspace.videoEpisode, "old-x");

	// 4. PUT .../project: another episode's mark is refused (409, nothing written), a right or absent one goes through the safe write.
	const put = (slug, text) => fetch(`${base}/agent/video/episodes/${slug}/project`, { method: "PUT", body: text });
	const before = readFileSync(fileX);
	const foreign = JSON.parse(before.toString("utf8"));
	foreign.workspace = { videoEpisode: "ep-k" };
	rmSync(`${fileX}.bak`, { force: true });
	const refused = await put("old-x", JSON.stringify(foreign));
	assert.equal(refused.status, 409, await refused.clone().text());
	assert.match((await refused.json()).error, /ep-k.*old-x/);
	assert.ok(readFileSync(fileX).equals(before), "the file is intact");
	assert.equal(existsSync(`${fileX}.bak`), false);
	const mine = JSON.parse(before.toString("utf8"));
	mine.scenes.scenes[0].name = "Salon (PUT)";
	assert.equal((await put("old-x", JSON.stringify(mine))).status, 200);
	assert.equal(JSON.parse(readFileSync(fileX, "utf8")).scenes.scenes[0].name, "Salon (PUT)");
	assert.ok(readFileSync(`${fileX}.bak`).equals(before), ".bak holds the previous content");
	assert.deepEqual(readdirSync(dirname(fileX)).filter((n) => n.endsWith(".tmp")), [], "no temporary file left");
	const unmarked = { ...mine, workspace: null };
	assert.equal((await put("old-x", JSON.stringify(unmarked))).status, 200, "without a mark: written as before");
	assert.equal(JSON.parse(readFileSync(fileX, "utf8")).workspace, null);

	// 5. CLI: creating an existing episode fails cleanly; --overwrite recreates it.
	const create = (...extra) => spawnSync(process.execPath, ["bin/video-studio/cli.mjs", "create", cliSlug, "--title", "P18", "--script", "Un.", ...extra], { cwd: repo, encoding: "utf8" });
	assert.equal(create().status, 0);
	const again = create();
	assert.notEqual(again.status, 0, "exit code is not zero");
	assert.match(again.stderr, /existe déjà/);
	assert.doesNotMatch(again.stderr, /\n\s+at /, "no stack trace");
	assert.equal(create("--overwrite").status, 0, "--overwrite recreates the episode");
	await assert.rejects(runVideoCli(["create", "api-ep", "--title", "A", "--script", "Un."], { rootDir: tmpRoot }).then(() => runVideoCli(["create", "api-ep", "--title", "A", "--script", "Un."], { rootDir: tmpRoot })), (e) => e.code === "EPISODE_EXISTS");
	assert.equal((await runVideoCli(["create", "api-ep", "--title", "A", "--script", "Un.", "--overwrite"], { rootDir: tmpRoot })).ok, true);
	console.log("PASS verify-video-studio-p18");
} finally {
	server.close();
	rmSync(tmpRoot, { recursive: true, force: true });
	rmSync(episodePaths(cliSlug).dir, { recursive: true, force: true });
}
