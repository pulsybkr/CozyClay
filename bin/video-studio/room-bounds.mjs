// Where a closed set stops: the box of what was built in it (walls, sculpted room shells, floor slabs, furniture),
// the cameras that sit outside it (a camera pushed back through a wall sees the void behind it), and an interior far
// larger than what its cameras and action use. Measured on the saved scene; an open-air set has no walls, so it is exempt.
import { isOpenAir } from "./open-air.mjs";

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const DEG = Math.PI / 180;
const GROUND = 30; // a flat slab wider than this (m) is the ground, not a room
const MIN_OVERSIZED_AREA = 40; // m²: tight/small rooms below this are not flagged as oversized
const MAX_UNSEEN_SHARE = 0.45; // seen floor share below which an oversized interior with deep dead space behind a camera triggers
const MAX_BACK_DIST = 3.5; // metres behind a camera to the wall behind it
const MIN_ENV_SHARE = 0.4; // action + cameras envelope share of the room floor
const MIN_EXCESS_MARGIN = 2.5; // metres of unused wall margin beyond the outermost camera/character
const DEAD_STRIP_AREA = 60; // m²: large interior with > 5 m dead strip on one side
const DEAD_STRIP_MARGIN = 5;

const isWallPart = (sx, sy, sz) => sy >= 1.8 && Math.min(sx, sz) <= 0.35 && Math.max(sx, sz) >= 1.5;
const isWallCube = (o) => o?.renderer === "cube" && isWallPart(Math.abs(num(o.scaleX, 1)), Math.abs(num(o.scaleY, 1)), Math.abs(num(o.scaleZ, 1)));

/** True for a sculpted room shell (two or more wall-sized box parts in its recipe). */
export function isSculptShell(o) {
	const parts = o?.recipe?.parts;
	if (!Array.isArray(parts)) return false;
	let walls = 0;
	for (const p of parts) {
		if (p?.shape === "box" && Array.isArray(p.size) && isWallPart(Math.abs(num(p.size[0])), Math.abs(num(p.size[1])), Math.abs(num(p.size[2])))) walls += 1;
	}
	return walls >= 2;
}

const wallCountOf = (scene) => (scene?.objects ?? []).reduce((n, o) => n + (o?.hidden ? 0 : isWallCube(o) ? 1 : isSculptShell(o) ? 4 : 0), 0);

/** { x: [min, max], z: [min, max] } of the visible objects of a scene, ground slabs left out; null when it has none. */
export function roomBox(scene) {
	const box = { x: [Infinity, -Infinity], z: [Infinity, -Infinity] };
	const grow = (x0, x1, z0, z1) => {
		box.x = [Math.min(box.x[0], x0), Math.max(box.x[1], x1)];
		box.z = [Math.min(box.z[0], z0), Math.max(box.z[1], z1)];
	};
	let n = 0;
	for (const o of scene?.objects ?? []) {
		if (o.hidden || o.renderer === "light") continue;
		if (o.renderer === "cube") {
			const sx = Math.abs(num(o.scaleX, 1)), sz = Math.abs(num(o.scaleZ, 1));
			if ((sx > GROUND || sz > GROUND) && Math.abs(num(o.scaleY, 1)) < 0.5) continue; // a thin wide slab is the ground
			grow(num(o.x) - sx / 2, num(o.x) + sx / 2, num(o.z) - sz / 2, num(o.z) + sz / 2);
			n += 1;
		} else if (isSculptShell(o)) {
			const yaw = num(o.rot) * DEG, cos = Math.cos(yaw), sin = Math.sin(yaw);
			const kx = Math.abs(num(o.scaleX, 1)), kz = Math.abs(num(o.scaleZ, 1));
			for (const p of o.recipe.parts) {
				if (p?.shape !== "box" || !Array.isArray(p.size) || !Array.isArray(p.position)) continue;
				const sx = Math.abs(num(p.size[0])) * kx, sz = Math.abs(num(p.size[2])) * kz;
				const px = num(p.position[0]) * kx, pz = num(p.position[2]) * kz;
				const cx = num(o.x) + px * cos + pz * sin, cz = num(o.z) - px * sin + pz * cos;
				const ex = (Math.abs(cos) * sx + Math.abs(sin) * sz) / 2, ez = (Math.abs(sin) * sx + Math.abs(cos) * sz) / 2;
				grow(cx - ex, cx + ex, cz - ez, cz + ez);
			}
			n += 4;
		} else {
			grow(num(o.x), num(o.x), num(o.z), num(o.z));
			n += 1;
		}
	}
	return n >= 5 ? box : null;
}

/** Camera frustum basis for every shot key that carries pos and yaw (Studio yaw/pitch convention). */
export function cameraFrustums(rows, { aspect = 9 / 16 } = {}) {
	const cams = [];
	for (const row of rows ?? []) {
		for (const key of row.cameraKeys ?? []) {
			const c = key.framing;
			if (!c?.pos || c.yaw == null) continue;
			const yaw = num(c.yaw), pitch = num(c.pitch);
			const f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
			const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
			const u = [Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)];
			const tanV = Math.tan((num(c.fovDeg, 50) * Math.PI) / 360);
			cams.push({ id: row.id, pos: c.pos, f, r, u, tanV, tanH: tanV * aspect });
		}
	}
	return cams;
}

function inFrustum(c, x, y, z) {
	const vx = x - num(c.pos.x), vy = y - num(c.pos.y), vz = z - num(c.pos.z);
	const d = vx * c.f[0] + vy * c.f[1] + vz * c.f[2];
	if (d <= 0.2) return false;
	return Math.abs(vx * c.r[0] + vy * c.r[1] + vz * c.r[2]) <= d * c.tanH && Math.abs(vx * c.u[0] + vy * c.u[1] + vz * c.u[2]) <= d * c.tanV;
}

/** Sample the floor of `box` against camera frustums: share of floor seen, seen area (m²), max distance behind any camera, and point visibility test. */
export function seenFloor(box, cams) {
	const bw = box.x[1] - box.x[0], bd = box.z[1] - box.z[0], area = bw * bd;
	const nx = Math.max(4, Math.min(32, Math.round(bw / 0.5))), nz = Math.max(4, Math.min(32, Math.round(bd / 0.5)));
	let seen = 0;
	for (let ix = 0; ix < nx; ix += 1) {
		const x = box.x[0] + ((ix + 0.5) / nx) * bw;
		for (let iz = 0; iz < nz; iz += 1) {
			const z = box.z[0] + ((iz + 0.5) / nz) * bd;
			if (cams.some((c) => inFrustum(c, x, 0.05, z))) seen += 1;
		}
	}
	let maxBack = 0;
	for (const c of cams) {
		const px = num(c.pos.x), pz = num(c.pos.z);
		if (px < box.x[0] || px > box.x[1] || pz < box.z[0] || pz > box.z[1]) continue;
		const bx = -c.f[0], bz = -c.f[2], bl = Math.hypot(bx, bz);
		if (bl <= 0.1) continue;
		const dx = bx / bl, dz = bz / bl;
		let t = Infinity;
		if (dx > 1e-4) t = Math.min(t, (box.x[1] - px) / dx);
		else if (dx < -1e-4) t = Math.min(t, (box.x[0] - px) / dx);
		if (dz > 1e-4) t = Math.min(t, (box.z[1] - pz) / dz);
		else if (dz < -1e-4) t = Math.min(t, (box.z[0] - pz) / dz);
		if (Number.isFinite(t) && t > maxBack) maxBack = t;
	}
	const seenShare = seen / (nx * nz);
	return { seenShare, seenArea: seenShare * area, maxBack, sees: (x, y, z) => cams.some((c) => inFrustum(c, x, y, z)) };
}

/** Sentences for cameras outside a closed set's walls, and for an interior far larger than what its shots and cast use (open-air sets exempt). */
export function roomIssues(scene, rows = scene?.shotDocument?.shots ?? [], { margin = 0.3, open = null, aspect = 9 / 16 } = {}) {
	const walls = wallCountOf(scene);
	if (open === true || walls < 2 || isOpenAir(scene, { open, wallCount: walls })) return [];
	const box = roomBox(scene);
	if (!box) return [];
	const issues = [], at = (p) => `x ${num(p.x).toFixed(1)}, z ${num(p.z).toFixed(1)}`;
	for (const row of rows ?? []) {
		for (const key of row.cameraKeys ?? []) {
			const p = key.framing?.pos;
			if (!p) continue;
			if (p.x < box.x[0] - margin || p.x > box.x[1] + margin || p.z < box.z[0] - margin || p.z > box.z[1] + margin) {
				issues.push(`${row.id} : la caméra (${at(p)}) est hors du décor (x ${box.x[0].toFixed(1)} à ${box.x[1].toFixed(1)}, z ${box.z[0].toFixed(1)} à ${box.z[1].toFixed(1)}) : elle voit le vide derrière le mur ; avance-la dans la pièce ou agrandis le décor de ce côté`);
				break;
			}
		}
	}
	const used = [];
	for (const row of rows ?? []) for (const key of row.cameraKeys ?? []) if (key.framing?.pos) used.push(key.framing.pos);
	for (const c of scene?.stage?.characters ?? []) if (!c.hidden) used.push({ x: num(c.x), z: num(c.z) });
	const bw = box.x[1] - box.x[0], bd = box.z[1] - box.z[0], area = bw * bd;
	if (used.length >= 4 && area > MIN_OVERSIZED_AREA) {
		const xs = used.map((p) => num(p.x)), zs = used.map((p) => num(p.z));
		const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
		const spanX = maxX - minX, spanZ = maxZ - minZ, envShare = (spanX * spanZ) / area;
		const maxExcess = Math.max(minX - box.x[0], box.x[1] - maxX, minZ - box.z[0], box.z[1] - maxZ);
		const cams = cameraFrustums(rows, { aspect });
		const vis = cams.length ? seenFloor(box, cams) : null;
		const unseenOversized = Boolean(vis && vis.seenShare < MAX_UNSEEN_SHARE && vis.maxBack > MAX_BACK_DIST);
		const tinyEnvelope = envShare < MIN_ENV_SHARE && maxExcess > MIN_EXCESS_MARGIN;
		const deadStrip = area > DEAD_STRIP_AREA && maxExcess > DEAD_STRIP_MARGIN;
		if (unseenOversized || tinyEnvelope || deadStrip) {
			const detail = vis ? ` (sol vu ${Math.round(vis.seenShare * 100)} %, enveloppe ${Math.round(envShare * 100)} %)` : ` (enveloppe ${Math.round(envShare * 100)} %)`;
			issues.push(`le décor fait ${bw.toFixed(0)} × ${bd.toFixed(0)} m (${Math.round(area)} m²)${detail} mais l'action et les caméras n'en occupent qu'environ ${Math.max(1, spanX + 2).toFixed(0)} × ${Math.max(1, spanZ + 2).toFixed(0)} m : resserre d'abord les murs sur l'action et le plan le plus large (en gardant ~1,1 m derrière les caméras), puis rapproche le mobilier`);
		}
	}
	return issues;
}
