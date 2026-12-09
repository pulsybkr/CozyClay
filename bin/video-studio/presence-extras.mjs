// Background extras declared per set (sets.<id>.extras): always allowed in frame, never flagged by presence-check
// (neither as notes nor as blocking fixes), preserving wide shots and B-roll variety. Pure: nothing is read or written.
import { castKey } from "./cast.mjs";

const GENERIC_ID = /^(?:char-[a-z0-9]+|character-[a-z0-9-]+)$/i;
const stripLowvis = (id) => String(id ?? "").replace(/^lowvis-/i, "");

/**
 * normalizeExtras(setDef) -> deduplicated clean extra names from setDef.extras
 * (array of strings or { name }, or semicolon/newline-separated string; strips trailing description after `,`).
 */
export function normalizeExtras(setDef) {
	const raw = setDef?.extras;
	const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/;|\n/) : [];
	const names = [], seen = new Set();
	for (const item of items) {
		const text = typeof item === "string" ? item : item?.name ?? "";
		const name = String(text).split(",")[0].trim();
		const key = castKey(name);
		if (!key || seen.has(key)) continue;
		seen.add(key);
		names.push(name);
	}
	return names;
}

/** Normalized castKey Set for timeline.sets[setId].extras (handles setId with or without `set-` prefix). */
export function extraKeysForSet(timeline, setId) {
	const sets = timeline?.sets;
	if (!sets || !setId) return new Set();
	const raw = String(setId), bare = raw.replace(/^set-/, "");
	const setDef = sets[raw] ?? sets[bare] ?? sets[`set-${bare}`]
		?? Object.values(sets).find((s) => s?.name && (s.name === raw || s.name === bare));
	return new Set(normalizeExtras(setDef).map(castKey).filter(Boolean));
}

/** True when a Studio character matches any normalized castKey in extraKeys (subject, name, lowvis-stripped id, or non-generic id). */
export function isExtraCharacter(character, extraKeys) {
	if (!character || !extraKeys?.size) return false;
	const rawId = String(character.id ?? "");
	const stripped = /^lowvis-/i.test(rawId) ? castKey(stripLowvis(rawId)) : "";
	const nonGeneric = rawId && !GENERIC_ID.test(rawId) ? castKey(rawId) : "";
	const keys = [castKey(character.subject), castKey(character.name), stripped, nonGeneric].filter(Boolean);
	return keys.some((k) => extraKeys.has(k));
}
