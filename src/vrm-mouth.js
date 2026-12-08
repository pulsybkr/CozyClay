// A figure's mouth on the lines it says (character-skin.js mouth: [{ frame, shape, weight }], written from the plan's
// says by bin/video-studio/cast-skins.mjs): the shape of the key at a frame, eased in from the key before over a couple
// of frames (a mouth moves faster than a face changes), and held back by the expressions the face shows (VRM
// overrideMouth): block holds it shut; blend lets through what the expression leaves of it, measured where the face
// was bound (vrm-face.js bindFace: lips, the share of aa's opening the expression already does, so a laughing or
// surprised mouth is not opened twice) or, never measured, the file's rule (1 - the expression's weight).
const FADE = 2; // frames from one mouth key to the next
const ease = t => t * t * (3 - 2 * t);

/** { <shape>: weight } of the mouth at `frame` from keys [{ frame, shape, weight }] (sorted), under the expressions
 * `shown` ({ <expression>: weight }) of `face` (readVrmFace's, measured by bindFace). Before the first key: nothing. */
export function mouthWeights(keys, frame, shown = {}, face = null) {
	if (!Array.isArray(keys)) return {};
	let k = -1;
	while (k + 1 < keys.length && keys[k + 1].frame <= frame) k++;
	if (k < 0) return {};
	let hold = 1;
	for (const [name, w] of Object.entries(shown)) {
		const { mouth: rule, lips } = face?.expressions?.[name] ?? {};
		if (rule === "block") hold = 0;
		else if (rule === "blend") hold *= 1 - (lips === undefined ? 1 : Math.min(1, Math.max(0, lips))) * w;
	}
	const t = ease(Math.min(1, (frame - keys[k].frame) / FADE)), before = keys[k - 1], weights = {};
	if (before) weights[before.shape] = (before.weight ?? 0) * (1 - t);
	weights[keys[k].shape] = (weights[keys[k].shape] ?? 0) + (keys[k].weight ?? 0) * t;
	for (const shape of Object.keys(weights)) {
		weights[shape] *= hold;
		if (!(weights[shape] > 1e-3)) delete weights[shape];
	}
	return weights;
}
