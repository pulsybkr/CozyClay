// A character's skin: another body drawn over a Studio character (vroid-skin.jsx), here an anime figure from a VRM
// file (the video studio's cast, bin/video-studio/cast.mjs). The character stays what it was for everything else (its
// model, takes, waypoints, held objects, IK, the motion tool): the skin follows its bones at each render. The entry is
// an imported character's fields (character-import.js adaptCharacterScene: model, adaptedRig, rigImport), kept only
// when that rig plays (character-rig.js isImportedCharacter); its file is an asset of the project (rigImport.assetId).
// faces: the expression keys the skin's face plays (vrm-face.js), [{ frame, face, weight }] sorted by frame, where face
// names one or more of the figure's expressions joined by "+" (happy, shy+blush, …); a key holds until the next one.
// cut: true puts a key's face in place at once (a shot's first face, at the cut); a key without it eases in.
// mouth: the mouth keys of the lines a character says (vrm-mouth.js), [{ frame, shape, weight }] sorted by frame, shape
// one of the figure's five mouth shapes; weight 0 shuts it; a key holds until the next one.
// springs: false keeps the skin's soft chains (hair, a hood, a coat's flaps) stiff, following the body in a block
// (episode.json springs: false, bin/video-studio/cast-skins.mjs); absent, they swing.
import { isImportedCharacter } from "./character-rig.js";

const MAX_FACE_KEYS = 400;
const MAX_MOUTH_KEYS = 4000;
const MOUTH_SHAPES = ["aa", "ih", "ou", "ee", "oh"];
const FACE = /^[a-z][a-z0-9_]*(\+[a-z][a-z0-9_]*)*$/;
const plain = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** { skin } of an entry whose skin plays, else {} (spread into createCharacterEntry). */
export function skinOf(entry) {
	const skin = entry?.skin;
	if (!plain(skin) || !isImportedCharacter(skin)) return {};
	return { skin: structuredClone({ model: skin.model, adaptedRig: skin.adaptedRig, rigImport: skin.rigImport }) };
}

/** { faces } of an entry with expression keys, else {}: valid keys only, by frame. */
export function facesOf(entry) {
	if (!Array.isArray(entry?.faces)) return {};
	const faces = entry.faces
		.filter(key => plain(key) && Number.isFinite(key.frame) && key.frame >= 0 && typeof key.face === "string" && FACE.test(key.face))
		.slice(0, MAX_FACE_KEYS)
		.map(key => ({ frame: Math.round(key.frame), face: key.face, weight: Number.isFinite(key.weight) ? Math.max(0, Math.min(1, key.weight)) : 1, ...(key.cut === true ? { cut: true } : {}) }))
		.sort((a, b) => a.frame - b.frame);
	return faces.length ? { faces } : {};
}

/** { mouth } of an entry with mouth keys, else {}: valid keys only (a known shape, a frame, a weight in 0..1), by frame. */
export function mouthOf(entry) {
	if (!Array.isArray(entry?.mouth)) return {};
	const mouth = entry.mouth
		.filter(key => plain(key) && Number.isFinite(key.frame) && key.frame >= 0 && MOUTH_SHAPES.includes(key.shape) && Number.isFinite(key.weight) && key.weight >= 0 && key.weight <= 1)
		.slice(0, MAX_MOUTH_KEYS)
		.map(key => ({ frame: Math.round(key.frame), shape: key.shape, weight: key.weight }))
		.sort((a, b) => a.frame - b.frame);
	return mouth.length ? { mouth } : {};
}

/** { springs: false } of an entry whose soft chains are kept stiff, else {}. */
export const springsOf = entry => (entry?.springs === false ? { springs: false } : {});
