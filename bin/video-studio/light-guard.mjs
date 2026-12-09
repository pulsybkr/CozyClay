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
