/**
 * The `screen` field of a scene record: what the Studio draws on the face of a record that stands for a screen (a TV, a laptop,
 * a phone held in a hand), by frame of the scene: [{ from, to, t0, dt, props, face? }]. The shot's overlay of type "screen" with
 * `on` (bin/video-studio/screen-feed.mjs writes it at render time) says what to show; `props` are that overlay's own (device,
 * view, lines...), drawn by the same pure code as the flat overlay (overlay-screen.mjs). From frame `from` to `to` (scene
 * frames, both included) the clock of the screen is t0 + (frame - from) * dt, in the overlay's 24 fps units.
 */
const MAX_SCREEN_ENTRIES = 40;
const MAX_SCREEN_FRAMES = 720;
const MAX_PROPS_CHARS = 6000;
const FACES = ["+z", "-z", "+x", "-x", "+y", "-y"];

const whole = (value) => (Number.isFinite(Number(value)) && Number(value) >= 0 ? Math.round(Number(value)) : null);

/** The feed repaired: well-formed entries only, in order, at most MAX_SCREEN_ENTRIES; null when nothing is left. */
export function normalizeScreenFeed(raw) {
	if (!Array.isArray(raw)) return null;
	const out = [];
	for (const entry of raw) {
		if (!entry || typeof entry !== "object" || !entry.props || typeof entry.props !== "object" || Array.isArray(entry.props)) continue;
		const from = whole(entry.from), to = whole(entry.to), t0 = Number(entry.t0), dt = Number(entry.dt ?? 1);
		if (from === null || to === null || to < from || to - from >= MAX_SCREEN_FRAMES || !Number.isFinite(t0) || !Number.isFinite(dt)) continue;
		if (JSON.stringify(entry.props).length > MAX_PROPS_CHARS) continue;
		out.push({ from, to, t0, dt, props: entry.props, ...(FACES.includes(entry.face) ? { face: entry.face } : {}) });
		if (out.length >= MAX_SCREEN_ENTRIES) break;
	}
	return out.length ? out : null;
}

/** The fields a normalized record carries for its screen. */
export function screenFields(record) {
	const screen = normalizeScreenFeed(record?.screen);
	return screen ? { screen } : {};
}
