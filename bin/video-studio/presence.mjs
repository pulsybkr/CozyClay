// Per-shot character and prop presence (Lot 5, Présence B — Option A: `shots[].present` + `appears`/`gone` + `extras`).
// Resolves who is present on each shot of a set in edit order (inheriting from the previous shot of the same set when
// `present` is omitted, falling back to `sets.<id>.cast` when no shot in the set declares `present`, and keeping
// `sets.<id>.extras` always present). Produces per-frame `vis` tracks for absent characters (Option 3b) and props.
// Pure: reads timeline/scene objects, writes nothing.
import { castKey } from "./cast.mjs";
import { holdGaps } from "./motion-objects.mjs";
import { extraKeysForSet, isExtraCharacter, normalizeExtras } from "./presence-extras.mjs";

const GENERIC_ID = /^(?:char-[a-z0-9]+|character-[a-z0-9-]+)$/i;
const stripLowvis = (id) => String(id ?? "").replace(/^lowvis-/i, "");

/** Clean list of names from an array or string (strips trailing descriptions after `,` and deduplicates by castKey). */
function cleanNameList(raw) {
	const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/;|\n/) : [];
	const out = [], seen = new Set();
	for (const entry of items) {
		const rawName = typeof entry === "string" ? entry : entry && typeof entry === "object" ? entry.name ?? entry.id ?? "" : "";
		const name = String(rawName).split(",")[0].trim(), key = castKey(name);
		if (!key || seen.has(key)) continue;
		seen.add(key);
		out.push(name);
	}
	return out;
}

/** Plan compiler helper (used by plan.mjs): extracts normalized `present`, `appears` and `gone` from a shot def. */
export function planPresence(def) {
	if (!def || typeof def !== "object") return {};
	const out = {};
	if (Array.isArray(def.present)) out.present = cleanNameList(def.present);
	const appears = Array.isArray(def.appears) ? cleanNameList(def.appears) : [];
	if (appears.length) out.appears = appears;
	const gone = Array.isArray(def.gone) ? cleanNameList(def.gone) : [];
	if (gone.length) out.gone = gone;
	return out;
}

/**
 * A shot's object events as cast keys: { appears, gone } from `appears` / `gone` and from `changes` (shot-changes.mjs: object
 * goes, becomes appears), and `cuts` ([{ gone, appears, offset }]) for the changes that fall inside the shot, after its start:
 * the shot shows `object` first, `becomes` from offset frames on (the end state is the same as for a change at its start).
 */
function objectEvents(s) {
	const keys = (list) => (Array.isArray(list) ? list : []).map(castKey).filter(Boolean), changes = (Array.isArray(s.changes) ? s.changes : []).filter((c) => c?.object && c?.becomes);
	return {
		appears: [...keys(s.appears), ...keys(changes.map((c) => c.becomes))], gone: [...keys(s.gone), ...keys(changes.map((c) => c.object))],
		cuts: changes.filter((c) => c.offset > 0).map((c) => ({ gone: castKey(c.object), appears: castKey(c.becomes), offset: c.offset })),
	};
}

/** Normalized cast keys identifying a Studio character (subject, name, lowvis-stripped id, or non-generic id). */
function characterKeys(c) {
	const rawId = String(c?.id ?? ""), stripped = /^lowvis-/i.test(rawId) ? castKey(stripLowvis(rawId)) : "";
	const keys = [castKey(c?.subject), castKey(c?.name), stripped].filter(Boolean);
	if (!keys.length && rawId && !GENERIC_ID.test(rawId)) { const k = castKey(rawId); if (k) keys.push(k); }
	return [...new Set(keys)];
}

/** True when `character` matches any normalized key in `keySet`. */
export function characterInSet(character, keySet) {
	if (!character || !keySet?.size) return false;
	return characterKeys(character).some((k) => keySet.has(k));
}

/** Normalized keys identifying a scene object (id and name). */
function objectKeys(row) {
	return [...new Set([castKey(row?.id), castKey(row?.name)].filter(Boolean))];
}

function findSetDef(timeline, setId) {
	const sets = timeline?.sets ?? {}, bare = String(setId ?? "").replace(/^set-/, "");
	if (sets[bare]) return { bare, def: sets[bare] };
	if (sets[`set-${bare}`]) return { bare, def: sets[`set-${bare}`] };
	const low = bare.toLowerCase();
	for (const [k, v] of Object.entries(sets)) {
		if (k.toLowerCase() === low || String(v?.name ?? "").toLowerCase() === low) return { bare: k.replace(/^set-/, ""), def: v };
	}
	return { bare, def: null };
}

/** Ordered unique shots belonging to `bareSet` following edit order (`timeline.segments`), then remaining `timeline.shots`. */
function orderedSetShots(timeline, bareSet) {
	const byId = new Map((timeline?.shots ?? []).map((s) => [s.id, s]));
	const low = bareSet.toLowerCase(), sameSet = (s) => String(s?.set ?? "").replace(/^set-/, "").toLowerCase() === low;
	const order = [], seen = new Set();
	for (const seg of timeline?.segments ?? []) {
		const shot = byId.get(seg.shot);
		if (!shot || seen.has(shot.id) || !sameSet(shot)) continue;
		seen.add(shot.id);
		order.push(shot);
	}
	for (const shot of timeline?.shots ?? []) {
		if (seen.has(shot.id) || !sameSet(shot)) continue;
		seen.add(shot.id);
		order.push(shot);
	}
	return order;
}

/**
 * Resolves per-shot presence for one set in edit order:
 * `{ setId, hasExplicit, extras, extraKeys, byShot: Map(shotId -> { explicit, present, presentKeys, absent, extras, entering, leaving, objectVis }) }`.
 */
export function resolveSetPresence(timeline, setId) {
	const { bare, def } = findSetDef(timeline, setId);
	const castNames = cleanNameList(def?.cast), extras = normalizeExtras(def), extraKeys = extraKeysForSet(timeline, bare);
	const shots = orderedSetShots(timeline, bare), byShot = new Map();
	const allKnown = new Map();
	for (const n of castNames) allKnown.set(castKey(n), n);
	for (const s of shots) for (const n of Array.isArray(s.present) ? s.present : []) { const k = castKey(n); if (k && !allKnown.has(k)) allKnown.set(k, n); }

	// Pre-scan object appears/gone events: an object whose first event is `appears` starts hidden (0); `gone`-only starts shown (1).
	const objState = new Map();
	for (const s of shots) {
		const { appears, gone } = objectEvents(s);
		for (const k of appears) if (!objState.has(k)) objState.set(k, 0);
		for (const k of gone) if (!objState.has(k)) objState.set(k, 1);
	}

	let hasExplicit = false, inherited = null, prevActive = null;
	for (const s of shots) {
		let explicit = false, baseNames = castNames;
		if (Array.isArray(s.present)) { hasExplicit = true; explicit = true; inherited = cleanNameList(s.present); baseNames = inherited; }
		else if (inherited !== null) { explicit = true; baseNames = inherited; }

		const active = new Map();
		for (const n of baseNames) active.set(castKey(n), n);
		for (const n of extras) { const k = castKey(n); if (!active.has(k)) active.set(k, n); }
		const presentKeys = new Set(active.keys());
		const entering = prevActive ? [...active].filter(([k]) => !extraKeys.has(k) && !prevActive.has(k)).map(([, n]) => n) : [];
		const leaving = prevActive ? [...prevActive].filter(([k]) => !extraKeys.has(k) && !active.has(k)).map(([, n]) => n) : [];
		const absent = [...allKnown].filter(([k]) => !extraKeys.has(k) && !presentKeys.has(k)).map(([, n]) => n);

		const { appears, gone, cuts } = objectEvents(s), objectCuts = new Map(cuts.flatMap((c) => [[c.gone, { before: 1, offset: c.offset }], [c.appears, { before: 0, offset: c.offset }]]));
		for (const k of appears) objState.set(k, 1);
		for (const k of gone) objState.set(k, 0);
		byShot.set(s.id, { explicit, present: [...active.values()], presentKeys, absent, extras, entering, leaving, objectVis: new Map(objState), objectCuts });
		prevActive = active;
	}
	return { setId: bare, hasExplicit, extras, extraKeys, byShot };
}

/** Map(shotId -> Set<castKey>) for shots with explicit `present` in `setId`, or null for legacy sets without `present`. */
export function expectedPresentFor(timeline, setId) {
	const resolved = resolveSetPresence(timeline, setId);
	if (!resolved.hasExplicit) return null;
	const map = new Map();
	for (const [id, st] of resolved.byShot) if (st.explicit) map.set(id, st.presentKeys);
	return map;
}

/** Presence facts for `video_shot_scene`: `{ present, absent, extras?, entering?, leaving?, presenceText }`, or `{}` when non-explicit. */
export function presenceSummary(timeline, shotId, characters = []) {
	const shot = (timeline?.shots ?? []).find((s) => s.id === shotId);
	if (!shot) return {};
	const resolved = resolveSetPresence(timeline, shot.set), st = resolved.byShot.get(shotId);
	if (!resolved.hasExplicit || !st?.explicit) return {};
	const absent = [...st.absent], seenAbs = new Set(absent.map(castKey));
	for (const c of characters) {
		if (c.hidden || isExtraCharacter(c, resolved.extraKeys) || characterInSet(c, st.presentKeys)) continue;
		const label = String(c.subject || c.name || stripLowvis(c.id) || c.id || "").trim(), k = castKey(label);
		if (k && !seenAbs.has(k)) { seenAbs.add(k); absent.push(label); }
	}
	const parts = [`Présents dans ce plan : ${st.present.length ? st.present.join(", ") : "aucun"}`];
	if (absent.length) parts.push(`absents : ${absent.join(", ")}`);
	if (st.entering.length) parts.push(`entre ici : ${st.entering.join(", ")}`);
	if (st.leaving.length) parts.push(`sort ici : ${st.leaving.join(", ")}`);
	return {
		present: st.present, absent,
		...(st.extras.length ? { extras: st.extras } : {}),
		...(st.entering.length ? { entering: st.entering } : {}),
		...(st.leaving.length ? { leaving: st.leaving } : {}),
		presenceText: parts.join(" ; "),
	};
}

/**
 * Per-frame character visibility track (`Uint8Array(totalFrames)` of 0/1) from `shots[].present` (Option 3b).
 * Returns `null` when the set has no explicit `present`, the character is an extra, or it is shown on every frame.
 */
export function characterVisTrack(timeline, scene, character, totalFrames) {
	if (!timeline || !scene || !character || character.hidden || totalFrames < 1) return null;
	const setId = String(scene.id ?? scene.name ?? "").replace(/^set-/, "");
	const resolved = resolveSetPresence(timeline, setId);
	if (!resolved.hasExplicit || isExtraCharacter(character, resolved.extraKeys)) return null;
	const vis = new Uint8Array(totalFrames).fill(1), covered = new Uint8Array(totalFrames);
	for (const row of scene.shotDocument?.shots ?? []) {
		const st = resolved.byShot.get(row.id);
		if (!st?.explicit) continue;
		const start = Math.max(0, Math.round(row.startFrame ?? 0));
		const end = Math.min(totalFrames - 1, Math.round(row.endFrame ?? (totalFrames - 1)));
		const shown = characterInSet(character, st.presentKeys) ? 1 : 0;
		for (let f = start; f <= end; f++) { vis[f] = shown; covered[f] = 1; }
	}
	holdGaps(covered, (to, from) => { vis[to] = vis[from]; });
	return vis.some((v) => v === 0) ? vis : null;
}

/** Map(objectId -> Uint8Array(totalFrames)) for scene objects named by `shots[].appears` / `shots[].gone`. */
export function objectPresenceVis(timeline, scene, totalFrames) {
	const out = new Map();
	if (!timeline || !scene || totalFrames < 1) return out;
	const setId = String(scene.id ?? scene.name ?? "").replace(/^set-/, "");
	const resolved = resolveSetPresence(timeline, setId);
	const trackedKeys = new Set();
	for (const st of resolved.byShot.values()) for (const k of st.objectVis.keys()) trackedKeys.add(k);
	if (!trackedKeys.size) return out;
	for (const obj of scene.objects ?? []) {
		if (!obj?.id || obj.hidden) continue;
		const match = objectKeys(obj).find((k) => trackedKeys.has(k));
		if (!match) continue;
		const vis = new Uint8Array(totalFrames).fill(1), covered = new Uint8Array(totalFrames);
		for (const row of scene.shotDocument?.shots ?? []) {
			const st = resolved.byShot.get(row.id), val = st?.objectVis?.get(match), cut = st?.objectCuts?.get(match);
			if (val === undefined) continue;
			const start = Math.max(0, Math.round(row.startFrame ?? 0));
			const end = Math.min(totalFrames - 1, Math.round(row.endFrame ?? (totalFrames - 1)));
			for (let f = start; f <= end; f++) { vis[f] = cut && f - start < cut.offset ? cut.before : val; covered[f] = 1; } // a change inside the shot: the state before it up to its frame
		}
		holdGaps(covered, (to, from) => { vis[to] = vis[from]; });
		if (vis.some((v) => v === 0)) out.set(obj.id, vis);
	}
	return out;
}
