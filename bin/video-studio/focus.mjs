// Cameras for the shots that frame a place or an object instead of a character (shot-kind.mjs: broll, insert). A shot's
// `focus` is a few words naming something of the set ("la façade de la banque", "le téléphone", "le lampadaire") or a
// point (focusAt { x, y, z }); resolveFocus finds it among the set's objects by name and answers the point to aim at,
// how big it is and which way it faces, so computeShotFraming puts the camera at the right distance for a phone or a
// building. seedFocusCameras re-aims those shots on the BUILT set (the plan's first sync had an empty set to read).
import { existsSync, readFileSync } from "node:fs";
import { withEpisodeLockSync, writeJsonAtomic } from "./episode-io.mjs";
import { episodePaths } from "./episode.mjs";
import { computeShotFraming } from "./framing.mjs";
import { isFocusShot } from "./shot-kind.mjs";
import { isWallLike } from "./set-quality.mjs";
import { clearFocusKeys } from "./focus-clear.mjs";
import { bodyCentre, measureSceneMeshes, meshBox } from "./mesh-geometry.mjs";

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const PRIMITIVES = new Set(["cube", "sphere", "capsule", "cylinder", "cone", "plane"]);
const norm = (text) => String(text ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const STOP = new Set(["the", "les", "des", "une", "dans", "sur", "avec", "pour", "from", "and", "that", "this", "cette", "leur", "ses", "son", "aux", "par"]);
const tokens = (text) => norm(text).split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP.has(t));
const singular = (token) => token.replace(/(x|s)$/, "");

/** The set's walls as floor boxes (a cube's pivot is its base centre; its turn widens the box it covers). */
export function wallBoxes(scene) {
	return (scene.objects ?? []).filter(isWallLike).map((o) => {
		const a = (num(o.rot) * Math.PI) / 180, hx = num(o.scaleX, 1) / 2, hz = num(o.scaleZ, 1) / 2;
		const ex = Math.abs(Math.cos(a)) * hx + Math.abs(Math.sin(a)) * hz, ez = Math.abs(Math.sin(a)) * hx + Math.abs(Math.cos(a)) * hz;
		const x = num(o.x), z = num(o.z);
		return { minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez };
	});
}

/** Size in metres of one scene object: a primitive's scale; an imported model its measured footprint and height (an
 *  18 cm headset is no 1.2 m object: an insert on it is a close-up); anything else (a sculpt) 1 m times its scale. */
function dims(o) {
	const fp = o.footprint, h = num(o.height, 0), box = meshBox(o);
	// a model measured from its file (mesh-geometry.mjs): its real width and depth, not a footprint the library may have guessed
	if (box && h > 0) return { x: box.width * num(o.scaleX, 1), y: h * num(o.scaleY, 1), z: box.depth * num(o.scaleZ, 1) };
	if (!PRIMITIVES.has(o.renderer) && h > 0 && num(fp?.width, 0) > 0 && num(fp?.depth, 0) > 0) {
		return { x: fp.width * num(o.scaleX, 1), y: h * num(o.scaleY, 1), z: fp.depth * num(o.scaleZ, 1) };
	}
	const own = PRIMITIVES.has(o.renderer) ? 1 : 1.2;
	return { x: num(o.scaleX, 1) * own, y: num(o.scaleY, 1) * own, z: num(o.scaleZ, 1) * own };
}

/** Ground, lights and hidden things are never what a shot is about. */
const framable = (o) => o && !o.hidden && o.renderer !== "light" && !((o.renderer === "plane" || num(o.scaleY, 1) <= 0.6) && Math.max(num(o.scaleX, 1), num(o.scaleZ, 1)) >= 12);

function boxOf(objects) {
	const lo = { x: Infinity, y: Infinity, z: Infinity }, hi = { x: -Infinity, y: -Infinity, z: -Infinity };
	for (const o of objects) {
		const d = dims(o), r = Math.max(d.x, d.z) / 2, at = bodyCentre(o);
		lo.x = Math.min(lo.x, at.x - r); hi.x = Math.max(hi.x, at.x + r);
		lo.z = Math.min(lo.z, at.z - r); hi.z = Math.max(hi.z, at.z + r);
		lo.y = Math.min(lo.y, num(o.y)); hi.y = Math.max(hi.y, num(o.y) + d.y);
	}
	return { lo, hi, centre: { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 }, extent: Math.max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z) };
}

/** The objects whose name shares the most words with the focus (all those tied at the top: "les maisons" is the whole row). */
function matches(objects, focus) {
	// a name said in full wins over shared words ("Joueur 2" is that extra, not the four "Joueur <n>")
	const exact = String(focus ?? "").trim().toLowerCase();
	const same = exact ? objects.filter((o) => String(o.name ?? "").trim().toLowerCase() === exact) : [];
	if (same.length) return same;
	const wanted = tokens(focus).map(singular);
	if (!wanted.length) return [];
	const scored = objects.map((o) => {
		const have = new Set(tokens(`${o.name ?? ""} ${o.id ?? ""}`).map(singular));
		return { o, score: wanted.filter((t) => have.has(t) || [...have].some((h) => h.length > 3 && (h.includes(t) || t.includes(h)))).length };
	});
	const best = Math.max(0, ...scored.map((s) => s.score));
	return best ? scored.filter((s) => s.score === best).map((s) => s.o) : [];
}

/**
 * resolveFocus(scene, shot) -> { target, groupSpan, facingDeg, extent, found } for a B-roll or insert shot.
 * An explicit focusAt wins; then the objects named by the focus; else the set as a whole (its middle and its spread).
 */
export function resolveFocus(scene, shot) {
	if (shot?.focusAt) return { target: { x: shot.focusAt.x, y: shot.focusAt.y, z: shot.focusAt.z }, groupSpan: 0, facingDeg: 0, extent: num(shot.focusSize, 3), found: true };
	const objects = (scene.objects ?? []).filter(framable);
	// a focus may name a character of the set (a B-roll on an extra: "Joueur 2"), taken as a standing body
	const bodies = (scene.stage?.characters ?? []).filter((c) => c && !c.hidden && c.subject).map((c) => ({
		id: c.id, name: c.subject, renderer: "cube", x: num(c.x), y: 0, z: num(c.z), rot: num(c.rot),
		scaleX: 0.5 * num(c.scale, 1), scaleY: 1.7 * num(c.scale, 1), scaleZ: 0.5 * num(c.scale, 1),
	}));
	const named = matches([...objects, ...bodies], shot?.focus);
	const group = named.length ? named : objects;
	if (!group.length) return { target: { x: 0, y: 1.2, z: 0 }, groupSpan: 0, facingDeg: 0, extent: num(shot?.focusSize, 6), found: false };
	const box = boxOf(group);
	const lookingAtOne = named.length === 1;
	const extent = num(shot?.focusSize, named.length ? Math.max(box.extent, 0.1) : Math.min(40, Math.max(6, box.extent * 0.6)));
	return {
		target: { x: box.centre.x, y: named.length ? box.centre.y : Math.min(2, Math.max(1.2, box.centre.y)), z: box.centre.z },
		groupSpan: 0, facingDeg: lookingAtOne ? num(named[0].rot) : 0, extent, found: named.length > 0,
		...(named.length ? { object: named[0], objects: named } : {}),
	};
}

/** The camera keys for a focus shot on its row (frames startFrame..endFrame), or null when the shot is not a focus shot.
 *  A solid piece of the set between the camera and the focus makes it try the nearby views (focus-clear.mjs); `report`
 *  ({ notes, changed }) collects what that told. */
export function focusCameraKeys(scene, shot, { startFrame, endFrame, aspect, report }) {
	if (!isFocusShot(shot)) return null;
	const found = resolveFocus(scene, shot), { target, groupSpan, facingDeg, extent } = found;
	const build = (view) => {
		const { start, end } = computeShotFraming({ size: shot.size, view, move: shot.move, target, aspect, groupSpan, facingDeg, focusExtent: extent, obstacles: wallBoxes(scene) });
		return start === end ? [{ frame: startFrame, framing: start }] : [{ frame: startFrame, framing: start }, { frame: endFrame, framing: end }];
	};
	return clearFocusKeys(scene, shot, found, build(shot.view), build, report);
}

/**
 * seedFocusCameras({ slug, rootDir, dry? }) -> { changed, seeded: [shot ids], notes? }: the saved project's B-roll and insert
 * shots re-aimed on their focus in the set as it now stands (the director calls it before a set's shoot step; dry: nothing written).
 */
export function seedFocusCameras({ slug, rootDir, dry = false }) {
	const paths = episodePaths(slug, { rootDir });
	return withEpisodeLockSync(paths, () => {
		if (!existsSync(paths.projectFile) || !existsSync(paths.timelineFile)) return { changed: false, seeded: [] };
	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const planned = new Map((timeline.shots ?? []).filter(isFocusShot).map((shot) => [shot.id, shot]));
	if (!planned.size) return { changed: false, seeded: [] };
	const project = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	measureSceneMeshes(project.scenes?.scenes, project.resources?.assets);
	const seeded = [], notes = [];
	for (const scene of project.scenes?.scenes ?? []) {
		for (const row of scene.shotDocument?.shots ?? []) {
			const shot = planned.get(row.id);
			if (!shot) continue;
			const report = {}, keys = focusCameraKeys(scene, shot, { startFrame: row.startFrame, endFrame: row.endFrame, aspect: timeline.aspect || "9:16", report });
			if (report.notes) notes.push(...report.notes.map((n) => `${row.id}: ${n}`));
			if (JSON.stringify(keys) === JSON.stringify(row.cameraKeys)) continue;
			row.cameraKeys = keys;
			seeded.push(row.id);
		}
	}
	if (seeded.length && !dry) writeJsonAtomic(paths.projectFile, project);
	return { changed: seeded.length > 0, seeded, ...(notes.length ? { notes } : {}) };
	});
}
