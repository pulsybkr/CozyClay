// Advice on a closed set's large surfaces: a floor or a wall drawn as one flat colour (clay, plastic or any material
// without a pattern) over several square metres reads as a plain block in the toon picture. Advice only, never a
// refusal (decision 2026-12-11): assessSet (set-quality.mjs) returns it apart from its issues, video_dress_set shows it
// as quality.advice. The materials it proposes for the kind of place are the room presets of src/material-presets.js.
import { MATERIAL_LOOKS } from "../../src/material-presets.js";

/** How to dress a set's large surfaces, said the same way by the manual (manual.mjs) and both video_dress_set tools. */
export const SURFACE_HELP = "Floors and walls: a large surface in a plain material (clay, plastic) reads as one flat block in the picture; give floors and walls a patterned material that suits the place (room materials, real-size patterns drawn by code, color stays the tint: parquet, chevron, carpet, tile, checker for floors; wallpaper (stripes), wallpaper-motif, plaster, polished-concrete (béton ciré), paneling (lambris), tile for walls; also wood, brick, stone, concrete), not all the same: office carpet or polished-concrete with plaster, paneling or wallpaper; home parquet or chevron with wallpaper or plaster; kitchen and bathroom tile or checker; gala and reception parquet, chevron or carpet with wallpaper-motif or paneling. video_dress_set updates: [{ id, material, finish, color, x, y, z, rot }] restyles or moves objects already in the set; baseboards: true | { height, color, material, walls } lays a baseboard along the inner foot of every wall (laid again, it replaces them); rugs: [{ x, z, width, depth, rot, color, material }] lays rugs (carpet by default) flat on the floor at its height. Its quality.advice names a large plain floor or wall and the materials to try (advice, never a refusal).";

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const fr = (value) => String(Math.round(value)).replace(".", ",");
const MIN_AREA = 4; // m²: a floor or a wall face from this size up reads as a large surface

// The kind of place, from the set's id, name and environment; the first match wins, so a kitchen in an office stays a kitchen.
const PLACES = [
	{ test: /cuisine|kitchen|salle de bains?|salle d'eau|bathroom|toilettes|\bwc\b|douche|shower|laverie|cantine/i, label: "une cuisine ou une salle de bain", floor: ["tile", "checker"], walls: ["tile", "plaster"] },
	{ test: /gala|r[ée]ception|salle de bal|ballroom|restaurant|h[ôo]tel|cocktail|lounge|\bbar\b/i, label: "une salle de réception", floor: ["parquet", "chevron", "carpet"], walls: ["wallpaper-motif", "paneling", "plaster"] },
	{ test: /chambre|bedroom|salon|s[ée]jour|living|appartement|apartment|maison|house/i, label: "un logement", floor: ["parquet", "chevron", "carpet"], walls: ["wallpaper", "wallpaper-motif", "plaster"] },
	{ test: /bureau|office|open[ -]?space|agence|r[ée]union|meeting|cabinet|startup/i, label: "un bureau", floor: ["carpet", "polished-concrete"], walls: ["plaster", "paneling", "wallpaper"] },
	{ test: /couloir|corridor|hall|entr[ée]e|lobby|vestibule/i, label: "un couloir", floor: ["tile", "polished-concrete", "carpet"], walls: ["plaster", "paneling", "wallpaper"] },
	{ test: /[ée]cole|classe|school|h[ôo]pital|hospital|clinique|magasin|boutique|shop|supermarch|gym|salle de sport/i, label: "un lieu public", floor: ["tile", "polished-concrete"], walls: ["plaster", "paneling"] },
];
const ANY_PLACE = { label: "ce lieu", floor: ["parquet", "tile", "carpet", "polished-concrete"], walls: ["plaster", "wallpaper", "paneling", "brick"] };

/** The surfaces to propose for a place described by `text` (set id, name, environment). */
export function surfacesForPlace(text) {
	return PLACES.find((place) => place.test.test(String(text ?? ""))) ?? ANY_PLACE;
}

const plain = (object) => !MATERIAL_LOOKS[object.material ?? "clay"]?.pattern;
const label = (object) => `« ${object.name || object.id} »`;
const or = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} ou ${names.at(-1)}` : names[0]);

function largeSurfaces(scene, isWallLike) {
	const floors = [], walls = [];
	for (const o of scene?.objects ?? []) {
		if (o.hidden || (o.renderer !== "cube" && o.renderer !== "plane") || !plain(o)) continue;
		const sx = Math.abs(num(o.scaleX, 1)), sy = Math.abs(num(o.scaleY, 1)), sz = Math.abs(num(o.scaleZ, 1));
		if (isWallLike(o)) {
			const area = Math.max(sx, sz) * sy;
			if (area >= MIN_AREA) walls.push({ o, area });
		} else if (sx * sz >= MIN_AREA && sy <= 0.45 && num(o.y) <= 0.25) floors.push({ o, area: sx * sz });
	}
	return { floors, walls };
}

/** One sentence per kind of large flat surface (floors, walls) on a closed set, with the materials that suit the place
 * (trimmed: the walls already have baseboards); [] when none. */
export function flatSurfaceAdvice(scene, { place = "", isWallLike, trimmed = false }) {
	const { floors, walls } = largeSurfaces(scene, isWallLike);
	const kind = surfacesForPlace(`${place} ${scene?.id ?? ""} ${scene?.name ?? ""}`);
	const advice = [];
	const sum = (rows) => rows.reduce((total, row) => total + row.area, 0);
	const names = (rows) => rows.slice(0, 3).map((row) => label(row.o)).join(", ") + (rows.length > 3 ? "…" : "");
	if (floors.length) advice.push(`sol uni sans motif (${names(floors)}, ${fr(sum(floors))} m²) : pour ${kind.label}, essaie material ${or(kind.floor)} (video_dress_set updates: [{ id, material }]) ; color garde ta teinte (conseil, jamais bloquant)`);
	if (walls.length) advice.push(`${walls.length} mur${walls.length > 1 ? "s" : ""} uni${walls.length > 1 ? "s" : ""} sans motif (${names(walls)}, ${fr(sum(walls))} m²) : pour ${kind.label}, essaie material ${or(kind.walls)}, pas forcément le même partout${trimmed ? "" : ", et des plinthes (video_dress_set baseboards)"} ; color garde ta teinte (conseil, jamais bloquant)`);
	return advice;
}
