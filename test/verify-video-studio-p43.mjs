#!/usr/bin/env node
// Lot 2 (Décors A) — Set size computed from the widest shot (Studio + MCP manuals, director-messages, director-kinds,
// SKILL.md) and interior prop density check (~0.8 object/m² seen, "resserre d'abord, meuble ensuite") in assessSet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assessSet, MIN_SET_DENSITY, MIN_SET_OBJECTS } from "../bin/video-studio/set-quality.mjs";
import { buildMessage, setupMessage } from "../bin/video-studio/director-messages.mjs";
import { shellGuide } from "../bin/video-studio/director-kinds.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";

const wall = (id, x, z, sx, sz, sy = 3) => ({ id, renderer: "cube", x, y: 0, z, scaleX: sx, scaleY: sy, scaleZ: sz, color: "#d8c4a8", material: "concrete" });
const slab = (id, y, sx, sz) => ({ id, renderer: "cube", x: 0, y, z: 0, scaleX: sx, scaleY: 0.1, scaleZ: sz, color: "#c4b6a2", material: "wood" });
const lamp = (id, x, z) => ({ id, name: id, renderer: "light", x, y: 2.5, z, light: { type: "spot", range: 0, shadow: true } });
const cam = (id, x, z, yaw = 0, pitch = -0.1, fovDeg = 60) => ({
	id,
	cameraKeys: [{ frame: 0, framing: { pos: { x, y: 1.4, z }, yaw, pitch, fovDeg } }],
});

function makeRoom({ w, d, propCount, preset = "interior", shots = [], open = null }) {
	const hw = w / 2, hd = d / 2;
	const shell = [
		wall("w-back", 0, -hd, w, 0.2),
		wall("w-front", 0, hd, w, 0.2),
		wall("w-left", -hw, 0, 0.2, d),
		wall("w-right", hw, 0, 0.2, d),
		slab("floor", -0.05, w, d),
		slab("ceiling", 2.8, w, d),
	];
	const cols = Math.max(1, Math.ceil(Math.sqrt(propCount)));
	const rows = Math.max(1, Math.ceil(propCount / cols));
	const props = Array.from({ length: propCount }, (_, i) => {
		const ix = i % cols, iz = Math.floor(i / cols);
		const x = -hw + 0.6 + ((ix + 0.5) / cols) * Math.max(0.4, w - 1.2);
		const z = -hd + 0.6 + ((iz + 0.5) / rows) * Math.max(0.4, d - 1.2);
		return { id: `p${i}`, renderer: "asset", x, y: 0, z, scaleY: 1.2 };
	});
	const lights = [lamp("key", -1, 0), lamp("fill", 1, 0)];
	const scene = {
		id: "set-test", name: "Test",
		objects: [...shell, ...props, ...lights],
		stage: {
			lighting: { preset, exposure: 1.25, ambient: 0.5 },
			characters: [{ id: "a", subject: "Lina", x: -0.8, z: 0, tint: "#286471" }, { id: "b", subject: "Theo", x: 0.9, z: -0.4, tint: "#a75542" }],
		},
		...(shots.length ? { shotDocument: { shots } } : {}),
	};
	return assessSet(scene, [], { open, aspect: 9 / 16 });
}

// 1. Director messages & shellGuide carry set size, density, height, lived-in details, and preserve wide shots + B-roll.
assert.equal(MIN_SET_DENSITY, 0.8);
assert.equal(MIN_SET_OBJECTS, 15);
const setup = setupMessage({ slug: "demo", idea: "Un lycée mystérieux", aspect: "9:16", voice: "hugo" });
const build = buildMessage({
	slug: "demo",
	set: { name: "Couloir", sceneId: "set-couloir", environment: "Couloir 9 × 4 m", open: false },
	k: 1, n: 1,
	shots: [{ id: "S1", start: 0, end: 47, size: "WS", view: "front", subject: "Lina", action: "marche vers les casiers" }],
	otherNames: [], bible: null,
});
for (const text of [setup, build]) {
	assert.match(text, /plan le plus large/, "size computed from the widest shot");
	assert.match(text, /1,5 à 2,5 m/, "backdrop margin");
	assert.match(text, /1,1 m/, "camera back margin");
	assert.match(text, /8 à 10 m.*4 × 5 m.*7 × 7 m/, "concrete orders of magnitude");
	assert.match(text, /plans larges et plans de coupe restent permis/, "wide shots and B-roll explicitly preserved");
	assert.match(text, /0,8 objet\/m²/, "density target");
}
assert.match(build, /resserre d'abord, meuble ensuite/, "tighten first, furnish second");
assert.match(build, /2 à 4 éléments.*1,80 m/, "vertical dressing above 1.80 m");
assert.match(build, /3 à 5 traces de vie/, "lived-in details");
assert.match(build, /plus de 3 modèles identiques/, "max 3 identical models side by side");
assert.match(shellGuide(false), /plan le plus large.*1,5 à 2,5 m.*1,1 m/, "CLOSED_BUILD gives set-size rule");
assert.match(shellGuide(null), /plan le plus large.*plans larges et plans de coupe restent permis/, "EITHER_BUILD preserves wide shots");

// 2. assessSet density check: large sparse room triggers with "resserre d'abord, meuble ensuite" (with & without cameras).
const wideHallA = makeRoom({
	w: 5.8, d: 12.6, propCount: 36, preset: "day",
	shots: [cam("S1", 0, 4.5, 0, -0.05, 80), cam("S2", 0, -4.5, Math.PI, -0.05, 78)],
});
assert.equal(wideHallA.interior, true, "sunlit 4-wall interior with hdr:null is judged as interior");
const densA = wideHallA.issues.find((i) => i.includes("décor peu dense"));
assert.ok(densA, `sparse 73 m² hallway A must trigger density check: ${wideHallA.issues.join(" | ")}`);
assert.match(densA, /resserre d'abord, meuble ensuite/, "explicit tighten-first advice");
assert.match(densA, /73 m²|74 m²|76 m²/, "reports measured room area");
assert.match(densA, /objet\/m²/, "reports measured density");

const hugeNoCam = makeRoom({ w: 15, d: 12, propCount: 17, shots: [] });
const densHuge = hugeNoCam.issues.find((i) => i.includes("décor peu dense"));
assert.ok(densHuge, "180 m² sparse room without cameras triggers fallback density check");
assert.match(densHuge, /resserre d'abord, meuble ensuite/);
assert.match(densHuge, /17 objets hors structure/, "walls/floor/ceiling/lights excluded from prop count");

// 3. Tightened hallway B (preserving wide shots FOV 80°!) and small dense room pass cleanly.
const tightHallB = makeRoom({
	w: 4.9, d: 8.3, propCount: 36, preset: "day",
	shots: [cam("S1", 0, 3.0, 0, -0.05, 80), cam("S2", 0, -3.0, Math.PI, -0.05, 78)],
});
assert.equal(tightHallB.interior, true);
assert.deepEqual(tightHallB.issues, [], `tightened 41 m² hallway B with wide shots must pass: ${tightHallB.issues.join(" | ")}`);

const smallRoom = makeRoom({
	w: 4, d: 3.5, propCount: 15,
	shots: [cam("S1", 0, 1.4, 0, -0.05, 65)],
});
assert.deepEqual(smallRoom.issues, [], `small dense 14 m² room must pass: ${smallRoom.issues.join(" | ")}`);

// 4. Open-air exterior is exempt from interior density check.
const exterior = assessSet({
	id: "set-rue", name: "Rue",
	stage: {
		lighting: { preset: "overcast", sky: "#c2c7ce", hdr: "builtin:overcast-field", hdrBackground: true, fog: 0.2 },
		characters: [{ id: "a", subject: "Lina", x: 1, z: 1, tint: "#2a6" }],
	},
	objects: [
		{ id: "g", renderer: "plane", x: 0, y: 0, z: 0, scaleX: 100, scaleY: 1, scaleZ: 100, color: "#7aa35a", material: "foliage" },
		...Array.from({ length: 16 }, (_, i) => ({ id: `o${i}`, renderer: "asset", x: -30 + i * 4, y: 0, z: i % 2 ? 30 : -25 })),
	],
}, [], { open: true });
assert.equal(exterior.openAir, true);
assert.ok(!exterior.issues.some((i) => i.includes("peu dense")), "open-air exterior is exempt from interior density");

// 5. Studio & MCP manuals + SKILL.md carry the same Décors A rule (verified after Phase 2 shared-file edits).
for (const surface of ["agent", "mcp"]) {
	const manual = videoManual({ surface });
	assert.match(manual, /widest shot/, `${surface} manual: size computed from widest shot`);
	assert.match(manual, /1\.5 to 2\.5 m/, `${surface} manual: backdrop margin`);
	assert.match(manual, /1\.1 m/, `${surface} manual: margin behind cameras`);
	assert.match(manual, /Wide shots and B-roll stay allowed/, `${surface} manual: preserves wide shots and B-roll`);
	assert.match(manual, /0\.8 non-structural objects per m²/, `${surface} manual: density target`);
	assert.match(manual, /resserre d'abord, meuble ensuite/, `${surface} manual: tighten first, furnish second`);
	assert.match(manual, /1\.80 m/, `${surface} manual: vertical dressing`);
	assert.match(manual, /3–5 lived-in details/, `${surface} manual: lived-in details`);
	assert.match(manual, /3 identical models/, `${surface} manual: anti-repetition`);
	assert.doesNotMatch(manual, /no void in any shot/i, `${surface} manual: old "no void in any shot" phrasing removed`);
	assert.match(manual, /close each interior tightly around the played zone/, `${surface} manual: tight closing rule replaces no-void`);
}
const skill = readFileSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md", "utf8");
assert.match(skill, /widest shot/, "SKILL.md: size from widest shot");
assert.match(skill, /resserre d'abord, meuble ensuite/, "SKILL.md: tighten first, furnish second");

console.log("PASS verify-video-studio-p43 (Décors A: set-size guidance, density check, wide shots preserved)");
