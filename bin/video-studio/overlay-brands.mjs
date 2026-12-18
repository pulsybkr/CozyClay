// Code-point safe text slicing, reading-time floor (3 words/s), and crisp SVG heart for 2D screens & papers.
// Pure functions only (no I/O, no randomness).

export const READ_WORDS_PER_SEC = 3;
export const MIN_READ_FLOOR_SEC = 1.5;

/** Code-point safe string truncation: never splits UTF-16 surrogate pairs (emojis, astral glyphs). */
export function safeSlice(str, maxCp = 240) {
	const s = String(str ?? "");
	if (s.length <= maxCp) return s;
	const cps = Array.from(s);
	return cps.length <= maxCp ? s : cps.slice(0, Math.max(0, maxCp)).join("");
}

const READABLE_KEYS = new Set([
	"title", "subtitle", "header", "from", "to", "sender", "subject", "body", "text", "caption",
	"footer", "stamp", "note", "score", "grade", "objective", "alert", "headline", "chyron",
	"status", "badge", "date", "time", "location", "name", "role", "label", "sub", "value",
	"teamA", "teamB", "channel", "map", "query", "cta", "price", "handle", "tag",
]);

export function visitReadableStrings(props, fn) {
	if (!props || typeof props !== "object") return;
	const addStr = (v) => {
		if (typeof v !== "string") return;
		const trimmed = v.trim();
		if (trimmed) fn(trimmed);
	};
	for (const [key, val] of Object.entries(props)) {
		if (READABLE_KEYS.has(key)) addStr(val);
		else if (key === "lines" && Array.isArray(val)) {
			for (const line of val) addStr(line);
		} else if (key === "items" && Array.isArray(val)) {
			for (const item of val) {
				if (typeof item === "string") addStr(item);
				else if (item && typeof item === "object") {
					for (const [ik, iv] of Object.entries(item)) {
						if (READABLE_KEYS.has(ik)) addStr(iv);
					}
				}
			}
		}
	}
}

/** Counts readable code points across the visible text fields of a screen or paper overlay. */
export function countReadableChars(props) {
	let total = 0;
	visitReadableStrings(props, (s) => { total += Array.from(s).length; });
	return total;
}

const WORD_TOKEN_RE = /\d+(?:\s+\d{3})+|[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** Counts readable words across the visible text fields of a screen or paper overlay. */
export function countReadableWords(props) {
	let total = 0;
	visitReadableStrings(props, (s) => {
		const m = s.match(WORD_TOKEN_RE);
		if (m) total += m.length;
	});
	return total;
}

/** Minimum reading duration in seconds: max(1.5, readableWords / 3). */
export function minReadDurationSec(props) {
	return Number(Math.max(MIN_READ_FLOOR_SEC, countReadableWords(props) / READ_WORDS_PER_SEC).toFixed(2));
}

/** Crisp inline SVG red heart (usable inside SVG or HTML foreignObject). */
export function HEART_SVG(size = 38, color = "#E8455A") {
	const s = Math.max(12, Math.round(Number(size) || 38));
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${s}" height="${s}" style="display:inline-block;vertical-align:-0.14em;flex:0 0 auto"><path fill="${color}" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
}
