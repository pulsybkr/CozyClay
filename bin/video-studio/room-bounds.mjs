// Where a closed set stops: the box of what was built in it (walls, floor slabs, furniture), and the cameras that sit
// outside it (a camera pushed back through a wall sees the void behind it, and a room far bigger than its action is
// empty between the cast and the walls). Measured on the saved scene; an open-air set has no walls, so none is checked.
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const GROUND = 30; // a flat slab wider than this (m) is the ground, not a room

/** { x: [min, max], z: [min, max] } of the visible objects of a scene, ground slabs left out; null when it has none. */
export function roomBox(scene) {
	const box = { x: [Infinity, -Infinity], z: [Infinity, -Infinity] };
	let n = 0;
	for (const o of scene?.objects ?? []) {
		if (o.hidden || o.renderer === "light") continue;
		const sx = o.renderer === "cube" ? Math.abs(num(o.scaleX, 1)) : 0, sz = o.renderer === "cube" ? Math.abs(num(o.scaleZ, 1)) : 0;
		if ((sx > GROUND || sz > GROUND) && Math.abs(num(o.scaleY, 1)) < 0.5) continue; // a thin wide slab is the ground
		box.x = [Math.min(box.x[0], num(o.x) - sx / 2), Math.max(box.x[1], num(o.x) + sx / 2)];
		box.z = [Math.min(box.z[0], num(o.z) - sz / 2), Math.max(box.z[1], num(o.z) + sz / 2)];
		n += 1;
	}
	return n >= 5 ? box : null;
}

/** Sentences for the cameras of a closed set that sit more than `margin` metres outside its walls, and for a room much wider than its cast. */
export function roomIssues(scene, rows, { margin = 0.3 } = {}) {
	const box = roomBox(scene);
	if (!box) return [];
	const issues = [], at = (p) => `x ${p.x.toFixed(1)}, z ${p.z.toFixed(1)}`;
	for (const row of rows) {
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
	for (const row of rows) for (const key of row.cameraKeys ?? []) if (key.framing?.pos) used.push(key.framing.pos);
	for (const c of scene?.stage?.characters ?? []) if (!c.hidden) used.push({ x: num(c.x), z: num(c.z) });
	if (used.length >= 4) {
		const span = (axis) => Math.max(...used.map((p) => p[axis])) - Math.min(...used.map((p) => p[axis]));
		const area = (box.x[1] - box.x[0]) * (box.z[1] - box.z[0]), used_ = Math.max(1, (span("x") + 3) * (span("z") + 3));
		if (area > used_ * 4) issues.push(`le décor fait ${(box.x[1] - box.x[0]).toFixed(0)} × ${(box.z[1] - box.z[0]).toFixed(0)} m mais l'action et les caméras n'en occupent qu'environ ${(span("x") + 3).toFixed(0)} × ${(span("z") + 3).toFixed(0)} m : resserre les murs sur l'action ou rapproche le mobilier, pour qu'il n'y ait pas de grands espaces vides entre les personnages et le fond`);
	}
	return issues;
}
