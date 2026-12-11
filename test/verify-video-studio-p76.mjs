#!/usr/bin/env node
// p76 (lot V1, rendu des personnages): a VRM expression's overlay plate (blush, sweat, tears, star eyes: a transparent
// quad until the expression gives it alpha) draws no line, and the finish's new line and light options are off by default.
// The finish runs for real (three, its prepass and frame pass) on a renderer that only records what each draw sees:
// the line prepass (the MeshNormalMaterial draw) is the only source of edges, so a plate absent from it makes no edge.
// The figure re-draws its face whenever its world matrices update, as vroid-skin.jsx does: the plate must stay out even so.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import * as THREE from "three";

registerHooks({
	load(url, context, nextLoad) {
		if (url.endsWith("/dualview.jsx")) return { format: "module", source: "export const GIZMO_LAYER = 1; export const POSER_LAYER = 2;", shortCircuit: true };
		return nextLoad(url, context);
	},
});
const { FINISH_LOOKS, createFinish } = await import("../src/stage-finish.js");
const { finishDefines } = await import("../src/stage-finish-line.js");
const { applySurfaceLook } = await import("../src/stage-finish-surface.js");
const { applyFace, bindFace } = await import("../src/vrm-face.js");

// A face: the skin (opaque, recoloured by "angry"), a blush plate and a star plate (no alpha at rest), one mesh each.
const material = (name, opacity) => Object.assign(new THREE.MeshStandardMaterial({ transparent: opacity < 1, opacity }), { name });
const mesh = (name, mat) => Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), mat), { name });
const skin = mesh("Face_skin", material("Face_00_SKIN", 1)), blush = mesh("Face_blush", material("Face_blush", 0)), star = mesh("Face_star", material("Face_star", 0));
const rig = new THREE.Group();
rig.add(skin, blush, star);
const face = { expressions: {
	blush: { morph: [], color: [{ material: "Face_blush", target: [1, 0.6, 0.6, 1] }], blink: "none", mouth: "none" },
	star_eyes: { morph: [], color: [{ material: "Face_star", target: [1, 1, 0.6, 1] }], blink: "none", mouth: "none" },
	angry: { morph: [], color: [{ material: "Face_00_SKIN", target: [1, 0.8, 0.8, 1] }], blink: "none", mouth: "none" },
} };
const bound = bindFace(rig, face);
applyFace(bound, { blush: 1, angry: 1 });
assert.equal(blush.visible, true, "the blush shows while its expression is on");
assert.equal(star.visible, false, "a plate at no alpha is not drawn");
assert.equal(blush.material.opacity, 1, "the plate's colour and alpha are the expression's");
assert.deepEqual(blush.material.color.toArray(), [1, 0.6, 0.6], "the plate keeps its colour");
assert.equal(blush.userData.noInk, true, "an overlay plate is out of the line pass");
assert.equal(star.userData.noInk, true, "every overlay plate is out of the line pass");
assert.notEqual(skin.userData.noInk, true, "the skin a colour bind recolours keeps its lines");

// The finish over a scene holding the face: which meshes the line prepass draws.
function recorder() {
	const seen = [];
	let target = null;
	const clear = new THREE.Color();
	const renderer = {
		toneMapping: THREE.NoToneMapping, toneMappingExposure: 1, autoClear: true, shadowMap: { autoUpdate: true, needsUpdate: false },
		getRenderTarget: () => target, setRenderTarget: (t) => { target = t; }, getClearAlpha: () => 1, getClearColor: (c) => c.copy(clear), setClearColor: () => {},
		render(scene, camera) {
			// as three does: the world matrices update first, unless the scene says not to
			if (scene.matrixWorldAutoUpdate === true) scene.updateMatrixWorld();
			const shown = [];
			scene.traverseVisible((node) => { if (node.isMesh) shown.push(node.name); });
			seen.push({ override: scene.overrideMaterial, shown, material: scene.isMesh ? scene.material : null, defines: scene.isMesh ? { ...scene.material.defines } : null, uniforms: scene.isMesh ? scene.material.uniforms : null, camera });
		},
	};
	return { renderer, seen };
}
const scene = new THREE.Scene();
scene.add(rig);
// the figure poses itself and draws its face whenever its world matrices update (vroid-skin.jsx followBody)
const update = rig.updateMatrixWorld;
rig.updateMatrixWorld = function followBody(force) { applyFace(bound, { blush: 1, angry: 1 }); return update.call(this, force); };
const camera = new THREE.PerspectiveCamera(40, 9 / 16, 0.1, 100);
camera.position.set(0, 0, 1);
camera.updateMatrixWorld();
const output = new THREE.WebGLRenderTarget(1080, 1920);
const finish = createFinish();
const draw = (look) => { const { renderer, seen } = recorder(); finish.render(renderer, scene, camera, output, look); return seen; };

let seen = draw(FINISH_LOOKS.toon);
const prepass = seen.find((pass) => pass.override?.isMeshNormalMaterial);
assert.ok(prepass, "the finish draws a normal/depth prepass");
assert.ok(prepass.shown.includes("Face_skin"), "the skin is in the prepass: its outline and creases stay");
assert.equal(prepass.shown.includes("Face_blush"), false, "a visible expression plate is not in the prepass: no edge, no rectangle");
assert.ok(seen[0].shown.includes("Face_blush"), "the colour draw still shows the plate");
assert.equal(blush.visible, true, "the plate is shown again after the frame");

// The owner's pick (2026-12-11): the coloured line is on by default; the classic looks are the shader drawn before the
// options existed (no define), kept for an episode that asks for line "classic" (bin/video-studio/finish-look.mjs).
for (const name of ["toon", "toonVideo"]) assert.deepEqual(finishDefines(FINISH_LOOKS[name]), { LINE_TINT: "" }, `${name}: the coloured line only`);
for (const name of ["toonClassic", "toonClassicVideo"]) assert.deepEqual(finishDefines(FINISH_LOOKS[name]), {}, `${name}: no option on`);
assert.deepEqual([FINISH_LOOKS.toonVideo.occlusion, FINISH_LOOKS.toonClassic.occlusion, FINISH_LOOKS.toonClassicVideo.occlusion], [true, false, true]);
let frame = seen.at(-1);
assert.deepEqual(frame.defines, { LINE_TINT: "" }, "the default frame pass compiles the coloured line in");
assert.deepEqual(draw(FINISH_LOOKS.toonClassic).at(-1).defines, {}, "the classic frame pass compiles no option define");
const options = { ...FINISH_LOOKS.toon, rim: 0.8, contact: 1, line: { ...FINISH_LOOKS.toon.line, tint: 1, outer: 2.5, wobble: 0.8, breakup: 0.6 } };
assert.deepEqual(Object.keys(finishDefines(options)).sort(), ["FINISH_CONTACT", "FINISH_RIM", "LINE_BREAKUP", "LINE_OUTER", "LINE_TINT", "LINE_WOBBLE"]);
seen = draw(options);
frame = seen.at(-1);
assert.deepEqual(Object.keys(frame.defines).sort(), ["FINISH_CONTACT", "FINISH_RIM", "LINE_BREAKUP", "LINE_OUTER", "LINE_TINT", "LINE_WOBBLE"], "each option on compiles its code in");
assert.equal(frame.uniforms.outerWidth.value, 2.5);
assert.ok(Math.abs(frame.uniforms.wobble.value - 0.8 * (1920 / 1080)) < 1e-9, "the wobble follows the frame's height, as the line width does");
assert.equal(frame.uniforms.lineTint.value, 1);
seen = draw(FINISH_LOOKS.toonClassic);
assert.deepEqual(seen.at(-1).defines, {}, "back to the classic look: the options' code is out again");

// Three tones: a surface option, on by default since 2026-12-11; the classic look keeps two steps.
const prop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
const set = new THREE.Scene();
set.add(prop);
applySurfaceLook(set, FINISH_LOOKS.toonClassic.surface);
assert.equal("COZY_BANDS3" in prop.material.defines, false, "two steps in the classic look");
const twoSteps = prop.material.userData.cozySurface;
applySurfaceLook(set, { bands: { ...FINISH_LOOKS.toonClassic.surface.bands, steps: undefined } });
assert.equal(prop.material.userData.cozySurface, twoSteps, "the steps key at its default changes no material");
applySurfaceLook(set, FINISH_LOOKS.toon.surface);
assert.equal(prop.material.defines.COZY_BANDS3, "", "the default look's three steps compile the middle step in");
assert.ok(THREE.ShaderChunk.lights_physical_pars_fragment.includes("#ifdef COZY_BANDS3"), "the chunk patch carries the middle step");

// The video renders ask for a look by name (finish-look.mjs): the episode or the tool picks the line, and a change of
// line draws stills and clips again (their cache hashes carry it).
const { finishLookExpr, finishLookName, resolveLine } = await import("../bin/video-studio/finish-look.mjs");
assert.deepEqual([resolveLine(null, {}, {}), resolveLine(null, { line: "classic" }, {}), resolveLine("color", { line: "classic" }, {}), resolveLine(null, {}, { COZYCLAY_VIDEO_LINE: "classic" }), resolveLine("pink", {}, {})], ["color", "classic", "color", "classic", "color"]);
for (const occlusion of [false, true]) for (const line of ["color", "classic"]) assert.ok(FINISH_LOOKS[finishLookName({ occlusion, line })], `${line}${occlusion ? " + occlusion" : ""} names a look`);
assert.equal(finishLookExpr({ line: "classic" }), 'window.__cozyFinish?.("toonClassic")');
const { clipHash } = await import("../bin/video-studio/render-clips.mjs");
const { stillTarget } = await import("../bin/video-studio/stills.mjs");
const sceneStub = { objects: [], stage: {} }, row = { cameraKeys: [], startF: 0, endF: 24 }, out = { width: 64, height: 64 };
assert.notEqual(clipHash(sceneStub, row, out, 24, false), clipHash(sceneStub, row, out, 24, false, undefined, false, "classic"), "a clip in another line style renders again");
assert.notEqual(stillTarget({ scene: sceneStub, shotRow: row, output: out }).hash, stillTarget({ scene: sceneStub, shotRow: row, output: out, line: "classic" }).hash, "a still in another line style draws again");
const sources = ["stills", "render-clips", "modal-gpu-daemon", "render-job"].map((name) => readFileSync(new URL(`../bin/video-studio/${name}.mjs`, import.meta.url), "utf8"));
assert.ok(sources.every((text) => text.includes("finishLookExpr(") && !text.includes('__cozyFinish?.("toonVideo")')), "every renderer puts the look finish-look.mjs names");

finish.dispose();
console.log("PASS verify-video-studio-p76 (expression plates draw no line; coloured line and three tones by default, classic look kept, other options off)");
