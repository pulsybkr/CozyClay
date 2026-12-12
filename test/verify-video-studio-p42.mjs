#!/usr/bin/env node
// Lot 1 (Couleurs A): point-light never keeps shadow: true (auto-corrected to false with warning), spot-light keeps
// shadow: true, and the C.5 lighting/palette guidance is aligned across lightGuide, exposureIssues, both manuals, and SKILL.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guardPracticalLight, guardSceneLights } from "../bin/video-studio/light-guard.mjs";
import { lightGuide } from "../bin/video-studio/director-light.mjs";
import { exposureIssues } from "../bin/video-studio/exposure.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";

const png = (color) => execFileSync("ffmpeg", [
	"-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=64x64`, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-",
]);

// 1. guardPracticalLight unit checks
const ptShadow = guardPracticalLight({ type: "point", intensity: 2, shadow: true }, { id: "p1", name: "Plafonnier" });
assert.equal(ptShadow.light.shadow, false, "point-light shadow: true is auto-corrected to false");
assert.equal(ptShadow.warning?.code, "POINT_LIGHT_SHADOW");
assert.match(ptShadow.warning.message, /Plafonnier.*shadow forcé à false.*spot-light/);

const ptClean = guardPracticalLight({ type: "point", intensity: 1.8, shadow: false }, { id: "p2", name: "Lampe" });
assert.equal(ptClean.light.shadow, false);
assert.equal(ptClean.warning, null, "point-light shadow: false emits no warning");

const spShadow = guardPracticalLight({ type: "spot", intensity: 110, angle: 50, shadow: true }, { id: "s1", name: "Clé fenêtre" });
assert.equal(spShadow.light.shadow, true, "spot-light keeps shadow: true");
assert.equal(spShadow.warning, null);

const dirShadow = guardPracticalLight({ type: "directional", intensity: 1.2, shadow: true }, { id: "d1", name: "Soleil" });
assert.equal(dirShadow.light.shadow, true, "directional-light keeps shadow: true");
assert.equal(dirShadow.warning, null);

// 2. End-to-end via dressEpisodeSet and MCP video_dress_set tool
const root = mkdtempSync(join(tmpdir(), "cozyclay-p42-"));
try {
	const slug = "couleurs-a";
	createEpisode({ rootDir: root, slug, title: "Couleurs A", lang: "fr", aspect: "9:16", script: ["Léo entre dans le couloir."] });
	await generateEpisodeVoice({ slug, rootDir: root, mock: true });
	const { episode } = readEpisode(slug, { rootDir: root });
	episode.sets = { couloir: { name: "Couloir", environment: "un couloir de lycée intérieur" } };
	episode.shots = [{ id: "S1", set: "couloir", size: "WS", view: "front", subject: "Léo", action: "marche dans le couloir" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode(slug, episode, { rootDir: root });
	planEpisode({ slug, rootDir: root });
	syncEpisodeScene({ slug, rootDir: root });

	const dressed = await dressEpisodeSet({
		slug, set: "couloir", rootDir: root,
		lighting: { preset: "interior", ambient: 0.4, exposure: 1.3, hemiSky: "#fff6ea", hemiGround: "#d9ccb8" },
		lights: [
			{ kind: "point-light", name: "BadPoint", x: 0, y: 2.2, z: 0, intensity: 1.8, shadow: true },
			{ kind: "spot-light", name: "WindowKey", x: 2.6, y: 3.1, z: 1.4, intensity: 110, angle: 50, shadow: true, aim: { x: 0, y: 0, z: 0 } },
		],
	});
	assert.equal(dressed.ok, true);
	assert.equal(dressed.addedLights.length, 2);
	assert.equal(dressed.addedLights.find((l) => l.name === "BadPoint")?.shadow, false, "receipt reports point-light shadow: false");
	assert.equal(dressed.addedLights.find((l) => l.name === "WindowKey")?.shadow, true, "receipt reports spot-light shadow: true");
	assert.equal(dressed.warnings?.length, 1, "exactly one warning for the point-light shadow");
	assert.equal(dressed.warnings[0].code, "POINT_LIGHT_SHADOW");
	assert.match(dressed.warnings[0].message, /BadPoint.*shadow forcé à false/);

	const doc = JSON.parse(readFileSync(episodePaths(slug, { rootDir: root }).projectFile, "utf8"));
	const scene = doc.scenes.scenes.find((s) => s.id === "set-couloir");
	const savedPoint = scene.objects.find((o) => o.name === "BadPoint");
	const savedSpot = scene.objects.find((o) => o.name === "WindowKey");
	assert.equal(savedPoint.light.type, "point");
	assert.equal(savedPoint.light.shadow, false, "saved project stores point-light shadow: false");
	assert.equal(savedSpot.light.type, "spot");
	assert.equal(savedSpot.light.shadow, true, "saved project preserves spot-light shadow: true");

	// MCP video_dress_set path also enforces the guard
	const mcpDress = createToolHandlers({}).find((t) => t.name === "video_dress_set");
	assert.ok(mcpDress, "MCP exposes video_dress_set");
	const mcpRes = JSON.parse((await mcpDress.handler({
		slug, set: "couloir", rootDir: root,
		lights: [{ kind: "point-light", name: "McpPoint", x: 1, y: 2, z: 0, intensity: 1.5, shadow: true }],
	})).content[0].text);
	assert.equal(mcpRes.warnings?.length, 1);
	assert.equal(mcpRes.warnings[0].code, "POINT_LIGHT_SHADOW");
	assert.equal(mcpRes.addedLights[0].shadow, false);
} finally {
	rmSync(root, { recursive: true, force: true });
}

// 3. director-light.mjs (lightGuide) C.5 rules
const guideIn = lightGuide({ interior: true });
const guideOut = lightGuide({ interior: false });
assert.match(guideIn, /exposure 1,2 à 1,4 et ambient 0,4 à 0,5 au moins \(0,9 à 1,4 si l'image est sombre ; ne la baisse jamais si elle est plus haute\)/, "lightGuide states neutral ambient 0,4-0,5");
assert.match(guideIn, /#fff6ea.*#d9ccb8/, "lightGuide names warm-white hemiSky and light hemiGround");
assert.match(guideIn, /spot-light \(shadow: true\).*0,4 à 0,6 m.*angle 45 à 50°.*intensité 80 à 120/, "lightGuide specifies interior spot-light key");
assert.match(guideIn, /point-light \(shadow: false\).*1,5 à 2/, "lightGuide specifies low-intensity shadowless point-lights");
assert.match(guideIn, /saturation 0,25 à 0,50.*valeur 0,60 à 0,88/, "lightGuide specifies distinct-hue palette bounds");
assert.match(guideIn, /S < 0,2.*V > 0,8/, "lightGuide warns about pale blue/grey rendering neutral");
assert.match(guideIn, /neon 0,3.*sans vignette/, "lightGuide notes optional neon 0.3 without vignette");
assert.doesNotMatch(guideIn, /ambient 0,7 à 0,9|point-light ou spot-light, shadow: true/, "old ambient/shadow advice removed");
assert.match(guideOut, /point-light reste toujours à shadow: false/, "exterior guide also forbids point-light shadow");
assert.doesNotMatch(guideOut, /lumières pratiques/, "exterior guide keeps interior practicals omitted");

// 4. exposure.mjs C.5 rules (no ambient 0,7-0,9, no floor at 0,7, no lighten-walls-only fix)
const darkMsg = exposureIssues([{ id: "S1", png: png("0x181818") }])[0];
const burntMsg = exposureIssues([{ id: "S2", png: png("0xf8f8f8") }])[0];
assert.match(darkMsg, /remonte ambient à 0,9 à 1,4 si elle est plus basse \(jamais l'abaisser/);
assert.doesNotMatch(darkMsg, /0,4 à 0,5/);
assert.match(darkMsg, /spot-light \(shadow: true/);
assert.match(darkMsg, /point-light toujours shadow: false/);
assert.doesNotMatch(darkMsg, /0,7 à 0,9|éclaircis les murs/);
assert.match(burntMsg, /ambient neutre \(0,4 à 0,5\)/);
assert.doesNotMatch(burntMsg, /ne descends pas ambient sous 0,7/);

// 5. Both videoManual surfaces ("agent" and "mcp") + SKILL.md carry C.5 rules
for (const surface of ["agent", "mcp"]) {
	const manual = videoManual({ surface });
	assert.match(manual, /exposure 1\.2 to 1\.4 and ambient 0\.4 to 0\.5/, `${surface}: neutral ambient 0.4 to 0.5`);
	assert.match(manual, /hemiSky warm white #fff6ea.*hemiGround light #d9ccb8/, `${surface}: hemiSky/hemiGround`);
	assert.match(manual, /shadow: true is reserved for spot-light.*point-light is always shadow: false/, `${surface}: shadow rule`);
	assert.match(manual, /key spot-light \(shadow: true\).*0\.4 to 0\.6 m.*angle 45 to 50.*intensity 80 to 120/, `${surface}: interior spot key`);
	assert.match(manual, /saturation 0\.25 to 0\.50.*value 0\.60 to 0\.88/, `${surface}: distinct-hue palette`);
	assert.match(manual, /S < 0\.2.*V > 0\.8/, `${surface}: pale blue/grey warning`);
	assert.match(manual, /neon 0\.3.*without vignette/, `${surface}: neon 0.3, no vignette`);
	assert.doesNotMatch(manual, /ambient 0\.7 to 0\.9|point-light or spot-light, shadow: true/, `${surface}: old rules removed`);
}

const skill = readFileSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md", "utf8");
assert.match(skill, /ambient.*0\.4–0\.5/i, "SKILL: neutral ambient 0.4–0.5");
assert.match(skill, /#fff6ea.*#d9ccb8/, "SKILL: hemiSky & hemiGround");
assert.match(skill, /shadow: true.*reserved for `spot-light`.*`point-light` is always `shadow: false`/, "SKILL: shadow rule");
assert.match(skill, /saturation `0\.25–0\.50`/, "SKILL: palette saturation");
assert.doesNotMatch(skill, /`ambient` `0\.7–0\.9`/, "SKILL: old ambient 0.7–0.9 removed");

// Existing scenes (old projects, lights placed live): guardSceneLights corrects them in place at sync.
{
	const scene = { objects: [
		{ id: "pt", name: "Lampe", light: { type: "point", shadow: true, intensity: 2 } },
		{ id: "sp", light: { type: "spot", shadow: true, intensity: 90 } },
		{ id: "cube", kind: "cube" },
	] };
	const warnings = guardSceneLights(scene);
	assert.equal(scene.objects[0].light.shadow, false, "existing point-light shadow corrected in place");
	assert.equal(scene.objects[1].light.shadow, true, "existing spot-light keeps its shadow");
	assert.deepEqual(warnings.map((w) => w.code + ":" + w.id), ["POINT_LIGHT_SHADOW:pt"], "one receipt warning per corrected light");
	assert.deepEqual(guardSceneLights(scene), [], "a clean scene gives no warning");
}

console.log("PASS verify-video-studio-p42 (Lot 1 Couleurs A: point-light shadow guard, spot key, neutral ambient, distinct-hue palette)");
