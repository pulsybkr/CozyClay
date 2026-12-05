// Polyfork kit composition loader, spatial subset selector, and batched Studio importer.
import { polyforkDownloadHeaders } from "./polyfork.mjs";
import { canonicalParamsHash, hasNonEmptyParams } from "./bake-mjs.mjs";

const POLYFORK_BASE = "https://polyfork.dev";
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_COMPOSITION_PARTS = 40;
const DEG = Math.PI / 180;

function normalizePlacement(raw) {
	if (!raw || typeof raw !== "object") return null;
	const part = String(raw.part ?? raw.asset ?? raw.id ?? "").trim();
	if (!part || part.startsWith("_")) return null; // skip _terrain and meta rows
	const x = Number(raw.x ?? raw.pos?.[0] ?? 0);
	const y = Number(raw.y ?? raw.pos?.[1] ?? 0);
	const z = Number(raw.z ?? raw.pos?.[2] ?? 0);
	if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
	const rx = Number(raw.rx ?? raw.rot?.[0] ?? 0) || 0;
	const ry = Number(raw.ry ?? raw.rot?.[1] ?? raw.rot ?? 0) || 0;
	const rz = Number(raw.rz ?? raw.rot?.[2] ?? 0) || 0;
	const rawScale = raw.s ?? raw.scale;
	const scale = Number.isFinite(Number(rawScale)) && Number(rawScale) > 0 ? Number(rawScale) : 1;
	const params = raw.params && typeof raw.params === "object" && !Array.isArray(raw.params) ? raw.params : null;
	return { part, x, y, z, rx, ry, rz, scale, ...(hasNonEmptyParams(params) ? { params } : {}) };
}

export async function fetchPolyforkKitLayout({ kitId, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	if (typeof kitId !== "string" || !kitId.trim()) throw new Error("Polyfork kitId is required.");
	const trimmed = kitId.trim();
	if (!apiKey) {
		return {
			ok: false,
			missingKey: true,
			kitId: trimmed,
			placements: [],
			note: "Polyfork kit compositions require a free account API key (POLYFORK_API_KEY in .env; free signup at https://polyfork.dev/account). Individual kit parts remain free without a key.",
		};
	}
	const url = `${POLYFORK_BASE}/api/kits/${encodeURIComponent(trimmed)}/layout`;
	const response = await fetchImpl(url, {
		headers: { accept: "application/json", ...polyforkDownloadHeaders(apiKey) },
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (response.status === 401 || response.status === 403) {
		return {
			ok: false,
			missingKey: true,
			kitId: trimmed,
			placements: [],
			note: `Polyfork layout HTTP ${response.status}: check that POLYFORK_API_KEY is valid for your Polyfork account (https://polyfork.dev/account).`,
		};
	}
	if (!response.ok) throw new Error(`Polyfork kit layout HTTP ${response.status} for "${trimmed}".`);
	const data = await response.json();
	const rawRows = Array.isArray(data?.layout) ? data.layout : Array.isArray(data?.placements) ? data.placements : Array.isArray(data) ? data : [];
	const placements = rawRows.map(normalizePlacement).filter(Boolean);
	return {
		ok: true,
		missingKey: false,
		kitId: trimmed,
		title: typeof data?.title === "string" ? data.title : trimmed,
		totalPlacements: placements.length,
		placements,
	};
}

function matchesFilter(part, keywords) {
	if (!Array.isArray(keywords) || !keywords.length) return true;
	const lower = part.toLowerCase();
	return keywords.some((kw) => lower.includes(String(kw).toLowerCase()));
}

export function selectCompositionSubset(placements, {
	center = null,
	radius = null,
	maxParts = 24,
	offset = null,
	rot = 0,
	includeParts = null,
	excludeParts = null,
} = {}) {
	const list = Array.isArray(placements) ? placements : [];
	if (!list.length) return { selected: [], bounds: null, center: { x: 0, z: 0 }, totalAvailable: 0, truncated: false };

	let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
	for (const p of list) {
		if (p.x < minX) minX = p.x;
		if (p.x > maxX) maxX = p.x;
		if (p.z < minZ) minZ = p.z;
		if (p.z > maxZ) maxZ = p.z;
	}
	const cx = Number.isFinite(Number(center?.x)) ? Number(center.x) : (minX + maxX) / 2;
	const cz = Number.isFinite(Number(center?.z)) ? Number(center.z) : (minZ + maxZ) / 2;
	const maxR = Number.isFinite(Number(radius)) && Number(radius) > 0 ? Number(radius) : Infinity;
	const cap = Math.max(1, Math.min(MAX_COMPOSITION_PARTS, Math.round(Number(maxParts) || 24)));

	const filtered = list
		.filter((p) => {
			if (includeParts?.length && !matchesFilter(p.part, includeParts)) return false;
			if (excludeParts?.length && matchesFilter(p.part, excludeParts)) return false;
			return Math.hypot(p.x - cx, p.z - cz) <= maxR;
		})
		.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));

	const truncated = filtered.length > cap;
	const chosen = filtered.slice(0, cap);

	const ox = Number(offset?.x) || 0, oy = Number(offset?.y) || 0, oz = Number(offset?.z) || 0;
	const yawDeg = Number(rot) || 0;
	const cos = Math.cos(yawDeg * DEG), sin = Math.sin(yawDeg * DEG);
	const round = (n) => Number(n.toFixed(4));

	const selected = chosen.map((p) => {
		const dx = p.x - cx, dz = p.z - cz;
		const rx = dx * cos + dz * sin;
		const rz = -dx * sin + dz * cos;
		return {
			...p,
			x: round(rx + ox),
			y: round(p.y + oy),
			z: round(rz + oz),
			ry: round(p.ry + yawDeg),
		};
	});

	return {
		selected,
		bounds: { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ) },
		center: { x: round(cx), z: round(cz) },
		totalAvailable: filtered.length,
		truncated,
	};
}

/**
 * Download/bake each unique (part, params) variant once, import into the live scene,
 * duplicate repeated placements in one batch per variant, and group under one Empty.
 */
export async function importCompositionIntoStudio({
	client,
	kitId,
	center = null,
	radius = null,
	maxParts = 24,
	offset = null,
	rot = 0,
	includeParts = null,
	excludeParts = null,
	clay = false,
	groupName = null,
	runAction,
	callId = null,
} = {}) {
	const layoutRes = await client.layout({ kitId });
	if (!layoutRes.ok) return layoutRes;
	const subset = selectCompositionSubset(layoutRes.placements, { center, radius, maxParts, offset, rot, includeParts, excludeParts });
	if (!subset.selected.length) {
		return { ok: false, kitId, importedCount: 0, note: "No kit placements matched the requested center/radius/filters.", bounds: subset.bounds };
	}

	// Group placements by exact (part, params) so each distinct model/variant imports once.
	const buckets = new Map();
	for (const item of subset.selected) {
		const key = `${item.part}::${item.params ? canonicalParamsHash(item.params) : "default"}`;
		if (!buckets.has(key)) buckets.set(key, { part: item.part, params: item.params ?? null, rows: [] });
		buckets.get(key).rows.push(item);
	}

	const createdIds = [];
	const errors = [];
	let distinctVariants = 0;

	for (const bucket of buckets.values()) {
		try {
			const downloaded = await client.downloadGlb({ source: "polyfork", id: bucket.part, params: bucket.params });
			distinctVariants += 1;
			const first = bucket.rows[0];
			const baseHeight = Number.isFinite(downloaded.meta?.sizeM?.y) && downloaded.meta.sizeM.y > 0
				? downloaded.meta.sizeM.y
				: undefined;
			const firstArgs = {
				name: downloaded.meta?.title || bucket.part,
				mimeType: downloaded.mimeType,
				source: downloaded.dataUrl,
				placeAs: "mesh",
				x: first.x,
				y: first.y,
				z: first.z,
				rot: first.ry,
				...(baseHeight !== undefined ? { height: Number((baseHeight * first.scale).toFixed(4)) } : {}),
				...(clay === true ? { clay: true } : {}),
			};
			const receipt = await runAction("asset.import", firstArgs, callId);
			const firstId = receipt?.output?.objectId ?? receipt?.affectedIds?.[0];
			if (!firstId) continue;
			createdIds.push(firstId);
			if (first.rx !== 0 || first.rz !== 0) {
				await runAction("object.set", { id: firstId, set: { rotation: { x: first.rx, y: first.ry, z: first.rz } } }, callId);
			}
			if (bucket.rows.length > 1) {
				const copies = bucket.rows.slice(1).map((row) => ({
					x: row.x,
					y: row.y,
					z: row.z,
					rot: row.ry,
					...(row.scale !== first.scale ? { scale: Number((row.scale / first.scale).toFixed(4)) } : {}),
				}));
				const dup = await runAction("object.duplicate", { objectId: firstId, copies }, callId);
				const dupIds = dup?.affectedIds ?? dup?.output?.copies?.map((c) => c.id) ?? [];
				createdIds.push(...dupIds);
			}
		} catch (error) {
			errors.push(`${bucket.part}: ${error.message}`);
		}
	}

	let groupId = null;
	if (createdIds.length > 1) {
		try {
			const label = typeof groupName === "string" && groupName.trim() ? groupName.trim() : `${layoutRes.title} composition`;
			const emptyRes = await runAction("object.add", {
				kind: "empty",
				name: label,
				placement: { x: Number(offset?.x) || 0, y: Number(offset?.y) || 0, z: Number(offset?.z) || 0 },
			}, callId);
			groupId = emptyRes?.affectedIds?.[0] ?? null;
			if (groupId) await runAction("object.group", { parent: groupId, children: createdIds }, callId);
		} catch {
			// Grouping is best-effort; the placed models remain valid at top level.
		}
	}

	return {
		ok: createdIds.length > 0,
		kitId,
		title: layoutRes.title,
		groupId,
		importedCount: createdIds.length,
		objectIds: createdIds,
		distinctVariants,
		totalLayoutPlacements: layoutRes.totalPlacements,
		matchedInRegion: subset.totalAvailable,
		truncated: subset.truncated,
		...(errors.length ? { warnings: errors } : {}),
	};
}
