#!/usr/bin/env node
// Targeted verification for:
// 1. MCP runtime packaging (dist/, dependencies, cache refresh on build/code update, checkout direct mode)
// 2. Safe default episode rootDir (never writing inside MCP runtime cache / npx / node_modules)
// 3. Modal error traceability, engine/fallback reporting (response, manifest, journal) & modal-strict mode
// 4. Long render robustness: Studio dev probe timeout, AbortSignal cancellation, process-group cleanup, MCP progress notifications.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
	createEpisode,
	defaultEpisodesRoot,
	episodePaths,
	resolveDefaultRootDir,
} from "../bin/video-studio/episode.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { remoteRender, remoteRenderMode, renderOnModal } from "../bin/video-studio/render-remote.mjs";
import { resolveStudioEndpoint } from "../bin/video-studio/headless-studio.mjs";
import { resolveOverlayFontDir } from "../bin/video-studio/overlay-render.mjs";
import { cleanupTrackedChildren, trackChildProcess } from "../bin/video-studio/process-guard.mjs";
import { readJournal } from "../bin/video-studio/journal.mjs";
import { journalReport } from "../bin/video-studio/journal-report.mjs";
import { createJournalHook } from "../mcp/journal-hook.mjs";
import { videoRenderTools } from "../mcp/video-studio-render.mjs";
import { resolveMcpRuntimeRoot } from "../bin/mcp-runtime.mjs";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const scratch = mkdtempSync(join(tmpdir(), "cozyclay-mcp-modal-runtime-"));

const isAlive = (pid) => {
	try { process.kill(pid, 0); return true; } catch { return false; }
};

async function waitDead(pid, timeoutMs = 4000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (!isAlive(pid)) return true;
		await new Promise((r) => setTimeout(r, 40));
	}
	return !isAlive(pid);
}

try {
	// 1a. mcp/runtime/package.json and lockfile include three-mesh-bvh & three-bvh-csg
	{
		const runtimePkg = JSON.parse(readFileSync(join(REPO, "mcp", "runtime", "package.json"), "utf8"));
		const runtimeLock = JSON.parse(readFileSync(join(REPO, "mcp", "runtime", "package-lock.json"), "utf8"));
		for (const dep of ["@modelcontextprotocol/sdk", "jpeg-js", "three", "three-mesh-bvh", "three-bvh-csg", "ws", "zod"]) {
			assert.ok(runtimePkg.dependencies?.[dep], `mcp/runtime/package.json must declare ${dep}`);
			assert.ok(runtimeLock.packages?.[`node_modules/${dep}`], `mcp/runtime/package-lock.json must lock ${dep}`);
		}
	}

	// 1b. Checkout direct mode: resolveMcpRuntimeRoot returns REPO directly when in a git checkout with deps installed
	{
		const resolved = await resolveMcpRuntimeRoot({ env: { ...process.env, COZYCLAY_MCP_RUNTIME_DIR: "" } });
		assert.equal(resolved.runtime, REPO, "source checkout must run MCP server directly from repo root");
		assert.equal(resolved.mode, "checkout");
		if (existsSync(join(REPO, "dist", "app", "index.html"))) {
			assert.equal(resolved.distDir, join(REPO, "dist"));
		}
	}

	// 1c. Packaged/cached runtime copies dist/, verifies deps, and refreshes payload when dist/ or bin/ updates (without npm ci)
	{
		const fakePkg = join(scratch, "fake-pkg");
		const fakeCache = join(scratch, "fake-cache");
		mkdirSync(join(fakePkg, "bin"), { recursive: true });
		mkdirSync(join(fakePkg, "mcp", "runtime"), { recursive: true });
		mkdirSync(join(fakePkg, "src"), { recursive: true });
		mkdirSync(join(fakePkg, "dist", "app"), { recursive: true });
		mkdirSync(join(fakePkg, "dist", "fonts"), { recursive: true });
		cpSync(join(REPO, "bin", "mcp-runtime.mjs"), join(fakePkg, "bin", "mcp-runtime.mjs"));
		writeFileSync(join(fakePkg, "package.json"), JSON.stringify({ name: "cozyclay", version: "3.3.7", type: "module" }));
		writeFileSync(join(fakePkg, "mcp", "server.mjs"), "// fake mcp server\n");
		writeFileSync(join(fakePkg, "mcp", "package.json"), JSON.stringify({ type: "module" }));
		writeFileSync(join(fakePkg, "src", "marker.js"), "export const v = 1;\n");
		writeFileSync(join(fakePkg, "dist", "app", "index.html"), "<html>v1</html>");
		writeFileSync(join(fakePkg, "dist", "fonts", "test.woff2"), "font");
		// Minimal lockfile with zero external deps for fast offline test; pre-populate node_modules for required probes
		writeFileSync(join(fakePkg, "mcp", "runtime", "package.json"), JSON.stringify({ name: "fake-rt", version: "0.1.0", type: "module", dependencies: {} }));
		writeFileSync(join(fakePkg, "mcp", "runtime", "package-lock.json"), JSON.stringify({ name: "fake-rt", version: "0.1.0", lockfileVersion: 3, packages: { "": { name: "fake-rt", version: "0.1.0" } } }));

		// Seed a cached runtime whose depsHash matches and node_modules has stubbed required deps, but NO dist/ (legacy bug!)
		mkdirSync(join(fakeCache, "mcp"), { recursive: true });
		writeFileSync(join(fakeCache, "package.json"), JSON.stringify({ name: "fake-rt", version: "0.1.0", type: "module" }));
		writeFileSync(join(fakeCache, "mcp", "server.mjs"), "// stale\n");
		for (const mod of [
			"@modelcontextprotocol/sdk/server/mcp.js",
			"jpeg-js",
			"three",
			"three-mesh-bvh",
			"three-bvh-csg",
			"ws",
			"zod",
		]) {
			const parts = mod.startsWith("@") ? mod.split("/").slice(0, 2) : [mod.split("/")[0]];
			const pkgDir = join(fakeCache, "node_modules", ...parts);
			mkdirSync(pkgDir, { recursive: true });
			writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ name: parts.join("/"), main: "index.js" }));
			writeFileSync(join(pkgDir, "index.js"), "module.exports = {};\n");
			if (mod.includes("/server/mcp.js")) {
				mkdirSync(join(pkgDir, "server"), { recursive: true });
				writeFileSync(join(pkgDir, "server", "mcp.js"), "module.exports = {};\n");
			}
		}

		// Run ensureMcpRuntime from fakePkg with COZYCLAY_MCP_RUNTIME_DIR pointing to fakeCache (offline, no npm ci!)
		const runEnsure = (extraEnv = {}) => spawnSync(
			process.execPath,
			["--input-type=module", "-e", `import { ensureMcpRuntime } from ${JSON.stringify(join(fakePkg, "bin", "mcp-runtime.mjs"))}; console.log(await ensureMcpRuntime());`],
			{ cwd: fakePkg, env: { ...process.env, COZYCLAY_MCP_RUNTIME_DIR: fakeCache, npm_config_offline: "true", ...extraEnv }, encoding: "utf8", timeout: 15_000 },
		);

		const first = runEnsure();
		assert.equal(first.status, 0, `legacy cache without dist/ should stage versioned runtime without npm ci: ${first.stderr}`);
		const rev1 = first.stdout.trim();
		assert.equal(readFileSync(join(rev1, "dist", "app", "index.html"), "utf8"), "<html>v1</html>", "dist/ must be staged into versioned runtime");
		assert.equal(existsSync(join(rev1, ".runtime-manifest.json")), true, "runtime manifest must be written");

		// Now simulate `npm run build` updating dist/ and code update in src/ WITHOUT version bump:
		// must stage into a NEW versioned dir and switch `current` without mutating rev1 in place!
		writeFileSync(join(fakePkg, "dist", "app", "index.html"), "<html>v2-rebuilt</html>");
		writeFileSync(join(fakePkg, "src", "marker.js"), "export const v = 2;\n");
		const second = runEnsure();
		assert.equal(second.status, 0, `versioned runtime refresh after dist/ rebuild failed: ${second.stderr}`);
		const rev2 = second.stdout.trim();
		assert.notEqual(rev2, rev1, "rebuild must produce a new versioned directory, never overwrite in place");
		assert.equal(readFileSync(join(rev1, "dist", "app", "index.html"), "utf8"), "<html>v1</html>", "previous versioned runtime stays intact for running agents");
		assert.equal(readFileSync(join(rev2, "dist", "app", "index.html"), "utf8"), "<html>v2-rebuilt</html>", "rebuilt dist/ must be in new versioned dir");
		assert.equal(readFileSync(join(rev2, "src", "marker.js"), "utf8"), "export const v = 2;\n", "updated src/ must be in new versioned dir");
		assert.equal(readFileSync(join(fakeCache, "current", "dist", "app", "index.html"), "utf8"), "<html>v2-rebuilt</html>", "current symlink points to latest revision");

		// Keep any pre-existing episodes dir untouched if present inside an old cache during payload sync
		mkdirSync(join(fakeCache, "episodes", "legacy-keep"), { recursive: true });
		writeFileSync(join(fakeCache, "episodes", "legacy-keep", "keep.txt"), "safe");
		writeFileSync(join(fakePkg, "dist", "app", "index.html"), "<html>v3</html>");
		const third = runEnsure();
		assert.equal(third.status, 0, third.stderr);
		assert.equal(readFileSync(join(fakeCache, "episodes", "legacy-keep", "keep.txt"), "utf8"), "safe", "versioned refresh must not delete unrelated dirs in cache");
	}

	// 1d. modal_render.py dist resolution (COZYCLAY_DIST_DIR, ROOT/dist, COZYCLAY_PKG_ROOT/dist, and explicit error)
	{
		const pyDistA = join(scratch, "py-dist-a");
		const pyPkgB = join(scratch, "py-pkg-b");
		mkdirSync(join(pyDistA, "app"), { recursive: true });
		writeFileSync(join(pyDistA, "app", "index.html"), "<html>a</html>");
		mkdirSync(join(pyPkgB, "dist", "app"), { recursive: true });
		writeFileSync(join(pyPkgB, "dist", "app", "index.html"), "<html>b</html>");
		const noDistRoot = join(scratch, "py-no-dist");
		mkdirSync(noDistRoot, { recursive: true });

		const pyCheck = spawnSync("python3", ["-c", `
import ast, pathlib, sys
src = pathlib.Path(${JSON.stringify(join(REPO, "bin", "video-studio", "modal_render.py"))}).read_text("utf-8")
mod = ast.parse(src)
fn = next((n for n in mod.body if isinstance(n, ast.FunctionDef) and n.name == "_resolve_dist_dir"), None)
assert fn is not None, "_resolve_dist_dir helper missing in modal_render.py"
from collections.abc import Mapping
ns = {"pathlib": pathlib, "Mapping": Mapping}  # the lone function is compiled without the module's imports
exec(compile(ast.Module(body=[fn], type_ignores=[]), "modal_render.py", "exec"), ns)
resolve_dist = ns["_resolve_dist_dir"]
no_dist = pathlib.Path(${JSON.stringify(noDistRoot)})
dist_a = pathlib.Path(${JSON.stringify(pyDistA)})
pkg_b = pathlib.Path(${JSON.stringify(pyPkgB)})
assert resolve_dist(no_dist, {"COZYCLAY_DIST_DIR": str(dist_a)}) == dist_a
assert resolve_dist(no_dist, {"COZYCLAY_PKG_ROOT": str(pkg_b)}) == pkg_b / "dist"
assert resolve_dist(pkg_b, {}) == pkg_b / "dist"
try:
    resolve_dist(no_dist, {}, require=True)
    raise AssertionError("expected SystemExit when no dist exists")
except SystemExit as exc:
    assert "dist" in str(exc) and "npm run build" in str(exc), str(exc)
print("MODAL_DIST_OK")
`], { encoding: "utf8" });
		assert.equal(pyCheck.status, 0, pyCheck.stderr || pyCheck.stdout);
		assert.match(pyCheck.stdout, /MODAL_DIST_OK/);
	}

	// 1e. overlay-render.mjs resolves fonts from dist/fonts when public/fonts is absent (packaged install)
	{
		const pkgWithDistFonts = join(scratch, "pkg-dist-fonts");
		mkdirSync(join(pkgWithDistFonts, "dist", "fonts"), { recursive: true });
		writeFileSync(join(pkgWithDistFonts, "dist", "fonts", "inter-latin.woff2"), "font");
		const found = resolveOverlayFontDir({ moduleRoot: pkgWithDistFonts, env: {} });
		assert.equal(found, join(pkgWithDistFonts, "dist", "fonts"), "overlay fonts must fallback to dist/fonts");
	}

	// 2. Safe default rootDir (never defaults to MCP runtime cache / npx / node_modules)
	{
		const fakeHome = join(scratch, "home");
		const cacheRuntime = join(fakeHome, ".cache", "cozyclay", "mcp-runtime", "3.3.7");
		const userWorkspace = join(scratch, "user-project");
		const explicitRoot = join(scratch, "explicit-project");
		const explicitEpisodes = join(scratch, "custom-episodes-dir");
		mkdirSync(cacheRuntime, { recursive: true });
		mkdirSync(userWorkspace, { recursive: true });
		mkdirSync(explicitRoot, { recursive: true });

		// From cached MCP runtime with safe cwd -> picks cwd, NOT cache!
		assert.equal(
			resolveDefaultRootDir({ moduleRoot: cacheRuntime, cwd: userWorkspace, env: { HOME: fakeHome } }),
			userWorkspace,
			"cached MCP runtime must default to safe cwd instead of cache",
		);
		// With COZYCLAY_PROJECT_ROOT set -> prefers COZYCLAY_PROJECT_ROOT over cwd
		assert.equal(
			resolveDefaultRootDir({ moduleRoot: cacheRuntime, cwd: userWorkspace, env: { HOME: fakeHome, COZYCLAY_PROJECT_ROOT: explicitRoot } }),
			explicitRoot,
		);
		// From npx / node_modules with unsafe cwd (cache itself or /) -> falls back to durable XDG data dir
		const xdgData = join(fakeHome, ".local", "share");
		assert.equal(
			resolveDefaultRootDir({ moduleRoot: join(fakeHome, ".npm", "_npx", "abc", "node_modules", "cozyclay"), cwd: cacheRuntime, env: { HOME: fakeHome, XDG_DATA_HOME: xdgData } }),
			join(xdgData, "cozyclay"),
			"unsafe cwd + package root must fall back to durable XDG data dir",
		);
		// COZYCLAY_EPISODES_ROOT overrides defaultEpisodesRoot directly when no rootDir given
		assert.equal(
			defaultEpisodesRoot(undefined, { env: { HOME: fakeHome, COZYCLAY_EPISODES_ROOT: explicitEpisodes } }),
			explicitEpisodes,
		);
		// From real git checkout without env overrides -> keeps backward-compatible REPO/episodes
		assert.equal(
			resolveDefaultRootDir({ moduleRoot: REPO, cwd: userWorkspace, env: { HOME: fakeHome } }),
			REPO,
			"git checkout keeps backward-compatible REPO default",
		);
		// Refuses creating an episode inside mcp-runtime cache even if passed explicitly
		const prevHome = process.env.HOME;
		process.env.HOME = fakeHome;
		try {
			assert.throws(
				() => createEpisode({ rootDir: cacheRuntime, slug: "blocked-in-cache", script: ["hello"] }),
				(err) => err?.code === "UNSAFE_EPISODE_ROOT",
				"createEpisode must refuse writing inside mcp-runtime cache",
			);
			assert.equal(existsSync(join(cacheRuntime, "episodes", "blocked-in-cache")), false);
		} finally {
			process.env.HOME = prevHome;
		}
	}

	// 3a. renderOnModal captures stdout errors and partial share errors
	{
		const outMp4 = join(scratch, "s1.mp4");
		const tasks = [{ id: "S1", sceneId: "set-a", frameCount: 10, startF: 0, shotRow: { cameraKeys: [] }, outMp4 }];
		const stdoutErr = await renderOnModal({
			projectFile: "/p.cclayproject",
			tasks,
			fps: 24,
			env: {},
			run: async () => ({ code: 1, out: "Stopping app - uncaught exception raised locally: SystemExit('no built Studio in dist/: run npm run build')\n", err: "" }),
		});
		assert.equal(stdoutErr.ok, false);
		assert.match(stdoutErr.error, /no built Studio in dist/, "stdout error must be preserved when stderr is empty");

		const shareErr = await renderOnModal({
			projectFile: "/p.cclayproject",
			tasks,
			fps: 24,
			env: {},
			run: async () => ({
				code: 0,
				err: "",
				out: [
					"SHARE " + JSON.stringify({ ok: false, shots: ["S1"], error: "no hardware WebGL in this container" }),
					"RESULT " + JSON.stringify({ ok: false, done: [], failed: ["S1"] }),
				].join("\n"),
			}),
		});
		assert.equal(shareErr.ok, false);
		assert.match(shareErr.error ?? "", /no hardware WebGL/, "share failure must populate remote.error");

		// renderMode switch
		assert.equal(remoteRenderMode({ COZYCLAY_RENDER: "modal-strict" }), "modal-strict");
		assert.equal(remoteRenderMode({ COZYCLAY_RENDER: "local" }), "local");
		assert.equal(remoteRenderMode({}), "modal");
		assert.equal(remoteRender({ COZYCLAY_RENDER: "modal-strict" }), true);
	}

	// 3b & 3c. renderEpisodeClips fallback traceability (response, manifest, journal, report) + modal-strict refusal
	{
		const epRoot = join(scratch, "ep-trace");
		const slug = "trace-test";
		createEpisode({ rootDir: epRoot, slug, title: "Trace", script: ["Bonjour le monde"] });
		await generateEpisodeVoice({ slug, rootDir: epRoot, mock: true });
		const paths = episodePaths(slug, { rootDir: epRoot });
		const ep = JSON.parse(readFileSync(paths.episodeFile, "utf8"));
		ep.sets = { salon: { name: "Salon" } };
		ep.shots = [{ id: "S1", set: "salon", size: "medium", view: "front", move: "static", action: "parle" }];
		ep.edit = [{ shot: "S1", at: 0, dur: 0.5 }];
		writeFileSync(paths.episodeFile, JSON.stringify(ep, null, 2));
		planEpisode({ slug, rootDir: epRoot });
		syncEpisodeScene({ slug, rootDir: epRoot });

		const png = join(scratch, "frame.png");
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=64x64", "-frames:v", "1", png]);
		const picture = readFileSync(png);
		let studioOpened = 0;
		const fakeStudio = async () => {
			studioOpened += 1;
			return {
				openProject: async () => {},
				switchScene: async () => {},
				scrub: async () => {},
				evaluate: async () => ({ pos: { x: 0, y: 1.5, z: 3 }, yaw: 0, pitch: 0, fovDeg: 40 }),
				captureFraming: async () => picture,
				close: async () => {},
			};
		};
		const failingModal = async ({ tasks }) => ({
			ok: false,
			done: [],
			failed: tasks.map((t) => t.id),
			shares: [],
			error: "modal exited 1: no built Studio in dist/: run npm run build",
		});

		// 3c: modal-strict refuses silent CPU fallback
		const prevRender = process.env.COZYCLAY_RENDER;
		process.env.COZYCLAY_RENDER = "modal-strict";
		try {
			await assert.rejects(
				() => renderEpisodeClips({ slug, rootDir: epRoot, scale: 0.25, force: true, openStudio: fakeStudio, onModal: failingModal }),
				(err) => err?.code === "MODAL_RENDER_FAILED" && /no built Studio in dist/.test(err.message),
				"modal-strict must throw MODAL_RENDER_FAILED instead of falling back locally",
			);
			assert.equal(studioOpened, 0, "modal-strict must never launch local headless studio");
		} finally {
			if (prevRender === undefined) delete process.env.COZYCLAY_RENDER;
			else process.env.COZYCLAY_RENDER = prevRender;
		}

		// 3b: default modal mode also refuses silent local CPU fallback (clear error, manifest + journal record failure)
		process.env.COZYCLAY_RENDER = "modal";
		try {
			const hook = createJournalHook();
			hook.setClient({ name: "test-agent", version: "1.0" });
			const wrapped = hook.wrap("video_render_clips", async (args) => {
				try {
					const res = await renderEpisodeClips({ ...args, openStudio: fakeStudio, onModal: failingModal });
					return { content: [{ type: "text", text: JSON.stringify(res) }] };
				} catch (error) {
					return { content: [{ type: "text", text: `video_render_clips failed (${error.code}): ${error.message}` }], isError: true };
				}
			});
			const mcpReply = await wrapped({ slug, rootDir: epRoot, scale: 0.25, force: true });
			assert.equal(mcpReply.isError, true, "default modal failure must return error without silent local fallback");
			assert.equal(studioOpened, 0, "default modal mode must never launch local headless studio on Modal error");
			assert.match(mcpReply.content[0].text, /no built Studio in dist/);

			const manifest = JSON.parse(readFileSync(join(paths.clipsDir, "manifest.json"), "utf8"));
			assert.equal(manifest.lastRender?.engine, "modal-failed");
			assert.match(manifest.lastRender?.remoteError ?? "", /no built Studio in dist/);

			const events = readJournal({ rootDir: epRoot, slug });
			const toolEvent = events.find((e) => e.kind === "tool" && e.name === "video_render_clips");
			assert.equal(toolEvent?.ok, false);
			assert.match(toolEvent?.error ?? "", /no built Studio in dist/);

			const report = journalReport(events, { slug, timeZone: "UTC" });
			assert.match(report.markdown, /video_render_clips|Modal/i);

			// Explicit COZYCLAY_RENDER=local runs local headless studio
			process.env.COZYCLAY_RENDER = "local";
			const localRes = await renderEpisodeClips({ slug, rootDir: epRoot, scale: 0.25, force: true, openStudio: fakeStudio, onModal: failingModal });
			assert.equal(localRes.engine, "local");
			assert.equal(studioOpened, 1, "COZYCLAY_RENDER=local runs local headless studio");
		} finally {
			if (prevRender === undefined) delete process.env.COZYCLAY_RENDER;
			else process.env.COZYCLAY_RENDER = prevRender;
		}
	}

	// 4a. Headless studio dev-server probe tolerates slow Vite (>600ms, e.g. 900ms)
	{
		const slowServer = createServer((req, res) => {
			setTimeout(() => {
				res.writeHead(200, { "content-type": "text/html" });
				res.end("<html>ok</html>");
			}, 900);
		});
		await new Promise((r) => slowServer.listen(0, "127.0.0.1", r));
		const { port } = slowServer.address();
		const emptyRoot = join(scratch, "empty-dist-root");
		mkdirSync(emptyRoot, { recursive: true });
		try {
			const ep = await resolveStudioEndpoint(null, {
				moduleRoot: emptyRoot,
				env: { COZYCLAY_STUDIO_URL: `http://127.0.0.1:${port}/app/` },
			});
			assert.equal(ep.url, `http://127.0.0.1:${port}/app/`);
		} finally {
			await new Promise((r) => slowServer.close(r));
		}
	}

	// 4b. AbortSignal cancellation kills spawned Modal subprocess cleanly
	{
		const pidFile = join(scratch, "modal-child.pid");
		const fakeModalBin = join(scratch, "fake-modal.mjs");
		writeFileSync(fakeModalBin, `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
setInterval(() => {}, 1000);
`, { mode: 0o755 });
		const ac = new AbortController();
		const outMp4 = join(scratch, "abort-s1.mp4");
		const tasks = [{ id: "S1", sceneId: "set-a", frameCount: 10, startF: 0, shotRow: { cameraKeys: [] }, outMp4 }];
		const pending = renderOnModal({
			projectFile: "/p.cclayproject",
			tasks,
			fps: 24,
			env: { ...process.env, COZYCLAY_MODAL_PYTHON: fakeModalBin },
			signal: ac.signal,
		});
		const deadline = Date.now() + 4000;
		while (!existsSync(pidFile) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 30));
		assert.ok(existsSync(pidFile), "fake modal subprocess should have started");
		const childPid = Number(readFileSync(pidFile, "utf8").trim());
		ac.abort(new Error("client timed out"));
		const res = await pending;
		assert.equal(res.ok, false);
		assert.equal(res.aborted, true);
		assert.match(res.error, /abort|cancel|timed out/i);
		assert.equal(await waitDead(childPid, 4000), true, `aborted modal subprocess ${childPid} must be terminated`);
	}

	// 4c. process-guard kills tracked detached process group (parent + grandchild)
	{
		const childPidFile = join(scratch, "pg-grandchild.pid");
		const parent = spawn(process.execPath, [
			"-e",
			`import { spawn } from "node:child_process"; import { writeFileSync } from "node:fs";
			const g = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
			writeFileSync(${JSON.stringify(childPidFile)}, String(g.pid));
			setInterval(() => {}, 1000);`,
		], { detached: process.platform !== "win32", stdio: "ignore" });
		const untrack = trackChildProcess(parent, { detachedGroup: process.platform !== "win32" });
		const deadline = Date.now() + 4000;
		while (!existsSync(childPidFile) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 30));
		assert.ok(existsSync(childPidFile));
		const grandchildPid = Number(readFileSync(childPidFile, "utf8").trim());
		await cleanupTrackedChildren();
		untrack();
		assert.equal(await waitDead(parent.pid, 4000), true, "tracked parent must be killed");
		assert.equal(await waitDead(grandchildPid, 4000), true, "tracked grandchild in process group must be killed");
	}

	// 4d. MCP video_render_clips emits notifications/progress when progressToken is provided
	{
		const epRoot = join(scratch, "ep-progress");
		const slug = "prog-test";
		createEpisode({ rootDir: epRoot, slug, title: "Progress", script: ["Un deux"] });
		await generateEpisodeVoice({ slug, rootDir: epRoot, mock: true });
		const paths = episodePaths(slug, { rootDir: epRoot });
		const ep = JSON.parse(readFileSync(paths.episodeFile, "utf8"));
		ep.sets = { salon: { name: "Salon" } };
		ep.shots = [{ id: "S1", set: "salon", size: "medium", view: "front", move: "static" }];
		ep.edit = [{ shot: "S1", at: 0, dur: 0.4 }];
		writeFileSync(paths.episodeFile, JSON.stringify(ep, null, 2));
		planEpisode({ slug, rootDir: epRoot });
		syncEpisodeScene({ slug, rootDir: epRoot });

		const tools = videoRenderTools({
			tool: (name, meta, handler) => ({ name, meta, handler }),
			text: (t) => ({ content: [{ type: "text", text: t }] }),
		});
		const renderTool = tools.find((t) => t.name === "video_render_clips");
		const notifications = [];
		const reply = await renderTool.handler(
			{ slug, rootDir: epRoot, mock: true, scale: 0.25, wait: true, skipChecks: true, reason: "test de progression, rien n'est contrôlé" },
			{
				_meta: { progressToken: "tok-42" },
				sendNotification: async (n) => { notifications.push(n); },
			},
		);
		assert.notEqual(reply.isError, true, reply.content?.[0]?.text);
		assert.ok(notifications.length >= 2, `expected >= 2 progress notifications, got ${notifications.length}`);
		assert.ok(notifications.every((n) => n.method === "notifications/progress" && n.params?.progressToken === "tok-42"));
	}

	console.log("PASS verify-mcp-modal-runtime: MCP runtime/dist/deps/cache, safe rootDir, Modal error traceability & modal-strict, timeouts & process cleanup");
} finally {
	rmSync(scratch, { recursive: true, force: true });
}
