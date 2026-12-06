// A character left in the rest pose (the T: both arms straight out) is visible whenever a camera sees it, and a B-roll or
// insert shot is not animated ("n'anime rien"), so its frames of the scene's take stay at rest while the cast stands
// in the frame. The take is rewritten here: every span of rest frames holds the pose the character had just before it (or
// just after it, at the start of a take), hips included, so the cast keeps standing where it stood.
const ARM_BONES = ["RightArm", "LeftArm"];
const REST_DEGREES = 25; // both arms within this of the bind rotation (identity) is the T

const decode = (text) => { const bytes = Buffer.from(text, "base64"); return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4); };
const encode = (floats) => Buffer.from(floats.buffer, floats.byteOffset, floats.byteLength).toString("base64");

/** The frames of a raw track where both arms are at rest: true per frame. */
function restFrames(raw, rot) {
	const B = raw.bones.length, arms = ARM_BONES.map((name) => raw.bones.indexOf(name));
	if (arms.some((i) => i < 0)) return [];
	const limit = Math.cos((REST_DEGREES * Math.PI) / 360); // |w| above this: a turn under REST_DEGREES
	return Array.from({ length: raw.frames }, (_, f) => arms.every((i) => Math.abs(rot[(f * B + i) * 4 + 3]) > limit));
}

/** Holds the pose before (else after) each span of rest frames of one raw track, in place. Answers the frames changed. */
function holdRestPose(raw) {
	if (typeof raw?.rot !== "string" || typeof raw?.hips !== "string" || !raw.frames) return 0;
	const rot = decode(raw.rot).slice(), hips = decode(raw.hips).slice(), B = raw.bones.length, rest = restFrames(raw, rot);
	let changed = 0;
	for (let a = 0; a < rest.length;) {
		if (!rest[a]) { a += 1; continue; }
		let b = a;
		while (b + 1 < rest.length && rest[b + 1]) b += 1;
		const from = a > 0 ? a - 1 : b + 1 < rest.length ? b + 1 : -1;
		if (from >= 0) {
			for (let f = a; f <= b; f++) {
				rot.copyWithin(f * B * 4, from * B * 4, (from + 1) * B * 4);
				hips.copyWithin(f * 3, from * 3, from * 3 + 3);
			}
			changed += b - a + 1;
		}
		a = b + 1;
	}
	if (changed) { raw.rot = encode(rot); raw.hips = encode(hips); }
	return changed;
}

/** Applies holdRestPose to every character take of a parsed project document: the number of frames changed. */
export function holdRestPoses(projectDoc) {
	let changed = 0;
	for (const scene of projectDoc?.scenes?.scenes ?? []) {
		for (const character of scene.stage?.characters ?? []) changed += holdRestPose(character.motionTake?.spec?.raw);
	}
	return changed;
}
