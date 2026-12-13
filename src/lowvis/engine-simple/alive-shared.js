// Frames on which another character holds a prop this one holds too (a handoff, a shared grip): the alive layer (and the
// follow layer) leaves such a body to its keys there, since a breath or a sway of the shoulders moves the wrist that
// the other body's hand meets (alive.js planOf, follow.js). From each hold of a prop to the release or the place of it.
const ENDS = new Set(["release", "place"]);

/** Per frame (length F): true while character `id` holds a prop that a body of the scene other than it holds on the same frame. */
export function sharedHolds(spec, id, F) {
	const spans = new Map();
	for (const [who, acts] of Object.entries(spec)) {
		if (!Array.isArray(acts)) continue;
		let open = new Map();
		const close = (prop, f) => { const at = open.get(prop); if (at != null) { (spans.get(prop) ?? spans.set(prop, []).get(prop)).push({ who, from: at, to: f }); open.delete(prop); } };
		for (const [f, verb, o] of [...acts].sort((a, b) => a[0] - b[0])) {
			const prop = o?.prop;
			if (typeof prop !== "string") continue;
			if (verb === "hold" || verb === "carry") { if (!open.has(prop)) open.set(prop, f); } else if (ENDS.has(verb)) close(prop, f + (verb === "place" ? o.over ?? 0 : 0));
		}
		for (const prop of [...open.keys()]) close(prop, F);
	}
	const shared = new Array(F).fill(false);
	for (const list of spans.values()) for (const a of list) if (a.who === id) for (const b of list) if (b.who !== id) for (let f = Math.max(a.from, b.from); f < Math.min(a.to, b.to, F); f++) shared[f] = true;
	return shared;
}

/** Per frame (length F): how far the still keys of acts leave the alive layer on (1: all, 0: none), fading over `ramp` frames. */
export function stillCurve(F, acts, ramp) {
	const keys = acts.filter(a => typeof a?.[2]?.still === "boolean").sort((a, b) => a[0] - b[0]), on = new Array(F);
	for (let f = 0, n = 0, from = 1, to = 1, at = 0; f < F; f++) {
		for (; n < keys.length && keys[n][0] <= f; n++) { from = keys[n][0] <= 0 ? +!keys[n][2].still : on[f - 1] ?? 1; to = +!keys[n][2].still; at = keys[n][0]; }
		const t = Math.min(1, Math.max(0, (f - at) / ramp));
		on[f] = from + (to - from) * t * t * (3 - 2 * t);
	}
	return on;
}

/** What a body that carries the alive layer leaves to a player's own idling (clip.characters[].idle, per frame 0..100): 100 where
 *  the layer is not on and the body may move, less where it is, 0 where the scene or a still key asks for none. null: the layer
 *  is not in this clip at all (a clip of before, or off with LOWVIS_ALIVE=0 and no still), the player's idling as it was. */
export function idleShare(c, F, still, acts, ramp) {
	const on = stillCurve(F, acts, ramp), plan = c.alive;
	if (!still && !plan && on.every(v => v === 1)) return null;
	return Uint8Array.from(on, (v, f) => (still ? 0 : Math.round(100 * Math.max(0, v - (plan?.all[f] ?? 0)))));
}
