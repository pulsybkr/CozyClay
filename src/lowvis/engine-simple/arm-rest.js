// A hand left empty goes back to rest (spec-layers.js buildUpper). A hand target keeps its value until a later key
// changes it, and a holding hand stays where it took hold, so before this a hand that let go (release) or put its prop
// down (place) stayed in the air, where the hold or the place had it, to the end of the clip. Now, when the let-go leaves
// that hand holding nothing and no key of that hand starts before it could hang again, the engine adds a key that takes
// it back to "rest" (gait.js hang: along the body, the elbow a little bent): REST_BACK.wait frames after the let-go, over
// REST_BACK.over frames, eased in and out. Left as written: a hand whose last key before the let-go is a pose the writer
// keyed (written while it held: it stays as keyed, test/lowvis/verify-held-swing.mjs), a key the writer gives that hand
// later, a hand whose elbow has a target of its own (its wrist goes with the elbow, own-body.js). Lines are not counted (line.js).
// Browser-safe and node-safe: no three.js, no node:* imports.

/** Frames from the let-go to the start of the way back (the let-go reads first), and frames the way back takes. */
export const REST_BACK = Object.freeze({ wait: 6, over: 14 });
const SIDES = ["L", "R"];

/** The let-goes of one character's actions that leave a hand empty: [{ side, f (the frame the hand lets go), by }]. */
export function emptyHands(acts, isLine = () => false) {
	const held = { L: new Set(), R: new Set() }, out = [];
	const list = acts.map((a, n) => [a, n]).filter(([a]) => Array.isArray(a) && Number.isFinite(a[0])).sort((x, y) => x[0][0] - y[0][0] || x[1] - y[1]);
	const empty = (s, f, by) => { if (!held[s].size) out.push({ side: s, f, by }); };
	for (const [[f, verb, o]] of list) {
		const prop = o?.prop;
		if (typeof prop !== "string" || isLine(prop)) continue;
		if (verb === "hold") for (const s of o.hand === "both" ? SIDES : [o.hand === "L" ? "L" : "R"]) held[s].add(prop);
		else if (verb === "carry") for (const s of SIDES) held[s].add(prop);
		else if (verb === "release") { for (const s of o.hand === "L" || o.hand === "R" ? [o.hand] : SIDES) if (held[s].delete(prop)) empty(s, f, "release"); }
		else if (verb === "place") { const end = f + (o.over ?? 12); for (const s of SIDES) { held[s].delete(prop); empty(s, end, "place"); } } // both hands go to a place (spec-layers.js)
	}
	return out;
}

/** Adds to keys (buildUpper's, before they are sorted) the way back to rest of every hand emptyHands finds that no later
 *  key of its own reaches first. -> the keys added. */
export function restAfterLetGo(acts, keys, isLine) {
	const added = [];
	for (const { side, f, by } of emptyHands(acts, isLine)) {
		const list = keys[side], start = f + REST_BACK.wait, end = start + REST_BACK.over;
		if (list.some(k => k.f >= f && k.f < end && !k.to?.placing)) continue; // a key of this hand comes first: as written
		const elbow = keys[`elbow${side}`].findLast(k => k.f <= f);
		if (elbow && elbow.to !== "rest") continue;
		const last = list.findLast(k => k.f < f);
		if (!last || last.to === "rest" || last.act !== undefined) continue; // already hanging, or a pose the writer keyed (spec-layers.js k.act): it stays as keyed
		const k = { f: start, over: REST_BACK.over, ease: "inout", to: "rest", auto: true, by: f, back: by };
		list.push(k);
		added.push({ side, ...k });
	}
	return added;
}
