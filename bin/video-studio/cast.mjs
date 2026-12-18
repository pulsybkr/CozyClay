// An episode's cast: one VRoid figure per character of the bible (vroid.mjs), kept in episodes/<slug>/cast/ with
// cast.json = { schema, members: { <name>: { key, file, portrait, vroidId, recipe, assetId, skin } } }. skin is what a
// Studio character carries to be drawn as that figure (src/character-skin.js): the figure's skeleton read and adapted
// once here (character-import.js adaptCharacterScene), the .vrm itself going into the project as an asset (assetId).
// The planned names are the sets' cast lines up to their first comma (« Noé, 17 ans, … »).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { webcrypto } from "node:crypto";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { adaptCharacterScene } from "../../src/character-import.js";
import { meshIdForBytes } from "../../src/scene-assets.js";
import { episodePaths } from "./episode.mjs";
import { withEpisodeLock, withEpisodeLockSync, writeJsonAtomic } from "./episode-io.mjs";
import { generateFigure } from "./vroid.mjs";

const SCHEMA = "cozyclay.cast.v1";
const AT_ONCE = 2;

const castDir = (paths) => join(paths.dir, "cast");
const castFile = (paths) => join(castDir(paths), "cast.json");

/** A name as the cast matches it: no accents, no case, letters and digits only. */
export const castKey = (name) => String(name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function readCast(slug, rootDir) {
	const file = castFile(episodePaths(slug, { rootDir }));
	return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { schema: SCHEMA, members: {} };
}

/** The service did not answer during setup: the episode goes on with the Studio's figures (the setup's check stands down). */
export function markCastUnavailable(slug, rootDir) {
	const paths = episodePaths(slug, { rootDir });
	withEpisodeLockSync(paths, () => {
		const cast = readCast(slug, rootDir);
		mkdirSync(castDir(paths), { recursive: true });
		writeJsonAtomic(castFile(paths), { ...cast, unavailable: true }, { indent: null });
	});
}

/** The characters the plan names, in the order the sets first list them. */
export function plannedNames(timeline) {
	const names = [];
	for (const set of Object.values(timeline?.sets ?? {})) {
		const lines = Array.isArray(set?.cast) ? set.cast : typeof set?.cast === "string" ? set.cast.split(/;|\n/) : [];
		for (const line of lines) {
			const name = String(typeof line === "string" ? line : line?.name ?? "").split(",")[0].trim();
			if (name && !names.some((n) => castKey(n) === castKey(name))) names.push(name);
		}
	}
	return names;
}

const loader = new GLTFLoader().register((parser) => { parser.loadTexture = async () => null; return { name: "cozyclay-no-textures" }; });

/**
 * A recipe whose outfit is given without a top, a one-piece or a clothing set makes a figure with a bare torso (two episodes, 15/12).
 * No outfit at all is left to the service's default outfit, which has a top; a default top id is not guessed here (ids come from the
 * service's catalogue, video_cast browse), so the recipe is refused and its author fills the field.
 */
function outfitMissing(recipe) {
	const outfit = recipe?.outfit;
	if (outfit === undefined || outfit === null) return null;
	const has = (key) => (typeof outfit?.[key] === "string" ? outfit[key].trim() !== "" : outfit?.[key] != null && typeof outfit[key] === "object");
	if (has("tops") || has("onepiece") || has("clothingSets")) return null;
	return "la tenue (recipe.outfit) n'a ni haut ni robe : le personnage aurait le torse nu. Donne outfit.tops (un id de video_cast browse [\"tops\"]) ou outfit.onepiece (une robe), ou retire outfit pour la tenue par défaut.";
}

/** The skin fields and asset id of a .vrm (its skeleton read without its pictures). */
async function skinOfFile(bytes, name) {
	const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
	const assetId = await meshIdForBytes(buffer, webcrypto.subtle);
	const gltf = await new Promise((resolve, reject) => loader.parse(buffer, "", resolve, reject));
	return { assetId, skin: adaptCharacterScene(gltf.scene, { assetId, name }) };
}

// The VRoid service's browser can crash under memory (HTTP 500 "Target crashed"); it starts a fresh one on the next
// call, so a figure lost that way is asked once more after a short pause, never in a loop.
const CRASHED = /crash|Target closed|Browser has been closed|HTTP 50[0-3]/i;
async function madeOnce(args, options, { pauseMs = 3000 } = {}) {
	try {
		return await generateFigure(args, options);
	} catch (error) {
		if (!CRASHED.test(String(error?.message))) throw error;
		await new Promise((resolve) => setTimeout(resolve, pauseMs));
		return generateFigure(args, options);
	}
}

/**
 * generateCast({ slug, rootDir, characters: [{ name, recipe }] }) -> { members: [{ name, ok, portrait?, error? }] }
 * Each figure is made (about 45 s, two at a time), kept in cast/ and recorded; a name made again replaces its figure.
 */
export async function generateCast({ slug, rootDir, characters, env = process.env, fetchImpl = fetch }) {
	const paths = episodePaths(slug, { rootDir }), dir = castDir(paths), results = [], updated = {};
	mkdirSync(dir, { recursive: true });
	const queue = [...characters];
	const work = async () => {
		for (let next = queue.shift(); next; next = queue.shift()) {
			const name = String(next.name ?? "").trim(), key = castKey(name);
			if (!key || !next.recipe || typeof next.recipe !== "object") { results.push({ name, ok: false, error: "name et recipe sont requis" }); continue; }
			const bare = outfitMissing(next.recipe);
			if (bare) { results.push({ name, ok: false, error: bare }); continue; }
			try {
				// the Studio character's scale already gives the stature (the motion is made for it): the figure stays at 100 %
				const recipe = { ...next.recipe, proportions: { ...(next.recipe.proportions ?? {}), heightScale: 100 } };
				const figure = await madeOnce({ name, recipe }, { env, fetchImpl });
				writeFileSync(join(dir, `${key}.vrm`), figure.vrm);
				if (figure.portrait) writeFileSync(join(dir, `${key}.png`), figure.portrait);
				const { assetId, skin } = await skinOfFile(figure.vrm, name);
				updated[name] = { key, file: `cast/${key}.vrm`, portrait: figure.portrait ? `cast/${key}.png` : null, vroidId: figure.id, recipe, assetId, skin };
				results.push({ name, ok: true, portrait: figure.portrait ? join(dir, `${key}.png`) : null });
			} catch (error) {
				results.push({ name, ok: false, error: error.message });
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, work));
	await withEpisodeLock(paths, () => {
		const cast = readCast(slug, rootDir);
		Object.assign(cast.members, updated);
		delete cast.unavailable;
		writeJsonAtomic(castFile(paths), cast, { indent: null });
	});
	return { members: results };
}
