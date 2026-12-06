// A VRM figure's face (VRMC_vrm 1.0 expressions): each expression moves morph targets of the face meshes and may
// recolour materials (an anime figure's blush, sweat drop, tears, heart eyes are overlay materials kept transparent until
// an expression gives them alpha). readVrmFace keeps what the file defines, by node and material name, when the mesh
// cache parses it (scene-mesh-cache.js); bindFace finds those meshes and materials in a rig built from it
// (imported-rig-root.js keeps the material names); faceWeights says how much of each expression shows at a frame from a
// character's keys (character-skin.js faces), with eased changes and the eyes' own blinks; applyFace draws it.
const TRANSITION = 6; // frames from one key's face to the next
const BLINK = [0.55, 1, 1, 0.6, 0.2]; // a blink's closing, closed and opening frames

/** { expressions: { <name>: { morph: [{ node, index, weight }], color: [{ material, target }], blink } } } of a VRM's JSON, or null. nodeName(i): the parsed object's name of node i. */
export function readVrmFace(json, nodeName = i => json?.nodes?.[i]?.name ?? "") {
	const defined = json?.extensions?.VRMC_vrm?.expressions;
	if (!defined) return null;
	const expressions = {};
	for (const group of [defined.preset, defined.custom]) {
		for (const [name, expression] of Object.entries(group ?? {})) {
			expressions[name] = {
				morph: (expression.morphTargetBinds ?? []).map(bind => ({ node: nodeName(bind.node), index: bind.index, weight: bind.weight ?? 1 })),
				color: (expression.materialColorBinds ?? []).filter(bind => bind.type === "color").map(bind => ({ material: json.materials?.[bind.material]?.name ?? "", target: bind.targetValue })),
				blink: expression.overrideBlink ?? "none",
			};
		}
	}
	return { expressions };
}

/** The meshes and materials `face` drives in `rig`: { expressions, morph: [{ mesh, index }], color: Map(material -> { base, meshes }) }. */
export function bindFace(rig, face) {
	if (!rig || !face) return null;
	const byName = new Map(), materials = new Map();
	rig.traverse(o => {
		if (o.name && !byName.has(o.name)) byName.set(o.name, o);
		if (o.isMesh) for (const material of [o.material].flat()) if (material?.name) (materials.get(material.name) ?? materials.set(material.name, []).get(material.name)).push({ material, mesh: o });
	});
	const meshesOf = node => { const out = []; byName.get(node)?.traverse(o => { if (o.isMesh && o.morphTargetInfluences) out.push(o); }); return out; };
	const expressions = {}, morph = new Map(), color = new Map();
	for (const [name, def] of Object.entries(face.expressions)) {
		expressions[name] = {
			blink: def.blink,
			morph: def.morph.flatMap(bind => meshesOf(bind.node).filter(mesh => bind.index < mesh.morphTargetInfluences.length).map(mesh => ({ mesh, index: bind.index, weight: bind.weight }))),
			color: def.color.flatMap(bind => (materials.get(bind.material) ?? []).map(({ material, mesh }) => ({ material, mesh, target: bind.target }))),
		};
		for (const bind of expressions[name].morph) morph.set(`${bind.mesh.uuid}:${bind.index}`, bind);
		for (const bind of expressions[name].color) {
			const kept = color.get(bind.material) ?? { base: [...bind.material.color.toArray(), bind.material.opacity], meshes: new Set() };
			kept.meshes.add(bind.mesh);
			color.set(bind.material, kept);
		}
	}
	return { expressions, morph: [...morph.values()], color };
}

const hash = (text, n) => { let h = 2166136261 ^ n; for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const ease = t => t * t * (3 - 2 * t);
const parse = key => Object.fromEntries((key?.face ?? "").split("+").filter(Boolean).map(name => [name, key.weight ?? 1]));

/** How closed the eyes are at `frame` from the figure's own blinks: one every 2.5 to 5 s, at times the seed fixes. */
export function blinkAt(frame, seed, fps = 24) {
	for (let n = 0, at = Math.round(fps * (0.8 + 2 * hash(seed, 0))); at <= frame; n++, at += Math.round(fps * (2.5 + 2.5 * hash(seed, n + 1)))) {
		if (frame - at < BLINK.length) return BLINK[frame - at];
	}
	return 0;
}

/** { <expression>: weight } at `frame` from keys [{ frame, face, weight }] (sorted), the eyes' blinks added. */
export function faceWeights(faces, frame, { seed = "", fps = 24, face = null } = {}) {
	const keys = Array.isArray(faces) ? faces : [];
	let k = -1;
	while (k + 1 < keys.length && keys[k + 1].frame <= frame) k++;
	const now = k >= 0 ? parse(keys[k]) : {}, before = k > 0 ? parse(keys[k - 1]) : {};
	const t = k >= 0 ? ease(Math.min(1, (frame - keys[k].frame) / TRANSITION)) : 1;
	const weights = {};
	for (const name of new Set([...Object.keys(now), ...Object.keys(before)])) {
		const w = (before[name] ?? 0) * (1 - t) + (now[name] ?? 0) * t;
		if (w > 1e-3) weights[name] = w;
	}
	// an expression that closes or shapes the eyes holds the blink back (VRM overrideBlink: block stops it, blend scales it)
	let blink = blinkAt(frame, seed, fps);
	for (const [name, w] of Object.entries(weights)) {
		const rule = face?.expressions?.[name]?.blink;
		if (rule === "block") blink = 0;
		else if (rule === "blend") blink *= 1 - w;
	}
	if (blink > 1e-3) weights.blink = Math.max(weights.blink ?? 0, blink);
	return weights;
}

/** Draws `weights` on a bound face: morph influences summed (clamped to 1), colours moved from their base toward each target. */
export function applyFace(bound, weights) {
	if (!bound) return;
	for (const bind of bound.morph) bind.mesh.morphTargetInfluences[bind.index] = 0;
	const colours = new Map([...bound.color].map(([material, kept]) => [material, [...kept.base]]));
	for (const [name, w] of Object.entries(weights)) {
		const expression = bound.expressions[name];
		if (!expression) continue;
		for (const bind of expression.morph) bind.mesh.morphTargetInfluences[bind.index] = Math.min(1, bind.mesh.morphTargetInfluences[bind.index] + bind.weight * w);
		for (const bind of expression.color) { const c = colours.get(bind.material); for (let i = 0; i < 4; i++) c[i] += ((bind.target[i] ?? c[i]) - c[i]) * Math.min(1, w); }
	}
	for (const [material, c] of colours) {
		material.color.setRGB(c[0], c[1], c[2]);
		material.opacity = c[3];
		// an overlay at no alpha is not drawn at all: the toon finish's line pass would outline it
		for (const mesh of bound.color.get(material).meshes) mesh.visible = c[3] > 0.01;
	}
}
