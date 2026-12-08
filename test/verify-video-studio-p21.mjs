#!/usr/bin/env node
// Video Studio mouths on the lines a character says (shots[].says), never on the narrator's text. No Studio, no render:
//   (a) plan.mjs keeps a shot's says; cast-skins.mjs sayIssues flags a line not among its shot's words, a name not of the
//       shot and a line its shot shows twice, and finds a line whatever its case, accents, apostrophes and punctuation.
//   (b) applyCastSkins writes the speaker's mouth keys in its scene's frames (a shot not at frame 0, a segment with from,
//       reverse): open on each word of the line, shut before, after and in a silence; shapes from the vowels; nothing for
//       the narration, a character without a line, or an episode with mouth: false; a second run changes nothing.
//   (c) character-skin.js mouthOf keeps valid keys only, through createCharacterEntry (the Studio's save).
//   (d) vrm-mouth.js / vrm-face.js: the shape mid-word, none in a silence, an expression's overrideMouth (block, blend,
//       measured lips), and exactly the weights of before when a character has no mouth keys.
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as THREE from "three";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { applyCastSkins, sayIssues } from "../bin/video-studio/cast-skins.mjs";
import { mouthOf } from "../src/character-skin.js";
import { createCharacterEntry } from "../src/scenes.js";
import { bindFace, faceWeights, readVrmFace } from "../src/vrm-face.js";
import { mouthWeights } from "../src/vrm-mouth.js";

let failures = 0;
const expect = (name, condition, detail = "") => { console.log(`${condition ? "PASS" : "FAIL"} ${name}${condition ? "" : ` — ${detail}`}`); if (!condition) failures += 1; };
const word = (i, w, fs, fe, p) => ({ i, w, ...(p ? { p } : {}), s: fs / 24, e: fe / 24, fs, fe });

// --- (a) the plan ------------------------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), "p21-")), dirOf = (slug) => join(root, "episodes", slug);
const words = [word(0, "Il", 0, 5), word(1, "dit", 5, 10, ":"), word(2, "«Je", 20, 26), word(3, "danse", 34, 44), word(4, "bien»,", 44, 50), word(5, "puis", 52, 58), word(6, "part", 58, 64, "."), word(7, "À", 70, 74), word(8, "l’époque,", 74, 82), word(9, "Regarde-moi", 82, 92, ".")];
mkdirSync(dirOf("plan"), { recursive: true });
writeFileSync(join(dirOf("plan"), "words.json"), JSON.stringify(words));
writeFileSync(join(dirOf("plan"), "episode.json"), JSON.stringify({ slug: "plan", fps: 24, aspect: "9:16", lead: 0,
	shots: [{ id: "S1", set: "a", subject: "Noé", faces: { Noé: "neutral" }, says: { Noé: "Je danse bien" } }, { id: "S2", set: "a", subject: "Noé" }],
	edit: [{ at: "start", shot: "S1" }, { at: "w:7", shot: "S2" }] }));
const { timeline: planned } = planEpisode({ slug: "plan", rootDir: root });
expect("video_plan keeps a shot's says as it keeps faces", JSON.stringify(planned.shots[0].says) === JSON.stringify({ Noé: "Je danse bien" }) && planned.shots[0].faces && !("says" in planned.shots[1]), JSON.stringify(planned.shots));

const shot = (id, extra = {}) => ({ id, set: "a", subject: "Noé", faces: { Noé: "neutral", Sami: "happy" }, ...extra });
const seg = (id, s, startFrame, endFrame, list, extra = {}) => ({ id, shot: s, startFrame, endFrame, durationFrames: endFrame - startFrame, fromSec: 0, reverse: false, words: list, ...extra });
const base = { fps: 24, shots: [shot("S1"), shot("S2")], segments: [seg("seg01", "S1", 0, 68, [0, 1, 2, 3, 4, 5, 6]), seg("seg02", "S2", 68, 100, [7, 8, 9])] };
const plan = (says1, says2, extra = {}) => ({ ...base, ...extra, shots: [shot("S1", says1 ? { says: says1 } : {}), shot("S2", says2 ? { says: says2 } : {})] });
expect("a line found whatever its case, accents, apostrophes and punctuation", sayIssues(plan({ Noé: "je DANSE, bien !" }, { noe: ["a l'epoque", "Regarde moi"] }), words).length === 0, sayIssues(plan({ Noé: "je DANSE, bien !" }, { noe: ["a l'epoque", "Regarde moi"] }), words).join(" | "));
const missing = sayIssues(plan({ Noé: "Je chante bien" }, { Noé: "Il dit" }), words);
expect("a line not among its shot's words is flagged (another shot's words too)", missing.length === 2 && /S1 : la réplique de Noé « Je chante bien »/.test(missing[0]) && /^S2 : /.test(missing[1]), missing.join(" | "));
const stranger = sayIssues(plan({ Claire: "Je danse bien" }), words);
expect("a line given to a name that is not of the shot is flagged", stranger.length === 1 && /says\.Claire n'est pas un personnage de ce plan/.test(stranger[0]), stranger.join(" | "));
expect("no says, nothing to say", sayIssues(plan(), words).length === 0 && sayIssues(null, null).length === 0);
const twice = { ...plan({ Noé: "Regarde-moi" }), segments: [seg("seg01", "S1", 0, 68, [0, 1, 2, 3, 4, 5, 6]), seg("seg02", "S1", 68, 100, [7, 8, 9])] };
expect("a line on frames its shot shows in another segment is flagged", /S1 : la réplique de Noé « Regarde-moi » tombe sur des images du plan que seg01 montre aussi/.test(sayIssues(twice, words).join(" | ")), sayIssues(twice, words).join(" | "));

// --- (b) the mouth keys -----------------------------------------------------------------------------------------------
// S1 at frame 30 of its scene, its segment from 0.5 s (12 frames): episode frame F shows scene frame 42 + F
const ROW = 30, FROM = 12, at = (f) => ROW + FROM + f;
const rows = [{ id: "S1", startFrame: ROW, endFrame: ROW + FROM + 67 }, { id: "S2", startFrame: ROW + FROM + 68, endFrame: ROW + FROM + 100 }];
let n = 0;
/** Writes an episode and returns the saved characters after applyCastSkins (and the result). */
function cast(timeline, { episode = {}, characters = [{ id: "lowvis-Noe" }, { id: "char-b", subject: "Sami" }] } = {}) {
	const slug = `ep${++n}`, dir = dirOf(slug);
	mkdirSync(join(dir, "cast"), { recursive: true });
	writeFileSync(join(dir, "words.json"), JSON.stringify(words));
	writeFileSync(join(dir, "episode.json"), JSON.stringify({ slug, ...episode }));
	writeFileSync(join(dir, "timeline.json"), JSON.stringify(timeline));
	writeFileSync(join(dir, "cast", "noe.vrm"), "vrm");
	writeFileSync(join(dir, "cast", "sami.vrm"), "vrm");
	writeFileSync(join(dir, "cast", "cast.json"), JSON.stringify({ members: { Noé: { file: "cast/noe.vrm", assetId: "mesh-noe", skin: { rigImport: { assetId: "mesh-noe" } } }, Sami: { file: "cast/sami.vrm", assetId: "mesh-sami", skin: { rigImport: { assetId: "mesh-sami" } } } } }));
	writeFileSync(join(dir, "project.cclayproject"), JSON.stringify({ scenes: { scenes: [{ id: "set-a", shotDocument: { shots: rows }, stage: { characters: characters.map((c) => ({ model: "x-bot-tpose", ...c })) } }] }, resources: { assets: [] } }));
	const result = applyCastSkins({ slug, rootDir: root });
	const read = () => JSON.parse(readFileSync(join(dir, "project.cclayproject"), "utf8")).scenes.scenes[0].stage.characters;
	return { result, characters: read(), again: () => ({ result: applyCastSkins({ slug, rootDir: root }), characters: read() }), slug, dir };
}
const from = { segments: [seg("seg01", "S1", 0, 68, [0, 1, 2, 3, 4, 5, 6], { fromSec: 0.5 }), seg("seg02", "S2", 68, 100, [7, 8, 9])] };
const said = cast(plan({ Noé: "Je danse bien" }, null, from)), noe = said.characters[0], sami = said.characters[1];
const open = (keys, f) => Object.values(mouthWeights(keys, f)).reduce((a, b) => a + b, 0);
const mids = [23, 39, 47].map((f) => open(noe.mouth, at(f)));
expect("the mouth opens mid-word on each word of the line", mids.every((w) => w > 0.3), mids);
const shut = [...Array.from({ length: 20 }, (_, f) => f), 29, 30, 31, 32, 33, ...Array.from({ length: 48 }, (_, k) => 52 + k)].filter((f) => open(noe.mouth, at(f)) > 0);
expect("shut before the line (the narrator's « Il dit »), in its silence and after it", !shut.length, shut);
expect("no key outside the line (scene frames of its first word to its end)", noe.mouth.every((k) => k.frame >= at(20) && k.frame <= at(50)) && noe.mouth[0].frame === at(20) && noe.mouth.at(-1).weight === 0, JSON.stringify(noe.mouth));
expect("in the shot's frames of its scene: a shot not at 0, a segment from 0.5 s", noe.mouth[0].frame === 62 && noe.mouth.some((k) => k.frame === at(34) && k.weight > 0), JSON.stringify(noe.mouth.slice(0, 3)));
const shapes = noe.mouth.filter((k) => k.weight > 0.5).map((k) => `${k.frame - FROM - ROW}:${k.shape}`).join(" ");
expect("shapes from the vowels (je: ee, danse: aa without its silent e, bien: ih then ee)", shapes === "20:ee 34:aa 44:ih 47:ee", shapes);
expect("the open mouth stays modest (at most 0.7)", noe.mouth.every((k) => k.weight <= 0.7));
expect("nothing for a character without a line", !("mouth" in sami) && said.result.skinned.includes("Sami"), JSON.stringify(sami));
expect("a second run changes nothing", said.again().result.changed === false);
const narrator = cast(plan(null, null, from));
expect("the narrator's text never moves a mouth (no says: no mouth keys at all)", narrator.characters.every((c) => !("mouth" in c)) && narrator.result.skinned.length === 2, JSON.stringify(narrator.characters.map((c) => c.mouth)));
const reversed = cast(plan({ Noé: "Je danse bien" }, null, { segments: [seg("seg01", "S1", 0, 68, [0, 1, 2, 3, 4, 5, 6], { fromSec: 0.5, reverse: true }), seg("seg02", "S2", 68, 100, [7, 8, 9])] })).characters[0];
const back = (f) => ROW + FROM + 67 - f; // a reversed segment shows episode frame F on its last frame minus F
expect("a reversed segment: the words where the clip shows them, shut where it shows the narration", [23, 39, 47].every((f) => open(reversed.mouth, back(f)) > 0.3) && [5, 30, 60].every((f) => open(reversed.mouth, back(f)) === 0), JSON.stringify(reversed.mouth));
const off = cast(plan({ Noé: "Je danse bien" }, null, from), { episode: { mouth: false } });
expect("episode.json mouth: false: no mouth keys", off.characters.every((c) => !("mouth" in c)));
writeFileSync(join(said.dir, "timeline.json"), JSON.stringify(plan(null, null, from)));
expect("a line taken out of the plan takes its keys away", !("mouth" in said.again().characters[0]));
const flagged = cast(plan({ Noé: "Je chante" }, null, from));
expect("applyCastSkins says what the plan's lines leave unmet, and writes no mouth for them", /Je chante/.test(flagged.result.says?.[0]) && !("mouth" in flagged.characters[0]), JSON.stringify(flagged.result));

// --- (c) the Studio's save --------------------------------------------------------------------------------------------
const keys = [{ frame: 12, shape: "ee", weight: 0 }, { frame: 4, shape: "aa", weight: 0.65 }, { frame: 5, shape: "ah", weight: 0.5 }, { frame: -1, shape: "oh", weight: 0.5 }, { frame: 6, shape: "ou", weight: 1.2 }, { frame: 7, shape: "ih", weight: -0.1 }, { frame: 8, shape: "ih" }, "x", { frame: 9.4, shape: "oh", weight: 0.3 }];
expect("mouthOf keeps valid keys only, by frame", JSON.stringify(mouthOf({ mouth: keys }).mouth) === JSON.stringify([{ frame: 4, shape: "aa", weight: 0.65 }, { frame: 9, shape: "oh", weight: 0.3 }, { frame: 12, shape: "ee", weight: 0 }]), JSON.stringify(mouthOf({ mouth: keys })));
expect("mouthOf of no keys is nothing", JSON.stringify(mouthOf({})) === "{}" && JSON.stringify(mouthOf({ mouth: [{ frame: 1, shape: "xx", weight: 0.5 }] })) === "{}");
const saved = createCharacterEntry(JSON.parse(JSON.stringify(createCharacterEntry({ id: "char-a", model: "x-bot-tpose", faces: [{ frame: 0, face: "happy" }], mouth: noe.mouth }, 0))), 0);
expect("the mouth keys survive the Studio's save, next to faces", JSON.stringify(saved.mouth) === JSON.stringify(noe.mouth) && saved.faces?.length === 1);

// --- (d) the drawing ----------------------------------------------------------------------------------------------------
const track = [{ frame: 10, shape: "aa", weight: 0.6 }, { frame: 16, shape: "aa", weight: 0 }, { frame: 30, shape: "oh", weight: 0.6 }, { frame: 36, shape: "oh", weight: 0 }];
const fileFace = readVrmFace({ nodes: [{ name: "Face" }], extensions: { VRMC_vrm: { expressions: { preset: { aa: { morphTargetBinds: [{ node: 0, index: 0 }] }, happy: { overrideMouth: "blend" }, surprised: { overrideMouth: "block" }, relaxed: {} } } } } });
expect("readVrmFace reads overrideMouth", fileFace.expressions.happy.mouth === "blend" && fileFace.expressions.surprised.mouth === "block" && fileFace.expressions.relaxed.mouth === "none");
const w = (f, faces = [], face = fileFace) => faceWeights(faces, f, { seed: "x", face, mouth: track });
expect("the shape mid-word, eased in over two frames", Math.abs(w(13).aa - 0.6) < 1e-9 && Math.abs(w(11).aa - 0.3) < 1e-9 && Math.abs(w(33).oh - 0.6) < 1e-9, JSON.stringify([w(11), w(13), w(33)]));
expect("none in a silence, none before the first key", !w(22).aa && !w(22).oh && !w(5).aa, JSON.stringify(w(22)));
expect("an expression in block holds the mouth", !w(13, [{ frame: 0, face: "surprised", weight: 1 }]).aa);
expect("blend at weight 1 (never measured) holds it, at 0.5 halves it", !w(13, [{ frame: 0, face: "happy", weight: 1 }]).aa && Math.abs(w(13, [{ frame: 0, face: "happy", weight: 0.5 }]).aa - 0.3) < 1e-9);
expect("an expression without a rule leaves it", Math.abs(w(13, [{ frame: 0, face: "relaxed", weight: 1 }]).aa - 0.6) < 1e-9);

// measured on the face's geometry (bindFace: lips, the share of aa's opening an expression already does): a smile that
// opens the mouth half as aa lets half the mouth through, one that opens it as much or more lets none
const geometry = new THREE.BufferGeometry(), target = (moves) => new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap((v) => moves[v] ?? [0, 0, 0]), 3);
geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Array(12).fill(0), 3));
geometry.morphAttributes.position = [target({ 0: [0, -1, 0], 1: [0, -1, 0] }), target({ 0: [0.3, -0.7, 0], 1: [-0.3, -0.7, 0] }), target({ 0: [0, 0.3, 0], 1: [0, 0.3, 0] }), target({ 2: [0, -1, 0], 3: [0, -1, 0] })];
geometry.morphTargetsRelative = true;
const faceMesh = Object.assign(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()), { name: "Face" });
faceMesh.updateMorphTargets();
const bind = (index, weight = 1, rules = {}) => ({ morphTargetBinds: [{ node: 0, index, weight }], ...rules });
const json = { nodes: [{ name: "Face" }], extensions: { VRMC_vrm: { expressions: {
	preset: { blink: bind(0), aa: bind(3), happy: bind(1, 1, { overrideBlink: "block", overrideMouth: "blend" }), surprised: bind(2, 1, { overrideBlink: "block", overrideMouth: "block" }), sad: bind(0, 0.34, { overrideBlink: "blend", overrideMouth: "blend" }) },
	custom: { shy: bind(3, 0.4, { overrideBlink: "blend", overrideMouth: "blend" }), wide: bind(3, 1.3, { overrideMouth: "blend" }), blush: {} },
} } } };
const measured = readVrmFace(json);
bindFace(new THREE.Group().add(faceMesh), measured);
expect("bindFace measures how far each expression opens the mouth along aa", measured.expressions.aa.lips === 1 && Math.abs(measured.expressions.shy.lips - 0.4) < 1e-6 && measured.expressions.happy.lips === 0, JSON.stringify(Object.fromEntries(Object.entries(measured.expressions).map(([k, d]) => [k, d.lips]))));
expect("measured blend: what the expression leaves (shy opens 0.4 of aa -> 0.6 of the mouth; one that opens none leaves it whole; one past aa none)", Math.abs(w(13, [{ frame: 0, face: "shy", weight: 1 }], measured).aa - 0.6 * 0.6) < 1e-6 && Math.abs(w(13, [{ frame: 0, face: "happy", weight: 1 }], measured).aa - 0.6) < 1e-9 && !w(13, [{ frame: 0, face: "wide", weight: 1 }], measured).aa, JSON.stringify(w(13, [{ frame: 0, face: "shy", weight: 1 }], measured)));

// without mouth keys, the weights of before (blinks, eased keys, cut keys, block/blend, measured lids): the digest the
// face gave before the mouth was added (src/vrm-face.js of 5a751042, the same 7200 calls)
delete json.extensions.VRMC_vrm.expressions.custom.wide;
const before = readVrmFace(json), beforeMeasured = readVrmFace(json);
const mesh2 = Object.assign(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()), { name: "Face" });
mesh2.updateMorphTargets();
bindFace(new THREE.Group().add(mesh2), beforeMeasured);
const lists = [[], [{ frame: 0, face: "happy", weight: 1 }, { frame: 40, face: "shy+blush", weight: 0.6 }], [{ frame: 0, face: "happy", weight: 1, cut: true }, { frame: 50, face: "sad", weight: 1, cut: true }, { frame: 70, face: "surprised", weight: 1 }, { frame: 120, face: "neutral", weight: 1 }], [{ frame: 10, face: "sad+shy", weight: 0.5 }]];
const digest = (extra) => { const out = []; for (const face of [null, before, beforeMeasured]) for (const faces of lists) for (const seed of ["char-a", "x"]) for (let f = 0; f < 300; f++) out.push(faceWeights(faces, f, { seed, face, ...extra })); return createHash("sha256").update(JSON.stringify(out)).digest("hex"); };
const BEFORE = "c618a18c80da5c1d5f48a51a39aef8c82b78fb51432602f4d21c2c280bae0600";
expect("no mouth keys: the expressions, blinks and cut keys weigh exactly as before", digest({}) === BEFORE && digest({ mouth: [] }) === BEFORE && digest({ mouth: null }) === BEFORE, digest({}));

console.log(failures ? `FAIL ${failures}` : "PASS all");
process.exit(failures ? 1 : 0);
