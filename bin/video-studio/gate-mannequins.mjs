// The render gate's figures check: once video_cast made figures for an episode, a character still drawn as a block mannequin
// (no skin after video_cast { apply }) would be rendered in boxes next to anime figures (rein-patron, 15/12, and two others).
// Nothing is asked of an episode that has no cast, whose service did not answer (cast.unavailable) or with COZYCLAY_VROID=off.
import { existsSync, readFileSync } from "node:fs";
import { readCast } from "./cast.mjs";

/** [{ scene, characters: [names] }] of the visible characters with no skin, [] when the episode has no cast figures to wait for. */
export function mannequinCharacters(paths, rootDir) {
	if (String(process.env.COZYCLAY_VROID ?? "").toLowerCase() === "off" || !existsSync(paths.projectFile)) return [];
	let cast, project;
	try { cast = readCast(paths.slug, rootDir); project = JSON.parse(readFileSync(paths.projectFile, "utf8")); } catch { return []; }
	if (cast.unavailable || !Object.keys(cast.members ?? {}).length) return [];
	const rows = [];
	for (const scene of project.scenes?.scenes ?? []) {
		const bare = (scene.stage?.characters ?? []).filter((c) => !c.hidden && !c.skin && !c.rigImport).map((c) => String(c.subject || c.name || c.id));
		if (bare.length) rows.push({ scene: String(scene.id ?? scene.name ?? "?"), characters: bare });
	}
	return rows;
}
