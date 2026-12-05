// Fetch thumbnail previews for Polyfork and Poly Pizza asset candidates so agents can visually inspect before importing.
import { polyforkDownloadHeaders } from "./polyfork.mjs";
import { polyPizzaHeaders } from "./polypizza.mjs";

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_BYTES = 512 * 1024;
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

function isAllowedThumbUrl(rawUrl) {
	try {
		const parsed = new URL(rawUrl);
		if (parsed.protocol !== "https:") return false;
		const host = parsed.hostname.toLowerCase();
		return host === "polyfork.dev" || host.endsWith(".polyfork.dev")
			|| host === "poly.pizza" || host.endsWith(".poly.pizza");
	} catch {
		return false;
	}
}

function normalizeMime(contentType, url) {
	const base = String(contentType ?? "").split(";")[0].trim().toLowerCase();
	if (ALLOWED_MIME.has(base)) return base;
	const lower = String(url ?? "").toLowerCase();
	if (lower.endsWith(".png")) return "image/png";
	if (lower.endsWith(".webp")) return "image/webp";
	if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
	return null;
}

async function fetchOneThumbnail(item, index, { polyforkApiKey, polypizzaApiKey, fetchImpl, timeoutMs, maxBytes }) {
	const url = typeof item?.thumbnail === "string" ? item.thumbnail.trim() : "";
	if (!url || !isAllowedThumbUrl(url)) return null;
	const headers = item.source === "polypizza"
		? polyPizzaHeaders(polypizzaApiKey)
		: polyforkDownloadHeaders(polyforkApiKey);
	try {
		const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
		if (!response.ok) return null;
		const declared = Number(response.headers.get("content-length"));
		if (Number.isFinite(declared) && declared > maxBytes) return null;
		const mimeType = normalizeMime(response.headers.get("content-type"), url);
		if (!mimeType) return null;
		const bytes = Buffer.from(await response.arrayBuffer());
		if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) return null;
		const base64 = bytes.toString("base64");
		return {
			index,
			source: item.source,
			id: item.id,
			title: item.title || item.id,
			mimeType,
			base64,
			dataUrl: `data:${mimeType};base64,${base64}`,
		};
	} catch {
		return null;
	}
}

/**
 * Fetch up to `limit` thumbnails in parallel, preserving candidate order.
 * Returns { images, dataUrls, thumbnailOrder, skipped }.
 */
export async function fetchAssetThumbnails(items, {
	limit = 6,
	polyforkApiKey = null,
	polypizzaApiKey = null,
	fetchImpl = globalThis.fetch,
	timeoutMs = DEFAULT_TIMEOUT_MS,
	maxBytes = DEFAULT_MAX_BYTES,
} = {}) {
	const list = Array.isArray(items) ? items : [];
	const cap = Math.max(1, Math.min(8, Math.round(Number(limit) || 6)));
	const slice = list.slice(0, cap);
	const fetched = await Promise.all(
		slice.map((item, idx) => fetchOneThumbnail(item, idx, { polyforkApiKey, polypizzaApiKey, fetchImpl, timeoutMs, maxBytes })),
	);
	const images = fetched.filter(Boolean);
	return {
		images,
		dataUrls: images.map((img) => img.dataUrl),
		thumbnailOrder: images.map((img, pos) => `image[${pos}] -> item[${img.index}] (${img.source}:${img.id} — ${img.title})`),
		skipped: slice.length - images.length,
	};
}
