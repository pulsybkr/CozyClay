// What a shot's camera really sees, measured (no judge): a grid of rays from the shot camera against the scene's meshes
// (their bounding boxes), each cell classed as a character, a prop, a floor, a bare wall or ceiling (shell) or the void (nothing
// hit: the studio's grey, the sky). The answer names where the empty places are, in the set's own coordinates, so the
// agent knows what to dress rather than being told "the frame is empty".
const COLS = 12, ROWS = 20;

// Runs in the page: [{ cls, d, x, z }] per ray, for the camera under the playhead (window.__cozyclay.shotCam).
const PROBE_EXPRESSION = `(() => {
	const cz = window.__cozyclay; let root = cz.rigA; while (root?.parent) root = root.parent;
	const cam = cz.shotCam; cam.updateMatrixWorld(true); root.updateMatrixWorld(true);
	const e = cam.matrixWorld.elements, o = [e[12], e[13], e[14]], t = Math.tan((cam.fov * Math.PI) / 360);
	const boxes = [];
	root.traverseVisible((m) => {
		if (!m.isMesh || !m.geometry || m.userData?.noInk || m.userData?.beautyOnly || !(m.layers.mask & 1) || m.userData?.isHelper) return;
		let skin = false, up = m;
		while (up) { if (up.userData?.ownStyle) skin = true; up = up.parent; }
		let box = null;
		try { if (m.isSkinnedMesh) { m.computeBoundingBox?.(); box = m.boundingBox; } else { m.geometry.boundingBox || m.geometry.computeBoundingBox(); box = m.geometry.boundingBox; } } catch { box = null; }
		if (!box || !Number.isFinite(box.min.x)) return;
		const inv = m.matrixWorld.clone().invert().elements, sc = m.matrixWorld.elements;
		const size = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z].map((v, i) => v * Math.hypot(sc[i * 4], sc[i * 4 + 1], sc[i * 4 + 2]));
		const big = Math.max(...size), thin = Math.min(...size);
		let names = "", n = m; while (n) { names += " " + (n.name || ""); n = n.parent; }
		const shell = !skin && (big > 6 || thin < 0.35 && big > 2.5 || /mur|wall|sol\\b|floor|plafond|ceiling|fond/i.test(names));
		boxes.push({ inv, box, name: names.trim().slice(-40), size, cls: skin ? "character" : shell ? "shell" : "prop" });
	});
	const local = (inv, p, w) => [0, 1, 2].map((r) => inv[r] * p[0] + inv[r + 4] * p[1] + inv[r + 8] * p[2] + (w ? inv[r + 12] : 0));
	const out = [];
	for (let j = 0; j < ${ROWS}; j++) for (let i = 0; i < ${COLS}; i++) {
		const x = ((i + 0.5) / ${COLS}) * 2 - 1, y = 1 - ((j + 0.5) / ${ROWS}) * 2;
		const dc = [x * t * cam.aspect, y * t, -1];
		const d = [0, 1, 2].map((r) => e[r] * dc[0] + e[r + 4] * dc[1] + e[r + 8] * dc[2]);
		const len = Math.hypot(...d); d[0] /= len; d[1] /= len; d[2] /= len;
		let best = Infinity, cls = "void";
		for (const b of boxes) {
			const lo = local(b.inv, o, true), ld = local(b.inv, d, false);
			let t0 = 0, t1 = Infinity;
			for (let a = 0; a < 3; a++) {
				const mn = [b.box.min.x, b.box.min.y, b.box.min.z][a], mx = [b.box.max.x, b.box.max.y, b.box.max.z][a];
				if (Math.abs(ld[a]) < 1e-9) { if (lo[a] < mn || lo[a] > mx) { t1 = -1; break; } continue; }
				let ta = (mn - lo[a]) / ld[a], tb = (mx - lo[a]) / ld[a]; if (ta > tb) [ta, tb] = [tb, ta];
				t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) break;
			}
			if (t1 >= t0 && t1 >= 0 && t0 < best) { best = t0; cls = b.cls; }
		}
		if (cls === "shell" && best !== Infinity && o[1] + d[1] * best < 0.3) cls = "floor";
		out.push({ cls, d: best === Infinity ? null : +best.toFixed(2), x: best === Infinity ? null : +(o[0] + d[0] * best).toFixed(1), z: best === Infinity ? null : +(o[2] + d[2] * best).toFixed(1) });
	}
	return { cam: [+o[0].toFixed(2), +o[1].toFixed(2), +o[2].toFixed(2)], rays: out };
})()`;

/** Shares of a probe's rays by class, and where the bare cells are: { void, shell, prop, character, bare: { x: [min,max], z: [min,max], meters } | null }. */
export function summarizeView(probe) {
	const rays = probe?.rays ?? [], n = rays.length || 1;
	const share = (cls) => rays.filter((r) => r.cls === cls).length / n;
	const bare = rays.filter((r) => r.cls === "shell" && r.x !== null);
	const span = (key) => (bare.length ? [Math.min(...bare.map((r) => r[key])), Math.max(...bare.map((r) => r[key]))] : null);
	const meters = bare.length ? bare.reduce((s, r) => s + r.d, 0) / bare.length : 0;
	return { void: share("void"), floor: share("floor"), shell: share("shell"), prop: share("prop"), character: share("character"), bare: bare.length ? { x: span("x"), z: span("z"), meters: Number(meters.toFixed(1)) } : null };
}

/** Sentences for the shots that look at too much nothing: bare shell or void above `limit` of the frame. */
export function viewFillIssues(views, { limit = 0.6 } = {}) {
	const issues = [];
	for (const { id, summary: s } of views) {
		const empty = s.void + s.shell;
		if (empty < limit) continue;
		const where = s.bare ? ` (mur nu autour de x ${s.bare.x[0]} à ${s.bare.x[1]}, z ${s.bare.z[0]} à ${s.bare.z[1]}, à ${s.bare.meters} m de la caméra)` : "";
		const what = s.void > 0.15 ? `${Math.round(s.void * 100)} % de vide (rien derrière : agrandis ou ferme le décor de ce côté)` : "surtout du mur nu";
		issues.push(`${id} regarde ${what}, ${Math.round(empty * 100)} % de l'image sans objet${where} : habille cette zone (meubles, objets, textures) ou recadre`);
	}
	return issues;
}

/** Probes each shot row of a saved scene at its middle frame in a headless Studio: [{ id, summary }]. */
export async function measureViews({ projectRaw, sceneId, rows, openStudio }) {
	const studio = await openStudio({});
	const views = [];
	try {
		await studio.openProject(projectRaw);
		await studio.switchScene(sceneId);
		for (const row of rows) {
			await studio.scrub(Math.round((row.startFrame + row.endFrame) / 2), 300);
			views.push({ id: row.id, summary: summarizeView(await studio.evaluate(PROBE_EXPRESSION)) });
		}
	} finally {
		await studio.close();
	}
	return views;
}
