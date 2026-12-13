// Local QA. Supply a cast directory, output directory and two cast member names.
import { readdirSync, copyFileSync, readFileSync, mkdirSync, writeFileSync, mkdtempSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { build } from "vite";
import { fixtures, scene } from "./interaction-scenes.mjs";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { extractPropHoldTrack } from "../../src/figure-hand-frames.js";

const [dir, dest, first, second] = process.argv.slice(2);
if (!second) throw Error("Expected cast directory, output directory and two names");
const cast = realpathSync(dir), { members } = JSON.parse(readFileSync(join(cast, "cast.json")));
const assets = new Map(), actors = [first, second].map((name, i) => {
	const { file, skin } = members[name], path = realpathSync(resolve(cast, "..", file));
	if (dirname(path) !== cast || !path.endsWith(".vrm")) throw Error("Expected local VRM");
	assets.set("/actor" + i, readFileSync(path));
	return { name, skin };
});
const shots = fixtures.map(([id, size], i) => {
	const { clip, prop, spec, item } = scene(id, size);
	const tracks = clip.characters.map((_, i) => clipTrack(clip, i, { spec, scene: { props: [item] }, existing: { props: { bottle: { cylinder: true } } } }));
	return { i, tracks, item, prop, ...extractPropHoldTrack(clip, prop, 0) };
});
const preview = process.env.PREVIEW === "1";
const { output } = await build({ define: { 'process.env.NODE_ENV': '"production"' }, configFile: false, publicDir: false, logLevel: "error", build: {
	lib: { entry: "tools/lowvis/interaction-view.mjs", name: "QA", formats: ["es"] }, write: false, minify: false,
} }).then(r => Array.isArray(r) ? r[0] : r);
assets.set("/view.js", output.find(o => o.type === "chunk").code);
assets.set("/", '<!doctype html><meta charset=utf-8><script>window.onerror=(msg,s,l)=>fetch("/error",{method:"POST",body:msg+l})</script><script src="/view.js" type="module"></script>');
const tmp = mkdtempSync(join(tmpdir(), "cc-reel-"));
const frames = process.env.FRAME_DIR || tmp;
mkdirSync(frames, { recursive: true });
const available = new Set(readdirSync(frames));
const skip = Array.from({ length: shots.length * 100 }, (_, i) =>
	["wide", "detail"].every(kind => available.has(kind + "-" + String(i).padStart(3, "0") + ".jpg")));
assets.set("/data", JSON.stringify({ actors, shots, preview, skip }, (_, v) => ArrayBuffer.isView(v) ? Array.from(v) : v));
mkdirSync(dest, { recursive: true });
const server = createServer(async (req, res) => {
	if (req.headers.host !== new URL(url).host) return res.writeHead(403).end();
	if (assets.has(req.url)) {
		res.setHeader("Content-Type", req.url === "/" ? "text/html" : req.url === "/view.js" ? "text/javascript" : "application/octet-stream");
		return res.end(assets.get(req.url));
	}
	if (req.method !== "POST" || req.headers.origin !== url) return res.writeHead(404).end();
	if (Number(req.headers["content-length"]) > 4000000) return res.writeHead(413).end();
	const chunks = [];
	for await (const chunk of req) chunks.push(chunk);
	const body = Buffer.concat(chunks);
	res.end();
	if (req.url === "/error") return finish(Error(body.toString()));
	if (req.url === "/done") return finish();
	if (/^\/(wide|detail)-\d{3}$/.test(req.url)) {
		writeFileSync(join(frames, req.url.slice(1) + ".jpg"), body);
		if (req.url.endsWith("00") || preview) console.log(req.url, new Date().toISOString());
		if (preview) writeFileSync(join(dest, req.url.slice(1) + ".jpg"), body);
	}
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port;
const gpu = process.env.REEL_GPU === "1" ? ["--enable-gpu", "--use-angle=vulkan", "--enable-features=Vulkan", "--disable-vulkan-surface", "--disable-software-rasterizer"]
	: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"];
const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless", "--no-first-run", "--disable-background-networking",
	"--user-data-dir=" + join(tmp, "profile"), ...gpu, url], { stdio: "ignore" });
let done = false;
const watchdog = setTimeout(() => finish(Error("Timeout")), 1800000);
chrome.on("error", finish).on("exit", () => { if (!done) finish(Error("Chrome closed")); });
function finish(error) {
	if (done) return;
	done = true;
	clearTimeout(watchdog);
	chrome.kill();
	server.close();
	if (error) { console.error(error); process.exitCode = 1; }
	else if (!preview) {
		copyFileSync(new URL("./interaction-review.html", import.meta.url), join(dest, "index.html"));
		for (const kind of ["wide", "detail"]) {
			const fps = kind === "wide" ? 24 : 12;
			execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-framerate", String(fps), "-i", join(frames, kind + "-%03d.jpg"),
				"-frames:v", String(shots.length * 100), "-c:v", "libx264", "-threads", "2", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(dest, kind + ".mp4")]);
		}
	}
	setTimeout(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }), 800);
}
