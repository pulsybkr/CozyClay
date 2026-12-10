// Guard practical lights authored through Video Studio: a point-light with shadow: true casts no light in a closed room
// (cube shadow map bug; see docs/notes/audit-couleurs-2026-12-09.md §C.1), so shadow: true is reserved for spot-light
// (and directional-light) and point-light is auto-corrected to shadow: false with a clear receipt warning.

/**
 * Guard one normalized practical light record (`normalizeObjectLight` output).
 * Forces `shadow: false` on any `point` light that asked for `shadow: true`, returning a structured warning for the
 * receipt. `spot` and `directional` lights keep their `shadow` value untouched.
 */
export function guardPracticalLight(light, { id = null, name = null } = {}) {
	if (!light || light.type !== "point" || light.shadow !== true) {
		return { light, warning: null };
	}
	const label = name && name !== id ? `« ${name} »` : (id ? `« ${id} »` : "sans nom");
	return {
		light: { ...light, shadow: false },
		warning: {
			code: "POINT_LIGHT_SHADOW",
			id,
			name,
			message: `point-light ${label} : shadow forcé à false (une point-light avec shadow: true n'éclaire rien en intérieur ; réserve shadow: true aux spot-light).`,
		},
	};
}

/**
 * Guard every point-light already in a scene (existing projects, lights placed live in the Studio): the same correction
 * as guardPracticalLight, applied in place at episode sync so stills and clips never render a shadowed point-light.
 * Returns the receipt warnings (empty when the scene is clean).
 */
export function guardSceneLights(scene) {
	const warnings = [];
	for (const object of scene?.objects ?? []) {
		const guarded = guardPracticalLight(object?.light, { id: object?.id ?? null, name: object?.name ?? null });
		if (!guarded.warning) continue;
		object.light = guarded.light;
		warnings.push(guarded.warning);
	}
	return warnings;
}

/**
 * Guard every scene of a parsed CozyClay project document (live Studio save, WebUI PUT, stills, clips) in place.
 * Returns all POINT_LIGHT_SHADOW receipt warnings across all scenes.
 */
export function guardProjectLights(doc) {
	const scenes = doc?.scenes?.scenes ?? doc?.scenesDocument?.scenes ?? [];
	const warnings = [];
	for (const scene of scenes) warnings.push(...guardSceneLights(scene));
	return warnings;
}

/**
 * Guard serialized `.cclayproject` JSON text without re-serializing clean projects (which can weigh 40–180 MB).
 * Returns `{ text, warnings, changed }`.
 */
export function guardProjectText(text) {
	if (typeof text !== "string" || !/"shadow"\s*:\s*true\b/.test(text)) return { text, warnings: [], changed: false };
	const doc = JSON.parse(text);
	const warnings = guardProjectLights(doc);
	if (!warnings.length) return { text, warnings: [], changed: false };
	return { text: JSON.stringify(doc), warnings, changed: true };
}
