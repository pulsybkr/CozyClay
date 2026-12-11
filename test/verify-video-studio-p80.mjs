#!/usr/bin/env node
// Video Studio p80 (lot V2a, 2026-12-11) — patterned floors and walls: the room materials drawn by code (parquet,
// chevron, tile, checker, carpet, wallpaper, wallpaper-motif, plaster, polished-concrete, paneling) are known presets
// with real-size tiles and a pattern that shows; concrete keeps its texture under the toon finish (relief turned into
// tone before the light steps); video_dress_set takes them, restyles, lays baseboards and rugs, and advises (never
// refuses) on a large plain floor or wall with materials that suit the place; the MCP surface says all of it.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as THREE from "three";
import { MATERIAL_LOOKS, MATERIAL_PRESETS } from "../src/material-presets.js";
import { PATTERN_NAMES, patternPixels } from "../src/material-textures.js";
import { lookMaterial } from "../src/material-look.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { surfacesForPlace } from "../bin/video-studio/surface-advice.mjs";
import { addRugs } from "../bin/video-studio/set-trim.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { videoMotionTools } from "../mcp/video-studio-motion.mjs";
import { STUDIO_SYSTEM_PROMPT } from "../bin/agent/studio-prompt.mjs";
import { readProjectDocument } from "../src/project.js";

const ROOM = ["parquet", "chevron", "tile", "checker", "carpet", "wallpaper", "wallpaper-motif", "plaster", "polished-concrete", "paneling"];
let failures = 0;
async function check(name, fn) {
	try {
		await fn();
		console.log(`PASS ${name}`);
	} catch (error) {
		failures += 1;
		console.log(`FAIL ${name} - ${error.stack?.split("\n").slice(0, 3).join(" | ") ?? error.message}`);
	}
}

// How much a preset's colour varies across its tile, as the shader multiplies it (material-look.js FRAGMENT_COLOR): the
// albedo detail, the mask colour, and under the toon finish (bands) the relief turned into tone. A standard deviation
// of the brightness factor, 0 for one flat colour.
function toneSpread(name, { bands = false } = {}) {
	const look = MATERIAL_LOOKS[name], px = patternPixels(look.pattern), n = px.length / 4;
	const lum = (hex) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
	const base = lum(look.color ?? "#c2c6c8"), mask = look.mask ? lum(look.mask) : 0;
	let meanG = 0;
	for (let i = 0; i < n; i += 1) meanG += px[i * 4 + 1] / 255 / n;
	let sum = 0, sum2 = 0;
	for (let i = 0; i < n; i += 1) {
		const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, a = (px[i * 4 + 3] / 255) * (look.mask ? 0.9 : 0);
		let tone = (base * Math.max(0, 1 + (r - 0.5) * 2 * look.contrast) * (1 - a) + mask * a) / base;
		if (bands) tone *= Math.max(0, 1 + (g - meanG) * 2 * (look.relief ?? 0));
		sum += tone;
		sum2 += tone * tone;
	}
	return Math.sqrt(sum2 / n - (sum / n) ** 2);
}

await check("the room materials are presets with their own pattern at a real size, and every pattern draws the same pixels twice", () => {
	for (const name of ROOM) {
		assert.ok(MATERIAL_PRESETS.includes(name), `${name} is a preset`);
		const look = MATERIAL_LOOKS[name];
		assert.ok(PATTERN_NAMES.includes(look.pattern), `${name} draws a known pattern`);
		assert.ok(look.tile >= 0.3 && look.tile <= 2.5, `${name}: a tile of ${look.tile} m`);
		assert.match(look.color, /^#[0-9a-f]{6}$/, `${name} has its own colour, which color tints`);
	}
	assert.equal(new Set(ROOM.map((name) => MATERIAL_LOOKS[name].pattern)).size, ROOM.length, "ten different patterns");
	assert.deepEqual(patternPixels("chevron"), patternPixels("chevron"), "deterministic");
});

await check("each room pattern shows: its colour varies across the tile by at least 3 %", () => {
	for (const name of ROOM) assert.ok(toneSpread(name) >= 0.03, `${name}: spread ${toneSpread(name).toFixed(3)}`);
});

await check("a room pattern is seamless: the tile's wrap (last column to first, last row to first) is no harsher than its harshest inner boundary", () => {
	const N = 256, diff = (px, a, b) => Math.abs(px[a * 4] - px[b * 4]);
	for (const name of ROOM) {
		const px = patternPixels(MATERIAL_LOOKS[name].pattern);
		for (const [at, next] of [[(c, y) => y * N + c, (c, y) => y * N + ((c + 1) % N)], [(c, y) => c * N + y, (c, y) => ((c + 1) % N) * N + y]]) {
			const line = (c) => { let total = 0; for (let y = 0; y < N; y += 1) total += diff(px, at(c, y), next(c, y)); return total; };
			let inner = 0;
			for (let c = 0; c < N - 1; c += 1) inner = Math.max(inner, line(c));
			assert.ok(line(N - 1) <= inner * 1.05 + N, `${name}: wrap ${line(N - 1)} vs harshest inner ${inner}`);
		}
	}
});

await check("concrete keeps a visible texture under the toon finish: its relief becomes tone before the light steps", () => {
	assert.ok(toneSpread("concrete") < 0.03, "without the steps, concrete's colour alone is almost flat (its texture is relief)");
	assert.ok(toneSpread("concrete", { bands: true }) >= 0.03, `under the steps: ${toneSpread("concrete", { bands: true }).toFixed(3)}`);
	const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
	lookMaterial({ material: "concrete" }).onBeforeCompile(shader, null);
	assert.ok(shader.uniforms.lookRelief.value > 0, "concrete sends its relief");
	const fragment = shader.fragmentShader, at = fragment.indexOf("lookRelief );");
	assert.ok(at > 0 && fragment.lastIndexOf("#ifdef COZY_BANDS", at) > fragment.indexOf("#include <color_fragment>"), "the relief tone is a toon-only colour change");
	assert.ok(at < fragment.indexOf("#include <lights_fragment_begin>"), "it lands before the light steps");
	const wood = { uniforms: {}, vertexShader: shader.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
	lookMaterial({ material: "wood" }).onBeforeCompile(wood, null);
	assert.equal(wood.uniforms.lookRelief.value, 0, "a preset without relief draws as before");
	const surface = readFileSync(new URL("../src/stage-finish-surface.js", import.meta.url), "utf8");
	assert.match(surface, /material\.diffuseContribution = diffuseColor\.rgb;/, "the flat look keeps the patterned colour");
});

await check("the kind of place picks the surfaces to propose", () => {
	assert.ok(surfacesForPlace("Intérieur — bureau privé du patron").floor.includes("carpet"));
	assert.ok(surfacesForPlace("Intérieur — salle de réception VIP de la soirée de gala").floor.includes("parquet"));
	assert.ok(surfacesForPlace("cuisine de l'appartement").floor.includes("tile"), "a kitchen in a flat is a kitchen");
	assert.ok(surfacesForPlace("chambre de streamer : bureau avec deux écrans").floor.includes("parquet"), "a bedroom with a desk is a home");
	for (const name of Object.values(surfacesForPlace("nulle part")).flat().filter((v) => typeof v === "string" && /^[a-z-]+$/.test(v))) assert.ok(MATERIAL_PRESETS.includes(name), name);
});

const cube = (id, x, y, z, sx, sy, sz, extra = {}) => ({ kind: "cube", id, name: id, x, y, z, scaleX: sx, scaleY: sy, scaleZ: sz, ...extra });
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p80-"));
try {
	createEpisode({ slug: "p80", title: "Sols", aspect: "9:16", script: ["Il entre dans le bureau.", "Il s'assoit."], rootDir: tmpRoot });
	await generateEpisodeVoice({ slug: "p80", mock: true, rootDir: tmpRoot });
	const { episode } = readEpisode("p80", { rootDir: tmpRoot });
	episode.sets = { bureau: { name: "Bureau", environment: "Intérieur — bureau d'une agence, open space" } };
	episode.shots = [{ id: "S1", set: "bureau", size: "WS", view: "front", subject: "Lina", action: "Lina entre" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode("p80", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p80", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p80", rootDir: tmpRoot });
	const shell = [
		cube("sol", 0, -0.04, 0, 5, 0.04, 5, { color: "#b8824c" }),
		cube("mur_fond", 0, 0, -2.5, 5, 3, 0.12, { color: "#c97f5b" }), cube("mur_face", 0, 0, 2.5, 5, 3, 0.12, { color: "#c97f5b" }),
		cube("mur_gauche", -2.5, 0, 0, 0.12, 3, 5, { color: "#bf7652" }), cube("mur_droit", 2.5, 0, 0, 0.12, 3, 5, { color: "#bf7652", material: "wallpaper" }),
		cube("bureau_1", 0.8, 0, -1.2, 1.4, 0.75, 0.7, { material: "wood" }),
	];
	const first = await dressEpisodeSet({ slug: "p80", set: "bureau", rootDir: tmpRoot, refitCameras: false, primitives: shell });

	await check("video_dress_set keeps a room material on a primitive", () => {
		assert.deepEqual(first.addedPrimitives.find((p) => p.id === "mur_droit"), { id: "mur_droit", name: "mur_droit", kind: "cube", material: "wallpaper" });
	});

	await check("a large plain floor and plain walls are advice, never issues, with the materials of an office", () => {
		const advice = first.quality.advice ?? [];
		assert.equal(advice.length, 2, JSON.stringify(advice));
		assert.match(advice[0], /^sol uni sans motif \(« sol », 25 m²\).*carpet ou polished-concrete.*jamais bloquant/);
		assert.match(advice[1], /^3 murs unis sans motif .*plaster, paneling ou wallpaper.*plinthes.*jamais bloquant/);
		assert.equal(advice[1].includes("mur_droit"), false, "a wallpapered wall is not plain");
		assert.equal(first.quality.issues.some((issue) => /motif|aplat/.test(issue)), false, "nothing in the issues the agent must fix");
	});

	const second = await dressEpisodeSet({
		slug: "p80", set: "bureau", rootDir: tmpRoot, refitCameras: false, baseboards: { color: "#6b4a33" },
		updates: [{ id: "sol", material: "carpet", color: "#6d6a8a" }, ...["mur_fond", "mur_face", "mur_gauche"].map((id) => ({ id, material: "plaster" })), { id: "absent", material: "tile" }, { id: "bureau_1", material: "marble" }],
		rugs: [{ id: "tapis", x: 0.5, z: 0.5, width: 2, depth: 1.4 }],
	});
	const project = readProjectDocument(readFileSync(join(tmpRoot, "episodes", "p80", "project.cclayproject"), "utf8")).project;
	const objects = project.scenesDocument.scenes.find((sc) => sc.id === second.sceneId).objects;
	const byId = (id) => objects.find((o) => o.id === id);

	await check("updates restyle what is already in the set; unknown ids and names are ignored", () => {
		assert.deepEqual(second.restyled.map((r) => r.id), ["sol", "mur_fond", "mur_face", "mur_gauche", "bureau_1"]);
		assert.deepEqual([byId("sol").material, byId("sol").color, byId("mur_fond").material, byId("bureau_1").material], ["carpet", "#6d6a8a", "plaster", "wood"]);
		assert.equal(second.quality.advice, undefined, "no plain floor or wall left, no advice");
	});

	await check("baseboards stand at the inner foot of every wall and are never counted as props; a rug lies on the floor", () => {
		const boards = objects.filter((o) => o.id.startsWith("baseboard-"));
		assert.deepEqual(boards.map((o) => o.id).sort(), ["baseboard-mur_droit", "baseboard-mur_face", "baseboard-mur_fond", "baseboard-mur_gauche"]);
		const back = byId("baseboard-mur_fond"), left = byId("baseboard-mur_gauche");
		assert.ok(Math.abs(back.z - (-2.5 + 0.06 + 0.0075)) < 1e-6 && back.scaleX === 5 && back.scaleY === 0.1, "inside the back wall, along it");
		assert.ok(Math.abs(left.x - (-2.5 + 0.06 + 0.0075)) < 1e-6 && left.scaleZ === 5, "inside the left wall, along it");
		assert.deepEqual([back.color, back.material, back.finish, back.y], ["#6b4a33", "wood", "satin", 0]);
		assert.equal(second.quality.propCount, first.quality.propCount + 1, "the rug is a prop, the baseboards are not");
		const rug = byId("tapis");
		assert.deepEqual([rug.material, rug.scaleY], ["carpet", 0.005]);
		assert.ok(Math.abs(rug.y - (byId("sol").y + byId("sol").scaleY)) < 1e-9, `on the floor's top, not under it: ${rug.y}`);
	});

	await check("laying baseboards again replaces them", async () => {
		const again = await dressEpisodeSet({ slug: "p80", set: "bureau", rootDir: tmpRoot, refitCameras: false, baseboards: true });
		assert.equal(again.addedTrim.length, 4);
		const doc = readProjectDocument(readFileSync(join(tmpRoot, "episodes", "p80", "project.cclayproject"), "utf8")).project;
		assert.equal(doc.scenesDocument.scenes.find((sc) => sc.id === again.sceneId).objects.filter((o) => o.id.startsWith("baseboard-")).length, 4);
	});
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}

await check("a rug lies on the floor the Studio draws: a slab named like furniture (bureau) is lifted to y = 0, so the rug goes on its top; sol_bureau is a floor (p83)", () => {
	const slab = (name) => ({ id: name, name, renderer: "cube", x: 0, y: -0.04, z: 0, rot: 0, scaleX: 4, scaleY: 0.04, scaleZ: 4, footprint: { width: 1, depth: 1 }, height: 1 });
	for (const [name, top] of [["sol", 0], ["sol_bureau", 0], ["bureau", 0.04]]) {
		const scene = { objects: [slab(name)] };
		addRugs(scene, [{ id: "tapis", x: 0.5, z: 0.5 }]);
		const rug = scene.objects.find((o) => o.id === "tapis");
		assert.ok(Math.abs(rug.y - top) < 1e-9, `${name}: rug at ${rug.y}, floor top ${top}`);
	}
});

await check("the MCP surface says it: manual, video_dress_set's description and options, the skill; the Studio rule no longer keeps floors plain", () => {
	const manual = videoManual({ surface: "mcp" });
	for (const word of [...ROOM, "baseboards", "rugs", "updates", "quality.advice"]) assert.ok(manual.includes(word), `manual: ${word}`);
	assert.equal(manual.includes("a pattern reads as stripes at that size"), false, "the old plain-floor rule is gone");
	const tools = videoMotionTools({ tool: (name, def) => ({ name, def }), text: (value) => value });
	const dress = tools.find((t) => t.name === "video_dress_set").def;
	for (const key of ["updates", "baseboards", "rugs"]) assert.ok(dress.inputSchema[key], `MCP option ${key}`);
	assert.match(dress.description, /parquet.*wallpaper-motif.*baseboards.*quality\.advice/s);
	const skill = readFileSync(new URL("../plugins/cozyclay/skills/cozyclay-video/SKILL.md", import.meta.url), "utf8");
	for (const word of ["`polished-concrete`", "`baseboards: true", "`rugs:", "`quality.advice`"]) assert.ok(skill.includes(word), `skill: ${word}`);
	assert.match(STUDIO_SYSTEM_PROMPT, /a floor or wall over about 3 m takes a pattern made for its size, never one flat colour/);
});

if (failures) {
	console.log(`verify-video-studio-p80: ${failures} failed`);
	process.exit(1);
}
console.log("verify-video-studio-p80: all checks passed");
