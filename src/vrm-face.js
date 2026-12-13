// A VRM figure's face (VRMC_vrm 1.0 expressions): each expression moves morph targets of the face meshes and may
// recolour materials (an anime figure's blush, sweat drop, tears, heart eyes are overlay materials kept transparent until
// an expression gives them alpha). readVrmFace keeps what the file defines, by node and material name, when the mesh
// cache parses it (scene-mesh-cache.js); bindFace finds those meshes and materials in a rig built from it
// (imported-rig-root.js keeps the material names) and measures how far each expression closes the eyes and opens the
// mouth; faceWeights says how much of each expression shows at a frame from a character's keys (character-skin.js
// faces), with eased changes and the eyes' own blinks, and the mouth on the lines the character says (vrm-mouth.js);
// applyFace draws it.
import { mul, quatFromMat, rx, ry } from "./motion3/compiler/math.js";
import { mouthWeights } from "./vrm-mouth.js";

const TRANSITION = 6; // frames from one key's face to the next
const BLINK = [0.55, 1, 1, 0.6, 0.2]; // a blink's closing, closed and opening frames
// share of blink's closing past which an expression's block stops the blink (eyes shut): a VRoid figure's happy,
// laughing, cat_smile (~0.6, eyes shut in an arc), relaxed (0.46) are past it; below, a blink only closes what is left
// (sad 0.34, angry 0.24, smug, skeptical <0.2; surprised, eyes wider, below 0)
const EYES = 0.3;

/** { expressions: { <name>: { morph: [{ node, index, weight }], color: [{ material, target }], blink, mouth } } } of a VRM's JSON, or null. nodeName(i): the parsed object's name of node i. */
export function readVrmFace(json, nodeName = i => json?.nodes?.[i]?.name ?? "") {
	const vrm = json?.extensions?.VRMC_vrm, defined = vrm?.expressions ?? {};
	const eyes = [];
	if (vrm?.lookAt?.type === "bone") {
		const range = axis => Math.max(0, Math.min(20, vrm.lookAt["rangeMap" + axis]?.outputScale ?? 10));
		for (const side of ["leftEye", "rightEye"]) {
			const node = vrm.humanoid?.humanBones?.[side]?.node;
			if (!Number.isInteger(node) || !nodeName(node)) continue;
			const outer = range("HorizontalOuter"), inner = range("HorizontalInner");
			eyes.push({ name: nodeName(node), left: side === "leftEye" ? outer : inner, right: side === "rightEye" ? outer : inner,
				up: range("VerticalUp"), down: range("VerticalDown") });
		}
	}
	if (!vrm?.expressions && !eyes.length) return null;
	const expressions = {};
	for (const group of [defined.preset, defined.custom]) {
		for (const [name, expression] of Object.entries(group ?? {})) {
			expressions[name] = {
				morph: (expression.morphTargetBinds ?? []).map(bind => ({ node: nodeName(bind.node), index: bind.index, weight: bind.weight ?? 1 })),
				color: (expression.materialColorBinds ?? []).filter(bind => bind.type === "color").map(bind => ({ material: json.materials?.[bind.material]?.name ?? "", target: bind.targetValue })),
				blink: expression.overrideBlink ?? "none",
				...(expression.overrideLookAt ? { look: expression.overrideLookAt } : {}),
				mouth: expression.overrideMouth ?? "none",
			};
		}
	}
	return eyes.length ? { expressions, eyes } : { expressions };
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
	// an overlay (blush, sweat, tears: no alpha until an expression gives it some) is a plate laid in front of the face:
	// the toon finish's line pass would outline its rectangle, so its meshes stay out of the pass (noInk, stage-finish.js
	// noLine); their colour is drawn as before. A mesh that also holds another material keeps its lines.
	const overlays = new Set([...color].filter(([, kept]) => kept.base[3] <= 0.01).map(([material]) => material));
	for (const material of overlays) for (const mesh of color.get(material).meshes) if ([mesh.material].flat().every(m => overlays.has(m))) mesh.userData.noInk = true;
	// how far each expression closes the eyes (along blink) and opens the mouth (along aa) needs the meshes: measured
	// once, onto the file's face faceWeights reads
	for (const [along, key] of [["blink", "lids"], ["aa", "lips"]]) if (Object.values(face.expressions).some(def => def[key] === undefined)) markShare(face, expressions, along, key);
	// The skin is bound in canonical space, before placement. Keep the eye
	// axes in that frame even when its local bind rotation is non-identity.
	const eyes = [];
	for (const eye of face.eyes ?? []) {
		const bone = byName.get(eye.name);
		if (!bone) continue;
		const rest = bone.quaternion.clone(), basis = bone.getWorldQuaternion(rest.clone());
		eyes.push({ ...eye, bone, rest, basis, inverse: basis.clone().invert() });
	}
	return { expressions, morph: [...morph.values()], color, eyes };
}

// A morph target's move of vertex v (glTF targets are relative to the base).
const moveOf = (geometry, index, v) => {
	const target = geometry.morphAttributes?.position?.[index], base = geometry.morphTargetsRelative ? null : geometry.attributes.position;
	return target ? [target.getX(v) - (base?.getX(v) ?? 0), target.getY(v) - (base?.getY(v) ?? 0), target.getZ(v) - (base?.getZ(v) ?? 0)] : [0, 0, 0];
};

/** Sets def[key] on each expression of `face`: the share of expression `along`'s move its morph targets do, measured along
 * that move on the vertices it moves: lids along blink (1 shut, below 0 wider), lips along aa (1 open as aa). A VRoid
 * figure's expressions never share blink's targets (happy shuts the eyes with an arc of its own), hence the geometry.
 * No such expression, or one that moves nothing: left unmarked. */
function markShare(face, bound, along, key) {
	const moves = new Map(); // geometry -> [v, dx, dy, dz, …] of the vertices `along` moves
	let norm = 0;
	for (const { mesh, index, weight } of bound[along]?.morph ?? []) {
		const geometry = mesh.geometry, moved = moves.get(geometry) ?? moves.set(geometry, []).get(geometry);
		for (let v = 0; v < (geometry.attributes.position?.count ?? 0); v++) {
			const [x, y, z] = moveOf(geometry, index, v).map(c => c * weight), m = x * x + y * y + z * z;
			if (m > 1e-12) { moved.push(v, x, y, z); norm += m; }
		}
	}
	if (!norm) return;
	for (const [name, def] of Object.entries(face.expressions)) {
		let share = 0;
		for (const { mesh, index, weight } of bound[name].morph) {
			const moved = moves.get(mesh.geometry) ?? [];
			for (let i = 0; i < moved.length; i += 4) { const [x, y, z] = moveOf(mesh.geometry, index, moved[i]); share += weight * (x * moved[i + 1] + y * moved[i + 2] + z * moved[i + 3]); }
		}
		def[key] = share / norm;
	}
}

const hash = (text, n) => { let h = 2166136261 ^ n; for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const ease = t => t * t * (3 - 2 * t);
const parse = key => Object.fromEntries((key?.face ?? "").split("+").filter(Boolean).map(name => [name, key.weight ?? 1]));

/** How closed the eyes are at `frame` from the figure's own blinks: one every 2.5 to 5 s, at times the seed fixes. */
export function blinkAt(frame, seed, fps = 24, pauses = []) {
	for (let n = 0, at = Math.round(fps * (0.8 + 2 * hash(seed, 0))); at <= frame + fps * 0.5; n++, at += Math.round(fps * (2.5 + 2.5 * hash(seed, n + 1)))) {
		// Move a nearby blink onto a speech pause without adding extra blinks.
		if (frame - at > BLINK.length + fps * 0.5) continue;
		const pause = pauses.find(f => Math.abs(f - at) <= fps * 0.5);
		const index = frame - (pause ?? at);
		if (index >= 0 && index < BLINK.length) return BLINK[index];
	}
	return 0;
}

/** { <expression>: weight } at `frame` from keys [{ frame, face, weight, cut? }] (sorted), the eyes' blinks added; a cut key is in place at once (a shot's first face), another eases in from the key before.
 * mouth: the character's mouth keys (character-skin.js), their shape added under the expressions' hold (vrm-mouth.js). */
export function faceWeights(faces, frame, { seed = "", fps = 24, face = null, mouth = null, pauses, gaze } = {}) {
	const keys = Array.isArray(faces) ? faces : [];
	let k = -1;
	while (k + 1 < keys.length && keys[k + 1].frame <= frame) k++;
	const now = k >= 0 ? parse(keys[k]) : {}, before = k > 0 ? parse(keys[k - 1]) : {};
	const t = k >= 0 && keys[k].cut !== true ? ease(Math.min(1, (frame - keys[k].frame) / TRANSITION)) : 1;
	const weights = {};
	for (const name of new Set([...Object.keys(now), ...Object.keys(before)])) {
		const w = (before[name] ?? 0) * (1 - t) + (now[name] ?? 0) * t;
		if (w > 1e-3) weights[name] = w;
	}
	const said = mouthWeights(mouth, frame, weights, face);
	// an expression holds the blink back (VRM overrideBlink: block stops it, blend scales it). Measured (bindFace: lids),
	// block stops it only on eyes it shuts; else a blink closes what the expression leaves open, never past shut
	let blink = blinkAt(frame, seed, fps, pauses), look = 1;
	for (const [name, w] of Object.entries(weights)) {
		const { blink: rule, lids, look: eyes } = face?.expressions?.[name] ?? {};
		if (/^blink(Left|Right)?$/i.test(name)) blink = 0;
		look *= /^look(Left|Right|Up|Down)$/i.test(name) || eyes === "block" ? 0 : eyes === "blend" ? 1 - w : 1;
		if (lids === undefined) blink *= rule === "block" ? 0 : rule === "blend" ? 1 - w : 1;
		else blink *= rule === "block" && lids >= EYES ? 0 : 1 - Math.min(1, Math.max(0, lids)) * w;
	}
	if (gaze && look > 0) {
		const [x, y] = gaze;
		for (const [name, value] of [["lookLeft", x], ["lookRight", -x], ["lookUp", y], ["lookDown", -y]]) {
			if (value * look > 1e-3 && (face?.expressions?.[name] || face?.eyes?.length)) weights[name] = value * look;
		}
	}
	if (blink > 1e-3) weights.blink = Math.max(weights.blink ?? 0, blink);
	for (const [shape, w] of Object.entries(said)) weights[shape] = Math.max(weights[shape] ?? 0, w);
	return weights;
}

/** Draws `weights` on a bound face: morph influences summed (clamped to 1), colours moved from their base toward each target. */
export function applyFace(bound, weights) {
	if (!bound) return;
	for (const eye of bound.eyes ?? []) {
		const yaw = (weights.lookLeft ?? 0) * eye.left - (weights.lookRight ?? 0) * eye.right;
		const pitch = (weights.lookDown ?? 0) * eye.down - (weights.lookUp ?? 0) * eye.up;
		const q = eye.bone.quaternion.copy(eye.rest);
		if (yaw || pitch) {
			const turn = q.clone().fromArray(quatFromMat(mul(ry(yaw), rx(pitch))));
			q.multiply(eye.inverse).multiply(turn).multiply(eye.basis);
		}
	}
	for (const bind of bound.morph) bind.mesh.morphTargetInfluences[bind.index] = 0;
	const colours = new Map([...bound.color].map(([material, kept]) => [material, [...kept.base]]));
	for (const [name, w] of Object.entries(weights)) {
		if (bound.eyes?.length && /^look(Left|Right|Up|Down)$/.test(name)) continue;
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
