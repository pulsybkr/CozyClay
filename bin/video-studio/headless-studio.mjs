// Reusable headless CozyClay Studio browser runner (CDP over WebSocket + optional dist/ static server).
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeSlugTmpDir } from "./episode-io.mjs";
import { connectCdp, createAbortError, killChildTree, sweepOrphanChromeProcesses, trackChildProcess, writeChromeOwnerMarker } from "./process-guard.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CHROME_CANDIDATES = [
	process.env.CHROME_PATH,
	"/usr/bin/google-chrome",
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
	"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

// A cast's anime figures (src/vroid-skin.jsx) load their .vrm after the project opens: no frame is drawn before every
// skinned character's figure stands (counting only the loads in flight passed before a skin had even mounted).
const SKINS_READY = `(() => { const want = (window.__cozyclay?.characters ?? []).filter((c) => c?.skin && !c.hidden).length;
	return !(window.__cozySkinsPending?.() > 0) && !(window.__cozyScreensPending?.() > 0) && (window.__cozySkinsShown?.() ?? 0) >= want; })()`;
const SKINS_TIMEOUT_MS = 240_000;

const MIME = Object.freeze({
	".html": "text/html; charset=utf-8",
	".js": "application/javascript; charset=utf-8",
	".mjs": "application/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".wasm": "application/wasm",
	".glb": "model/gltf-binary",
	".fbx": "application/octet-stream",
	".hdr": "application/octet-stream",
	".mp4": "video/mp4",
	".ico": "image/x-icon",
});

function startDistServer(distDir) {
	return new Promise((resolvePromise, reject) => {
		const root = resolve(distDir);
		let hostedProject = null;
		const server = createServer((req, res) => {
			const cleanUrl = (req.url || "/").split("?")[0];
			if (cleanUrl === "/__video_project.json") {
				if (!hostedProject) { res.writeHead(404).end(); return; }
				res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
				res.end(hostedProject);
				return;
			}
			let rel = decodeURIComponent(cleanUrl).replace(/^\/+/, "");
			if (!rel || rel.endsWith("/")) rel = `${rel}index.html`;
			let file = resolve(root, rel);
			if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
			if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
			if (!existsSync(file)) { res.writeHead(404).end("Not found"); return; }
			const mime = MIME[extname(file).toLowerCase()] || "application/octet-stream";
			res.writeHead(200, { "content-type": mime, "cache-control": "no-store" });
			res.end(readFileSync(file));
		});
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address();
			resolvePromise({ server, url: `http://127.0.0.1:${port}/app/`, setProject: (json) => { hostedProject = json; } });
		});
	});
}

function resolveDistDir(moduleRoot = REPO_ROOT, env = process.env) {
	const candidates = [
		env.COZYCLAY_DIST_DIR,
		join(moduleRoot, "dist"),
		env.COZYCLAY_PKG_ROOT ? join(env.COZYCLAY_PKG_ROOT, "dist") : null,
	].filter(Boolean);
	for (const candidate of candidates) {
		const dir = resolve(candidate);
		if (existsSync(join(dir, "app", "index.html"))) return dir;
	}
	return null;
}

export async function resolveStudioEndpoint(studioUrl, { moduleRoot = REPO_ROOT, env = process.env } = {}) {
	if (studioUrl) return { url: studioUrl, server: null, setProject: null };
	const distDir = resolveDistDir(moduleRoot, env);
	if (distDir) return startDistServer(distDir);
	const defaultDev = env.COZYCLAY_STUDIO_URL || "http://127.0.0.1:5180/app/";
	const probeMs = Math.max(1000, Number(env.COZYCLAY_STUDIO_PROBE_MS) || 3000);
	try {
		const res = await fetch(defaultDev, { signal: AbortSignal.timeout(probeMs) });
		if (res.ok) return { url: defaultDev, server: null, setProject: null };
	} catch { /* fall through */ }
	throw new Error(`No CozyClay Studio built in ${join(moduleRoot, "dist", "app", "index.html")} and ${defaultDev} is not reachable (probe ${probeMs}ms). Run "npm run build" or start "npm run dev".`);
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openHeadlessStudio({ studioUrl = null, timeoutMs = 45_000, signal = null, slug = null } = {}) {
	if (signal?.aborted) throw createAbortError(signal, "Headless Studio launch aborted");
	const chromePath = CHROME_CANDIDATES.find(existsSync);
	if (!chromePath) throw new Error("Chrome/Chromium not found; set CHROME_PATH.");

	sweepOrphanChromeProcesses();
	const endpoint = await resolveStudioEndpoint(studioUrl);
	const profileDir = makeSlugTmpDir(slug, "chrome-");
	const chromeEnv = { ...process.env };
	if (process.platform === "linux") {
		delete chromeEnv.DBUS_SESSION_BUS_ADDRESS;
		delete chromeEnv.XDG_RUNTIME_DIR;
	}
	const hasLinuxGpu = process.platform === "linux" && existsSync("/dev/dri/renderD128") && !process.env.COZYCLAY_CHROME_FLAGS;
	const extraFlags = String(process.env.COZYCLAY_CHROME_FLAGS || "").trim().split(/\s+/).filter(Boolean);
	const detachedGroup = process.platform !== "win32";
	const chrome = spawn(chromePath, [
		"--headless=new",
		"--remote-debugging-port=0",
		`--user-data-dir=${profileDir}`,
		"--window-size=1280,800",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-background-timer-throttling",
		"--disable-renderer-backgrounding",
		"--disable-backgrounding-occluded-windows",
		...(process.platform === "linux" ? ["--password-store=basic"] : []),
		...(hasLinuxGpu ? ["--use-gl=angle", "--use-angle=gl-egl", "--ignore-gpu-blocklist"] : []),
		...extraFlags,
		"about:blank",
	], { env: chromeEnv, detached: detachedGroup, stdio: ["ignore", "ignore", "pipe"] });
	writeChromeOwnerMarker(profileDir, chrome, { detachedGroup });
	const untrack = trackChildProcess(chrome, { detachedGroup, cleanupDirs: [profileDir] });

	let cdp = null, closing = null;
	const cleanup = async (reason) => {
		if (closing) return closing;
		closing = (async () => {
			if (signal && onAbort) signal.removeEventListener("abort", onAbort);
			cdp?.close(reason);
			await killChildTree(chrome, { detachedGroup, graceMs: 2000, cleanupDirs: [profileDir] });
			untrack();
			if (endpoint.server) await new Promise((r) => endpoint.server.close(r));
		})();
		return closing;
	};
	const onAbort = () => { void cleanup(createAbortError(signal, "Headless Studio aborted")); };
	if (signal) signal.addEventListener("abort", onAbort, { once: true });
	chrome.once("exit", (code) => { cdp?.close(new Error(`Headless Chrome exited (${code})`)); });

	try {
		const browserWs = await new Promise((res, rej) => {
			let stderr = "";
			const timer = setTimeout(() => rej(new Error("Headless Chrome CDP startup timed out.")), timeoutMs);
			chrome.once("exit", (code) => { clearTimeout(timer); rej(new Error(`Headless Chrome exited early (${code}): ${stderr.slice(-400)}`)); });
			chrome.stderr.on("data", (chunk) => {
				stderr = (stderr + chunk).slice(-8000);
				const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr);
				if (match) { clearTimeout(timer); res(match[1]); }
			});
		});

		const cdpPort = new URL(browserWs).port;
		const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
		const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
		if (!pageTarget) throw new Error("No page target found in headless Chrome.");
		cdp = await connectCdp(pageTarget.webSocketDebuggerUrl);
		await cdp.call("Runtime.enable");
		await cdp.call("Page.enable");

		const evaluate = async (expression) => {
			const reply = await cdp.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
			if (reply.exceptionDetails) {
				throw new Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text || "Browser evaluate failed");
			}
			return reply.result?.value;
		};
		const until = async (expr, ms = timeoutMs) => {
			const deadline = Date.now() + ms;
			while (Date.now() < deadline) {
				if (await evaluate(expr).catch(() => false)) return true;
				await pause(120);
			}
			return false;
		};

		const origin = new URL(endpoint.url).origin;
		await cdp.call("Page.navigate", { url: `${origin}/favicon.ico` });
		await until("location.href.startsWith('http')", 10_000);
		await evaluate(`(() => {
			localStorage.setItem("cozyclay.project-session.v1", JSON.stringify({ name: "VideoStudio", updatedAt: Date.now() }));
			localStorage.setItem("cozyclay.shell.agent-pane.v1", "folded");
			localStorage.setItem("cozyclay.first-step.v1", "done");
			localStorage.setItem("cozyclay.starter-figure.v1", "off");
		})()`);
		await cdp.call("Page.navigate", { url: endpoint.url });
		const ready = await until("!!window.__cozyclay?.shotCam && typeof window.__captureFrame === 'function' && !!window.__cozyclayProject?.open", timeoutMs);
		if (!ready) throw new Error(`CozyClay Studio WebGL renderer did not become ready at ${endpoint.url} within ${timeoutMs}ms.`);

		let currentSceneId = null;
		let sceneIds = new Set();

		return {
			url: endpoint.url,
			evaluate,
			until,
			async openProject(projectJsonText) {
				let parsed = null;
				try { parsed = JSON.parse(projectJsonText); } catch { /* ignore invalid JSON */ }
				const list = Array.isArray(parsed?.scenes?.scenes) ? parsed.scenes.scenes : [];
				sceneIds = new Set(list.map((s) => s?.id).filter(Boolean));
				currentSceneId = parsed?.scenes?.activeSceneId || list[0]?.id || null;
				let res;
				if (endpoint.setProject) {
					endpoint.setProject(projectJsonText);
					res = await evaluate(`fetch("/__video_project.json").then(r => r.text()).then(t => window.__cozyclayProject.open(t)).then(r => ({ ok: r?.ok, reason: r?.reason }))`);
				} else {
					res = await evaluate(`window.__cozyclayProject.open(${JSON.stringify(projectJsonText)}).then(r => ({ ok: r?.ok, reason: r?.reason }))`);
				}
				if (!res?.ok) throw new Error(`Failed to open project in Studio: ${res?.reason || "unknown"}`);
				await until("!!window.__cozyclay?.shotCam && typeof window.__captureFrame === 'function' && (!window.__cozyclay.characters?.length || !!window.__cozyclay.rigA)", 15_000);
				await pause(600); // the skins mount a render after the rigs
				if (!(await until(SKINS_READY, SKINS_TIMEOUT_MS))) throw new Error("The cast's figures did not load: no frame drawn without them.");
				await pause(300);
				return res;
			},
			async switchScene(sceneId) {
				if (!sceneId || sceneId === currentSceneId) return;
				if (sceneIds.size === 1 && sceneIds.has(sceneId)) { currentSceneId = sceneId; return; }
				const res = await evaluate(`window.__cozyclay.runStudioAction("scene.switch", { sceneId: ${JSON.stringify(sceneId)} })`);
				if (res?.ok === false) throw new Error(`scene.switch(${sceneId}) refused: ${res.message || res.code || "unknown"}`);
				currentSceneId = sceneId;
				await until("!!window.__cozyclay?.shotCam && (!window.__cozyclay.characters?.length || !!window.__cozyclay.rigA)", 10_000);
				await pause(600); // the skins mount a render after the rigs
				if (!(await until(SKINS_READY, SKINS_TIMEOUT_MS))) throw new Error("The cast's figures did not load: no frame drawn without them.");
				await pause(280);
			},
			async scrub(frame, settleMs = 120) {
				await evaluate(`window.__cozyclay.scrub(${Math.round(frame)})`);
				await pause(Math.max(16, Number(settleMs) || 16));
			},
			async captureFraming(framing, output = null) {
				const arg2 = output ? `, ${JSON.stringify(output)}` : "";
				const dataUrl = await evaluate(`window.__cozyclay.captureFraming(${JSON.stringify(framing)}${arg2})`);
				if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png;base64,")) {
					throw new Error("Studio captureFraming returned no PNG data URL.");
				}
				return Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
			},
			close: cleanup,
		};
	} catch (error) {
		await cleanup();
		throw error;
	}
}
