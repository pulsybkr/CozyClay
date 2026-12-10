// Word lookups of the planner, kept fast for a long episode (hundreds of cues against thousands of words).
export const normToken = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

// each word's normal form, computed once per words array
const normCache = new WeakMap();
const normalizedWords = (words) => {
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

const formatOccurrences = (matches, limit = 8) => {
	const shown = matches.slice(0, limit).map((m) => `#${m.occ} w:${m.index} "${m.word}" @f${m.frame}`);
	if (matches.length > limit) shown.push(`… (+${matches.length - limit} more)`);
	return shown.join(", ");
};

/** Resolve a word cue ("Il", "Il+2", "Et#2") against words.json. Without explicit #N, picks the first occurrence
 *  strictly after `afterFrame` when `afterFrame !== null`; refuses citing all found occurrences if none fits. */
export function resolveWordCue({ cue, word, explicitOcc = null, delta = 0, words = [], lead = 0, afterFrame = null }) {
	const needle = normToken(word);
	if (!needle || (explicitOcc !== null && explicitOcc < 1)) throw new Error(`Invalid word cue "${cue}".`);
	const normed = normalizedWords(words);
	const matches = [];
	for (let k = 0; k < words.length; k += 1) {
		if (normed[k] === needle) {
			matches.push({ occ: matches.length + 1, index: k, word: words[k].w, frame: Math.max(0, Math.round(words[k].fs) - lead + delta) });
		}
	}
	if (!matches.length) {
		throw new Error(`Word cue "${cue}" did not match occurrence #${explicitOcc ?? 1} in words.json (0 occurrences found).`);
	}
	if (explicitOcc !== null) {
		const hit = matches[explicitOcc - 1];
		if (!hit) {
			throw new Error(`Word cue "${cue}" did not match occurrence #${explicitOcc} in words.json (found ${matches.length}: ${formatOccurrences(matches)}).`);
		}
		return hit.frame;
	}
	if (afterFrame !== null) {
		const next = matches.find((m) => m.frame > afterFrame);
		if (!next) {
			throw new Error(`Word cue "${cue}" has no occurrence after frame ${afterFrame} (found ${matches.length}: ${formatOccurrences(matches)}).`);
		}
		return next.frame;
	}
	return matches[0].frame;
}
