// What a dressed set still lacks, measured on its scene document: few objects, a shell copied from another set, people
// left at the origin or inside each other, flat interior light, every surface the same clay. Each issue is a sentence the
// agent can act on; the director (director.mjs) sends them back as a correction turn, video_dress_set returns them.
import { GREY_BOX } from "../../src/object-colors.js";
import { isOpenAir, openAirIssues } from "./open-air.mjs";

export const MIN_SET_OBJECTS = 15;
const SHELL_SHARE = 0.6; // share of one set's primitives found at the same place and size in another set
const PRIMITIVES = new Set(["cube", "sphere", "capsule", "cylinder", "cone", "plane"]);

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const round1 = (value) => Math.round(num(value) * 10) / 10;

const OUTDOOR_PRESETS = new Set(["day", "overcast", "golden", "dusk"]);

/** A primitive taller than a person, thin on one side and wider than a door: a wall. */
export function isWallLike(object) {
	if (object?.renderer !== "cube") return false;
	const sx = num(object.scaleX, 1), sz = num(object.scaleZ, 1);
	return num(object.scaleY, 1) >= 1.8 && Math.min(sx, sz) <= 0.35 && Math.max(sx, sz) >= 1.5;
}

/** A closed room: walls around it and neither a sky map nor a daylight look. */
function isInterior(scene) {
	const lighting = scene?.stage?.lighting ?? {};
	if (lighting.hdr || OUTDOOR_PRESETS.has(lighting.preset)) return false;
	return (scene?.objects ?? []).filter(isWallLike).length >= 2;
}

/** The set's primitives and practical lights by place and size, to find a shell copied between sets. */
function shellKeys(scene) {
	return new Set((scene.objects ?? [])
		.filter((o) => PRIMITIVES.has(o.renderer) || o.renderer === "light")
		.map((o) => `${o.renderer}|${round1(o.x)}|${round1(o.y)}|${round1(o.z)}|${round1(o.scaleX)}|${round1(o.scaleY)}|${round1(o.scaleZ)}`));
}

function copiedFrom(scene, others) {
	const mine = shellKeys(scene);
	if (mine.size < 4) return null;
	for (const other of others) {
		const theirs = shellKeys(other);
		if (theirs.size < 4) continue;
		const shared = [...mine].filter((key) => theirs.has(key)).length;
		if (shared / Math.min(mine.size, theirs.size) >= SHELL_SHARE) return { name: other.name || other.id, shared };
	}
	return null;
}

function castIssues(characters) {
	const issues = [];
	const placed = characters.filter((c) => !c.hidden);
	if (placed.length && placed.every((c) => Math.hypot(num(c.x), num(c.z)) < 0.6)) {
		issues.push("les personnages sont restés au centre de la scène (origine) : place chacun dans le décor, là où son action se passe");
	}
	for (let i = 0; i < placed.length; i += 1) {
		for (let j = i + 1; j < placed.length; j += 1) {
			const gap = Math.hypot(num(placed[i].x) - num(placed[j].x), num(placed[i].z) - num(placed[j].z));
			if (gap < 0.5) issues.push(`« ${placed[i].subject || placed[i].id} » et « ${placed[j].subject || placed[j].id} » sont à ${Math.round(gap * 100)} cm l'un de l'autre : écarte-les d'au moins 0,8 m`);
		}
	}
	return issues;
}

function lightIssues(scene, interior) {
	if (!interior) return [];
	const practicals = (scene.objects ?? []).filter((o) => o.renderer === "light" && o.light?.type !== "directional");
	const key = num(scene.stage?.keyLight?.intensity, 1);
	if (!practicals.length) return ["aucune lumière pratique dans ce lieu fermé : ajoute 2 à 3 lampes (point-light ou spot-light, shadow: true)"];
	const pooled = practicals.some((o) => num(o.light?.range, 0) > 0 && num(o.light?.range, 0) <= 4.5);
	if (key > 0.8 && !pooled) {
		return [`lumière plate : la lumière principale est à ${key} et les lampes éclairent toute la pièce ; baisse la lumière principale à 0,6 ou moins et donne aux lampes une portée de 2 à 4 m pour créer des zones de lumière et d'ombre`];
	}
	return [];
}

// The look the bible gives the episode, left undone: walls still the default grey clay, a studio-bright ambient in a
// closed room, people without the colour of their clothes. A run whose set turn skipped these looked flat and grey.
const unset = (value) => value == null || value === "" || value === "null";
const isGreyClay = (object) => String(object.color ?? GREY_BOX).toLowerCase() === GREY_BOX && (!object.material || object.material === "clay");

function lookIssues(scene, interior, characters) {
	const issues = [];
	const walls = (scene.objects ?? []).filter(isWallLike);
	if (walls.length >= 2 && walls.every(isGreyClay)) {
		issues.push("les murs sont restés gris par défaut : donne-leur la couleur et la matière de la palette de la bible (color, material : concrete, brick, wood…), pas forcément tous la même");
	}
	const ambient = num(scene.stage?.lighting?.ambient, 1);
	if (interior && ambient >= 0.8) {
		issues.push(`ambiance de studio (stage.lighting.ambient ${ambient}) dans un lieu fermé : baisse-la vers 0,35–0,5 et colore hemiSky et hemiGround selon l'heure, pour que les lampes du décor fassent la lumière`);
	}
	const plain = characters.filter((c) => !c.hidden && unset(c.tint)).map((c) => c.subject || c.id);
	if (plain.length) issues.push(`sans couleur de tenue : ${plain.join(", ")} ; donne à chacun sa teinte (character.tint) d'après la bible`);
	return issues;
}

/**
 * assessSet(scene, otherScenes) -> { name, objectCount, lightCount, interior, issues: string[] }
 * scene: one scene of a project document (objects, stage.characters, stage.keyLight). otherScenes: the project's other sets.
 * open: what the plan says of the set (open-air.mjs declaredOpenAir: true outdoors, false indoors, null not said). A set
 * read as open air is judged for its sky, ground, horizon and lamps instead of its walls and room lights (openAir in the answer).
 */
export function assessSet(scene, otherScenes = [], { open = null, acting = true } = {}) {
	const objects = scene?.objects ?? [];
	const characters = acting ? scene?.stage?.characters ?? [] : []; // acting: false for a set of B-roll only, where no character is judged
	const walls = objects.filter(isWallLike).length;
	const openAir = isOpenAir(scene, { open, interior: isInterior(scene), wallCount: walls });
	const interior = !openAir && isInterior(scene);
	const issues = [];
	if (objects.length < MIN_SET_OBJECTS) {
		issues.push(`seulement ${objects.length} objets : il en faut au moins ${MIN_SET_OBJECTS} (meubles, accessoires, détails du lieu) pour qu'aucun plan ne montre du vide`);
	}
	const copy = copiedFrom(scene, otherScenes.filter((other) => other && other !== scene && other.id !== scene.id));
	if (copy) issues.push(`même coquille que le décor « ${copy.name} » (${copy.shared} éléments identiques) : construis un lieu différent (forme, murs, meubles, couleurs)`);
	issues.push(...castIssues(characters));
	if (openAir) issues.push(...openAirIssues(scene));
	issues.push(...lightIssues(scene, interior));
	issues.push(...lookIssues(scene, interior, characters));
	const prims = objects.filter((o) => PRIMITIVES.has(o.renderer));
	if (prims.length >= 5 && prims.length >= objects.length * 0.6 && prims.every((o) => !o.material || o.material === "clay")) {
		issues.push("toutes les surfaces sont en clay : varie les matières (wood, fabric, metal, glass, ceramic, brick, concrete, foliage)");
	}
	return { name: scene?.name || scene?.id || "", objectCount: objects.length, lightCount: objects.filter((o) => o.renderer === "light").length, interior, openAir, issues };
}
