// The props a shot uses (a hand takes them, the camera shows them close): a real object, never a bare cube or sphere. The
// motion tool makes a primitive stand-in for a prop the set does not have yet, so the shoot turn imports or sculpts the
// story's props before animating, and the gate names the primitives a motion made or a shot's action names, and the
// planned particles the set has no emitter for.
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

/**
 * The particles the plan gives this set's shots (shots[].effects, from timeline.particles) that no emitter of the scene
 * stands for. An emitter is an object of renderer "effect"; nothing ties it to its cue but its preset, so each emitter
 * of a preset answers one cue of that preset, in the shots' order (a hidden one counts: it is shown in its window).
 */
export function particleIssues(scene, shots = []) {
	const left = new Map();
	for (const o of scene?.objects ?? []) {
		const preset = o?.renderer === "effect" ? o.effect?.preset ?? "smoke" : null; // the record's own default preset
		if (preset) left.set(preset, (left.get(preset) ?? 0) + 1);
	}
	const issues = [];
	for (const shot of shots) {
		for (const fx of shot.effects ?? []) {
			if (left.get(fx.preset) > 0) { left.set(fx.preset, left.get(fx.preset) - 1); continue; }
			const where = [fx.target ? `sur ${fx.target}` : null, fx.pos ? `à (${fx.pos.join(", ")}) m` : null].filter(Boolean).join(", ") || "à l'endroit de l'action";
			const from = (shot.start ?? 0) + (fx.startFrame ?? 0);
			issues.push(`${shot.id} : la particule « ${fx.preset} » prévue ${where} (images ${from}–${from + (fx.durationFrames ?? 24)}) n'a pas d'émetteur dans ce décor : pose-le (object.add kind "effect", puis object.effect { preset: "${fx.preset}" }) ${where}, puis nomme-le dans l'appel motion avec ces images`);
		}
	}
	return issues;
}
