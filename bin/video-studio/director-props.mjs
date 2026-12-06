// The props a shot uses (a hand takes them, the camera shows them close): a real object, never a bare cube or sphere. The
// motion tool makes a primitive stand-in for a prop the set does not have yet, so the shoot turn imports or sculpts the
// story's props before animating, and the gate names the primitives a motion made or a shot's action names.
import { castKey } from "./cast.mjs";

const PRIMITIVES = new Set(["cube", "sphere", "cylinder", "cone", "capsule", "torus", "plane"]);

export const PROPS_FIRST = "   Avant l'appel à motion : chaque accessoire qu'un personnage prend, tend ou utilise, et chaque objet qu'un plan montre de près, existe en vrai dans le décor (asset_library_search avec preview: true puis asset_library_import, sinon object.sculpt), à sa vraie taille, là où l'action le prend ; nomme-le comme dans l'action. Sinon le moteur fabrique un cube ou une sphère à sa place.";

// a prop is held or shown close: a wall, a floor or a stage named by an action ("s'abat du plafond") is not one
const handSized = (o) => Math.max(...["scaleX", "scaleY", "scaleZ"].map((k) => Math.abs(Number(o[k]) || 1))) <= 1.2;
const words = (text) => String(text ?? "").split(/[^\p{L}\p{N}]+/u).map(castKey).filter((w) => w.length > 3);

/** The primitives standing for a prop in this set: made by a motion as its prop, or named by a shot's action or focus. */
export function propIssues(scene, shots = []) {
	const named = new Set(shots.flatMap((shot) => [...words(shot.action), ...words(shot.focus)]));
	return (scene?.objects ?? [])
		.filter((o) => PRIMITIVES.has(o?.renderer) && !o.hidden && handSized(o))
		.filter((o) => o.made?.prop || words(o.name).some((w) => named.has(w)))
		.map((o) => `l'accessoire « ${o.name || o.id} » est un simple ${o.renderer} : remplace-le par un objet de la bibliothèque (asset_library_search avec preview: true) ou par object.sculpt, à la même place et à sa vraie taille`);
}
