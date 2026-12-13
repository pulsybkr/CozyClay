// asset_library_search's answer, shared by the MCP tool (mcp/asset-library.mjs) and the Studio agent tool (studio-tools.mjs):
// the raw search, then (1) the models the current decor and the folder's recent episodes already use, marked and ranked
// after the others of close relevance; (2) parametric Polyfork models flagged, with their colorways for the first ones;
// (3) when the query finds few exact matches, neighbour queries (synonyms, wider family) and their exact matches as
// substitutes. Everything here is advice: nothing is hidden or refused.
import { collectAssetUsage, usageFor } from "./asset-usage.mjs";
import { neighbourQueries } from "./substitutes.mjs";
import { isWeakPolyfork, polyPizzaSupplement } from "./weak-fallback.mjs";

const PENALTY_IN_SET = 6;
const PENALTY_USED = 4;
const PENALTY_THIS_EPISODE = 100; // used in this episode: after every unused model of the same relevance
const MIN_STRONG = 3;
const NEIGHBOUR_SEARCHES = 3;
const MAX_SUBSTITUTES = 6;
const PER_QUERY = 3;
const VARIANT_DETAILS = 3;

/** The search inputs that give the answer its decor context (both surfaces' schemas describe them with these words). */
export const SEARCH_CONTEXT_DOC = Object.freeze({
	slug: "Optional episode slug: marks the models this episode already uses (and, with set, the current decor)",
	set: "Optional set id with slug (e.g. 'salon'): models already placed in this decor are marked inSet and ranked last",
	alternatives: "false skips the neighbour-query substitutes proposed when few models match exactly (default true)",
});

const fold = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const stem = (w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);

function coversQuery(item, query) {
	const words = fold(query).split(/[^a-z0-9]+/).filter((w) => w.length > 1).map(stem);
	const hay = fold(`${item.title ?? ""} ${item.id ?? ""}`);
	return words.length > 0 && words.every((w) => hay.includes(w));
}

/** Which rows answer the whole query: Polyfork's strong_matches leading rows, else every query word in the title. */
function strongFlags(res, query) {
	const n = Number(res?.strongMatches);
	const items = Array.isArray(res?.items) ? res.items : [];
	return items.map((item, i) => (Number.isFinite(n) && res.strongMatches !== null ? i < n : coversQuery(item, query)));
}

function rankRows(items, flags, usage) {
	const rows = items.map((item, i) => {
		const used = usageFor(usage, item);
		const marked = { ...item, ...(used ? { used } : {}), ...(flags[i] ? {} : { partial: true }) };
		return { item: marked, strong: flags[i], i, used: Boolean(used), score: i + (used ? (used.episodeUses ? PENALTY_THIS_EPISODE : used.inSet ? PENALTY_IN_SET : PENALTY_USED) : 0) };
	});
	// Strong rows stay before partial ones; inside each, a used model moves after the unused ones of close rank.
	rows.sort((a, b) => (a.strong !== b.strong ? (a.strong ? -1 : 1) : a.score - b.score || Number(a.used) - Number(b.used) || a.i - b.i));
	return rows;
}

async function findSubstitutes({ client, query, args, usage, seen }) {
	const queries = neighbourQueries(query, { max: NEIGHBOUR_SEARCHES });
	const settled = await Promise.allSettled(queries.map((q) => client.search({
		...args, query: q, limit: 5, includeKits: false,
	})));
	const found = [];
	settled.forEach((s, qi) => {
		if (s.status !== "fulfilled") return;
		const flags = strongFlags(s.value, queries[qi]);
		const rows = (s.value.items ?? []).filter((item, i) => flags[i] && !seen.has(`${item.source}:${item.id}`)).map((item, i) => {
			seen.add(`${item.source}:${item.id}`);
			const used = usageFor(usage, item);
			return { qi, i, used: Boolean(used), item: { ...item, substitute: { for: query, via: queries[qi] }, ...(used ? { used } : {}) } };
		});
		// The closest neighbour query first; inside one, unused before used; at most PER_QUERY each.
		found.push(...rows.sort((a, b) => Number(a.used) - Number(b.used) || a.i - b.i).slice(0, PER_QUERY));
	});
	return { queries, items: found.slice(0, MAX_SUBSTITUTES).map((r) => r.item) };
}

async function addVariantDetails(client, lists) {
	if (typeof client.params !== "function") return lists;
	const targets = lists.flat().filter((item) => item.parametric && !item.partial && item.source === "polyfork").slice(0, VARIANT_DETAILS);
	const details = new Map();
	await Promise.allSettled(targets.map(async (item) => {
		const p = await client.params({ id: item.id });
		if (!p?.hasParams) return;
		const colorway = p.knobs.find((k) => k.name === "colorway")?.options;
		details.set(item.id, { ...(colorway ? { colorway } : {}), knobs: p.knobs.map((k) => k.name).slice(0, 12) });
	}));
	return lists.map((list) => list.map((item) => (details.has(item.id) ? { ...item, variants: details.get(item.id) } : item)));
}

function adviceLines({ query, items, alternatives, context }) {
	const lines = [];
	const used = [...items, ...(alternatives?.items ?? [])].filter((i) => i.used);
	if (used.length) {
		lines.push(`Already used (marked used, ranked after the unused ones of close relevance): ${used.slice(0, 6).map((i) => `${i.id}${i.used.inSet ? ` x${i.used.inSet} in this set` : ""}${i.used.recentEpisodes.length ? ` in ${i.used.recentEpisodes.length} recent episode(s)` : ""}`).join(", ")}. When another candidate fits, take an unused one; never the same painting, poster or sign twice in one set (furniture in series, chairs or gala tables, stays fine); a model you repeat takes a variant.`);
	}
	if ([...items, ...(alternatives?.items ?? [])].some((i) => i.parametric)) {
		lines.push("parametric: true = a Polyfork model with variants: asset_library_import (or video_dress_set libraryAssets) with params { colorway: <one of variants.colorway> } or want: \"<plain words>\" bakes it; asset_library_kit { paramsAssetId } lists every knob. Use one for a repeated object or to match the set's palette.");
	}
	if (alternatives) {
		const why = alternatives.reason === "allUsed" ? "every exact match is already used" : alternatives.reason === "none" ? "no exact match" : `only ${alternatives.strong} exact match(es)`;
		lines.push(`"${query}": ${why}; substitutes (substitute.via) from ${alternatives.queries.map((q) => `"${q}"`).join(", ") || "no neighbour query"}. A decor item with no role in the story takes the closest model rather than a primitive; build it from primitives only when nothing comes close.`);
	}
	if (!context.slug) lines.push("Pass slug and set to mark what the current episode and decor already use (recent episodes are compared either way).");
	return lines;
}

/**
 * searchWithAdvice({ client, args, context: { slug, set, rootDir, env }, usage? }) -> the client's search answer with
 * items marked (used, partial, parametric, variants) and reordered, plus alternatives, advice and usage.
 */
export async function searchWithAdvice({ client, args, context = {}, usage = null }) {
	const first = await client.search(args);
	const query = String(args?.query ?? "");
	// Weak Polyfork answer (no result names the query's head noun): Poly Pizza's results join it, marked by source.
	const weak = String(args?.source ?? "auto") === "auto" && !args?.kit && !first.usedFallback && query.trim() && isWeakPolyfork(first.items ?? [], query);
	const supplement = weak ? await polyPizzaSupplement(client, args) : null;
	const res = supplement?.items.length ? { ...first, items: [...first.items, ...supplement.items], strongMatches: null, polypizzaSupplement: { added: supplement.items.length, reason: "weak-polyfork" } } : first;
	const usageInfo = usage ?? await collectAssetUsage({ slug: context.slug ?? null, set: context.set ?? null, rootDir: context.rootDir ?? null, env: context.env ?? process.env });
	const rawItems = Array.isArray(res.items) ? res.items : [];
	// strongMatches counts Polyfork's leading rows only: with Poly Pizza rows added every row is judged by its own title
	const flags = supplement?.items.length ? [...strongFlags(first, query), ...supplement.items.map((item) => coversQuery(item, query))] : strongFlags(res, query);
	const rows = rankRows(rawItems, flags, usageInfo);
	const strong = rows.filter((r) => r.strong);
	const reason = !query.trim() || context.alternatives === false ? null
		: strong.length === 0 ? "none" : strong.length < MIN_STRONG ? "few" : strong.every((r) => r.used) ? "allUsed" : null;
	let alternatives = null;
	if (reason) {
		const seen = new Set(rawItems.map((i) => `${i.source}:${i.id}`));
		const subs = await findSubstitutes({ client, query, args, usage: usageInfo, seen });
		alternatives = { reason, strong: strong.length, queries: subs.queries, items: subs.items };
	}
	const [items, altItems] = await addVariantDetails(client, [rows.map((r) => r.item), alternatives?.items ?? []]);
	if (alternatives) alternatives.items = altItems;
	return {
		...res,
		items,
		...(alternatives ? { alternatives } : {}),
		advice: [...(weak ? [supplement.items.length ? `Polyfork has no model naming "${query}": ${supplement.items.length} Poly Pizza result(s) (source: "polypizza") were added; import them with source "polypizza" and the id.` : `Polyfork has no model naming "${query}" and Poly Pizza gave none (${supplement.note}).`] : []), ...adviceLines({ query, items, alternatives, context })],
		usage: { set: usageInfo.sceneId ?? null, episodesCompared: usageInfo.episodes, ...(usageInfo.errors?.length ? { errors: usageInfo.errors } : {}) },
	};
}

/** The candidates worth a thumbnail: exact matches, then substitutes, then partial matches. */
export function previewCandidates(result) {
	const items = Array.isArray(result?.items) ? result.items : [];
	return [...items.filter((i) => !i.partial), ...(result?.alternatives?.items ?? []), ...items.filter((i) => i.partial)];
}
