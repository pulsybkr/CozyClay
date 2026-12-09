// Colour looks for timeline.grades: each is a function of its strength (0..1) giving ffmpeg colour filters (every one takes an
// `enable` timeline, `en`, so a look can cover part of a shot) and the jitter, in pixels of a 1080-wide frame, a look adds to
// the camera (a power that shakes the picture). Pure colour maths: the same at any resolution.
const f2 = (n) => Number(n.toFixed(3));
const mix = (a, b, s) => f2(a + (b - a) * s);
/** The flashback's vignette angle at full strength (ffmpeg: a larger angle is a darker edge; 0.45 takes about 14 % of a flat picture's light). */
const FLASHBACK_EDGE = 0.45;

const SEPIA = [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]];
function sepia(s, en) {
	const cells = SEPIA.flatMap((row, r) => row.map((v, c) => `${"rgb"[r]}${"rgb"[c]}=${mix(r === c ? 1 : 0, v, s)}`));
	return `colorchannelmixer=${cells.join(":")}${en}`;
}

/** Default master colour grade for ungraded 3D segments: slight saturation and contrast lift, no vignette. */
export function baseGradeFilter(strength = 1) {
	const s = Math.min(1, Math.max(0, Number(strength) || 0));
	return s > 0 ? `eq=saturation=${mix(1, 1.22, s)}:contrast=${mix(1, 1.06, s)}` : null;
}

export const GRADE_LOOKS = Object.freeze({
	// a power: drained, hard, cold in the shadows, and the picture shivers
	power: (s) => ({ jitter: f2(3 * s), filters: (en) => [`eq=saturation=${mix(1, 0.68, s)}:contrast=${mix(1, 1.14, s)}:brightness=${mix(0, -0.02, s)}${en}`, `colorbalance=bs=${mix(0, 0.1, s)}:bm=${mix(0, 0.06, s)}:rs=${mix(0, -0.04, s)}${en}`] }),
	// the turn: red in the lights, teal in the shadows
	turn: (s) => ({ jitter: 0, filters: (en) => [`colorbalance=rs=${mix(0, -0.1, s)}:bs=${mix(0, 0.12, s)}:rh=${mix(0, 0.16, s)}:bh=${mix(0, -0.1, s)}:gh=${mix(0, -0.03, s)}${en}`, `eq=contrast=${mix(1, 1.12, s)}:saturation=${mix(1, 1.12, s)}${en}`] }),
	night: (s) => ({ jitter: 0, filters: (en) => [`eq=brightness=${mix(0, -0.09, s)}:contrast=${mix(1, 1.05, s)}:saturation=${mix(1, 0.75, s)}${en}`, `colorbalance=bs=${mix(0, 0.14, s)}:bm=${mix(0, 0.1, s)}:rs=${mix(0, -0.07, s)}:rm=${mix(0, -0.04, s)}${en}`] }),
	// a memory: sepia, soft, and the only look that darkens the edges, lightly (none at strength 0, about -14 % of the light at 1)
	flashback: (s) => ({ jitter: 0, filters: (en) => [sepia(s, en), `eq=contrast=${mix(1, 0.94, s)}:brightness=${mix(0, 0.03, s)}${en}`, ...(s > 0 ? [`vignette=angle=${mix(0, FLASHBACK_EDGE, s)}${en}`] : [])] }),
	dread: (s) => ({ jitter: f2(1.2 * s), filters: (en) => [`eq=saturation=${mix(1, 0.58, s)}:contrast=${mix(1, 1.12, s)}:brightness=${mix(0, -0.05, s)}${en}`, `colorbalance=gm=${mix(0, 0.06, s)}:bm=${mix(0, 0.03, s)}${en}`] }),
	warm: (s) => ({ jitter: 0, filters: (en) => [`colorbalance=rs=${mix(0, 0.08, s)}:rm=${mix(0, 0.06, s)}:bs=${mix(0, -0.08, s)}:bm=${mix(0, -0.05, s)}${en}`, `eq=saturation=${mix(1, 1.12, s)}${en}`] }),
	cold: (s) => ({ jitter: 0, filters: (en) => [`colorbalance=rs=${mix(0, -0.08, s)}:rm=${mix(0, -0.05, s)}:bs=${mix(0, 0.1, s)}:bm=${mix(0, 0.06, s)}${en}`, `eq=saturation=${mix(1, 0.9, s)}${en}`] }),
	noir: (s) => ({ jitter: 0, filters: (en) => [`eq=saturation=${mix(1, 0, s)}:contrast=${mix(1, 1.22, s)}:brightness=${mix(0, -0.03, s)}${en}`] }),
	neon: (s) => ({ jitter: 0, filters: (en) => [`eq=saturation=${mix(1, 1.5, s)}:contrast=${mix(1, 1.1, s)}${en}`, `colorbalance=rs=${mix(0, 0.06, s)}:bs=${mix(0, 0.08, s)}${en}`] }),
});
