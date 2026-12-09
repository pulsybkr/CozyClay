#!/usr/bin/env node
// Lot 8 (Écrans et écrits) end-to-end headless Chrome render verification:
// - 0jjs game screen (monitor/game, 9:16 zoomed fullscreen + insert + 16:10 3D texture)
// - 7708 S24 Julie lockscreen message (phone/lock, heart + French accents, fullscreen + insert)
// - paper grade ("15 / 20") and sign ("Invite-moi à sortir")
// - pixel dimensions, non-blank distinct pixels, NO vignette at fullscreen corners, transparent insert safe zone
// - non-vacuous headless Chrome glyph coverage check (monospace vs serif diff + Caveat/Inter/JetBrains/Instrument/Noto Emoji).
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveOverlays } from "../bin/video-studio/overlay-cues.mjs";
import { frameSvg } from "../bin/video-studio/overlay-frame.mjs";
import { renderSvgPng } from "../bin/video-studio/overlay-render.mjs";
import { screenSurfaceSvg } from "../bin/video-studio/overlay-screen.mjs";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const words = ["Test"].map((w, i) => ({ i, w, fs: 0, e: 1 }));
const resolve = (entries) => resolveOverlays(entries, words, { fps: 24, totalFrames: 240, segments: [], shotStarts: {} });

function pngDims(buf) {
	assert.ok(buf.length > 24 && buf.subarray(0, 8).equals(PNG_SIG), "valid PNG header");
	return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function decodeRgba(pngBuf, dir, name) {
	const file = join(dir, `${name}.png`);
	writeFileSync(file, pngBuf);
	return execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 32 * 1024 * 1024 });
}

function patchStats(rgba, width, x0, y0, pw, ph) {
	let lumaSum = 0, alphaSum = 0, count = 0;
	for (let y = y0; y < y0 + ph; y += 1) {
		for (let x = x0; x < x0 + pw; x += 1) {
			const i = (y * width + x) * 4;
			lumaSum += 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
			alphaSum += rgba[i + 3];
			count += 1;
		}
	}
	return { luma: lumaSum / count, alpha: alphaSum / count };
}

function imageSummary(rgba, width, height) {
	const colors = new Set();
	let opaque = 0;
	for (let i = 0; i < rgba.length; i += 16) {
		if (rgba[i + 3] > 20) {
			opaque += 1;
			colors.add(((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3));
		}
	}
	return { opaqueRatio: opaque / (width * height / 4), distinctColors: colors.size };
}

const tmpDir = mkdtempSync(join(tmpdir(), "cozyclay-p55-"));
try {
	// 1. 0jjs game screen: fullscreen (9:16 zoomed), insert (9:16), standalone 16:10 3D texture
	const gameProps = {
		device: "monitor", view: "game", map: "ZONE FINALE", score: "12 — 14", clock: "0:42",
		alert: "À GAUCHE · TIRE !",
		items: [{ from: "Lucas", text: "À gauche. Tire !" }, { from: "Noé", text: "Je l’ai eu !", accent: true }],
	};
	const [gameFullOv] = resolve([{ type: "screen", at: "f:0", dur: 4, full: true, ...gameProps }]);
	const [gameInsOv] = resolve([{ type: "screen", at: "f:0", dur: 4, full: false, ...gameProps }]);

	const gameFullPng = await renderSvgPng(frameSvg([gameFullOv], 24, { width: 540, height: 960, fps: 24 }), { width: 540, height: 960 });
	assert.deepEqual(pngDims(gameFullPng), { width: 540, height: 960 });
	const gameFullRgba = decodeRgba(gameFullPng, tmpDir, "0jjs-full");
	const gFullStats = imageSummary(gameFullRgba, 540, 960);
	assert.ok(gFullStats.opaqueRatio > 0.99 && gFullStats.distinctColors > 30, `0jjs fullscreen must be rich & opaque (${JSON.stringify(gFullStats)})`);
	// NO vignette: 4 corners match flat top-center backdrop strip
	const gCorners = [patchStats(gameFullRgba, 540, 4, 4, 24, 24), patchStats(gameFullRgba, 540, 512, 4, 24, 24), patchStats(gameFullRgba, 540, 4, 932, 24, 24), patchStats(gameFullRgba, 540, 512, 932, 24, 24)];
	const gTopMid = patchStats(gameFullRgba, 540, 258, 4, 24, 24);
	for (const c of gCorners) assert.ok(Math.abs(c.luma - gTopMid.luma) < 6, `no vignette darkening at fullscreen corners (${c.luma.toFixed(1)} vs ${gTopMid.luma.toFixed(1)})`);

	const gameInsPng = await renderSvgPng(frameSvg([gameInsOv], 24, { width: 540, height: 960, fps: 24 }), { width: 540, height: 960 });
	assert.deepEqual(pngDims(gameInsPng), { width: 540, height: 960 });
	const gameInsRgba = decodeRgba(gameInsPng, tmpDir, "0jjs-ins");
	assert.equal(patchStats(gameInsRgba, 540, 4, 4, 20, 20).alpha, 0, "insert outer corner is transparent");
	assert.equal(patchStats(gameInsRgba, 540, 200, 820, 140, 100).alpha, 0, "insert bottom fifth stays clear for ASS captions");
	assert.ok(patchStats(gameInsRgba, 540, 220, 380, 100, 100).alpha > 240, "insert center is opaque");

	const gameTexPng = await renderSvgPng(screenSurfaceSvg(gameProps, { width: 800, height: 500, t: 24 }), { width: 800, height: 500 });
	assert.deepEqual(pngDims(gameTexPng), { width: 800, height: 500 });
	const gTexStats = imageSummary(decodeRgba(gameTexPng, tmpDir, "0jjs-tex"), 800, 500);
	assert.ok(gTexStats.opaqueRatio > 0.99 && gTexStats.distinctColors > 30);

	// 2. 7708 S24 Julie's message: fullscreen & insert (heart + French accents « » ’ œ)
	const julieProps = {
		device: "phone", view: "lock", clock: "17:42", date: "Mardi 14 octobre",
		items: [{ from: "Julie", heart: true, time: "17:41", text: "« Est-ce qu’elle est déjà partie ? Je suis dehors. » Mon cœur bat vite." }],
	};
	const [jFullOv] = resolve([{ type: "screen", at: "f:0", dur: 4, full: true, ...julieProps }]);
	const [jInsOv] = resolve([{ type: "screen", at: "f:0", dur: 4, full: false, ...julieProps }]);

	const jFullPng = await renderSvgPng(frameSvg([jFullOv], 24, { width: 540, height: 960, fps: 24 }), { width: 540, height: 960 });
	assert.deepEqual(pngDims(jFullPng), { width: 540, height: 960 });
	const jFullRgba = decodeRgba(jFullPng, tmpDir, "7708-full");
	assert.ok(imageSummary(jFullRgba, 540, 960).distinctColors > 30);
	const jTopMid = patchStats(jFullRgba, 540, 258, 4, 24, 24);
	assert.ok(Math.abs(patchStats(jFullRgba, 540, 4, 932, 24, 24).luma - jTopMid.luma) < 6, "no vignette on Julie fullscreen");

	const jInsPng = await renderSvgPng(frameSvg([jInsOv], 24, { width: 540, height: 960, fps: 24 }), { width: 540, height: 960 });
	assert.deepEqual(pngDims(jInsPng), { width: 540, height: 960 });
	const jInsRgba = decodeRgba(jInsPng, tmpDir, "7708-ins");
	assert.equal(patchStats(jInsRgba, 540, 4, 4, 20, 20).alpha, 0);
	assert.equal(patchStats(jInsRgba, 540, 180, 820, 180, 100).alpha, 0, "Julie insert leaves bottom fifth clear");

	// 3. paper grade ("15 / 20") & sign ("Invite-moi à sortir")
	const [gradeOv] = resolve([{ type: "paper", at: "f:0", dur: 3, full: true, style: "grade", subject: "Mathématiques", score: "15 / 20", note: "« Peut mieux faire, cœur à l’ouvrage ! »", from: "Lucas" }]);
	const [signOv] = resolve([{ type: "paper", at: "f:0", dur: 3, full: true, style: "sign", text: "Invite-moi à sortir" }]);

	const gradePng = await renderSvgPng(frameSvg([gradeOv], 24, { width: 540, height: 960, fps: 24 }), { width: 540, height: 960 });
	assert.deepEqual(pngDims(gradePng), { width: 540, height: 960 });
	const gradeRgba = decodeRgba(gradePng, tmpDir, "paper-grade");
	assert.ok(imageSummary(gradeRgba, 540, 960).distinctColors > 25);
	const pTopMid = patchStats(gradeRgba, 540, 258, 4, 24, 24);
	assert.ok(Math.abs(patchStats(gradeRgba, 540, 512, 932, 24, 24).luma - pTopMid.luma) < 6, "no vignette on paper fullscreen");

	const signPng = await renderSvgPng(frameSvg([signOv], 24, { width: 540, height: 960, fps: 24 }), { width: 540, height: 960 });
	assert.deepEqual(pngDims(signPng), { width: 540, height: 960 });
	assert.ok(imageSummary(decodeRgba(signPng, tmpDir, "paper-sign"), 540, 960).distinctColors > 20);

	// 4. Non-vacuous headless Chrome glyph coverage check (monospace vs serif + bundled Latin incl. Caveat + Noto Emoji)
	const chromePath = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => p && existsSync(p));
	assert.ok(chromePath, "Chrome binary required for glyph check");
	const profile = join(tmpDir, "chrome-profile");
	const env = { ...process.env }; delete env.DBUS_SESSION_BUS_ADDRESS; delete env.XDG_RUNTIME_DIR;
	const proc = spawn(chromePath, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=200,200", "--no-first-run", "--disable-gpu", "about:blank"], { env, stdio: ["ignore", "ignore", "pipe"] });
	try {
		const wsUrl = await new Promise((res, rej) => {
			let err = "";
			proc.stderr.on("data", (d) => { err += d; const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(err); if (m) res(m[1]); });
			proc.once("exit", (c) => rej(new Error(`Chrome exited (${c}): ${err}`)));
		});
		const page = (await (await fetch(`http://127.0.0.1:${new URL(wsUrl).port}/json`)).json()).find((t) => t.type === "page" && t.webSocketDebuggerUrl);
		const ws = new WebSocket(page.webSocketDebuggerUrl);
		await new Promise((r) => { ws.onopen = r; });
		let id = 0; const pending = new Map();
		ws.onmessage = (e) => { const m = JSON.parse(e.data); const p = pending.get(m.id); if (p) { pending.delete(m.id); if (m.error) p.rej(new Error(JSON.stringify(m.error))); else p.res(m.result); } };
		const call = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });

		const latinFiles = ["caveat-latin.woff2", "inter-latin.woff2", "jetbrains-mono-400-latin.woff2", "instrument-serif-latin.woff2", "ibm-plex-sans-400-latin.woff2"];
		const emojiFiles = ["noto-emoji-symbols.woff2", "noto-emoji-faces.woff2"];
		const css = [...latinFiles.map((f, i) => `@font-face{font-family:'L${i}';src:url(data:font/woff2;base64,${readFileSync(join("public/fonts", f)).toString("base64")}) format('woff2');}`),
			...emojiFiles.map((f) => `@font-face{font-family:'CCEmoji';src:url(data:font/woff2;base64,${readFileSync(join("public/fonts", f)).toString("base64")}) format('woff2');}`)].join("");
		await call("Page.enable"); await call("Runtime.enable");
		const { frameTree } = await call("Page.getFrameTree");
		await call("Page.setDocumentContent", { frameId: frameTree.frame.id, html: `<!doctype html><meta charset="utf-8"><style>${css}</style><canvas id="c" width="128" height="128"></canvas>` });
		const cov = (await call("Runtime.evaluate", {
			awaitPromise: true, returnByValue: true,
			expression: `(async () => {
				const ctx = document.getElementById('c').getContext('2d', { willReadFrequently: true });
				const px = (font, ch) => {
					ctx.clearRect(0, 0, 128, 128); ctx.fillStyle = '#000'; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
					ctx.fillText(ch, 64, 64);
					const d = ctx.getImageData(0, 0, 128, 128).data; let ink = 0, h = 2166136261;
					for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 20) ink++; h = Math.imul(h ^ d[i + 3], 16777619) >>> 0; }
					return { ink, hash: h >>> 0 };
				};
				const chars = ['«', '»', '’', 'œ', 'Œ', 'é', 'à', 'ç'];
				const sanityOk = chars.every((ch) => px('64px monospace', ch).hash !== px('64px serif', ch).hash);
				const latinOk = [];
				for (let i = 0; i < ${latinFiles.length}; i++) {
					await document.fonts.load('64px L' + i, chars.join(''));
					latinOk.push(chars.every((ch) => {
						const a = px('64px "L' + i + '", monospace', ch), b = px('64px "L' + i + '", serif', ch);
						const m = px('64px monospace', ch), s = px('64px serif', ch);
						return a.ink > 0 && a.hash === b.hash && a.hash !== m.hash && a.hash !== s.hash;
					}));
				}
				await document.fonts.load('64px CCEmoji', '❤♥😂🔥');
				const emojiOk = ['❤', '♥', '😂', '🔥'].every((ch) => {
					const a = px('64px "CCEmoji", monospace', ch), m = px('64px monospace', ch);
					return a.ink > 0 && a.hash !== m.hash;
				});
				return { sanityOk, latinOk, emojiOk };
			})()`,
		})).result.value;
		ws.close();
		assert.equal(cov.sanityOk, true, "non-vacuous: monospace and serif must differ on French glyphs");
		assert.ok(cov.latinOk.every(Boolean), `all bundled Latin fonts (incl. Caveat) must cover « » ’ œ Œ é à ç (${JSON.stringify(cov.latinOk)})`);
		assert.equal(cov.emojiOk, true, "bundled Noto Emoji must render ❤ ♥ 😂 🔥");
	} finally { proc.kill("SIGKILL"); }
} finally {
	rmSync(tmpDir, { recursive: true, force: true });
}

console.log("verify-video-studio-p55: ok");
