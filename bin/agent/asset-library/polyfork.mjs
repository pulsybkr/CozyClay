// Polyfork REST API client (https://polyfork.dev/api).
// All low-poly models and kits are free with no key; an optional Bearer key unlocks Pro/HD.
const POLYFORK_BASE = "https://polyfork.dev";
const DEFAULT_TIMEOUT_MS = 15_000;

function authHeaders(apiKey) {
	return apiKey ? { authorization: `Bearer ${apiKey}` } : {};
}

async function fetchJson(url, { apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	const response = await fetchImpl(url, {
		headers: { accept: "application/json", ...authHeaders(apiKey) },
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (!response.ok) {
		const body = await response.text().catch(() => "");
		throw new Error(`Polyfork HTTP ${response.status}: ${body.slice(0, 180) || response.statusText}`);
	}
	return response.json();
}

function normalizeSizeM(raw) {
	if (!raw || typeof raw !== "object") return null;
	const x = Number(raw.x), y = Number(raw.y), z = Number(raw.z);
	if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
	return { x, y, z };
}

function normalizePolyforkAsset(raw) {
	if (!raw || typeof raw !== "object" || !raw.id) return null;
	const id = String(raw.id);
	// Always prefer the authored full GLB (download.glb / /cdn/{id}.glb), never preview_glb.
	const glbUrl = typeof raw.download?.glb === "string" && raw.download.glb
		? raw.download.glb
		: `${POLYFORK_BASE}/cdn/${encodeURIComponent(id)}.glb`;
	const description = typeof raw.description === "string" && raw.description.trim()
		? raw.description.replace(/\s+/g, " ").trim().slice(0, 140)
		: null;
	const item = {
		source: "polyfork",
		id,
		title: String(raw.title || id),
		...(description ? { description } : {}),
		assetClass: typeof raw.class === "string" ? raw.class : null,
		triangles: Number.isFinite(Number(raw.triangles)) ? Number(raw.triangles) : null,
		kit: typeof raw.kit === "string" && raw.kit ? raw.kit : null,
		free: raw.free !== false,
		sizeM: normalizeSizeM(raw.size_m),
		originY: Number.isFinite(Number(raw.origin_y)) ? Number(raw.origin_y) : 0,
		thumbnail: typeof raw.thumbnail === "string" ? raw.thumbnail : null,
		glbUrl,
		page: typeof raw.page === "string" ? raw.page : `${POLYFORK_BASE}/asset/${encodeURIComponent(id)}`,
		license: typeof raw.license === "string" ? raw.license : null,
		credit: typeof raw.credit === "string" ? raw.credit : `Polyfork (${id})`,
		// remixable: the model ships its .mjs program with knobs (colorway...), baked by asset_library_import params/want.
		...(raw.remixable === true ? { parametric: true } : {}),
	};
	if (raw.match && typeof raw.match === "object") {
		item.match = {
			score: Number.isFinite(Number(raw.match.score)) ? Number(raw.match.score) : null,
			why: typeof raw.match.why === "string" ? raw.match.why : null,
		};
	}
	return item;
}

function normalizePolyforkKit(raw) {
	if (!raw || typeof raw !== "object" || !raw.id) return null;
	return {
		source: "polyfork",
		id: String(raw.id),
		title: String(raw.title || raw.id),
		status: typeof raw.status === "string" ? raw.status : null,
		partsPublished: Number.isFinite(Number(raw.parts_published)) ? Number(raw.parts_published) : null,
		partsPlanned: Number.isFinite(Number(raw.parts_planned)) ? Number(raw.parts_planned) : null,
		hasComposition: Boolean(raw.composition?.placements),
		distinctParts: Number.isFinite(Number(raw.composition?.distinct_parts)) ? Number(raw.composition.distinct_parts) : null,
		page: typeof raw.page === "string" ? raw.page : `${POLYFORK_BASE}/kit/${encodeURIComponent(raw.id)}`,
	};
}

function matchesQuery(text, query) {
	const tokens = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
	if (!tokens.length) return true;
	const haystack = String(text ?? "").toLowerCase();
	return tokens.every((token) => haystack.includes(token));
}

export async function searchPolyfork({
	query = "",
	kit = null,
	assetClass = null,
	maxTriangles = null,
	limit = 10,
	page = 1,
	apiKey = null,
	fetchImpl = globalThis.fetch,
	timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
	const perPage = Math.max(1, Math.min(50, Math.round(Number(limit) || 10)));
	const params = new URLSearchParams({ per_page: String(perPage), page: String(Math.max(1, Math.round(Number(page) || 1))) });
	if (typeof query === "string" && query.trim()) params.set("q", query.trim());
	if (typeof kit === "string" && kit.trim()) params.set("kit", kit.trim());
	if (typeof assetClass === "string" && assetClass.trim()) params.set("class", assetClass.trim());
	if (Number.isFinite(Number(maxTriangles)) && Number(maxTriangles) > 0) params.set("max_triangles", String(Math.round(Number(maxTriangles))));
	const data = await fetchJson(`${POLYFORK_BASE}/api/assets?${params}`, { apiKey, fetchImpl, timeoutMs });
	const items = Array.isArray(data?.assets) ? data.assets.map(normalizePolyforkAsset).filter(Boolean).slice(0, perPage) : [];
	return {
		total: Number.isFinite(Number(data?.total)) ? Number(data.total) : items.length,
		page: Number.isFinite(Number(data?.page)) ? Number(data.page) : 1,
		// The leading rows that match every query word in their title (Polyfork's relevance sort puts them first).
		strongMatches: Number.isFinite(Number(data?.strong_matches)) ? Number(data.strong_matches) : null,
		items,
	};
}

export async function getPolyforkAsset({ id, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	if (typeof id !== "string" || !id.trim()) throw new Error("Polyfork asset id is required.");
	const data = await fetchJson(`${POLYFORK_BASE}/api/assets/${encodeURIComponent(id.trim())}`, { apiKey, fetchImpl, timeoutMs });
	const item = normalizePolyforkAsset(data);
	if (!item) throw new Error(`Polyfork returned an invalid asset record for "${id}".`);
	return item;
}

export async function listPolyforkKits({ query = "", limit = 10, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	const maxItems = Math.max(1, Math.min(50, Math.round(Number(limit) || 10)));
	const data = await fetchJson(`${POLYFORK_BASE}/api/kits`, { apiKey, fetchImpl, timeoutMs });
	const all = Array.isArray(data?.kits) ? data.kits : [];
	const filtered = query?.trim()
		? all.filter((entry) => matchesQuery(`${entry.title ?? ""} ${entry.id ?? ""} ${entry.note ?? ""}`, query))
		: all;
	return {
		total: filtered.length,
		kits: filtered.slice(0, maxItems).map(normalizePolyforkKit).filter(Boolean),
	};
}

export async function getPolyforkKit({ id, query = "", limit = 30, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	if (typeof id !== "string" || !id.trim()) throw new Error("Polyfork kit id is required.");
	const maxParts = Math.max(1, Math.min(100, Math.round(Number(limit) || 30)));
	const data = await fetchJson(`${POLYFORK_BASE}/api/kits/${encodeURIComponent(id.trim())}`, { apiKey, fetchImpl, timeoutMs });
	const kit = normalizePolyforkKit(data);
	if (!kit) throw new Error(`Polyfork returned an invalid kit record for "${id}".`);
	const rawParts = Array.isArray(data?.parts) ? data.parts : [];
	const filtered = query?.trim()
		? rawParts.filter((part) => matchesQuery(`${part.title ?? ""} ${part.id ?? ""} ${part.class ?? ""}`, query))
		: rawParts;
	return {
		kit,
		totalParts: filtered.length,
		parts: filtered.slice(0, maxParts).map(normalizePolyforkAsset).filter(Boolean),
	};
}

export async function findPolyforkMatching({ id, limit = 10, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	if (typeof id !== "string" || !id.trim()) throw new Error("Polyfork asset id is required.");
	const maxItems = Math.max(1, Math.min(50, Math.round(Number(limit) || 10)));
	const data = await fetchJson(`${POLYFORK_BASE}/api/assets/${encodeURIComponent(id.trim())}/matching`, { apiKey, fetchImpl, timeoutMs });
	const matches = Array.isArray(data?.matches) ? data.matches.map(normalizePolyforkAsset).filter(Boolean).slice(0, maxItems) : [];
	return { forId: id.trim(), how: typeof data?.how === "string" ? data.how : null, items: matches };
}

export function polyforkDownloadHeaders(apiKey) {
	return authHeaders(apiKey);
}
