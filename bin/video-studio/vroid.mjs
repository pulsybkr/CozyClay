// The VRoid character service (COZYCLAY_VROID_URL, else the Modal service VROID_MODAL_API_URL, else the local API
// http://127.0.0.1:8787; each read from the environment, then from ./.env.local and ./.env): anime figures built
// from a recipe (gender, height, skin, face, hair, outfit), exported as VRM 1.0 with their face expressions. The video
// studio's cast (cast.mjs) asks it for one figure per character of the bible. A .vrm comes with 2048 px textures (about
// 16 MB); shrinkGlb brings each picture to 1024 px with ffmpeg, rewriting the binary chunk and keeping the JSON (the
// VRM extensions: bones, expressions, springs) as it was, so a project stays light enough to open and save quickly.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseDotEnv } from "../agent/asset-library/env.mjs";
import { execTimeoutMs } from "./process-guard.mjs";

const DEFAULT_URL = "http://127.0.0.1:8787";
const GENERATE_TIMEOUT_MS = 240_000;
const MAX_TEXTURE = 1024;
const JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;

const AVAILABLE_TRIES = 3;
const PAUSE_MS = 1500;

const REMOTE_WAIT_MS = 90_000; // a Modal service may start cold: its first answer can take a minute

function setting(key, env) {
	const own = String(env?.[key] ?? "").trim();
	if (own || env !== process.env) return own;
	let found = "";
	for (const file of [".env.local", ".env"]) {
		if (found || !existsSync(file)) continue;
		try { found = String(parseDotEnv(readFileSync(file, "utf8"))[key] ?? "").trim(); } catch { /* unreadable: skipped */ }
	}
	return found;
}

const trimUrl = (url) => String(url).replace(/\/+$/, "");
export const vroidUrl = (env = process.env) => trimUrl(setting("COZYCLAY_VROID_URL", env) || setting("VROID_MODAL_API_URL", env) || DEFAULT_URL);

/** The service's key, sent only to the service it belongs to (VROID_MODAL_API_KEY goes to VROID_MODAL_API_URL only). */
function vroidKey(env) {
	const own = setting("COZYCLAY_VROID_API_KEY", env);
	if (own) return own;
	const modalUrl = setting("VROID_MODAL_API_URL", env);
	return modalUrl && trimUrl(modalUrl) === vroidUrl(env) ? setting("VROID_MODAL_API_KEY", env) : "";
}

const isLocal = (url) => /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::|\/|$)/.test(url);
const authHeaders = (env) => { const key = vroidKey(env); return key ? { authorization: `Bearer ${key}` } : {}; };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const refused = (error) => /ECONNREFUSED/.test(`${error?.cause?.code ?? ""} ${error?.code ?? ""} ${error?.message ?? ""}`);

/** True when the service answers (COZYCLAY_VROID=off: never): up to `tries` asks of 2 s (90 s for a remote service, which may start cold), `pauseMs` apart. */
export async function vroidAvailable({ env = process.env, fetchImpl = fetch, tries = AVAILABLE_TRIES, pauseMs = PAUSE_MS } = {}) {
	if (String(env.COZYCLAY_VROID ?? "").toLowerCase() === "off") return false;
	for (let attempt = 1; attempt <= tries; attempt += 1) {
		try {
			const url = vroidUrl(env), wait = isLocal(url) ? 2000 : REMOTE_WAIT_MS;
			if ((await fetchImpl(`${url}/api/schema`, { headers: authHeaders(env), signal: AbortSignal.timeout(wait) })).ok) return true;
		} catch { /* not up (yet): asked again below */ }
		if (attempt < tries) await sleep(pauseMs);
	}
	return false;
}

/**
 * One request to the service. A read (GET) is asked once more after a network error, a timeout or a 5xx; a creation
 * (POST) only when the connection was refused, so a figure is never made twice.
 */
async function call(path, { env, fetchImpl, method = "GET", body, timeoutMs = 30_000, raw = false, pauseMs = PAUSE_MS }) {
	for (let attempt = 0; ; attempt += 1) {
		const again = attempt === 0;
		let res;
		try {
			res = await fetchImpl(`${vroidUrl(env)}${path}`, {
				method, headers: { ...authHeaders(env), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs),
			});
		} catch (error) {
			if (!again || (method !== "GET" && !refused(error))) throw error;
			await sleep(pauseMs);
			continue;
		}
		if (again && method === "GET" && res.status >= 500) { await sleep(pauseMs); continue; }
		if (!res.ok) throw new Error(`VRoid ${method} ${path}: HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`);
		return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
	}
}

/** One catalogue category as short lines "id | label" (gender: female | male narrows it; unisex items stay). */
export async function catalogLines(category, { gender = null, env = process.env, fetchImpl = fetch, pauseMs = PAUSE_MS } = {}) {
	const query = new URLSearchParams({ category, limit: "200" });
	if (gender) query.set("gender", gender);
	const data = await call(`/api/catalog?${query}`, { env, fetchImpl, pauseMs });
	const items = Array.isArray(data) ? data : data.items ?? data.results ?? [];
	return items.map((item) => `${item.id} | ${item.label ?? item.name ?? ""}${item.gender && item.gender !== "unisex" ? ` (${item.gender})` : ""}`);
}

/** A figure made from `recipe`: { id, vrm: Buffer (textures at 1024 px), portrait: Buffer | null }. About 45 s. */
export async function generateFigure({ name, recipe }, { env = process.env, fetchImpl = fetch, pauseMs = PAUSE_MS } = {}) {
	const made = await call("/api/characters", { env, fetchImpl, pauseMs, method: "POST", body: { name, formats: ["vrm"], previews: true, recipe }, timeoutMs: GENERATE_TIMEOUT_MS });
	const id = made.id ?? made.character?.id;
	if (!id) throw new Error(`VRoid n'a pas rendu d'identifiant pour ${name}.`);
	const vrm = await call(`/api/characters/${encodeURIComponent(id)}/download.vrm`, { env, fetchImpl, pauseMs, raw: true, timeoutMs: 120_000 });
	const portrait = await call(`/api/characters/${encodeURIComponent(id)}/preview_portrait.png`, { env, fetchImpl, pauseMs, raw: true }).catch(() => null);
	return { id, vrm: shrinkGlb(vrm), portrait };
}

const scaled = (png) => execFileSync("ffmpeg", ["-loglevel", "error", "-f", "png_pipe", "-i", "-", "-frames:v", "1", "-vf", `scale=w='min(${MAX_TEXTURE},iw)':h='min(${MAX_TEXTURE},ih)':force_original_aspect_ratio=decrease`, "-f", "image2pipe", "-vcodec", "png", "-"], { input: png, maxBuffer: 256 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"], timeout: execTimeoutMs(60_000) });

/** A .glb / .vrm with every embedded picture larger than 1024 px brought down to 1024 px; the JSON is kept as it was. */
export function shrinkGlb(bytes, { resize = scaled } = {}) {
	const buf = Buffer.from(bytes);
	if (buf.toString("ascii", 0, 4) !== "glTF") throw new Error("Ce fichier n'est pas un glTF binaire.");
	const chunks = new Map();
	for (let at = 12; at + 8 <= buf.length;) {
		const length = buf.readUInt32LE(at), type = buf.readUInt32LE(at + 4);
		chunks.set(type, buf.subarray(at + 8, at + 8 + length));
		at += 8 + length;
	}
	const gltf = JSON.parse(chunks.get(JSON_CHUNK).toString("utf8")), bin = chunks.get(BIN_CHUNK) ?? Buffer.alloc(0);
	const views = gltf.bufferViews ?? [];
	const blobs = views.map((v) => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
	for (const image of gltf.images ?? []) {
		if (!Number.isInteger(image.bufferView) || image.mimeType !== "image/png") continue;
		const before = blobs[image.bufferView], size = pictureSize(before);
		if (!size || Math.max(size.width, size.height) <= MAX_TEXTURE) continue;
		blobs[image.bufferView] = resize(before);
		image.mimeType = "image/png";
	}
	const parts = [];
	let length = 0;
	views.forEach((view, i) => {
		const pad = (4 - (length % 4)) % 4;
		if (pad) { parts.push(Buffer.alloc(pad)); length += pad; }
		Object.assign(view, { buffer: 0, byteOffset: length, byteLength: blobs[i].length });
		parts.push(blobs[i]);
		length += blobs[i].length;
	});
	if (length % 4) { parts.push(Buffer.alloc((4 - (length % 4)) % 4)); length += (4 - (length % 4)) % 4; }
	gltf.buffers = [{ byteLength: length }];
	let json = Buffer.from(JSON.stringify(gltf), "utf8");
	if (json.length % 4) json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
	const header = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8);
	header.write("glTF", 0, "ascii");
	header.writeUInt32LE(2, 4);
	header.writeUInt32LE(12 + 8 + json.length + 8 + length, 8);
	jsonHead.writeUInt32LE(json.length, 0); jsonHead.writeUInt32LE(JSON_CHUNK, 4);
	binHead.writeUInt32LE(length, 0); binHead.writeUInt32LE(BIN_CHUNK, 4);
	return Buffer.concat([header, jsonHead, json, binHead, ...parts]);
}

/** { width, height } of a PNG, else null. */
const pictureSize = (bytes) => (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47 ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null);
