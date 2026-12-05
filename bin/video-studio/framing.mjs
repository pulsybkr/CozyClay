// Film-vocabulary camera framing math (9:16 portrait & 16:9 landscape, multi-character framing).
import { FRAMING_PIVOT_Y, shotAspectRatio } from "../../src/shot.js";

const SIZE_DISTANCES = Object.freeze({
	EWS: { dist: 7.5, fov: 50, targetY: 0 },
	WS: { dist: 4.8, fov: 45, targetY: -0.1 },
	MWS: { dist: 3.6, fov: 42, targetY: 0 },
	MS: { dist: 2.7, fov: 40, targetY: 0.05 },
	MCU: { dist: 1.95, fov: 36, targetY: 0.18 },
	CU: { dist: 1.45, fov: 34, targetY: 0.28 },
	ECU: { dist: 0.9, fov: 28, targetY: 0.34 },
});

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

function lookAngles(pos, target) {
	const dx = target.x - pos.x;
	const dy = target.y - pos.y;
	const dz = target.z - pos.z;
	const horiz = Math.max(1e-5, Math.hypot(dx, dz));
	const yaw = Math.atan2(-dx, -dz);
	const pitch = Math.atan2(dy, horiz);
	return { yaw: Number(yaw.toFixed(4)), pitch: Number(pitch.toFixed(4)) };
}

/** Derive start and end CozyClay camera framings from film vocabulary (size, view, move). */
export function computeShotFraming({ size = "MS", view = "front", move = "static", target = { x: 0, y: FRAMING_PIVOT_Y, z: 0 }, aspect = "9:16", groupSpan = 0 } = {}) {
	const sizeKey = normalizeSizeKey(size);
	const viewKey = normalizeViewKey(view);
	const moveKey = String(move || "static").toLowerCase().replace(/[^a-z0-9]/g, "");
	const sz = SIZE_DISTANCES[sizeKey] ?? SIZE_DISTANCES.MS;
	const vw = VIEW_ANGLES[viewKey] ?? VIEW_ANGLES.front;

	const aspectPull = shotAspectRatio(aspect) < 1 ? 1.18 : 1.0;
	const groupPull = groupSpan > 0.3 && ["EWS", "WS", "MWS", "MS"].includes(sizeKey) ? 1 + Math.min(0.45, groupSpan * 0.28) : 1.0;
	const baseDist = sz.dist * (vw.distScale ?? 1) * aspectPull * groupPull;
	const azRad = (vw.azDeg * Math.PI) / 180;
	const aim = { x: target.x, y: target.y + (sz.targetY ?? 0), z: target.z };
	const baseY = Math.max(0.35, aim.y + vw.yOffset);
	const makeFraming = (dist, azOffsetDeg, yDelta, fovDelta = 0) => {
		const a = azRad + (azOffsetDeg * Math.PI) / 180;
		const pos = {
			x: Number((aim.x + Math.sin(a) * dist).toFixed(3)),
			y: Number(Math.max(0.3, baseY + yDelta).toFixed(3)),
			z: Number((aim.z + Math.cos(a) * dist).toFixed(3)),
		};
		const { yaw, pitch } = lookAngles(pos, aim);
		return { pos, yaw, pitch, fovDeg: Number((sz.fov + fovDelta).toFixed(1)) };
	};

	const start = makeFraming(baseDist, 0, 0, 0);
	let end = start;
	if (moveKey === "push" || moveKey === "dollyin") end = makeFraming(baseDist * 0.82, 0, 0, -2);
	else if (moveKey === "pull" || moveKey === "dollyout") end = makeFraming(baseDist * 1.22, 0, 0.05, 2);
	else if (moveKey === "orbitl" || moveKey === "panl") end = makeFraming(baseDist, -18, 0, 0);
	else if (moveKey === "orbitr" || moveKey === "panr") end = makeFraming(baseDist, 18, 0, 0);
	else if (moveKey === "tiltup" || moveKey === "craneup") end = makeFraming(baseDist, 0, 0.45, 0);
	else if (moveKey === "tiltdown" || moveKey === "cranedown") end = makeFraming(baseDist, 0, -0.35, 0);
	else if (moveKey === "handheld") end = makeFraming(baseDist * 0.96, 4, 0.06, 0);
	return { start, end };
}
