// Film-vocabulary camera framing math (9:16 portrait & 16:9 landscape, multi-character framing).
import { FRAMING_PIVOT_Y, shotAspectRatio } from "../../src/shot.js";
import { CAMERA_MOVE_TUNING, livelyMove } from "./camera-moves.mjs";

const SIZE_DISTANCES = Object.freeze({
	EWS: { dist: 7.5, fov: 50, targetY: 0 },
	WS: { dist: 4.8, fov: 45, targetY: -0.1 },
	MWS: { dist: 3.6, fov: 42, targetY: 0 },
	MS: { dist: 2.7, fov: 40, targetY: 0.05 },
	MCU: { dist: 1.95, fov: 36, targetY: 0.18 },
	CU: { dist: 1.45, fov: 34, targetY: 0.28 },
	ECU: { dist: 0.9, fov: 28, targetY: 0.34 },
});

// For a B-roll focus: [metres the size's lens shows at its distance on a person's framing, how many times the focus's own span the shot shows].
const FOCUS_SPAN = Object.freeze({ EWS: [7, 4], WS: [4, 2.5], MWS: [2.8, 1.8], MS: [2, 1.4], MCU: [1.3, 1.15], CU: [0.9, 1], ECU: [0.45, 0.8] });

const VIEW_ANGLES = Object.freeze({
	front: { azDeg: 0, yOffset: 0.15 },
	front34l: { azDeg: -35, yOffset: 0.15 },
	front34r: { azDeg: 35, yOffset: 0.15 },
	sidel: { azDeg: -85, yOffset: 0.15 },
	sider: { azDeg: 85, yOffset: 0.15 },
	side: { azDeg: 75, yOffset: 0.15 },
	back: { azDeg: 180, yOffset: 0.25 },
	back34l: { azDeg: -140, yOffset: 0.2 },
	back34r: { azDeg: 140, yOffset: 0.2 },
	low: { azDeg: 15, yOffset: -0.7 },
	high: { azDeg: -20, yOffset: 1.35 },
	overhead: { azDeg: 0, yOffset: 2.8, distScale: 0.6 },
});

export function normalizeSizeKey(raw) {
	const s = String(raw || "MS").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
	if (s === "ews" || s.includes("extreme wide") || s.includes("establishing")) return "EWS";
	if (s === "mws" || s.includes("medium wide") || s.includes("full shot") || s.includes("two shot")) return "MWS";
	if (s === "ws" || s.includes("wide")) return "WS";
	if (s === "ecu" || s.includes("extreme close")) return "ECU";
	if (s === "mcu" || s.includes("medium close")) return "MCU";
	if (s === "cu" || s.includes("close")) return "CU";
	return "MS";
}

export function normalizeViewKey(raw) {
	const v = String(raw || "front").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
	if (v.includes("overhead") || v.includes("bird") || v.includes("top")) return "overhead";
	if (v.includes("high")) return "high";
	if (v.includes("low") || v.includes("worm")) return "low";
	if (v.includes("ots") || v.includes("over the shoulder") || v.includes("rear three") || v.includes("back three") || v.includes("back 3/4") || v.includes("back34")) {
		return v.includes("left") || v.endsWith("l") ? "back34l" : "back34r";
	}
	if (v.includes("back") || v.includes("rear") || v.includes("behind")) return "back";
	if (v.includes("three quarter") || v.includes("3/4") || v.includes("34")) {
		return v.includes("left") || v.endsWith("l") ? "front34l" : "front34r";
	}
	if (v.includes("profile") || v.includes("side")) {
		return v.includes("left") || v.endsWith("l") ? "sidel" : "sider";
	}
	const compact = v.replace(/[^a-z0-9]/g, "");
	return Object.hasOwn(VIEW_ANGLES, compact) ? compact : "front";
}

/** The yaw and pitch (radians) that aim a camera at `pos` on `target`: yaw = atan2(-dx, -dz), the Studio's convention. */
export function lookAngles(pos, target) {
	const dx = target.x - pos.x;
	const dy = target.y - pos.y;
	const dz = target.z - pos.z;
	const horiz = Math.max(1e-5, Math.hypot(dx, dz));
	const yaw = Math.atan2(-dx, -dz);
	const pitch = Math.atan2(dy, horiz);
	return { yaw: Number(yaw.toFixed(4)), pitch: Number(pitch.toFixed(4)) };
}

const WALL_GAP = 0.25; // metres kept between the camera and the wall it would otherwise stand behind
const MIN_CAMERA_DIST = 0.6;

/** Where the segment from `a` to `b` (floor x/z) first enters an obstacle box, as a fraction of its length; null when it never does. */
function firstHit(a, b, boxes) {
	let best = null;
	for (const box of boxes) {
		let t0 = 0, t1 = 1, blocked = false;
		for (const [p, d, lo, hi] of [[a.x, b.x - a.x, box.minX, box.maxX], [a.z, b.z - a.z, box.minZ, box.maxZ]]) {
			if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) { blocked = true; break; } continue; }
			const ta = (lo - p) / d, tb = (hi - p) / d;
			t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
			if (t0 > t1) { blocked = true; break; }
		}
		if (!blocked && t0 > 0 && (best === null || t0 < best)) best = t0;
	}
	return best;
}

/**
 * The camera placer of a shot: makeFraming(wantDist, azOffsetDeg, yDelta, fovDelta) stands the camera wantDist from `aim` on
 * the floor at azRad + azOffsetDeg, baseY + yDelta high, aimed at `aim`, with a fovDeg + fovDelta lens. A wall of
 * `obstacles` between the aim and that spot, or within WALL_GAP behind it, brings the camera in front of it with a wider lens.
 * slope: the camera's height above the aim per metre it stands off on the floor; given, the camera moves along its line of
 * sight (aim.y + slope * distance + yDelta high) instead of at baseY + yDelta: a camera that looks down on its subject
 * more than across (an insert seen from above) comes closer by coming down, where a floor dolly would barely move it.
 */
export function framingMaker({ aim, azRad, baseY, fovDeg, obstacles = [], slope = null }) {
	return (wantDist, azOffsetDeg, yDelta, fovDelta = 0) => {
		const a = azRad + (azOffsetDeg * Math.PI) / 180;
		const probe = wantDist + WALL_GAP;
		const far = { x: aim.x + Math.sin(a) * probe, z: aim.z + Math.cos(a) * probe };
		const hit = obstacles.length ? firstHit(aim, far, obstacles) : null;
		// A wall between the subject and the camera: stand in front of it and widen the lens so the subject keeps its size.
		const dist = hit === null ? wantDist : Math.max(MIN_CAMERA_DIST, Math.min(wantDist, hit * probe - WALL_GAP));
		const wantFov = fovDeg + fovDelta;
		const fov = dist < wantDist ? Math.min(80, (2 * Math.atan(Math.tan((wantFov * Math.PI) / 360) * (wantDist / dist)) * 180) / Math.PI) : wantFov;
		const pos = {
			x: Number((aim.x + Math.sin(a) * dist).toFixed(3)),
			y: Number(Math.max(0.3, (slope === null ? baseY : aim.y + slope * dist) + yDelta).toFixed(3)),
			z: Number((aim.z + Math.cos(a) * dist).toFixed(3)),
		};
		const { yaw, pitch } = lookAngles(pos, aim);
		return { pos, yaw, pitch, fovDeg: Number(fov.toFixed(1)) };
	};
}

// The basic moves as offsets from the opening framing: [distance factor, azimuth degrees, height metres, lens degrees],
// scaled by CAMERA_MOVE_TUNING.gain (camera-moves.mjs).
const BASIC_MOVES = Object.freeze({
	push: [0.82, 0, 0, -2], dollyin: [0.82, 0, 0, -2], pull: [1.22, 0, 0.05, 2], dollyout: [1.22, 0, 0.05, 2],
	orbitl: [1, -18, 0, 0], panl: [1, -18, 0, 0], orbitr: [1, 18, 0, 0], panr: [1, 18, 0, 0],
	tiltup: [1, 0, 0.45, 0], craneup: [1, 0, 0.45, 0], tiltdown: [1, 0, -0.35, 0], cranedown: [1, 0, -0.35, 0],
	handheld: [0.96, 4, 0.06, 0],
});
// The moves round the subject: a framing set by hand is their middle (move-restore.mjs), the others start from it.
const CENTRED_MOVES = new Set(["orbitl", "orbitr", "panl", "panr", "tiltup", "tiltdown", "craneup", "cranedown"]);

/** A plan's move word as framing.mjs reads it ("Push-In" -> "pushin"). */
export const moveKeyOf = (move) => String(move || "static").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The keyed framings of `moveKey` from the framing `start` (made by makeFraming(baseDist, 0, 0, 0)): { start, end, mid? },
 * mid = [{ t, framing }], or null for a still camera. centred: `start` is the middle of a move round the subject.
 */
export function plannedMove(moveKey, { makeFraming, baseDist, start, frames = 0, seed = "", centred = false }) {
	const shape = BASIC_MOVES[moveKey];
	const offset = (share) => {
		const k = CAMERA_MOVE_TUNING.gain * share, [dist, az, y, fov] = shape;
		return makeFraming(baseDist * (1 + (dist - 1) * k), az * k, y * k, fov * k);
	};
	if (shape && centred && CENTRED_MOVES.has(moveKey)) return { start: offset(-0.5), mid: [{ t: 0.5, framing: start }], end: offset(0.5) };
	const end = shape ? offset(1) : start;
	const lively = livelyMove(moveKey, { makeFraming, baseDist, start, end, frames, seed });
	if (lively) return { start: lively.start ?? start, end: lively.end, mid: lively.mid };
	return shape ? { start, end } : null;
}

/**
 * Derive start and end CozyClay camera framings from film vocabulary (size, view, move).
 * facingDeg: the subject's yaw (0 faces +Z, positive toward +X), so "front" sees the face and "back" the back.
 * frames, seed: the shot's length and id (a handheld camera bakes its noise into keys from them).
 * Returns { start, end, mid? }: mid = [{ t, framing }] between them, t a share of the shot (camera-moves.mjs).
 * obstacles: floor boxes { minX, maxX, minZ, maxZ } (walls) the camera stays in front of: it moves closer and widens.
 * focusExtent: the metres a B-roll shot's focus spans (a phone 0.15, a building 12): the sizes are tuned on a 1.8 m person,
 * so the camera distance and the aim's offsets scale with it (a phone's ECU stands 0.3 m off, a building's WS 25 m).
 */
export function computeShotFraming({ size = "MS", view = "front", move = "static", target = { x: 0, y: FRAMING_PIVOT_Y, z: 0 }, aspect = "9:16", groupSpan = 0, facingDeg = 0, obstacles = [], focusExtent = 0, frames = 0, seed = "" } = {}) {
	const sizeKey = normalizeSizeKey(size);
	const viewKey = normalizeViewKey(view);
	const moveKey = moveKeyOf(move);
	const sz = SIZE_DISTANCES[sizeKey] ?? SIZE_DISTANCES.MS;
	const vw = VIEW_ANGLES[viewKey] ?? VIEW_ANGLES.front;

	const focusScale = focusExtent > 0 ? Math.max(0.1, Math.min(10, (focusExtent * FOCUS_SPAN[sizeKey][1]) / FOCUS_SPAN[sizeKey][0])) : 1;
	const aspectPull = shotAspectRatio(aspect) < 1 ? 1.18 : 1.0;
	const groupPull = groupSpan > 0.3 && ["EWS", "WS", "MWS", "MS"].includes(sizeKey) ? 1 + Math.min(0.45, groupSpan * 0.28) : 1.0;
	const baseDist = sz.dist * (vw.distScale ?? 1) * aspectPull * groupPull * focusScale;
	const azRad = ((vw.azDeg + (Number(facingDeg) || 0)) * Math.PI) / 180;
	const aim = { x: target.x, y: target.y + (sz.targetY ?? 0) * focusScale, z: target.z };
	const baseY = Math.max(0.35, aim.y + vw.yOffset * focusScale);
	const makeFraming = framingMaker({ aim, azRad, baseY, fovDeg: sz.fov, obstacles });
	const start = makeFraming(baseDist, 0, 0, 0);
	// every keyed framing, the arrival included, comes from makeFraming and so stands in front of the walls
	return plannedMove(moveKey, { makeFraming, baseDist, start, frames, seed }) ?? { start, end: start };
}
