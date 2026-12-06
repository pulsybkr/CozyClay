// Livelier camera moves for the shot framing (framing.mjs): a crash zoom, a fast push-in on the punchline, a whip into the
// subject, a swing round them, a creeping push and a handheld whose noise is baked into keys. Deterministic: the same shot
// id and length always make the same camera. Each returns { start?, mid: [{ t, framing }], end }, t being a share (0..1)
// of the shot; sync-scene.mjs turns those into camera keys.

function rng(seed) {
	let h = 2166136261;
	for (const ch of String(seed ?? "")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
	let a = h >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
	};
}

const lerp = (a, b, t) => a + (b - a) * t;
const round3 = (n) => Number(n.toFixed(3));

/** The shake of a camera held in the hands: small pushes in every axis, never the same twice in a row. */
function handheldKeys({ start, end, baseDist, frames, seed }) {
	const count = Math.max(2, Math.min(14, Math.round((frames || 48) / 6)));
	const next = rng(seed);
	const amp = Math.max(0.004, baseDist * 0.006);
	const mid = [];
	for (let i = 1; i < count; i += 1) {
		const t = i / count;
		const pos = {
			x: round3(lerp(start.pos.x, end.pos.x, t) + next() * amp),
			y: round3(Math.max(0.3, lerp(start.pos.y, end.pos.y, t) + next() * amp * 0.7)),
			z: round3(lerp(start.pos.z, end.pos.z, t) + next() * amp),
		};
		mid.push({ t, framing: { pos, yaw: Number((lerp(start.yaw, end.yaw, t) + next() * 0.004).toFixed(4)), pitch: Number((lerp(start.pitch, end.pitch, t) + next() * 0.003).toFixed(4)), fovDeg: start.fovDeg } });
	}
	return { mid, end };
}

/** null when `moveKey` is not a lively move. makeFraming(dist, azOffsetDeg, yDelta, fovDelta) is framing.mjs's own. */
export function livelyMove(moveKey, { makeFraming, baseDist, start, end, frames, seed }) {
	if (moveKey === "crash" || moveKey === "crashzoom") {
		// in a few frames, then a held, slightly closer frame: the camera lands on the face
		return { mid: [{ t: 0.16, framing: makeFraming(baseDist * 0.5, 0, 0, -6) }], end: makeFraming(baseDist * 0.46, 0, 0, -6) };
	}
	if (moveKey === "pushfast" || moveKey === "punchin") return { mid: [{ t: 0.55, framing: start }], end: makeFraming(baseDist * 0.62, 0, 0.02, -4) };
	if (moveKey === "creep") return { mid: [], end: makeFraming(baseDist * 0.93, 0, 0, -1) };
	if (moveKey === "whip" || moveKey === "whippan") {
		// swings in from the side and settles on the subject: the cut before it hides the start
		return { start: makeFraming(baseDist * 1.05, -55, 0, 0), mid: [{ t: 0.3, framing: makeFraming(baseDist, 0, 0, 0) }], end: makeFraming(baseDist * 0.98, 3, 0, 0) };
	}
	if (moveKey === "swingl" || moveKey === "swingr") return { mid: [], end: makeFraming(baseDist * 0.97, moveKey === "swingl" ? -38 : 38, 0.04, 0) };
	if (moveKey === "handheld") return handheldKeys({ start, end, baseDist, frames, seed });
	return null;
}
