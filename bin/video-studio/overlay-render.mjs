// Draws the on-screen layer to transparent PNG frames with headless Chrome. Only node builtins and a Chrome binary
// (no npm package), so the cloud worker can run it as it is. Frames come from frameSvg() (a pure function of the
// frame), so a re-render writes the same pixels; identical neighbouring frames are copied, not drawn again.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { activeRuns } from "./overlay-cues.mjs";
import { frameSvg } from "./overlay-frame.mjs";

const FONT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../public/fonts");
const CHROME_CANDIDATES = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
const FACES = [
	["CCMono", "jetbrains-mono-400-latin.woff2", "400", "normal"],
	["CCMono", "jetbrains-mono-500-latin.woff2", "500", "normal"],
	["CCTitle", "inter-latin.woff2", "100 900", "normal"],
	["CCHand", "caveat-latin.woff2", "400 700", "normal"],
	["CCSerif", "instrument-serif-latin.woff2", "400", "normal"],
	["CCSerif", "instrument-serif-italic-latin.woff2", "400", "italic"],
	["CCEmoji", "noto-emoji-symbols.woff2", "400", "normal"],
	["CCEmoji", "noto-emoji-faces.woff2", "400", "normal"],
];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** The page the frames are drawn in: the bundled faces inline (offline), a transparent body, one slot for the SVG. */
function overlayPageHtml(fontDir = FONT_DIR) {
	const css = FACES.filter(([, file]) => existsSync(join(fontDir, file))).map(([family, file, weight, style = "normal"]) => `@font-face{font-family:'${family}';font-weight:${weight};font-style:${style};src:url(data:font/woff2;base64,${readFileSync(join(fontDir, file)).toString("base64")}) format('woff2');}`).join("");
	return `<!doctype html><meta charset="utf-8"><style>${css}html,body{margin:0;background:transparent;overflow:hidden}svg{display:block}</style><div id="s"></div>`;
}

function connectCdp(wsUrl) {
	return new Promise((resolvePromise, reject) => {
		const ws = new WebSocket(wsUrl);
		let nextId = 0;
		const pending = new Map();
		ws.onopen = () => resolvePromise({
			call: (method, params = {}) => new Promise((res, rej) => { const id = ++nextId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); }),
			close: () => { try { ws.close(); } catch { /* ignore */ } },
		});
		ws.onerror = reject;
		ws.onmessage = (event) => {
			const msg = JSON.parse(event.data), entry = pending.get(msg.id);
			if (!entry) return;
			pending.delete(msg.id);
			if (msg.error) entry.rej(new Error(JSON.stringify(msg.error))); else entry.res(msg.result);
		};
	});
}

async function openChrome(width, height, timeoutMs = 30_000) {
	const chromePath = CHROME_CANDIDATES.find(existsSync);
	if (!chromePath) throw new Error("Chrome/Chromium not found; set CHROME_PATH (the on-screen layer is drawn with it).");
	const profileDir = mkdtempSync(join(tmpdir(), "cozyclay-overlay-chrome-"));
	const env = { ...process.env };
	if (process.platform === "linux") { delete env.DBUS_SESSION_BUS_ADDRESS; delete env.XDG_RUNTIME_DIR; }
	const chrome = spawn(chromePath, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profileDir}`, `--window-size=${width},${height}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "--force-color-profile=srgb", "about:blank", ...(String(process.env.COZYCLAY_CHROME_FLAGS || "").trim().split(/\s+/).filter(Boolean))], { env, stdio: ["ignore", "ignore", "pipe"] });
	let cdp = null;
	const close = async () => {
		cdp?.close();
		if (chrome.exitCode === null) {
			try { chrome.kill("SIGTERM"); } catch { /* ignore */ }
			await Promise.race([new Promise((r) => chrome.once("exit", r)), pause(2000).then(() => { try { chrome.kill("SIGKILL"); } catch { /* ignore */ } })]);
		}
		try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); } catch { /* ignore */ }
	};
	try {
		const browserWs = await new Promise((res, rej) => {
			let stderr = "";
			const timer = setTimeout(() => rej(new Error("Headless Chrome CDP startup timed out.")), timeoutMs);
			chrome.once("exit", (code) => { clearTimeout(timer); rej(new Error(`Headless Chrome exited early (${code}): ${stderr.slice(-300)}`)); });
			chrome.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-8000); const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr); if (m) { clearTimeout(timer); res(m[1]); } });
		});
		const targets = await (await fetch(`http://127.0.0.1:${new URL(browserWs).port}/json`)).json();
		const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
		if (!page) throw new Error("No page target found in headless Chrome.");
		cdp = await connectCdp(page.webSocketDebuggerUrl);
		return { cdp, close };
	} catch (error) { await close(); throw error; }
}

/**
 * Draws every frame where something is on screen into outDir/run01/00001.png ... (a run per stretch of screen time).
 * Returns { runs: [{ start, end, dir, frames }] } with the frame numbers of the whole timeline.
 */
export async function renderOverlayRuns({ overlays, width, height, fps, outDir, onFrame = null }) {
	const runs = activeRuns(overlays);
	if (!runs.length) return { runs: [] };
	const { cdp, close } = await openChrome(width, height);
	try {
		await cdp.call("Page.enable");
		await cdp.call("Runtime.enable");
		const { frameTree } = await cdp.call("Page.getFrameTree");
		await cdp.call("Page.setDocumentContent", { frameId: frameTree.frame.id, html: overlayPageHtml() });
		await cdp.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
		await cdp.call("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
		const evaluate = (expression) => cdp.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }).then((r) => { if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "evaluate failed"); return r.result?.value; });
		const shot = async (svg) => {
			await evaluate(`document.getElementById('s').innerHTML = ${JSON.stringify(svg)}; document.fonts.ready.then(() => true)`);
			return Buffer.from((await cdp.call("Page.captureScreenshot", { format: "png", fromSurface: true })).data, "base64");
		};
		const blank = await shot("");
		const done = [];
		for (const [idx, run] of runs.entries()) {
			const dir = join(outDir, `run${String(idx + 1).padStart(2, "0")}`);
			rmSync(dir, { recursive: true, force: true });
			mkdirSync(dir, { recursive: true });
			let prevSvg = null, prevFile = null;
			for (let frame = run.start; frame < run.end; frame += 1) {
				const file = join(dir, `${String(frame - run.start + 1).padStart(5, "0")}.png`);
				const svg = frameSvg(overlays, frame, { width, height, fps });
				if (svg === prevSvg && prevFile) copyFileSync(prevFile, file);
				else writeFileSync(file, svg ? await shot(svg) : blank);
				prevSvg = svg; prevFile = file;
				onFrame?.(frame);
			}
			done.push({ start: run.start, end: run.end, dir, frames: run.end - run.start });
		}
		return { runs: done };
	} finally { await close(); }
}

/** Renders a single SVG string to a PNG Buffer using the same offline headless Chrome & bundled fonts pipeline. */
export async function renderSvgPng(svg, { width, height }) {
	const { cdp, close } = await openChrome(width, height);
	try {
		await cdp.call("Page.enable");
		await cdp.call("Runtime.enable");
		const { frameTree } = await cdp.call("Page.getFrameTree");
		await cdp.call("Page.setDocumentContent", { frameId: frameTree.frame.id, html: overlayPageHtml() });
		await cdp.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
		await cdp.call("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
		const res = await cdp.call("Runtime.evaluate", { expression: `document.getElementById('s').innerHTML = ${JSON.stringify(String(svg ?? ""))}; document.fonts.ready.then(() => true)`, awaitPromise: true, returnByValue: true });
		if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || "evaluate failed");
		return Buffer.from((await cdp.call("Page.captureScreenshot", { format: "png", fromSurface: true })).data, "base64");
	} finally { await close(); }
}
