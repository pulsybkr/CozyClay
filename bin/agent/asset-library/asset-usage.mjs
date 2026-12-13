// Which library models a decor and the folder's recent episodes already use, read from their project.cclayproject files.
// Those files run to 100-200 MB (GLBs embedded in base64), so they are streamed and scanned by regex, never parsed whole:
// each embedded GLB's header names its Polyfork source (asset.copyright / extras.source), each scene object points at an
// embedded GLB by assetId, and each "set-<id>" scene id opens the scene its objects belong to. Results are cached per file
// (path + size + mtime), so a second search costs nothing. Baked variants and Poly Pizza models carry no source URL in
// their header: they are keyed by their title (the embedded file name, e.g. "Framed_Wall_Art.glb").
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { defaultEpisodesRoot } from "../../video-studio/episode.mjs";

/** How many of the folder's most recent other episodes a search compares with. */
const USAGE_RECENT_EPISODES = 6;
const KEEP = 4096;
// A scene: "id": "set-<id>" followed by its name and its objects (an object's own id never opens a scene).
const SCAN = /"id"\s*:\s*"(set-[^"]*)"(?=\s*,\s*(?:"name"\s*:\s*"[^"]*"\s*,\s*)?"objects")|"assetId"\s*:\s*"([^"]+)"|"id"\s*:\s*"([^"]+)"\s*,\s*"type"\s*:\s*"model\/gltf-binary"\s*,\s*"bytes"\s*:\s*"([A-Za-z0-9+/]{0,1200})|"name"\s*:\s*"([^"]{1,160}\.glb)"/g;
const cache = new Map();

/** "Framed_Wall_Art.glb" / "Framed Wall Art" -> "framed wall art". */
function titleKey(title) {
	return String(title ?? "").toLowerCase().replace(/\.glb$/, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** The usage keys a search item answers to: its Polyfork id and its title. */
function itemUsageKeys(item) {
	const keys = [];
	if (item?.source === "polyfork" && item.id) keys.push(`polyfork:${item.id}`);
	const t = titleKey(item?.title);
	if (t) keys.push(`title:${t}`);
	return keys;
}

function glbSource(base64Head) {
	const head = Buffer.from(base64Head.slice(0, base64Head.length - (base64Head.length % 4)), "base64").toString("latin1");
	const polyfork = /polyfork\.dev\/asset\/([A-Za-z0-9._-]+)/.exec(head)?.[1];
	const title = /"copyright"\s*:\s*"([^"]*?) by Polyfork/.exec(head)?.[1];
	return { polyfork: polyfork ?? null, title: title ?? null };
}

/** scanProjectAssets(file) -> { scenes: { <sceneId | "">: { <key>: placements } }, titles: { <key>: title } }. */
export async function scanProjectAssets(file) {
	const st = statSync(file);
	const hit = cache.get(file);
	if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.result;
	const meshKeys = new Map();
	const refs = [];
	const titles = {};
	let scene = "";
	let lastMesh = null;
	const handle = (m) => {
		if (m[1]) scene = m[1];
		else if (m[2]) refs.push([scene, m[2]]);
		else if (m[3]) {
			const src = glbSource(m[4]);
			const keys = [];
			if (src.polyfork) keys.push(`polyfork:${src.polyfork}`);
			if (src.title) keys.push(`title:${titleKey(src.title)}`);
			meshKeys.set(m[3], keys);
			if (src.polyfork) titles[`polyfork:${src.polyfork}`] = src.title ?? src.polyfork;
			lastMesh = m[3];
		} else if (m[5] && lastMesh) {
			const keys = meshKeys.get(lastMesh);
			const t = titleKey(m[5]);
			if (keys && t && !keys.includes(`title:${t}`)) keys.push(`title:${t}`);
			lastMesh = null;
		}
	};
	let carry = "";
	for await (const chunk of createReadStream(file, { encoding: "latin1", highWaterMark: 1 << 20 })) {
		const buf = carry + chunk;
		const limit = buf.length - KEEP;
		SCAN.lastIndex = 0;
		let m;
		while ((m = SCAN.exec(buf)) && m.index < limit) handle(m);
		carry = buf.slice(Math.max(0, limit));
	}
	SCAN.lastIndex = 0;
	let m;
	while ((m = SCAN.exec(carry))) handle(m);
	const scenes = {};
	for (const [sceneId, meshId] of refs) {
		const keys = meshKeys.get(meshId);
		if (!keys?.length) continue;
		const bucket = (scenes[sceneId] ??= {});
		for (const key of keys) bucket[key] = (bucket[key] ?? 0) + 1;
	}
	const result = { scenes, titles };
	cache.set(file, { size: st.size, mtimeMs: st.mtimeMs, result });
	return result;
}

function recentEpisodeDirs(episodesRoot, exclude, limit) {
	if (!existsSync(episodesRoot)) return [];
	const rows = [];
	for (const entry of readdirSync(episodesRoot, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name === exclude) continue;
		const file = join(episodesRoot, entry.name, "project.cclayproject");
		try { rows.push({ slug: entry.name, file, mtimeMs: statSync(file).mtimeMs }); } catch { /* no project yet */ }
	}
	return rows.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, limit);
}

const addAll = (into, bucket) => { for (const [k, n] of Object.entries(bucket ?? {})) into.set(k, (into.get(k) ?? 0) + n); };

/**
 * collectAssetUsage({ slug?, set?, rootDir?, env?, recent? }) -> { set, sceneId, inSet, inEpisode, recent, episodes, errors }.
 * inSet / inEpisode: Map key -> placements in the current decor / in the episode's other sets; recent: Map key ->
 * { placements, episodes: [slug] } over the folder's `recent` most recent other episodes. Never throws.
 */
export async function collectAssetUsage({ slug = null, set = null, rootDir = null, env = process.env, recent = USAGE_RECENT_EPISODES } = {}) {
	const out = { set: set ?? null, sceneId: null, inSet: new Map(), inEpisode: new Map(), recent: new Map(), episodes: [], errors: [] };
	let episodesRoot;
	try { episodesRoot = defaultEpisodesRoot(rootDir ?? undefined, { env }); } catch (error) { out.errors.push(error.message); return out; }
	if (slug) {
		const file = join(episodesRoot, String(slug), "project.cclayproject");
		if (existsSync(file)) {
			try {
				const { scenes } = await scanProjectAssets(file);
				const wanted = set ? [String(set), `set-${set}`, `set-${String(set).toLowerCase()}`] : [];
				out.sceneId = Object.keys(scenes).find((id) => wanted.includes(id)) ?? (set ? `set-${set}` : null);
				for (const [sceneId, bucket] of Object.entries(scenes)) addAll(sceneId === out.sceneId ? out.inSet : out.inEpisode, bucket);
			} catch (error) { out.errors.push(`${slug}: ${error.message}`); }
		}
	}
	for (const row of recentEpisodeDirs(episodesRoot, slug, recent)) {
		try {
			const { scenes } = await scanProjectAssets(row.file);
			const merged = new Map();
			for (const bucket of Object.values(scenes)) addAll(merged, bucket);
			for (const [key, n] of merged) {
				const entry = out.recent.get(key) ?? { placements: 0, episodes: [] };
				entry.placements += n;
				entry.episodes.push(row.slug);
				out.recent.set(key, entry);
			}
			out.episodes.push(row.slug);
		} catch (error) { out.errors.push(`${row.slug}: ${error.message}`); }
	}
	return out;
}

/** usageFor(usage, item) -> { inSet, inEpisode, episodeUses, note?, recentPlacements, recentEpisodes } or null when the model is unused. */
export function usageFor(usage, item) {
	if (!usage) return null;
	let inSet = 0, inEpisode = 0, recentPlacements = 0;
	const episodes = new Set();
	for (const key of itemUsageKeys(item)) {
		inSet = Math.max(inSet, usage.inSet.get(key) ?? 0);
		inEpisode = Math.max(inEpisode, usage.inEpisode.get(key) ?? 0);
		const r = usage.recent.get(key);
		if (r) { recentPlacements = Math.max(recentPlacements, r.placements); r.episodes.forEach((e) => episodes.add(e)); }
	}
	if (!inSet && !inEpisode && !episodes.size) return null;
	const episodeUses = inSet + inEpisode;
	return { inSet, inEpisode, episodeUses, ...(episodeUses ? { note: `déjà utilisé ${episodeUses} fois dans cet épisode` } : {}), recentPlacements, recentEpisodes: [...episodes] };
}
