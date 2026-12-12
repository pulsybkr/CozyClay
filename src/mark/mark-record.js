/**
 * The `object.mark` record: a flat mark laid on a still surface (a puddle on the floor, a stain on a wall, a scratch
 * on a car door, a splash on a table). Pure data and clamps, shared by the object store, the set dressing and the
 * renderer (mark-object.jsx).
 *
 * The record's x/y/z is the point on the surface, its rotX/rotZ lay the mark flat on that surface (markPose turns a
 * surface normal into them), `color` is the paint. The shape is drawn from `shape` and `seed` alone, so the same
 * record always gives the same outline. `size` is the longest extent in metres; `grow` makes the mark spread from
 * nothing to its size between two frames of the scene (the same frame numbers as a shot's startFrame/endFrame).
 */
export const MARK_KIND = "mark";
export const MARK_SHAPES = Object.freeze(["puddle", "stain", "trace", "scratch", "splash"]);
/** Paint when none is given. */
export const MARK_COLORS = Object.freeze({ puddle: "#5d7f99", stain: "#4a3a2e", trace: "#3b3b3b", scratch: "#d8d3c6", splash: "#7a3b1d" });
/** The mark floats this far (m) above its surface along the normal, and is this thick for the box and the pick. */
export const MARK_LIFT = 0.002;
const MARK_THICKNESS = 0.003;
const SIZE = [0.02, 8], ASPECT_DEFAULT = { puddle: 0.85 };

export const MARK_ENTRY = { kind: MARK_KIND, label: "Mark", group: "Marks", footprint: { width: 0.5, depth: 0.5 }, height: MARK_THICKNESS, color: MARK_COLORS.stain };

const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : fallback);
const clampTo = ([min, max], value, fallback) => Math.min(max, Math.max(min, num(value, fallback)));

/** The stored mark: every field present and repaired. `grow` is null (always there) or { from, over } in whole frames. */
export function normalizeMark(value) {
	const given = value && typeof value === "object" && !Array.isArray(value) ? value : {};
	const shape = MARK_SHAPES.includes(given.shape) ? given.shape : "stain";
	const growing = given.grow && typeof given.grow === "object" && !Array.isArray(given.grow);
	return {
		shape,
		seed: Math.abs(Math.trunc(num(given.seed, 1))) % 2147483647,
		size: clampTo(SIZE, given.size, 0.5),
		aspect: clampTo([0.1, 1], given.aspect, ASPECT_DEFAULT[shape] ?? 1),
		turn: ((num(given.turn, 0) % 360) + 360) % 360,
		grow: growing ? { from: Math.max(0, Math.round(num(given.grow.from, 0))), over: Math.max(0, Math.round(num(given.grow.over, 0))) } : null,
	};
}

/** The fields a mark carries (none for any other renderer): the repaired mark and its flat box. */
export function markFields(record) {
	if (record?.renderer !== MARK_KIND) return {};
	const mark = normalizeMark(record.mark);
	return { mark, footprint: { width: mark.size, depth: Number((mark.size * mark.aspect).toFixed(4)) }, height: MARK_THICKNESS, supportY: 0 };
}

/** An update patch's `mark` merged over the record's own and re-measured, or nothing when the mark does not change. */
export function markPatch(object, patch) {
	if (object?.renderer !== MARK_KIND || !patch?.mark || typeof patch.mark !== "object") return {};
	const fields = markFields({ renderer: MARK_KIND, mark: { ...object.mark, ...patch.mark } });
	return JSON.stringify(fields.mark) === JSON.stringify(object.mark) ? {} : fields;
}

/** How much of its size the mark has at `frame`: 1 with no growth, 0 before `from`, then an eased rise over `over` frames. */
export function markGrowthAt(mark, frame) {
	if (!mark?.grow) return 1;
	const { from, over } = mark.grow;
	if (frame < from) return 0;
	if (over <= 0 || frame >= from + over) return 1;
	const t = (frame - from) / over;
	return t * t * (3 - 2 * t);
}

/**
 * The rotX/rotZ (degrees, the Studio's XYZ order) that turn a mark's up axis onto the surface normal `n` (any length):
 * [0, 1, 0] a floor, [0, 0, 1] a wall facing the camera's side, [1, 0, 0] a wall facing +x. In-plane spin is the mark's `turn`.
 */
export function markPose(n) {
	const [x, y, z] = [num(n?.[0], 0), num(n?.[1], 1), num(n?.[2], 0)];
	const length = Math.hypot(x, y, z) || 1;
	const [nx, ny, nz] = [x / length, y / length, z / length];
	const rotZ = Math.asin(Math.max(-1, Math.min(1, -nx)));
	const rotX = Math.cos(rotZ) < 1e-6 ? 0 : Math.atan2(nz, ny);
	return { rotX: Number(((rotX * 180) / Math.PI).toFixed(3)), rotZ: Number(((rotZ * 180) / Math.PI).toFixed(3)) };
}
