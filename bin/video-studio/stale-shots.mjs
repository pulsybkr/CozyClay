// Detect compiled shots (episodes/<slug>/motions/<shotId>.json) whose scene has changed since compilation.
// Each compiled shot snapshots `record.scene.props` (motion-shots.mjs). If a supporting prop or floor/rug under a
// character (e.g. an 18 cm rug replaced by a 1.2 cm rug, or a seat moved away) changed height by more than 2 cm,
// disappeared, or moved since the shot was compiled, the compiled track's feet/body will float or sink until the shot
// is recompiled with video_animate_shot.
import { floorSampler } from "./floor-height.mjs";
import { num } from "./shot-body.mjs";

export const STALE_HEIGHT_M = 0.02; // 2 cm height change on a supporting/under-character prop
const STALE_MOVE_M = 0.15; // 15 cm horizontal shift on an explicitly used support (sit/lie/stand)
const FOOTPRINT_MARGIN = 0.2;
const SUPPORT_ACTIONS = new Set(["sit", "lie", "stand", "step", "climb"]);
const SOLID_RENDERERS = new Set(["cube", "sphere", "capsule", "cylinder", "cone", "sculpt", "mesh", "plane"]);
const DEG = Math.PI / 180;
const round1 = (v) => Math.round(v * 10) / 10;
const round4 = (v) => Math.round(v * 10000) / 10000;
const cm1 = (m) => round1(m * 100);
const normId = (name) => String(name ?? "").trim().replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");

function objectBox(o) {
	const plane = o.renderer === "plane";
	const w = num(o.footprint?.width, plane ? 2 : 1) * num(o.scaleX, 1);
	const h = num(o.height, plane ? 0 : 1) * num(o.scaleY, 1);
	const d = num(o.footprint?.depth, plane ? 2 : 1) * num(o.scaleZ, 1);
	const y = num(o.y);
	return { x: num(o.x), y, z: num(o.z), w, h, d, top: round4(y + h), rot: num(o.rot) };
}

function pointInBox(px, pz, cx, cz, w, d, rotDeg, margin = 0) {
	const a = -rotDeg * DEG, dx = px - cx, dz = pz - cz;
	const lx = Math.abs(dx * Math.cos(a) + dz * Math.sin(a));
	const lz = Math.abs(-dx * Math.sin(a) + dz * Math.cos(a));
	return lx <= w / 2 + margin && lz <= d / 2 + margin;
}

const isWallOrCeiling = (w, h, d, base) => base >= 1.8 || (h >= 1.8 && Math.min(w, d) <= 0.35 && Math.max(w, d) >= 1.5);

/** Horizontal (x, z) spots visited by characters in `record` (start positions + walk destinations). */
function characterSpots(record) {
	const spots = [];
	for (const c of record?.scene?.characters ?? []) {
		if (Array.isArray(c?.at) && c.at.length >= 2) spots.push([num(c.at[0]), num(c.at[1])]);
	}
	for (const acts of Object.values(record?.spec ?? {})) {
		if (!Array.isArray(acts)) continue;
		for (const act of acts) {
			const to = act?.[2]?.to;
			if (Array.isArray(to) && to.length >= 2) spots.push([num(to[0]), num(to[1])]);
		}
	}
	return spots;
}

/** Prop ids explicitly used as a support surface by a character in `record.spec`. */
function usedSupportIds(record) {
	const ids = new Set();
	for (const acts of Object.values(record?.spec ?? {})) {
		if (!Array.isArray(acts)) continue;
		for (const act of acts) {
			if (SUPPORT_ACTIONS.has(act?.[1]) && typeof act?.[2]?.on === "string" && act[2].on) ids.add(act[2].on);
		}
	}
	return ids;
}

/** Lookup tables for the current scene's visible objects. */
function indexSceneObjects(scene) {
	const byKey = new Map();
	const lowSolids = [];
	for (const o of scene?.objects ?? []) {
		if (!o || o.hidden) continue;
		const box = objectBox(o);
		const entry = { object: o, box };
		for (const key of [o.id, o.name, normId(o.name), normId(o.id)]) {
			if (key && !byKey.has(key)) byKey.set(key, entry);
		}
		if (SOLID_RENDERERS.has(o.renderer) && !isWallOrCeiling(box.w, box.h, box.d, box.y) && box.y <= 0.15 && box.top <= 1.2) {
			lowSolids.push(entry);
		}
	}
	return { byKey, lowSolids };
}

/** Highest current supporting surface at (px, pz): floor (including rugs) or low solid object. */
function surfaceTopAt(px, pz, floorAt, lowSolids) {
	let best = floorAt(px, pz);
	for (const { box } of lowSolids) {
		if (pointInBox(px, pz, box.x, box.z, box.w, box.d, box.rot, 0.02)) best = Math.max(best, box.top);
	}
	return round4(best);
}

/**
 * staleShotIssues(scene, shotsWithMotion) -> { notes: string[], stale: object[] }
 * shotsWithMotion: [{ shotId?, shot?, row?, shotRow?, motion?, data? }]
 * Compares each compiled shot's snapshotted `scene.props` against the current scene and signals shots that need
 * recompilation with video_animate_shot.
 */
export function staleShotIssues(scene, shotsWithMotion = []) {
	const notes = [], stale = [];
	if (!scene || !Array.isArray(shotsWithMotion) || !shotsWithMotion.length) return { notes, stale };

	const { byKey, lowSolids } = indexSceneObjects(scene);
	const floorAt = floorSampler(scene);

	for (const item of shotsWithMotion) {
		const record = item?.motion ?? item?.data;
		if (!record?.scene?.props?.length) continue;
		const shotId = item?.shotId ?? item?.shot?.id ?? item?.row?.id ?? item?.shotRow?.id ?? record.shotId ?? "?";
		const spots = characterSpots(record);
		const usedSupports = usedSupportIds(record);
		const shotChanges = [];

		for (const oldP of record.scene.props) {
			if (!oldP || oldP.hollow || !Array.isArray(oldP.at) || !Array.isArray(oldP.size)) continue;
			const [w, h, d] = oldP.size.map((v) => num(v));
			const [cx, cy, cz] = oldP.at.map((v) => num(v));
			const turn = num(oldP.turn), oldBase = round4(cy - h / 2), oldTop = round4(cy + h / 2);
			if (isWallOrCeiling(w, h, d, oldBase)) continue;

			const used = usedSupports.has(oldP.id);
			const underSpot = oldBase <= 0.15 && oldTop <= 1.2
				? spots.find(([px, pz]) => pointInBox(px, pz, cx, cz, w, d, turn, FOOTPRINT_MARGIN)) ?? null
				: null;
			if (!used && !underSpot) continue;

			const hit = byKey.get(oldP.id) ?? byKey.get(normId(oldP.id)) ?? null;
			if (!hit) {
				const [px, pz] = underSpot ?? [cx, cz];
				const nowTop = surfaceTopAt(px, pz, floorAt, lowSolids);
				const dh = round4(Math.abs(oldTop - nowTop));
				if (dh > STALE_HEIGHT_M || used) {
					stale.push({ shotId, propId: oldP.id, reason: "removed", oldTopY: oldTop, newTopY: nowTop, deltaM: dh });
					shotChanges.push(`« ${oldP.id} » (${cm1(oldTop)} cm) a disparu${nowTop > 0.001 ? `, surface actuelle à ${cm1(nowTop)} cm` : ""}`);
				}
				continue;
			}

			const dh = round4(Math.abs(hit.box.top - oldTop));
			if (dh > STALE_HEIGHT_M) {
				stale.push({ shotId, propId: oldP.id, reason: "height_changed", oldTopY: oldTop, newTopY: hit.box.top, deltaM: dh });
				shotChanges.push(`« ${oldP.id} » passé de ${cm1(oldTop)} cm à ${cm1(hit.box.top)} cm`);
				continue;
			}

			const dxz = round4(Math.hypot(hit.box.x - cx, hit.box.z - cz));
			if (used && dxz > STALE_MOVE_M) {
				stale.push({ shotId, propId: oldP.id, reason: "moved", oldTopY: oldTop, newTopY: hit.box.top, deltaM: dxz });
				shotChanges.push(`« ${oldP.id} » déplacé de ${cm1(dxz)} cm`);
			}
		}

		if (shotChanges.length) {
			notes.push(`${shotId} : plan compilé sur un décor modifié (${shotChanges.join(" ; ")}) : recompile ce plan avec video_animate_shot`);
		}
	}

	return { notes, stale };
}
