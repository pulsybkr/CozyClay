// Wide thin floor slabs (1..12 cm, matching bin/video-studio/floor-height.mjs and src/lowvis/studio/scene.js):
// allowed to recess below y = 0 by up to their own thickness so their TOP sits flush at y = 0..+3 mm (DECK_LIFT_M)
// where the motion engine places characters' feet, instead of lifting their bottom and sinking feet into the floor.

const EPS = 1e-6;
const SLAB_RENDERERS = new Set(["cube", "cylinder"]);
const SLAB_MIN_SPAN_M = 1.5;
const SLAB_MAX_HEIGHT_M = 0.12;
const NON_FLOOR_WORD = /^(?:trottoir|sidewalk|curb|bordure|podium|estrade|stage|platform|plateforme|marche|step|escalier|stair|quai|tapis|rug|carpet|mat|table|bureau|desk|canap[eé]?|sofa|couch|lit|bed|comptoir|counter|banc|bench|chaise|chair|fauteuil|tabouret|meuble|armoire|commode|étagère|etagere|plafond|ceiling|toit|roof)$/i;
const FLOOR_WORD = /^(?:sol|floor|ground)$/i;

/**
 * True when a name says furniture, curb, platform, rug or ceiling rather than floor. Shared with
 * bin/video-studio/floor-height.mjs. The first telling word wins: "sol_bureau" and "floor_desk" are floors (the floor
 * word comes first), "bureau" and "tapis_sol" are not.
 */
export function isNonFloorName(name) {
	for (const word of String(name ?? "").split(/[^\p{L}\p{N}]+/u)) {
		if (FLOOR_WORD.test(word)) return false;
		if (NON_FLOOR_WORD.test(word)) return true;
	}
	return false;
}

/** True when `entity` is a wide, flat, upright floor slab (not furniture, curb, platform, rug, or ceiling). */
export function isDeckFloorSlab(entity, minHeight = 0.003) {
	if (!entity || !SLAB_RENDERERS.has(entity.renderer)) return false;
	if (Math.abs(entity.rotX ?? 0) > EPS || Math.abs(entity.rotZ ?? 0) > EPS) return false;
	if (isNonFloorName(entity.name || entity.id)) return false;
	const width = (entity.footprint?.width ?? 1) * Math.abs(entity.scaleX ?? 1);
	const depth = (entity.footprint?.depth ?? 1) * Math.abs(entity.scaleZ ?? 1);
	const height = (entity.height ?? 1) * Math.abs(entity.scaleY ?? 1);
	return Math.min(width, depth) >= SLAB_MIN_SPAN_M && height > minHeight && height <= SLAB_MAX_HEIGHT_M;
}

/** Lower bound on `y`: a floor slab may recess by up to its thickness so its top stays at y >= 0; all other objects stay >= fallback (0). */
export function floorSlabMinY(entity, fallback = 0) {
	if (!isDeckFloorSlab(entity)) return fallback;
	return -((entity.height ?? 1) * Math.abs(entity.scaleY ?? 1));
}
