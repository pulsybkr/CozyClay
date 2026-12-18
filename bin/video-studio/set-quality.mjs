// What a dressed set still lacks, measured on its scene document: few objects, low prop density on a large interior,
// a shell copied from another set, people left at the origin or inside each other, a closed room without a lamp, every
// surface the same clay (apart from them, advice on large flat floors and walls: surface-advice.mjs). Each issue is a
// sentence the agent can act on; the director (director.mjs) sends them back as a correction turn, video_dress_set
// returns them. The light settings themselves follow director-light.mjs lightGuide (a bright, readable picture) and
// are not judged here: whether a shot reads is measured on its picture (exposure.mjs, video_check_shots).
import { GREY_BOX } from "../../src/object-colors.js";
import { isOpenAir, openAirIssues } from "./open-air.mjs";
import { cameraFrustums, isSculptShell, roomBox, seenFloor } from "./room-bounds.mjs";
import { flatSurfaceAdvice } from "./surface-advice.mjs";

export const MIN_SET_OBJECTS = 15;
export const MIN_SET_DENSITY = 0.8; // target non-structural objects per m² of seen floor in closed interiors
const MIN_DENSITY_AREA = 30; // m²: small rooms at or below 30 m² are checked by MIN_SET_OBJECTS alone
const FALLBACK_DENSITY_AREA = 40; // m²: fallback threshold when a scene has no cameras yet
const MIN_SEEN_FLOOR = 4; // m²: minimum seen floor area to measure seen density rather than total room density
const SHELL_SHARE = 0.6; // share of one set's primitives found at the same place and size in another set
const PRIMITIVES = new Set(["cube", "sphere", "capsule", "cylinder", "cone", "plane"]);
/** The id of a baseboard video_dress_set laid along a wall (set-trim.mjs): trim, never counted as a prop. */
export const BASEBOARD_PREFIX = "baseboard-";
/** The id of a far piece of an open-air set's backdrop (set-backdrop.mjs): scenery, never counted as a prop. */
export const BACKDROP_PREFIX = "backdrop-";
const isTrim = (object) => String(object.id ?? "").startsWith(BASEBOARD_PREFIX) || String(object.id ?? "").startsWith(BACKDROP_PREFIX);

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const round1 = (value) => Math.round(num(value) * 10) / 10;
const fr = (value, digits = 2) => value.toFixed(digits).replace(".", ",");

const OUTDOOR_PRESETS = new Set(["day", "overcast", "golden", "dusk"]);
const isOutdoorHdr = (id) => typeof id === "string" && id !== "" && id !== "builtin:studio-softbox";

/** A primitive taller than a person, thin on one side and wider than a door: a wall. */
export function isWallLike(object) {
	if (object?.renderer !== "cube") return false;
	const sx = num(object.scaleX, 1), sz = num(object.scaleZ, 1);
	return num(object.scaleY, 1) >= 1.8 && Math.min(sx, sz) <= 0.35 && Math.max(sx, sz) >= 1.5;
}

/** A flat floor or ceiling slab covering a large share of the room (excluded from prop counts). */
function isSlabLike(object, roomArea) {
	if (object?.renderer !== "cube" && object?.renderer !== "plane") return false;
	const sx = Math.abs(num(object.scaleX, 1)), sy = Math.abs(num(object.scaleY, 1)), sz = Math.abs(num(object.scaleZ, 1));
	const area = sx * sz;
	if (object.renderer === "plane") return area >= 4;
	if (sy > 0.45 || area < 4) return false;
	if (roomArea > 0 && area >= roomArea * 0.4) return true;
	return (num(object.y) <= 0.25 || num(object.y) >= 2.2) && area >= 6;
}

/** A closed room: walls around it and neither a sky map nor a daylight look. */
function isInterior(scene) {
	const lighting = scene?.stage?.lighting ?? {};
	if (lighting.hdr || OUTDOOR_PRESETS.has(lighting.preset)) return false;
	return (scene?.objects ?? []).filter((o) => !o.hidden && (isWallLike(o) || isSculptShell(o))).length >= 1
		&& (scene?.objects ?? []).reduce((n, o) => n + (o.hidden ? 0 : isWallLike(o) ? 1 : isSculptShell(o) ? 4 : 0), 0) >= 2;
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
	if (practicals.length) return [];
	return ["aucune lumière pratique dans ce lieu fermé : ajoute 2 à 3 lampes (point-light ou spot-light, shadow: true, range 0 ou au moins 1,5 fois leur distance à ce qu'elles éclairent) et une lumière douce de face là où jouent les personnages (point-light à 2-3 m, range 0)"];
}

// The look the bible gives the episode, left undone: walls still the default grey clay, people without the colour of
// their clothes. A run whose set turn skipped these looked flat and grey.
const unset = (value) => value == null || value === "" || value === "null";
const isGreyClay = (object) => String(object.color ?? GREY_BOX).toLowerCase() === GREY_BOX && (!object.material || object.material === "clay");

function lookIssues(scene, characters) {
	const issues = [];
	const walls = (scene.objects ?? []).filter(isWallLike);
	if (walls.length >= 2 && walls.every(isGreyClay)) {
		issues.push("les murs sont restés gris par défaut : donne-leur la couleur et la matière de la palette de la bible (color, material : concrete, brick, wood…), pas forcément tous la même");
	}
	const plain = characters.filter((c) => !c.hidden && unset(c.tint)).map((c) => c.subject || c.id);
	if (plain.length) issues.push(`sans couleur de tenue : ${plain.join(", ")} ; donne à chacun sa teinte (character.tint) d'après la bible`);
	return issues;
}

/** Measure interior prop density (seen floor density when cameras exist, else total room floor density) and flag sparse large rooms. */
function densityCheck(scene, interior, { aspect = 9 / 16 } = {}) {
	if (!interior) return { area: null, propCount: 0, density: null, seenArea: null, seenProps: null, seenDensity: null, issues: [] };
	const box = roomBox(scene);
	if (!box) return { area: null, propCount: 0, density: null, seenArea: null, seenProps: null, seenDensity: null, issues: [] };
	const area = (box.x[1] - box.x[0]) * (box.z[1] - box.z[0]);
	if (!(area > 0)) return { area: null, propCount: 0, density: null, seenArea: null, seenProps: null, seenDensity: null, issues: [] };
	const props = (scene.objects ?? []).filter((o) => !o.hidden && o.renderer !== "light" && !isWallLike(o) && !isSlabLike(o, area) && !isSculptShell(o) && !isTrim(o));
	const density = props.length / area;
	const cams = cameraFrustums(scene?.shotDocument?.shots, { aspect });
	const issues = [];
	let seenArea = null, seenProps = null, seenDensity = null;
	if (cams.length) {
		const vis = seenFloor(box, cams);
		seenArea = vis.seenArea;
		seenProps = props.filter((p) => vis.sees(num(p.x), num(p.y) + Math.min(1.5, Math.abs(num(p.scaleY, 1)) * 0.5), num(p.z))).length;
		if (seenArea >= MIN_SEEN_FLOOR) {
			seenDensity = seenProps / seenArea;
			if (area > MIN_DENSITY_AREA && seenDensity < MIN_SET_DENSITY) {
				issues.push(`décor peu dense (${Math.round(area)} m², ${seenProps} objets vus sur ${Math.round(seenArea)} m² vus = ${fr(seenDensity)} objet/m² vu, cible ≥ ${fr(MIN_SET_DENSITY, 1)}) : resserre d'abord, meuble ensuite (rapproche les murs de l'action et de ce que voit le plan le plus large, puis ajoute meubles, éléments en hauteur > 1,80 m et traces de vie là où regardent les plans)`);
			}
			return { area, propCount: props.length, density, seenArea, seenProps, seenDensity, issues };
		}
	}
	if (area > FALLBACK_DENSITY_AREA && density < MIN_SET_DENSITY) {
		issues.push(`décor peu dense (${Math.round(area)} m², ${props.length} objets hors structure = ${fr(density)} objet/m², cible ≥ ${fr(MIN_SET_DENSITY, 1)}) : resserre d'abord, meuble ensuite (rapproche les murs de l'action et de ce que voit le plan le plus large, puis ajoute meubles, éléments en hauteur > 1,80 m et traces de vie là où regardent les plans)`);
	}
	return { area, propCount: props.length, density, seenArea, seenProps, seenDensity, issues };
}

/**
 * assessSet(scene, otherScenes) -> { name, objectCount, lightCount, interior, openAir, area, propCount, density, seenDensity, issues: string[] }
 * scene: one scene of a project document (objects, stage.characters, stage.keyLight). otherScenes: the project's other sets.
 * open: what the plan says of the set (open-air.mjs declaredOpenAir: true outdoors, false indoors, null not said). A set
 * read as open air is judged for its sky, ground, horizon and lamps instead of its walls and room lights (openAir in the answer).
 * place: the set's name and environment from the plan, to propose surfaces that suit it. advice: sentences that are never
 * issues (surface-advice.mjs: a large floor or wall left as one flat colour), for the agent to weigh, never to block on.
 */
export function assessSet(scene, otherScenes = [], { open = null, acting = true, aspect = 9 / 16, place = "" } = {}) {
	const objects = scene?.objects ?? [];
	const characters = acting ? scene?.stage?.characters ?? [] : []; // acting: false for a set of B-roll only, where no character is judged
	const walls = objects.reduce((n, o) => n + (o.hidden ? 0 : isWallLike(o) ? 1 : isSculptShell(o) ? 4 : 0), 0);
	const openAir = isOpenAir(scene, { open, interior: isInterior(scene), wallCount: walls });
	const interior = !openAir && (isInterior(scene) || (walls >= 3 && !isOutdoorHdr(scene?.stage?.lighting?.hdr)));
	const issues = [], counted = objects.filter((o) => !String(o.id ?? "").startsWith(BACKDROP_PREFIX)).length; // a backdrop's pieces are scenery, not the place's things
	if (counted < MIN_SET_OBJECTS) {
		issues.push(`seulement ${counted} objets : il en faut au moins ${MIN_SET_OBJECTS} (meubles, accessoires, détails du lieu) pour qu'aucun plan ne montre du vide`);
	}
	const dens = densityCheck(scene, interior, { aspect });
	issues.push(...dens.issues);
	const copy = copiedFrom(scene, otherScenes.filter((other) => other && other !== scene && other.id !== scene.id));
	if (copy) issues.push(`même coquille que le décor « ${copy.name} » (${copy.shared} éléments identiques) : construis un lieu différent (forme, murs, meubles, couleurs)`);
	issues.push(...castIssues(characters));
	if (openAir) issues.push(...openAirIssues(scene));
	issues.push(...lightIssues(scene, interior));
	issues.push(...lookIssues(scene, characters));
	const prims = objects.filter((o) => PRIMITIVES.has(o.renderer));
	if (prims.length >= 5 && prims.length >= objects.length * 0.6 && prims.every((o) => !o.material || o.material === "clay")) {
		issues.push("toutes les surfaces sont en clay : varie les matières (wood, fabric, metal, glass, ceramic, brick, concrete, foliage)");
	}
	return {
		name: scene?.name || scene?.id || "", objectCount: objects.length, lightCount: objects.filter((o) => o.renderer === "light").length,
		interior, openAir, area: dens.area, propCount: dens.propCount, density: dens.density, seenDensity: dens.seenDensity, issues,
		advice: interior ? flatSurfaceAdvice(scene, { place, isWallLike, trimmed: objects.some(isTrim) }) : [],
	};
}
