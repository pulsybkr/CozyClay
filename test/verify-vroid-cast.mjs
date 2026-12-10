#!/usr/bin/env node
// The video studio's anime cast, without a browser or the VRoid service (fake fetch, a ue5 fixture as the figure):
//   (a) vroid.mjs: shrinkGlb brings a 2048 px picture to 1024 px and keeps the JSON's extensions; generateFigure and
//       catalogLines talk to the service's routes.
//   (b) character-skin.js: createCharacterEntry keeps a skin whose rig plays and valid face keys only, by frame; the
//       skin's file stays reachable; carryPoseOnto puts an X Bot pose on the figure as playTakeFrame's carry does.
//   (c) vrm-face.js: a VRM's expressions read by node and material names, bound to a rig, eased between keys, blinks
//       held back only by an expression that closes the eyes (measured on its geometry), a shot's first face in place at
//       the cut, an overlay hidden at no alpha.
//   (d) cast.mjs / cast-skins.mjs: the plan's names; the cast's figures and the shots' faces onto a saved project's
//       characters (subject or lowvis-<name>), the .vrm embedded once; a dry run writes nothing; unknown faces flagged;
//       the director's gates ask for the cast (and lines its shots hold) at setup and for a cast name on every character
//       at the shoot; episode.json springs: false marks the figures stiff, through to the skin.
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildUe5Glb } from "./fixtures/ue5-character-glb.mjs";
import { adaptCharacterScene } from "../src/character-import.js";
import { createCharacterEntry } from "../src/scenes.js";
import { facesOf } from "../src/character-skin.js";
import { referencedAssetIds } from "../src/scene-assets.js";
import { buildImportedRig } from "../src/imported-rig-root.js";
import { carryPoseOnto, playTakeFrame } from "../src/character-playback.js";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { compileSpec } from "../src/motion3/pipeline.js";
import { bakeTake } from "../src/motion3/take.js";
import { applyFace, bindFace, blinkAt, faceWeights, readVrmFace } from "../src/vrm-face.js";
import { shrinkGlb, generateFigure, catalogLines, vroidUrl } from "../bin/video-studio/vroid.mjs";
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
// the Modal service: its URL and key; the key goes to that service only, never to another one
const seen = [];
const keyFetch = async (url, init = {}) => { seen.push({ url, auth: init.headers?.authorization ?? null }); return fakeFetch(url, init); };
const modalEnv = { VROID_MODAL_API_URL: "https://vroid.modal.test/", VROID_MODAL_API_KEY: "k-123" };
await catalogLines("tops", { env: modalEnv, fetchImpl: keyFetch });
expect("VROID_MODAL_API_URL is asked with its key as a bearer token", seen[0].url.startsWith("https://vroid.modal.test/api/catalog") && seen[0].auth === "Bearer k-123", JSON.stringify(seen[0]));
await catalogLines("tops", { env: { ...modalEnv, COZYCLAY_VROID_URL: "http://other.test" }, fetchImpl: keyFetch });
expect("the Modal key never goes to another service", seen[1].url.startsWith("http://other.test/") && seen[1].auth === null, JSON.stringify(seen[1]));
expect("vroidUrl: COZYCLAY_VROID_URL, then VROID_MODAL_API_URL, then the local API", vroidUrl({ ...modalEnv, COZYCLAY_VROID_URL: "http://other.test/" }) === "http://other.test" && vroidUrl(modalEnv) === "https://vroid.modal.test" && vroidUrl({}) === "http://127.0.0.1:8787");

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

// how far each expression closes the eyes, measured on the face's geometry onto the file's face (bindFace): lids
// (vertices 0, 1) that blink shuts, a mouth (2, 3); happy shuts the lids by an arc of its own target, sad and angry
// reuse part of blink's, surprised and excited open them wider
{
	const geometry = new THREE.BufferGeometry(), target = moves => new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap(v => moves[v] ?? [0, 0, 0]), 3);
	geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Array(12).fill(0), 3));
	geometry.morphAttributes.position = [target({ 0: [0, -1, 0], 1: [0, -1, 0] }), target({ 0: [0.3, -0.7, 0], 1: [-0.3, -0.7, 0] }), target({ 0: [0, 0.3, 0], 1: [0, 0.3, 0] }), target({ 2: [0, -1, 0], 3: [0, -1, 0] })];
	geometry.morphTargetsRelative = true;
	const lids = Object.assign(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()), { name: "Face" });
	lids.updateMorphTargets();
	const bind = (index, weight = 1) => ({ morphTargetBinds: [{ node: 0, index, weight }] });
	const lidFace = readVrmFace({ nodes: [{ name: "Face" }], extensions: { VRMC_vrm: { expressions: {
		preset: { blink: bind(0), happy: { ...bind(1), overrideBlink: "block" }, surprised: { ...bind(2), overrideBlink: "block" }, sad: { ...bind(0, 0.34), overrideBlink: "blend" }, angry: { ...bind(0, 0.24), overrideBlink: "blend" } },
		custom: { talk: { ...bind(3), overrideBlink: "blend" }, excited: { ...bind(2), overrideBlink: "blend" }, faint: { ...bind(1, 0.2), overrideBlink: "block" } },
	} } } });
	bindFace(new THREE.Group().add(lids), lidFace);
	const shares = JSON.stringify(Object.fromEntries(Object.entries(lidFace.expressions).map(([name, def]) => [name, Math.round(def.lids * 100) / 100])));
	expect("bindFace measures how far each expression closes the eyes (blink's own targets or others along them)", shares === JSON.stringify({ blink: 1, happy: 0.7, surprised: -0.3, sad: 0.34, angry: 0.24, talk: 0, excited: -0.3, faint: 0.14 }), shares);
	const blinkOf = (name, f, weight = 1) => Array.from({ length: 240 }, (_, k) => faceWeights([{ frame: 0, face: name, weight }], k, { seed: "char-a", face: f }).blink ?? 0);
	const count = series => series.filter((w, k) => w > 0.5 && !(series[k - 1] > 0.5)).length, peak = (...args) => Math.max(...blinkOf(...args));
	const near = (value, expected) => Math.abs(value - expected) < 1e-6;
	expect("an expression that leaves the lids alone blinks, block or blend (10 s)", count(blinkOf("surprised", lidFace)) >= 2 && count(blinkOf("excited", lidFace)) >= 2 && count(blinkOf("talk", lidFace)) >= 2, [count(blinkOf("surprised", lidFace)), count(blinkOf("excited", lidFace))]);
	expect("block on eyes it shuts never blinks; block on eyes opened wider blinks whole", peak("happy", lidFace) === 0 && peak("surprised", lidFace) === 1, [peak("happy", lidFace), peak("surprised", lidFace)]);
	expect("blend: a blink closes what is left (sad 0.34 -> 0.66, angry 0.24 -> 0.76, wider -> 1)", near(peak("sad", lidFace), 0.66) && near(peak("angry", lidFace), 0.76) && peak("excited", lidFace) === 1 && peak("talk", lidFace) === 1, [peak("sad", lidFace), peak("angry", lidFace), peak("excited", lidFace)]);
	expect("by the expression's weight (sad at 0.5 -> 0.83); block short of shut as blend (0.14 -> 0.86)", near(peak("sad", lidFace, 0.5), 0.83) && near(peak("faint", lidFace), 0.86), [peak("sad", lidFace, 0.5), peak("faint", lidFace)]);
	expect("a face never measured keeps the file's rule (block 0, blend at 1 -> 0, at 0.5 -> 0.5)", peak("happy", face) === 0 && peak("shy", face) === 0 && peak("shy", face, 0.5) === 0.5, [peak("happy", face), peak("shy", face), peak("shy", face, 0.5)]);
	const cuts = [{ frame: 0, face: "happy", weight: 1, cut: true }, { frame: 24, face: "sad", weight: 1, cut: true }, { frame: 36, face: "talk", weight: 1 }];
	const at = (list, f) => faceWeights(list, f, { seed: "none" });
	expect("a cut key is in place at its first frame, the last one gone", at(cuts, 24).sad === 1 && !at(cuts, 24).happy, JSON.stringify(at(cuts, 24)));
	expect("the next step of the shot eases in (half way 3 frames in)", Math.abs(at(cuts, 39).talk - 0.5) < 1e-9 && Math.abs(at(cuts, 39).sad - 0.5) < 1e-9, JSON.stringify(at(cuts, 39)));
	const old = cuts.map(({ frame, face: name, weight }) => ({ frame, face: name, weight }));
	expect("keys without the mark ease in as before", at(old, 24).happy === 1 && !at(old, 24).sad && Math.abs(at(old, 27).sad - 0.5) < 1e-9, JSON.stringify(at(old, 27)));
	const kept = facesOf({ faces: [{ frame: 0, face: "happy", cut: true }, { frame: 10, face: "sad", cut: "yes" }, { frame: 20, face: "shy", cut: 1 }] }).faces;
	expect("facesOf keeps cut: true and drops another value", JSON.stringify(kept) === JSON.stringify([{ frame: 0, face: "happy", weight: 1, cut: true }, { frame: 10, face: "sad", weight: 1 }, { frame: 20, face: "shy", weight: 1 }]), JSON.stringify(kept));
}

// --- (d) the cast onto an episode -----------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), "vroid-cast-")), dir = join(root, "episodes", "ep1");
mkdirSync(join(dir, "cast"), { recursive: true });
const timeline = { fps: 24, sets: { a: { name: "Entrée", cast: ["Noé, 17 ans", "Sami, 17 ans"] }, b: { name: "Cuisine", cast: ["Claire, 45 ans", "Noé"] } },
	shots: [{ id: "s01", set: "a", subject: "Noé", faces: { "Noé": "nervous > shy+blush", Sami: "happy" } }, { id: "s02", set: "a", subject: "Sami", faces: { Sami: "frowny" }, says: { Sami: "Salut Noé" } }], segments: [] };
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
expect("its faces come from the shots: in place at the cut, a change easing in at mid-shot, neutral at the cut of a shot without one", JSON.stringify(noe.faces) === JSON.stringify([{ frame: 0, face: "nervous", weight: 1, cut: true }, { frame: 24, face: "shy+blush", weight: 1 }, { frame: 48, face: "neutral", weight: 1, cut: true }]), JSON.stringify(noe.faces));
expect("the .vrm is embedded once, a character without a figure is listed", saved.resources.assets.length === 1 && saved.resources.assets[0].id === assetId && done.unmatched.includes("char-b"));
expect("a second run changes nothing", applyCastSkins({ slug: "ep1", rootDir: root }).changed === false);
{
	// episode.json springs: false keeps each figure's hair and loose clothes stiff: a mark on the character, kept by the
	// Studio's entry, read by the skin, which then binds no chain (none of its bones turned); without it the mark goes
	const savedNoe = () => JSON.parse(readFileSync(join(dir, "project.cclayproject"), "utf8")).scenes.scenes[0].stage.characters[0];
	writeFileSync(join(dir, "episode.json"), JSON.stringify({ slug: "ep1", springs: false }));
	const stiff = applyCastSkins({ slug: "ep1", rootDir: root }), marked = savedNoe();
	writeFileSync(join(dir, "episode.json"), JSON.stringify({ slug: "ep1" }));
	const loose = applyCastSkins({ slug: "ep1", rootDir: root }), unmarked = savedNoe();
	expect("springs: false marks each figure, the Studio's entry keeps the mark (and nothing else), its absence takes it away", stiff.changed && marked.springs === false && createCharacterEntry(marked, 0).springs === false && !("springs" in createCharacterEntry({ ...marked, springs: "no" }, 0)) && loose.changed && !("springs" in unmarked) && !("springs" in createCharacterEntry(unmarked, 0)), JSON.stringify([stiff.changed, marked.springs, loose.changed, unmarked.springs]));
	const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8"), vroid = readFileSync(new URL("../src/vroid-skin.jsx", import.meta.url), "utf8");
	expect("the Studio hands the mark to the skin, which binds no chain under it", /<VroidSkin [^>]*springs=\{view\.entry\.springs !== false\}/.test(app) && /figure && sway \? bindSprings\(/.test(vroid) && /springs: sway = true/.test(vroid));
}
process.env.COZYCLAY_VROID = "on";
writeFileSync(join(dir, "episode.json"), JSON.stringify({ slug: "ep1" }));
const facts = episodeFacts("ep1", root), setup = gate({ kind: "setup" }, facts, null).join(" | ");
expect("the setup asks for the missing figures and the unknown faces", /sans figure anime : Sami, Claire/.test(setup) && /expressions inconnues dans faces : frowny/.test(setup), setup);
expect("the setup flags a line its shot's words do not hold", /s02 : la réplique de Sami « Salut Noé » n'est pas dans les mots de ce plan/.test(setup), setup);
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
