// video_cast: the chef turns the bible's characters into VRoid figures (bin/video-studio/cast.mjs). browse lists the
// catalogue's ids for the recipe; characters makes each figure (about 45 s, two at a time) and answers with their
// portraits, small, for the chef to compare with the bible. The director puts the figures on the Studio's characters
// between steps (cast-skins.mjs): the motion stays the X Bot's, only the body drawn changes.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { generateCast, markCastUnavailable, plannedNames, readCast } from "../video-studio/cast.mjs";
import { readEpisode } from "../video-studio/episode.mjs";
import { catalogLines, vroidAvailable, vroidUrl } from "../video-studio/vroid.mjs";

const CATEGORIES = ["hairSets", "tops", "bottoms", "onepiece", "shoes", "faceSets", "glasses", "hat", "neck", "clothingSets"];
const RECIPE_HELP = "recipe (VRoid schema v2): { schemaVersion: 2, gender: 'male'|'female', skin: { tint }, hair: { hairSet, color }, face: { eyeTint }, outfit: { tops, bottoms, shoes, onepiece?, glasses?, hat? }, makeup?: { preset } }. ids from browse. skin.tint MULTIPLIES the base skin: light skin #ffffff to #f7e3d6, tan #d9a07a, brown #a86644, dark #6b4330 (a pinkish tint on light skin turns it tan). Colours are hex. The height comes from the Studio (proportions.heightScale is forced to 100).";

const portrait = (file) => {
	try {
		const small = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "png_pipe", "-i", "-", "-frames:v", "1", "-vf", "scale=-2:320", "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "4", "-"], { input: readFileSync(file), maxBuffer: 16 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"] });
		return `data:image/jpeg;base64,${small.toString("base64")}`;
	} catch { return null; }
};

export function createVideoCastTool({ fn, rootDir }) {
	return fn(
		"video_cast",
		`Make the episode's characters as anime figures (VRoid), once, during setup after video_plan. 1) browse: ["hairSets","tops","bottoms","shoes"] (and gender) lists catalogue ids. 2) characters: [{ name (exactly as in the sets' cast), recipe }] makes each figure (~45 s each, 2 at a time) and returns their portraits: check each against the bible and make a name again to fix it. ${RECIPE_HELP} The figures replace the Studio's figures on screen; the motion tool still animates them as before.`,
		{
			slug: { type: "string" },
			browse: { type: "array", items: { type: "string", enum: CATEGORIES } },
			gender: { type: "string", enum: ["male", "female"] },
			characters: { type: "array", items: { type: "object", properties: { name: { type: "string" }, recipe: { type: "object" } }, required: ["name", "recipe"] } },
		},
		["slug"],
		async ({ slug, browse, gender, characters }) => {
			if (!(await vroidAvailable())) {
				markCastUnavailable(slug, rootDir);
				return {
					ok: false, reason: "vroid_unavailable",
					note: `Le service de personnages VRoid (${vroidUrl()}) n'a pas répondu, après trois essais : aucun personnage anime n'a été fait, ils restent les figures du Studio, sans visage anime. Dis-le à l'utilisateur (il peut démarrer le service, puis relancer video_cast) et continue sans video_cast.`,
				};
			}
			const { paths } = readEpisode(slug, { rootDir });
			const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
			const planned = plannedNames(timeline), made = Object.keys(readCast(slug, rootDir).members);
			if (browse?.length) {
				const lists = {};
				for (const category of browse) lists[category] = await catalogLines(category, { gender: gender ?? null });
				return { ok: true, planned, made, catalogue: lists, recipe: RECIPE_HELP };
			}
			if (!characters?.length) return { ok: true, planned, made, missing: planned.filter((n) => !made.includes(n)), recipe: RECIPE_HELP };
			const result = await generateCast({ slug, rootDir, characters });
			const castNow = Object.keys(readCast(slug, rootDir).members);
			return {
				ok: result.members.every((m) => m.ok),
				members: result.members.map(({ portrait: _file, ...m }) => m),
				missing: planned.filter((n) => !castNow.includes(n)),
				dataUrls: result.members.filter((m) => m.portrait).map((m) => portrait(m.portrait)).filter(Boolean),
				next: "Compare chaque portrait (dans l'ordre de members) à la bible : coiffure, couleur des cheveux, peau, tenue. Refais un nom qui ne ressemble pas, avec une recette corrigée.",
			};
		},
	);
}
