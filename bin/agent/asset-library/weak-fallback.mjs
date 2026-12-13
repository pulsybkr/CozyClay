// asset_library_search: when Polyfork's answer is weak for a query, Poly Pizza's results come in the same answer.
// Relevance rule (from what a search returns: title, id, description, class): a Polyfork result is relevant when its
// text contains the query's head noun, the last word of the query ("bathroom scale" -> "scale", accents and a plural
// "s" ignored). No relevant Polyfork result = weak. Small props (phone, scale, keys, remote, box, bottle) are the target.
const fold = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const stem = (w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
const MAX_SUPPLEMENT = 6;

/** headNoun("Bathroom Scales") -> "scale"; "" when the query has no usable word. */
function headNoun(query) {
	const words = fold(query).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
	return words.length ? stem(words[words.length - 1]) : "";
}

/** True when `item`'s title, id, description or class names the query's head noun. */
function namesHeadNoun(item, query) {
	const noun = headNoun(query);
	return Boolean(noun) && fold(`${item?.title ?? ""} ${item?.id ?? ""} ${item?.description ?? ""} ${item?.assetClass ?? ""}`).includes(noun);
}

export function isWeakPolyfork(items, query) {
	return Boolean(headNoun(query)) && !items.some((item) => item?.source === "polyfork" && namesHeadNoun(item, query));
}

/** Poly Pizza results to add to a weak auto search: { items, note } (never throws; a missing key or a failure becomes the note). */
export async function polyPizzaSupplement(client, args) {
	try {
		const res = await client.search({ ...args, source: "polypizza", kit: null, includeKits: false, limit: Math.min(MAX_SUPPLEMENT, Number(args?.limit) || MAX_SUPPLEMENT) });
		const items = (Array.isArray(res?.items) ? res.items : []).filter((i) => i?.source === "polypizza");
		return { items, note: items.length ? null : (res?.notes?.[0] ?? "Poly Pizza returned nothing for this query either.") };
	} catch (error) {
		return { items: [], note: `Poly Pizza search failed: ${error.message}` };
	}
}
