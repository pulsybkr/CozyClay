#!/usr/bin/env node
// The video studio's anime cast, without a browser or the VRoid service (fake fetch, a ue5 fixture as the figure):
//   (a) vroid.mjs: shrinkGlb brings a 2048 px picture to 1024 px and keeps the JSON's extensions; generateFigure and
//       catalogLines talk to the service's routes.
//   (b) character-skin.js: createCharacterEntry keeps a skin whose rig plays and valid face keys only, by frame; the
//       skin's file stays reachable; carryPoseOnto puts an X Bot pose on the figure as playTakeFrame's carry does.
//   (c) vrm-face.js: a VRM's expressions read by node and material names, bound to a rig, eased between keys, blinks
//       held back by an expression that blocks them, an overlay hidden at no alpha.
//   (d) cast.mjs / cast-skins.mjs: the plan's names; the cast's figures and the shots' faces onto a saved project's
//       characters (subject or lowvis-<name>), the .vrm embedded once; a dry run writes nothing; unknown faces flagged;
//       the director's gates ask for the cast at setup and for a cast name on every character at the shoot.
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildUe5Glb } from "./fixtures/ue5-character-glb.mjs";
import { adaptCharacterScene } from "../src/character-import.js";
import { createCharacterEntry } from "../src/scenes.js";
import { referencedAssetIds } from "../src/scene-assets.js";
import { buildImportedRig } from "../src/imported-rig-root.js";
import { carryPoseOnto, playTakeFrame } from "../src/character-playback.js";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { compileSpec } from "../src/motion3/pipeline.js";
import { bakeTake } from "../src/motion3/take.js";
import { applyFace, bindFace, blinkAt, faceWeights, readVrmFace } from "../src/vrm-face.js";
import { shrinkGlb, generateFigure, catalogLines } from "../bin/video-studio/vroid.mjs";
import { castKey, plannedNames } from "../bin/video-studio/cast.mjs";
import { applyCastSkins, faceSteps, unknownFaces } from "../bin/video-studio/cast-skins.mjs";
import { episodeFacts, gate } from "../bin/video-studio/director-gate.mjs";
import { withCutoutNormals } from "../src/cutout-normals.js";

let failures = 0;
const expect = (name, condition, detail = "") => { console.log(`${condition ? "PASS" : "FAIL"} ${name}${condition ? "" : ` — ${detail}`}`); if (!condition) failures += 1; };

// --- (a) vroid.mjs ---------------------------------------------------------------------------------------------------------
const png = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=2048x1024", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);
const glbOf = (json, bin) => {
	let j = Buffer.from(JSON.stringify(json));
	if (j.length % 4) j = Buffer.concat([j, Buffer.alloc(4 - (j.length % 4), 0x20)]);
	const b = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]), head = Buffer.alloc(12);
	head.write("glTF", 0, "ascii"); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8);
	const jh = Buffer.alloc(8), bh = Buffer.alloc(8);
	jh.writeUInt32LE(j.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004e4942, 4);
	return Buffer.concat([head, jh, j, bh, b]);
};
const tail = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
const big = glbOf({ asset: { version: "2.0" }, extensions: { VRMC_vrm: { specVersion: "1.0" } }, images: [{ bufferView: 0, mimeType: "image/png" }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: png.length }, { buffer: 0, byteOffset: png.length + ((4 - (png.length % 4)) % 4), byteLength: 8 }], buffers: [{ byteLength: 0 }] }, Buffer.concat([png, Buffer.alloc((4 - (png.length % 4)) % 4), tail]));
const small = shrinkGlb(big), json = JSON.parse(small.subarray(20, 20 + small.readUInt32LE(12)).toString()), binAt = 20 + small.readUInt32LE(12) + 8;
const picture = small.subarray(binAt + json.bufferViews[0].byteOffset, binAt + json.bufferViews[0].byteOffset + json.bufferViews[0].byteLength);
expect("shrinkGlb brings a 2048 px picture to 1024 px", picture.readUInt32BE(16) === 1024 && picture.readUInt32BE(20) === 512, `${picture.readUInt32BE(16)}x${picture.readUInt32BE(20)}`);
expect("shrinkGlb keeps the JSON's extensions and the other views", json.extensions?.VRMC_vrm?.specVersion === "1.0" && small.subarray(binAt + json.bufferViews[1].byteOffset, binAt + json.bufferViews[1].byteOffset + 8).equals(tail));
const calls = [];
const fakeFetch = async (url, init = {}) => {
	calls.push(`${init.method ?? "GET"} ${new URL(url).pathname}`);
	const path = new URL(url).pathname;
	if (path === "/api/characters") return new Response(JSON.stringify({ id: "noe_1" }), { status: 201 });
	if (path.endsWith("download.vrm")) return new Response(big);
	if (path.endsWith(".png")) return new Response(png);
	if (path === "/api/catalog") return new Response(JSON.stringify({ items: [{ id: "tops-1", label: "Sweat bleu", gender: "unisex" }, { id: "tops-2", label: "Chemise", gender: "female" }] }));
	return new Response("{}", { status: 404 });
};
const env = { COZYCLAY_VROID_URL: "http://vroid.test" };
const made = await generateFigure({ name: "Noé", recipe: { gender: "male" } }, { env, fetchImpl: fakeFetch });
expect("generateFigure posts the recipe and downloads the .vrm, shrunk", made.id === "noe_1" && made.vrm.length < big.length && calls.includes("POST /api/characters") && calls.includes("GET /api/characters/noe_1/download.vrm"), calls.join(", "));
const lines = await catalogLines("tops", { gender: "male", env, fetchImpl: fakeFetch });
expect("catalogLines lists ids and labels, gender noted", lines[0] === "tops-1 | Sweat bleu" && lines[1] === "tops-2 | Chemise (female)", lines.join(" / "));

// --- (b) the skin on a character -------------------------------------------------------------------------------------------
const parse = async bytes => (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), ""));
const { bytes } = buildUe5Glb(), assetId = `mesh-${"cd".repeat(16)}`, source = (await parse(bytes)).scene;
const skin = adaptCharacterScene(source, { assetId, name: "Noé" });
const entry = createCharacterEntry({ id: "char-a", model: "x-bot-tpose", skin, faces: [{ frame: 30, face: "shy+blush" }, { frame: 0, face: "happy", weight: 3 }, { frame: 5, face: "Bad Face" }] }, 0);
expect("the entry keeps its body and gains the skin", entry.model === "x-bot-tpose" && entry.skin?.model === skin.model && entry.skin !== skin);
expect("faces: valid keys only, by frame, weight clamped", JSON.stringify(entry.faces) === JSON.stringify([{ frame: 0, face: "happy", weight: 1 }, { frame: 30, face: "shy+blush", weight: 1 }]), JSON.stringify(entry.faces));
expect("a skin whose rig does not play is dropped", !("skin" in createCharacterEntry({ id: "b", skin: { ...skin, rigImport: { ...skin.rigImport, report: {} } } }, 0)));
expect("the skin's file stays reachable", referencedAssetIds([{ stage: { characters: [entry] }, objects: [] }]).has(assetId));
const xSk = skeletonFor("x-bot-tpose"), spec = { schema: "cozyclay.motion-spec.v1", fps: 24, frames: 150, use: [{ skill: "standIdle", f0: 0, args: { at: [0, 0], heading: 0 } }, { skill: "walkTo", f0: 5, args: { to: [0.4, 1.2] } }] };
const walk = bakeTake(xSk, compileSpec(spec, { sk: xSk, scene: { objects: {} } }).out, { position: [0, 0, 0], yaw: 0 });
const byTake = buildImportedRig(source, skin), bySkin = buildImportedRig(source, skin), f = 40, B = walk.bones.length;
playTakeFrame(byTake, walk, f);
const quats = xSk.names.map(name => { const b = walk.bones.indexOf(name), i = (f * B + b) * 4; return [walk.rot[i], walk.rot[i + 1], walk.rot[i + 2], walk.rot[i + 3]]; });
carryPoseOnto(bySkin, skin.model, "x-bot-tpose", quats, [walk.hips[f * 3], walk.hips[f * 3 + 1], walk.hips[f * 3 + 2]]);
let apart = 0;
byTake.updateMatrixWorld(true); bySkin.updateMatrixWorld(true);
byTake.traverse(o => { if (o.isBone) apart = Math.max(apart, o.getWorldPosition(new THREE.Vector3()).distanceTo(bySkin.getObjectByName(o.name).getWorldPosition(new THREE.Vector3()))); });
expect("carryPoseOnto poses the figure as the take's carry does", apart < 1e-6, apart);

// --- (c) the face --------------------------------------------------------------------------------------------------------
const vrmJson = { nodes: [{ name: "Face" }], materials: [{ name: "FX_blush" }], extensions: { VRMC_vrm: { expressions: {
	preset: { happy: { morphTargetBinds: [{ node: 0, index: 0, weight: 1 }], overrideBlink: "block" }, blink: { morphTargetBinds: [{ node: 0, index: 1, weight: 1 }] } },
	custom: { shy: { morphTargetBinds: [{ node: 0, index: 2, weight: 0.5 }], overrideBlink: "blend" }, blush: { materialColorBinds: [{ material: 0, type: "color", targetValue: [1, 0.5, 0.5, 1] }] } },
} } } };
const face = readVrmFace(vrmJson);
expect("readVrmFace keeps binds by node and material name", face.expressions.shy.morph[0].node === "Face" && face.expressions.blush.color[0].material === "FX_blush" && face.expressions.happy.blink === "block");
const rig = new THREE.Group(), faceMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial()), fx = new THREE.Mesh(new THREE.BufferGeometry(), Object.assign(new THREE.MeshStandardMaterial({ transparent: true, opacity: 0 }), { name: "FX_blush" }));
faceMesh.name = "Face"; faceMesh.morphTargetInfluences = [0, 0, 0];
rig.add(faceMesh, fx);
const bound = bindFace(rig, face), keys = [{ frame: 0, face: "happy", weight: 1 }, { frame: 24, face: "shy+blush", weight: 1 }];
applyFace(bound, faceWeights(keys, 10, { seed: "x", face }));
expect("a held key shows its expression whole", faceMesh.morphTargetInfluences[0] === 1 && faceMesh.morphTargetInfluences[2] === 0 && fx.visible === false);
applyFace(bound, faceWeights(keys, 27, { seed: "x", face }));
expect("the next key eases in (half way 3 frames in)", Math.abs(faceMesh.morphTargetInfluences[0] - 0.5) < 1e-9 && Math.abs(faceMesh.morphTargetInfluences[2] - 0.25) < 1e-9 && fx.visible && Math.abs(fx.material.opacity - 0.5) < 1e-9, faceMesh.morphTargetInfluences.join(","));
applyFace(bound, faceWeights(keys, 40, { seed: "x", face }));
expect("an overlay takes its colour and alpha", fx.material.opacity === 1 && fx.material.color.g === 0.5);
const blinks = Array.from({ length: 480 }, (_, k) => blinkAt(k, "char-a")).filter(w => w === 1).length;
expect("the eyes blink every 2.5 to 5 s (two closed frames each)", blinks >= 6 && blinks <= 16, blinks);
const closed = Array.from({ length: 480 }, (_, k) => k).find(k => blinkAt(k, "char-a") === 1);
expect("happy (block) holds the blink back; none of a key-less face", !faceWeights(keys.slice(0, 1), closed, { seed: "char-a", face }).blink && faceWeights([], closed, { seed: "char-a", face }).blink === 1);

// --- (d) the cast onto an episode -----------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), "vroid-cast-")), dir = join(root, "episodes", "ep1");
mkdirSync(join(dir, "cast"), { recursive: true });
const timeline = { fps: 24, sets: { a: { name: "Entrée", cast: ["Noé, 17 ans", "Sami, 17 ans"] }, b: { name: "Cuisine", cast: ["Claire, 45 ans", "Noé"] } },
	shots: [{ id: "s01", set: "a", subject: "Noé", faces: { "Noé": "nervous > shy+blush", Sami: "happy" } }, { id: "s02", set: "a", subject: "Sami", faces: { Sami: "frowny" } }], segments: [] };
expect("plannedNames reads the sets' cast lines", JSON.stringify(plannedNames(timeline)) === JSON.stringify(["Noé", "Sami", "Claire"]));
expect("castKey drops accents and case", castKey("Noé") === "noe" && castKey(" NOÉ ") === "noe");
expect("faceSteps splits a shot's faces", JSON.stringify(faceSteps("Nervous > shy + blush")) === JSON.stringify(["nervous", "shy+blush"]));
expect("unknownFaces names what the figures lack", JSON.stringify(unknownFaces(timeline)) === JSON.stringify(["frowny"]));
writeFileSync(join(dir, "timeline.json"), JSON.stringify(timeline));
writeFileSync(join(dir, "cast", "noe.vrm"), bytes);
writeFileSync(join(dir, "cast", "cast.json"), JSON.stringify({ schema: "cozyclay.cast.v1", members: { "Noé": { key: "noe", file: "cast/noe.vrm", assetId, skin } } }));
const shotRows = [{ id: "s01", startFrame: 0, endFrame: 47 }, { id: "s02", startFrame: 48, endFrame: 95 }];
const project = { app: "cozyclay", kind: "project", version: 4, scenes: { activeSceneId: "set-a", scenes: [{ id: "set-a", name: "Entrée", shotDocument: { shots: shotRows }, stage: { characters: [{ id: "lowvis-Noe", model: "x-bot-tpose" }, { id: "char-b", subject: "Sami", model: "x-bot-tpose" }] } }] }, resources: { assets: [] } };
writeFileSync(join(dir, "project.cclayproject"), JSON.stringify(project));
const dry = applyCastSkins({ slug: "ep1", rootDir: root, dry: true });
expect("a dry run says what would change and writes nothing", dry.changed && JSON.parse(readFileSync(join(dir, "project.cclayproject"), "utf8")).resources.assets.length === 0);
const done = applyCastSkins({ slug: "ep1", rootDir: root }), saved = JSON.parse(readFileSync(join(dir, "project.cclayproject"), "utf8")), noe = saved.scenes.scenes[0].stage.characters[0];
expect("the motion tool's lowvis-<name> gets its figure", noe.skin?.rigImport?.assetId === assetId && JSON.stringify(done.skinned) === JSON.stringify(["Noé"]));
expect("its faces come from the shots, a change at mid-shot", JSON.stringify(noe.faces) === JSON.stringify([{ frame: 0, face: "nervous", weight: 1 }, { frame: 24, face: "shy+blush", weight: 1 }]), JSON.stringify(noe.faces));
expect("the .vrm is embedded once, a character without a figure is listed", saved.resources.assets.length === 1 && saved.resources.assets[0].id === assetId && done.unmatched.includes("char-b"));
expect("a second run changes nothing", applyCastSkins({ slug: "ep1", rootDir: root }).changed === false);
process.env.COZYCLAY_VROID = "on";
writeFileSync(join(dir, "episode.json"), JSON.stringify({ slug: "ep1" }));
const facts = episodeFacts("ep1", root), setup = gate({ kind: "setup" }, facts, null).join(" | ");
expect("the setup asks for the missing figures and the unknown faces", /sans figure anime : Sami, Claire/.test(setup) && /expressions inconnues dans faces : frowny/.test(setup), setup);
const shoot = gate({ kind: "shoot", set: "a" }, facts, null).join(" | ");
expect("the shoot asks for a cast name on a nameless character", /char-b ne porte aucun nom du cast/.test(shoot), shoot);

// a mesh cut out by its texture (a VRoid top's hidden hem) gets, in the line prepass only, a normal material that drops
// the same pixels; a plain mesh keeps the scene's override; both are put back after
{
	const map = new THREE.Texture();
	const cut = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ map, alphaTest: 0.45 }));
	const plain = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial());
	const scene = new THREE.Scene().add(cut, plain);
	const [cutMaterial, plainMaterial] = [cut.material, plain.material];
	let during = null;
	withCutoutNormals(scene, () => { during = [cut.material, plain.material]; });
	const shader = { uniforms: {}, fragmentShader: "void main() {\n}" };
	during[0].onBeforeCompile(shader);
	expect("a cut-out mesh draws its normals through its own texture", during[0].isMeshNormalMaterial && during[0].allowOverride === false && shader.uniforms.cutMap.value === map && shader.uniforms.cutAt.value === 0.45 && /discard/.test(shader.fragmentShader), shader.fragmentShader);
	expect("a plain mesh keeps the override", during[1] === plainMaterial);
	expect("the materials are put back", cut.material === cutMaterial && plain.material === plainMaterial);
}

console.log(failures ? `FAIL ${failures}` : "PASS all");
process.exit(failures ? 1 : 0);
