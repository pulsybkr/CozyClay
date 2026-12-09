// Fictional-brand guardrail, code-point safe text slicing, reading-time floor, and crisp SVG heart for 2D screens & papers.
// Pure functions only (no I/O, no randomness).

const BRAND_RULES = Object.freeze([
	["WhatsApp", "messagerie"],
	["iMessage", "messagerie"],
	["Facebook", "profil"],
	["Instagram", "profil"],
	["TikTok", "réseau vidéo"],
	["Snapchat", "messagerie"],
	["Messenger", "messagerie"],
	["Telegram", "messagerie"],
	["Signal", "messagerie"],
	["Uber Eats", "livraison repas"],
	["Uber", "VTC"],
	["Deliveroo", "livraison repas"],
	["YouTube", "vidéo"],
	["Netflix", "streaming"],
	["Google", "recherche"],
	["Apple", "marque"],
	["Safari", "navigateur"],
	["Chrome", "navigateur"],
	["X/Twitter", "réseau"],
	["Twitter", "réseau"],
	["Discord", "salon vocal"],
	["Twitch", "direct"],
	["Spotify", "musique"],
	["LinkedIn", "profil pro"],
	["Gmail", "courriel"],
	["Outlook", "courriel"],
	["Windows", "système"],
	["macOS", "système"],
	["iOS", "système"],
	["Android", "système"],
	["FaceTime", "appel vidéo"],
	["Tinder", "rencontres"],
]);

/** Canonical list of real brand names refused on rendered screens and papers. */
export const REFUSED_BRANDS = Object.freeze(BRAND_RULES.map(([name]) => name));

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const COMPILED = Object.freeze(BRAND_RULES.map(([name, suggestion]) => {
	const body = name === "X/Twitter" ? "X\\s*/\\s*Twitter" : escRe(name).replace(/\s+/g, "\\s+");
	// Signal is also a common French word ("signal faible"); require uppercase S in free text unless explicitly matched.
	const flags = name === "Signal" ? "u" : "iu";
	return { name, suggestion, re: new RegExp(`(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`, flags) };
}));

const APP_FIELD_KEYS = new Set(["app", "platform", "service", "brand", "network", "browser", "os"]);
const SIGNAL_CI = /(?<![\p{L}\p{N}_])signal(?![\p{L}\p{N}_])/iu;

/** Returns { brand, suggestion } if `text` contains a refused real brand name, else null. */
export function findRefusedBrand(text, { appField = false } = {}) {
	const s = String(text ?? "");
	if (!s) return null;
	for (const rule of COMPILED) {
		if (rule.re.test(s)) return { brand: rule.name, suggestion: rule.suggestion };
	}
	if (appField && SIGNAL_CI.test(s)) return { brand: "Signal", suggestion: "messagerie" };
	return null;
}

/** Walks every user-facing string in `props` and throws if any real brand name is found. */
export function assertNoRealBrands(props, ctx = "overlay") {
	const visit = (val, key = "") => {
		if (typeof val === "string") {
			const hit = findRefusedBrand(val, { appField: APP_FIELD_KEYS.has(key) });
			if (hit) {
				throw new Error(`${ctx}: real brand "${hit.brand}" is not allowed on screen (use a fictional equivalent like "${hit.suggestion}").`);
			}
			return;
		}
		if (Array.isArray(val)) {
			for (const item of val) visit(item, key);
			return;
		}
		if (val && typeof val === "object") {
			for (const [k, v] of Object.entries(val)) visit(v, k);
		}
	};
	visit(props);
}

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
	"teamA", "teamB", "channel", "map",
]);

/** Counts readable code points across the visible text fields of a screen or paper overlay. */
export function countReadableChars(props) {
	if (!props || typeof props !== "object") return 0;
	let total = 0;
	const addStr = (v) => {
		if (typeof v !== "string") return;
		const trimmed = v.trim();
		if (trimmed) total += Array.from(trimmed).length;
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
	return total;
}

/** Minimum reading duration in seconds: max(1.5, 0.6 + readableChars / 15). */
export function minReadDurationSec(props) {
	return Number(Math.max(1.5, 0.6 + countReadableChars(props) / 15).toFixed(2));
}

/** Crisp inline SVG red heart (usable inside SVG or HTML foreignObject). */
export function HEART_SVG(size = 38, color = "#E8455A") {
	const s = Math.max(12, Math.round(Number(size) || 38));
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${s}" height="${s}" style="display:inline-block;vertical-align:-0.14em;flex:0 0 auto"><path fill="${color}" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
}
