// Word lookups of the planner, kept fast for a long episode (hundreds of cues against thousands of words).
export const normToken = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

// each word's normal form, computed once per words array
const normCache = new WeakMap();
export const normalizedWords = (words) => {
	let list = normCache.get(words);
	if (!list || list.length !== words.length) { list = words.map((w) => normToken(w.w)); normCache.set(words, list); }
	return list;
};

const sortedWords = new WeakMap();

/** The words whose first frame falls in [from, to): a binary search when words.json is in time order (it always is), a scan otherwise. */
export function wordsBetween(words, from, to) {
	if (!sortedWords.has(words)) sortedWords.set(words, words.every((w, i) => i === 0 || w.fs >= words[i - 1].fs));
	if (!sortedWords.get(words)) return words.filter((w) => w.fs >= from && w.fs < to);
	const lowerBound = (frame) => { let lo = 0, hi = words.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (words[mid].fs < frame) lo = mid + 1; else hi = mid; } return lo; };
	return words.slice(lowerBound(from), lowerBound(to));
}
