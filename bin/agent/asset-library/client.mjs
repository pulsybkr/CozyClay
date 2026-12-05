// Unified external 3D asset library client: Polyfork first, Poly Pizza fallback, with local GLB disk cache.
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { isGlbMagic } from "../../../src/mesh-sniff.js";
import { ASSET_MAX_SOURCE_BYTES } from "../../../src/scene-assets.js";
import { loadAssetLibraryEnv } from "./env.mjs";
import {
	findPolyforkMatching,
	getPolyforkAsset,
	getPolyforkKit,
	listPolyforkKits,
	polyforkDownloadHeaders,
	searchPolyfork,
} from "./polyfork.mjs";
import { getPolyPizzaModel, polyPizzaHeaders, searchPolyPizza } from "./polypizza.mjs";

const DEFAULT_AGENT_MAX_BYTES = 16 * 1024 * 1024;
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 30_000;
const ALLOWED_SOURCES = new Set(["polyfork", "polypizza"]);

function safeCacheKey(id) {
	return String(id).replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120) || "asset";
}

function assertSource(source) {
	const normalized = String(source ?? "").toLowerCase().trim();
	if (!ALLOWED_SOURCES.has(normalized)) throw new Error(`Unsupported asset source "${source}" (expected "polyfork" or "polypizza").`);
	return normalized;
}

function assertAllowedDownloadUrl(source, rawUrl) {
	let parsed;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new Error(`Invalid download URL for ${source}.`);
	}
	if (parsed.protocol !== "https:") throw new Error(`Refused non-HTTPS download URL for ${source}.`);
	const host = parsed.hostname.toLowerCase();
	const allowed = source === "polyfork"
		? host === "polyfork.dev" || host.endsWith(".polyfork.dev")
		: host === "poly.pizza" || host.endsWith(".poly.pizza");
	if (!allowed) throw new Error(`Refused unexpected host "${host}" for ${source} download.`);
	return parsed.toString();
}

function writeAtomic(filePath, content) {
	const tmp = `${filePath}.${randomUUID()}.tmp`;
	try {
		writeFileSync(tmp, content);
		renameSync(tmp, filePath);
	} catch (error) {
		try { unlinkSync(tmp); } catch { /* ignore cleanup error */ }
		throw error;
	}
}

export function createAssetLibraryClient({
	env = process.env,
	cwd = process.cwd(),
	files = null,
	cacheDir = null,
	fetchImpl = globalThis.fetch,
	maxBytes = DEFAULT_AGENT_MAX_BYTES,
	timeoutMs = DEFAULT_DOWNLOAD_TIMEOUT_MS,
} = {}) {
	const config = loadAssetLibraryEnv({ env, cwd, files });
	const resolvedCacheDir = cacheDir ?? config.cacheDir;
	const byteLimit = Math.min(ASSET_MAX_SOURCE_BYTES, Math.max(1024, Math.round(Number(maxBytes) || DEFAULT_AGENT_MAX_BYTES)));

	const cachePaths = (source, id) => {
		const dir = join(resolvedCacheDir, source);
		const key = safeCacheKey(id);
		return { dir, glbPath: join(dir, `${key}.glb`), metaPath: join(dir, `${key}.meta.json`) };
	};

	const readCached = (source, id) => {
		const { glbPath, metaPath } = cachePaths(source, id);
		if (!existsSync(glbPath)) return null;
		const bytes = readFileSync(glbPath);
		if (bytes.byteLength === 0 || bytes.byteLength > byteLimit || !isGlbMagic(bytes)) return null;
		let meta = null;
		if (existsSync(metaPath)) {
			try { meta = JSON.parse(readFileSync(metaPath, "utf8")); } catch { /* ignore corrupt meta */ }
		}
		return { bytes, meta };
	};

	const saveCached = (source, id, bytes, meta) => {
		const { dir, glbPath, metaPath } = cachePaths(source, id);
		mkdirSync(dir, { recursive: true });
		writeAtomic(glbPath, bytes);
		if (meta) writeAtomic(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
	};

	async function search({
		query = "",
		source = "auto",
		kit = null,
		assetClass = null,
		maxTriangles = 15_000,
		limit = 10,
		includeKits = true,
	} = {}) {
		const mode = String(source ?? "auto").toLowerCase().trim();
		const notes = [];
		let usedFallback = false;

		if (mode === "polypizza") {
			const pp = await searchPolyPizza({ query, category: assetClass, limit, apiKey: config.polypizzaApiKey, fetchImpl });
			if (pp.note) notes.push(pp.note);
			return { query, source: "polypizza", usedFallback: false, kits: [], items: pp.items, total: pp.total, notes };
		}

		if (mode !== "auto" && mode !== "polyfork") {
			throw new Error(`Unsupported search source "${source}" (expected "auto", "polyfork", or "polypizza").`);
		}

		const [pfAssets, pfKits] = await Promise.all([
			searchPolyfork({ query, kit, assetClass, maxTriangles, limit, apiKey: config.polyforkApiKey, fetchImpl }),
			includeKits && !kit && query?.trim()
				? listPolyforkKits({ query, limit: 5, apiKey: config.polyforkApiKey, fetchImpl }).catch(() => ({ kits: [] }))
				: Promise.resolve({ kits: [] }),
		]);
		let items = pfAssets.items;
		const kits = pfKits.kits ?? [];

		if (mode === "auto" && items.length === 0 && !kit && query?.trim()) {
			const pp = await searchPolyPizza({ query, category: assetClass, limit, apiKey: config.polypizzaApiKey, fetchImpl });
			if (pp.note) notes.push(pp.note);
			if (pp.items.length > 0) {
				items = pp.items;
				usedFallback = true;
			}
		}

		return {
			query,
			source: usedFallback ? "polypizza" : "polyfork",
			usedFallback,
			kits,
			items,
			total: usedFallback ? items.length : pfAssets.total,
			notes,
		};
	}

	async function kit({ id = null, query = "", limit = 30 } = {}) {
		if (!id) return listPolyforkKits({ query, limit, apiKey: config.polyforkApiKey, fetchImpl });
		return getPolyforkKit({ id, query, limit, apiKey: config.polyforkApiKey, fetchImpl });
	}

	async function matching({ id, limit = 10 } = {}) {
		return findPolyforkMatching({ id, limit, apiKey: config.polyforkApiKey, fetchImpl });
	}

	async function downloadGlb({ source, id, glbUrl = null } = {}) {
		const src = assertSource(source);
		const trimmedId = typeof id === "string" ? id.trim() : "";
		if (!trimmedId) throw new Error("Asset id is required to download a GLB.");

		const cached = readCached(src, trimmedId);
		if (cached) {
			const fileName = `${safeCacheKey(cached.meta?.title || trimmedId)}.glb`;
			return {
				source: src,
				id: trimmedId,
				fileName,
				mimeType: "model/gltf-binary",
				bytes: cached.bytes,
				byteLength: cached.bytes.byteLength,
				dataUrl: `data:model/gltf-binary;base64,${cached.bytes.toString("base64")}`,
				cached: true,
				meta: cached.meta,
			};
		}

		let meta = null;
		let resolvedUrl = typeof glbUrl === "string" && glbUrl.trim() ? glbUrl.trim() : null;
		if (src === "polyfork") {
			meta = await getPolyforkAsset({ id: trimmedId, apiKey: config.polyforkApiKey, fetchImpl }).catch(() => null);
			resolvedUrl = resolvedUrl || meta?.glbUrl || `https://polyfork.dev/cdn/${encodeURIComponent(trimmedId)}.glb`;
		} else {
			if (!resolvedUrl) {
				meta = await getPolyPizzaModel({ id: trimmedId, apiKey: config.polypizzaApiKey, fetchImpl });
				resolvedUrl = meta.glbUrl;
			}
		}
		const safeUrl = assertAllowedDownloadUrl(src, resolvedUrl);
		const headers = src === "polyfork" ? polyforkDownloadHeaders(config.polyforkApiKey) : polyPizzaHeaders(config.polypizzaApiKey);
		const response = await fetchImpl(safeUrl, { headers, signal: AbortSignal.timeout(timeoutMs) });
		if (!response.ok) throw new Error(`${src} GLB download HTTP ${response.status} for "${trimmedId}".`);
		const declaredLength = Number(response.headers.get("content-length"));
		if (Number.isFinite(declaredLength) && declaredLength > byteLimit) {
			throw new Error(`Model "${trimmedId}" exceeds the ${(byteLimit / (1024 * 1024)).toFixed(0)} MB limit.`);
		}
		const bytes = Buffer.from(await response.arrayBuffer());
		if (bytes.byteLength === 0 || bytes.byteLength > byteLimit) {
			throw new Error(`Model "${trimmedId}" size (${bytes.byteLength} bytes) is outside allowed bounds.`);
		}
		if (!isGlbMagic(bytes)) throw new Error(`Downloaded file for "${trimmedId}" is not a valid GLB binary.`);

		const savedMeta = meta ?? { source: src, id: trimmedId, title: trimmedId, glbUrl: safeUrl };
		saveCached(src, trimmedId, bytes, savedMeta);
		const fileName = `${safeCacheKey(savedMeta.title || trimmedId)}.glb`;
		return {
			source: src,
			id: trimmedId,
			fileName,
			mimeType: "model/gltf-binary",
			bytes,
			byteLength: bytes.byteLength,
			dataUrl: `data:model/gltf-binary;base64,${bytes.toString("base64")}`,
			cached: false,
			meta: savedMeta,
		};
	}

	return {
		config: {
			hasPolyforkKey: Boolean(config.polyforkApiKey),
			hasPolyPizzaKey: Boolean(config.polypizzaApiKey),
			cacheDir: resolvedCacheDir,
		},
		search,
		kit,
		matching,
		downloadGlb,
	};
}
