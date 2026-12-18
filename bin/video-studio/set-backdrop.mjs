// A belt of tall, far things round the acted area of an open-air set, laid by video_dress_set { backdrop } in one call:
// buildings (a body and window bands), trees (a trunk and a crown), stands (steps and a back wall), a fence (posts and
// panels) or hills (wide cones), unevenly spaced, of varied heights, beyond every camera and character. Built of plain
// primitives, with no network call, so it works offline; library models (asset_library_kit) go in front of it. Every
// piece has an id starting with BACKDROP_PREFIX (set-quality.mjs): never counted as a prop, never a "bare block" insert
// (primitive-focus.mjs), and a new backdrop call replaces the whole belt. The horizon each camera sees is measured by
// horizon-check.mjs.
import { objectSize } from "../../src/object-size.js";
import { createSceneObject } from "../../src/scene-objects.js";
import { BACKDROP_PREFIX } from "./set-quality.mjs";

const BACKDROP_KINDS = ["buildings", "trees", "stands", "fence", "hills"];
const BACKDROP_SIDES = ["+x", "-x", "+z", "-z"];
export const BACKDROP_HELP = "backdrop (open-air sets): { kind: \"buildings\" | \"trees\" | \"stands\" | \"fence\" | \"hills\", sides?: [\"+x\", \"-x\", \"+z\", \"-z\"] (default all four), distance?: metres from the acted area (default 30, kept beyond every camera and character), seed? } or an array of them (one kind per side); lays a belt of tall, far, unevenly spaced pieces of varied heights (ids backdrop-..., never props) that closes the horizon of every wide shot; a new backdrop call replaces the whole belt, backdrop: false removes it.";
const DEFAULT_DISTANCE = 30, MIN_DISTANCE = 12, MAX_DISTANCE = 120, CLEAR = 8; // metres; CLEAR: kept between the belt and the farthest camera or character
const LOOK = {
	buildings: { colors: ["#d9c7a7", "#b5654a", "#9aa7b4", "#e8dcc4", "#c98f6b", "#8c8f94"], material: "concrete" },
	trees: { colors: ["#4f7f3a", "#3f6b33", "#6a8f3c", "#587a2e"], material: "foliage" },
	stands: { colors: ["#c0c4c8", "#2f5fa8", "#c23b32", "#e3b23c"], material: "concrete" },
	fence: { colors: ["#3c5a46", "#4a4f55"], material: "metal" },
	hills: { colors: ["#6f8f4e", "#7d9a5a", "#5f7f45"], material: "foliage" },
};

/** A small seeded generator, so the same call lays the same belt. */
function random(seedText) {
	let h = 2166136261;
	for (const ch of String(seedText)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
	return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function piece(scene, kind, { id, name, x, y = 0, z, rot = 0, size: [sx, sy, sz], color, material }) {
	const obj = createSceneObject(kind, scene.objects, { x, z, rot });
	if (!obj) return null;
	Object.assign(obj, { id, name, y, scaleX: sx, scaleY: sy, scaleZ: sz, color, material });
	scene.objects.push(obj);
	return obj;
}

/** Where the picture is taken and played: the cameras and the visible characters, as [{ x, z }]. */
function watched(scene) {
	const points = (scene.stage?.characters ?? []).filter((c) => !c.hidden).map((c) => ({ x: Number(c.x) || 0, z: Number(c.z) || 0 }));
	for (const shot of scene.shotDocument?.shots ?? []) for (const key of shot.cameraKeys ?? []) if (key.framing?.pos) points.push({ x: Number(key.framing.pos.x) || 0, z: Number(key.framing.pos.z) || 0 });
	return points.length ? points : [{ x: 0, z: 0 }];
}

// One unit of the belt, in the side's frame: `along` runs with the belt, `out` points away from the acted area
// (place(along, out) gives world x, z), rot faces the acted area. Returns the unit's width along the belt.
const BUILD = {
	buildings(add, rnd, at, color) {
		const w = 6 + rnd() * 8, d = 6 + rnd() * 4, h = 8 + rnd() * 16;
		add("cube", "", "immeuble", at(0, d / 2), [w, h, d], color);
		for (let f = 1; f <= Math.min(5, Math.floor(h / 3) - 1); f += 1) add("cube", `-band${f}`, "fenêtres", at(0, -0.04), [w * 0.86, 0.7, 0.08], "#2f3a46", 3 * f - 0.9, "glass");
		return w;
	},
	trees(add, rnd, at, color) {
		const trunk = 2 + rnd() * 2, crown = 3 + rnd() * 3.5, out = (rnd() - 0.5) * 6;
		add("cylinder", "-trunk", "tronc", at(0, out), [0.5, trunk + crown * 0.3, 0.5], "#6b4a2f", 0, "wood");
		add("sphere", "", "arbre", at(0, out), [crown, crown * (0.9 + rnd() * 0.4), crown], color, trunk);
		return crown * 0.6 + rnd() * 4;
	},
	stands(add, rnd, at, color) {
		const w = 10 + rnd() * 8, steps = 4 + Math.floor(rnd() * 3);
		for (let s = 0; s < steps; s += 1) add("cube", `-step${s}`, "gradin", at(0, s + 0.5), [w, 0.8 * (s + 1), 1], s % 2 ? color : "#c0c4c8");
		add("cube", "-back", "mur des gradins", at(0, steps + 0.15), [w, 0.8 * steps + 2.5, 0.3], "#8c8f94");
		return w + 1 + rnd() * 3;
	},
	fence(add, rnd, at, color) {
		const w = 6, h = 2.6 + rnd() * 1.2;
		add("cube", "", "clôture", at(0, 0), [w, h, 0.06], color);
		add("cylinder", "-post", "poteau", at(-w / 2, 0), [0.1, h + 0.1, 0.1], "#3a3d42");
		return w;
	},
	hills(add, rnd, at, color) {
		const w = 30 + rnd() * 30, h = 8 + rnd() * 12;
		add("cone", "", "colline", at(0, w * 0.3), [w, h, w * 0.7], color);
		return w * 0.7;
	},
};

/** The specs a backdrop option asks for: [{ kind, sides, distance, seed }] (an unknown kind is said in notes). */
function specsOf(raw, notes) {
	const list = Array.isArray(raw) ? raw : [raw === true ? {} : raw];
	return list.filter((s) => s && typeof s === "object").flatMap((s) => {
		const kind = BACKDROP_KINDS.includes(s.kind) ? s.kind : "buildings";
		if (s.kind != null && s.kind !== kind) notes.push(`backdrop.kind "${s.kind}" inconnu : ${kind} posé (${BACKDROP_KINDS.join(", ")})`);
		const sides = (Array.isArray(s.sides) && s.sides.length ? s.sides : BACKDROP_SIDES).map(String).filter((side) => BACKDROP_SIDES.includes(side));
		const distance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, Number(s.distance) || DEFAULT_DISTANCE));
		return [{ kind, sides, distance, seed: s.seed ?? "" }];
	});
}

/**
 * addBackdrop(scene, raw) -> { added: [{ id, kind, side }], notes } (mutates scene.objects). raw: the option (see
 * BACKDROP_HELP); null leaves the set as it is, false removes the belt, anything else replaces it.
 */
export function addBackdrop(scene, raw) {
	if (raw == null) return { added: [], notes: [] };
	scene.objects = scene.objects.filter((o) => !String(o.id ?? "").startsWith(BACKDROP_PREFIX));
	if (raw === false) return { added: [], notes: [] };
	const notes = [], added = [], pts = watched(scene);
	const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
	for (const spec of specsOf(raw, notes)) {
		for (const side of spec.sides) {
			const axis = side[1], sign = side[0] === "+" ? 1 : -1;
			const reach = Math.max(...pts.map((p) => sign * (axis === "x" ? p.x - cx : p.z - cz)));
			const line = Math.max(spec.distance, reach + CLEAR), span = line * 1.15 + 10, rnd = random(`${scene.id}|${spec.kind}|${side}|${spec.seed}`);
			const rot = axis === "x" ? (sign > 0 ? -90 : 90) : (sign > 0 ? 180 : 0); // faces the acted area
			const look = LOOK[spec.kind];
			for (let along = -span, n = 1; along < span; n += 1) {
				const depth = line + (rnd() - 0.3) * ({ hills: 20, fence: 0 }[spec.kind] ?? 6);
				const at = (da, out) => (axis === "x" ? { x: cx + sign * (depth + out), z: cz + along + da } : { x: cx + along + da, z: cz + sign * (depth + out) });
				const color = look.colors[Math.floor(rnd() * look.colors.length)], base = `${BACKDROP_PREFIX}${spec.kind}-${side.replace("+", "p").replace("-", "m")}-${n}`;
				const add = (kind, suffix, label, p, size, tint, y = 0, material = look.material) => {
					const obj = piece(scene, kind, { id: `${base}${suffix}`, name: `fond ${label} ${side} ${n}`, ...p, y, rot, size, color: tint, material });
					if (obj) added.push({ id: obj.id, kind: spec.kind, side });
				};
				const width = BUILD[spec.kind](add, rnd, at, color);
				along += width + (spec.kind === "fence" ? 0 : 1 + rnd() * width * 0.6);
			}
		}
	}
	// the ground must run under the belt, or the pieces stand on the studio's floor past its edge
	const flats = scene.objects.filter((o) => !o.hidden && (o.renderer === "plane" || (o.renderer === "cube" && Number(o.scaleY) <= 0.6)) && Math.max(Number(o.scaleX) || 0, Number(o.scaleZ) || 0) >= 10);
	const under = (o) => flats.some((g) => Math.abs(o.x - g.x) <= objectSize(g).width / 2 && Math.abs(o.z - g.z) <= objectSize(g).depth / 2);
	const off = added.filter((a) => !under(scene.objects.find((o) => o.id === a.id)));
	if (off.length) notes.push(`${off.length} pièce(s) du fond hors du sol : agrandis le sol (primitives ou updates { size }) pour qu'il passe sous la ceinture, ou rapproche-la (backdrop.distance)`);
	return { added, notes };
}
