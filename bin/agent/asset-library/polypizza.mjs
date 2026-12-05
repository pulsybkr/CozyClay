// Poly Pizza REST API v1.1 client (https://api.poly.pizza/v1.1).
// Requires an API key in header `x-auth-token` (both for API queries and static.poly.pizza downloads).
const POLYPIZZA_BASE = "https://api.poly.pizza/v1.1";
const POLYPIZZA_SITE = "https://poly.pizza";
const DEFAULT_TIMEOUT_MS = 15_000;

export function polyPizzaHeaders(apiKey) {
	return apiKey ? { "x-auth-token": apiKey } : {};
}

async function fetchJson(url, { apiKey, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	const response = await fetchImpl(url, {
		headers: { accept: "application/json", ...polyPizzaHeaders(apiKey) },
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (!response.ok) {
		const body = await response.text().catch(() => "");
		throw new Error(`Poly Pizza HTTP ${response.status}: ${body.slice(0, 180) || response.statusText}`);
	}
	return response.json();
}

function normalizePolyPizzaModel(raw) {
	if (!raw || typeof raw !== "object") return null;
	const id = String(raw.ID ?? raw.id ?? "").trim();
	const glbUrl = typeof (raw.Download ?? raw.download) === "string" ? String(raw.Download ?? raw.download).trim() : "";
	if (!id || !glbUrl) return null;
	const attribution = typeof (raw.Attribution ?? raw.attribution) === "string" ? String(raw.Attribution ?? raw.attribution).trim() : null;
	const triangles = Number(raw["Tri Count"] ?? raw.TriCount ?? raw.triCount ?? raw.triangles);
	return {
		source: "polypizza",
		id,
		title: String(raw.Title ?? raw.title ?? id),
		assetClass: typeof (raw.Category ?? raw.category) === "string" ? String(raw.Category ?? raw.category).toLowerCase() : null,
		triangles: Number.isFinite(triangles) && triangles > 0 ? triangles : null,
		kit: null,
		free: true,
		sizeM: null,
		originY: null,
		thumbnail: typeof (raw.Thumbnail ?? raw.thumbnail) === "string" ? String(raw.Thumbnail ?? raw.thumbnail) : null,
		glbUrl,
		page: `${POLYPIZZA_SITE}/m/${encodeURIComponent(id)}`,
		license: typeof (raw.Licence ?? raw.License ?? raw.licence ?? raw.license) === "string"
			? String(raw.Licence ?? raw.License ?? raw.licence ?? raw.license)
			: null,
		credit: attribution || `Poly Pizza (${id})`,
	};
}

export async function searchPolyPizza({
	query = "",
	category = null,
	limit = 10,
	page = 0,
	apiKey = null,
	fetchImpl = globalThis.fetch,
	timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
	if (!apiKey) {
		return {
			ok: false,
			missingKey: true,
			total: 0,
			items: [],
			note: "POLYPIZZA_API_KEY is not configured in .env or environment.",
		};
	}
	const count = Math.max(1, Math.min(32, Math.round(Number(limit) || 10)));
	// Poly Pizza v1.1 requires Capitalized query parameter names (Limit, Page, Category).
	const params = new URLSearchParams({ Limit: String(count) });
	if (Number.isInteger(page) && page > 0) params.set("Page", String(page));
	if (typeof category === "string" && category.trim()) params.set("Category", category.trim());
	const trimmed = typeof query === "string" ? query.trim() : "";
	const endpoint = trimmed
		? `${POLYPIZZA_BASE}/search/${encodeURIComponent(trimmed)}?${params}`
		: `${POLYPIZZA_BASE}/search?${params}`;
	const data = await fetchJson(endpoint, { apiKey, fetchImpl, timeoutMs });
	const rawList = Array.isArray(data?.results) ? data.results : Array.isArray(data?.Models) ? data.Models : [];
	const items = rawList.map(normalizePolyPizzaModel).filter(Boolean).slice(0, count);
	return {
		ok: true,
		missingKey: false,
		total: Number.isFinite(Number(data?.total)) ? Number(data.total) : items.length,
		items,
	};
}

export async function getPolyPizzaModel({ id, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	if (!apiKey) throw new Error("POLYPIZZA_API_KEY is required to fetch a Poly Pizza model.");
	if (typeof id !== "string" || !id.trim()) throw new Error("Poly Pizza model id is required.");
	const data = await fetchJson(`${POLYPIZZA_BASE}/model/${encodeURIComponent(id.trim())}`, { apiKey, fetchImpl, timeoutMs });
	const item = normalizePolyPizzaModel(data?.model ?? data);
	if (!item) throw new Error(`Poly Pizza returned no downloadable GLB for "${id}".`);
	return item;
}
