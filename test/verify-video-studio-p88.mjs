#!/usr/bin/env node
// Video Studio p88 (lot C4ab, docs/notes/lot-C4ab-lumiere-eau-2026-12-12.md): light that changes, and water.
//  1. The prop-layer verb `level` { to, over?, ease?, pulse? } is compiled into the clip's per-frame `level` (the Studio's
//     lvl track): at once, over frames, pulse, 1 before the first key, clamped to 0..4; an object with no glow, light or
//     effect gets a note and nothing written.
//  2. The level goes all the way: clip -> installClip's raw take (lvl) -> encoded track -> placedTake -> trackLevel, and
//     the glow and the light of the Studio's place pass follow it frame by frame.
//  3. The water presets (water, splash, drip, foam) are known to the record, the schema and the plan, and their particles
//     are a function of the frame alone (the same frame twice, the same positions), drops that fall to the floor.
import assert from "node:assert/strict";
import * as THREE from "three";
import { buildClip } from "../src/lowvis/engine-simple/engine.js";
import { serializeClip, validateClip } from "../src/lowvis/clip.js";
import { levelAt } from "../src/lowvis/engine-simple/prop-keys.js";
import { studioScene } from "../src/lowvis/studio/scene.js";
import { installClip } from "../src/lowvis/studio/install.js";
import { decodeRawTrack } from "../src/motion-v4/track/codec.js";
import { placedTake } from "../src/motion-v4/track/literal.js";
import { objectTracksOf } from "../src/motion3/object-tracks.js";
import { trackLevel } from "../src/object-travel.js";
import { skeletonFor } from "../src/motion3/rigs/index.js";
import { TRACK_RIG } from "../src/lowvis/studio/take.js";
import { placeObjectLook } from "../src/scene-light-place.js";
import { createSceneObject } from "../src/scene-objects.js";
import { normalizeObjectGlow, normalizeObjectLight } from "../src/object-look.js";
import { EFFECT_PRESETS, EFFECT_VALUE_SCHEMA, normalizeEffect } from "../src/effects/effect-record.js";
import { evaluateEffects } from "../src/effects/simulate.js";
import { effectsMessage, fxDirection } from "../bin/video-studio/video-cues.mjs";

let failures = 0;
async function check(name, fn) {
	try { await fn(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.log(`FAIL ${name} - ${error.stack?.split("\n").slice(0, 3).join(" | ") ?? error.message}`); }
}

const F = 48;
const scene = (lit) => ({ frames: F, characters: [{ id: "a", at: [0, 0], heading: 0 }], props: [{ id: "tv", size: [0.8, 0.5, 0.05], at: [0, 1, 2] }, { id: "rock", size: [0.4, 0.4, 0.4], at: [1.5, 0.2, 2] }], ...(lit ? { lit } : {}) });
const levels = (spec, lit = ["tv"]) => {
	const { clip } = buildClip({ demo: "p88", ...spec }, scene(lit));
	const json = JSON.parse(serializeClip(clip));
	return { clip, json, tv: json.props.find((p) => p.id === "tv").level, rock: json.props.find((p) => p.id === "rock").level, notes: clip.notes.filter((n) => /level/.test(n)) };
};

await check("level at once: 1 before the first key, the value from its frame, clamped to 0..4", () => {
	const { tv, json } = levels({ tv: [[10, "level", { to: 0 }], [30, "level", { to: 9 }]] });
	assert.equal(tv.length, F);
	assert.ok(tv.slice(0, 10).every((v) => v === 1), "1 before the first key");
	assert.ok(tv.slice(10, 30).every((v) => v === 0) && tv.slice(30).every((v) => v === 4), `0 from f10, 9 cut to 4 from f30: ${tv}`);
	assert.ok(validateClip(json).ok, validateClip(json).errors.join(" | "));
	const low = levels({ tv: [[5, "level", { to: -3 }]] }).tv;
	assert.ok(low.slice(5).every((v) => v === 0), "negative cut to 0");
});

await check("level over n frames: from the level before to `to` in n frames, eased, then held", () => {
	const { tv } = levels({ tv: [[0, "level", { to: 0 }], [10, "level", { to: 2, over: 10 }]] });
	assert.ok(tv[9] === 0 && tv[10] === 0, `starts from 0 on its own frame: ${tv[9]} ${tv[10]}`);
	for (let f = 11; f < 20; f += 1) assert.ok(tv[f] > tv[f - 1], `rises f${f}: ${tv[f - 1]} -> ${tv[f]}`);
	assert.ok(tv[15] > 0.5 && tv[15] < 1.5, `about halfway in the middle: ${tv[15]}`);
	assert.ok(tv[20] === 2 && tv[F - 1] === 2, "reaches `to` after over frames and holds it");
	const fromOne = levels({ tv: [[10, "level", { to: 3, over: 4, ease: "linear" }]] }).tv;
	assert.ok(fromOne[9] === 1 && Math.abs(fromOne[12] - 2) < 1e-4 && fromOne[14] === 3, `no earlier key: it starts from 1: ${fromOne.slice(9, 15)}`);
});

await check("level pulse: alternates between to and low (0 by default) every `every` frames until the next key", () => {
	const { tv } = levels({ tv: [[6, "level", { to: 3, pulse: { every: 4 } }], [30, "level", { to: 1 }]] });
	assert.ok(tv.slice(0, 6).every((v) => v === 1));
	assert.deepEqual(tv.slice(6, 30), [3, 3, 3, 3, 0, 0, 0, 0, 3, 3, 3, 3, 0, 0, 0, 0, 3, 3, 3, 3, 0, 0, 0, 0], "to, low, to, low...");
	assert.ok(tv.slice(30).every((v) => v === 1), "the next key ends the pulse");
	const lowTwo = levels({ tv: [[0, "level", { to: 4, pulse: { every: 2, low: 0.5 } }]] }).tv;
	assert.deepEqual(lowTwo.slice(0, 6), [4, 4, 0.5, 0.5, 4, 4]);
	assert.throws(() => levels({ tv: [[0, "level", { to: 1, pulse: { every: 0 } }]] }), /pulse wants every/);
	assert.throws(() => levels({ tv: [[0, "level", {}]] }), /level wants to/);
});

await check("an object with no glow, light or effect: a note, nothing written; a scene that does not say, writes", () => {
	const dark = levels({ rock: [[5, "level", { to: 2 }]], tv: [[5, "level", { to: 2 }]] });
	assert.equal(dark.rock, undefined, "no level on the rock");
	assert.equal(dark.json.props.find((p) => p.id === "rock").shown, undefined);
	assert.equal(dark.notes.length, 1);
	assert.match(dark.notes[0], /^rock: level changes nothing.*nothing written/);
	assert.ok(dark.tv?.length === F, "the tv (lit) is written");
	const told = levels({ rock: [[5, "level", { to: 2 }]] }, null);
	assert.equal(told.rock.length, F, "a scene with no `lit` list (a demo) writes every level");
	assert.equal(levels({ tv: [[5, "level", { to: 2 }]] }).rock, undefined, "no key, no level");
	assert.equal(levelAt([], 7), 1);
});

const row = (id, over) => ({ id, name: id, renderer: "cube", x: 0, y: 0, z: 2, rot: 0, footprint: { width: 0.8, depth: 0.05 }, height: 0.5, scaleX: 1, scaleY: 1, scaleZ: 1, ...over });
const recorder = () => { const calls = []; return { calls, run: async (action, args) => { calls.push({ action, args }); return { affectedIds: [action === "character.add" ? args.character.id : args.characterId] }; } }; };

await check("studioScene lists as `lit` the props that have a glow, a light or an effect, and only those", () => {
	const objects = [row("S1", { name: "tv", glow: { color: "#88aaff", intensity: 4, halo: 1 } }), row("S2", { name: "rock", x: 2 }), row("S3", { name: "lamp", renderer: "light", light: { type: "point", intensity: 3 }, footprint: { width: 0, depth: 0 }, height: 0, y: 2 })];
	const { scene: s } = studioScene({ characters: [{ id: "A", model: TRACK_RIG, x: 0, z: 0, rot: 0 }], objects }, { turn: true, kinds: true });
	assert.deepEqual(s.lit.sort(), ["lamp", "tv"].sort(), JSON.stringify(s));
	assert.ok(s.props.some((p) => p.id === "rock") && !s.lit.includes("rock"));
});

await check("the level reaches the Studio: clip -> installClip lvl track -> encoded raw take -> placed take -> trackLevel, glow and light follow", async () => {
	const objects = [row("S1", { name: "tv", glow: { color: "#88aaff", intensity: 4, halo: 1 } }), row("S2", { name: "lamp", renderer: "light", light: { type: "point", intensity: 3 }, footprint: { width: 0, depth: 0 }, height: 0, y: 2, x: 1 }), row("S3", { name: "rock", x: 2 }), row("S4", { name: "orb", x: -1, y: 1, glow: { color: "#ffaa33", intensity: 5, halo: 1 } })];
	const read = studioScene({ characters: [{ id: "A", model: TRACK_RIG, x: 0, z: 0, rot: 0 }], objects }, { turn: true, kinds: true });
	const spec = { demo: "p88", tv: [[0, "level", { to: 0 }], [12, "level", { to: 1, over: 6 }]], lamp: [[8, "level", { to: 3, pulse: { every: 3 } }]], rock: [[4, "level", { to: 2 }]], orb: [[0, "move", { to: [-1, 1.5, 2], over: 20 }], [6, "level", { to: 2 }]] };
	const { clip } = buildClip(spec, { frames: F, ...read.scene, props: read.scene.props.map((p) => (p.id === "orb" ? { ...p, moves: true } : p)) });
	const json = JSON.parse(serializeClip(clip));
	assert.deepEqual(validateClip(json).errors.filter((e) => /level/.test(e)), [], "the clip's levels are valid");
	const rec = recorder(), done = await installClip(json, rec.run, { existing: read.ids, turn: true });
	assert.ok(done.ok);
	const raw = rec.calls.find((c) => c.action === "motion.v4.install").args.raw, sk = skeletonFor(TRACK_RIG);
	assert.ok(raw.objects.S1?.lvl && raw.objects.S2?.lvl, `lvl tracks for the tv and the lamp: ${Object.keys(raw.objects)}`);
	assert.equal(raw.objects.S1.pos, undefined, "a lit object that does not move gets { lvl } alone");
	assert.equal(raw.objects.S3, undefined, "the rock (no glow, light or effect) has no track");
	assert.ok(raw.objects.S4?.pos && raw.objects.S4?.lvl, `a lit object that moves keeps its place track and gets lvl too: ${Object.keys(raw.objects.S4 ?? {})}`);
	const take = placedTake(decodeRawTrack(raw, sk), { position: [0, 0, 0], yaw: 0 }), tracks = objectTracksOf({ motionFor: () => take }, [{ id: "lowvis-a" }]);
	const clipLevel = (id) => json.props.find((p) => p.id === id).level;
	for (const [studio, name] of [["S1", "tv"], ["S2", "lamp"]]) for (let f = 0; f < F; f += 1) assert.ok(Math.abs(trackLevel(studio, f, { objectTracks: tracks }) - clipLevel(name)[f]) < 1e-5, `${name} f${f}`);
	assert.equal(trackLevel("S1", 3, { objectTracks: tracks }), 0, "the screen is dark before f12");
	assert.equal(trackLevel("S1", 30, { objectTracks: tracks }), 1, "and lit as set after");
	assert.equal(trackLevel("S3", 5, { objectTracks: tracks }), 1, "an object with no track reads 1");
	// the place pass: the same frames drive the light's intensity and the glow
	const tv = { ...createSceneObject("sphere", []), id: "S1", glow: normalizeObjectGlow({ color: "#88aaff", intensity: 4, halo: 1 }) }, lamp = { ...createSceneObject("point-light", []), id: "S2", light: normalizeObjectLight({ intensity: 3, color: "#ff3322" }) };
	const group = (o) => { const g = new THREE.Group(); g.scale.set(o.scaleX, o.scaleY, o.scaleZ); if (o.light) g.add(Object.assign(new THREE.PointLight(), { userData: { sceneLight: true } })); else g.add(new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshStandardMaterial())); return g; };
	const tvGroup = group(tv), lampGroup = group(lamp), context = { fps: 24, objectTracks: tracks };
	const emissive = (f) => { placeObjectLook(tvGroup, tv, f, context); return tvGroup.children.find((c) => c.isMesh).material.emissiveIntensity; };
	const lamps = (f) => { placeObjectLook(lampGroup, lamp, f, context); return lampGroup.children.find((c) => c.isLight).intensity; };
	assert.equal(emissive(3), 0, "dark screen");
	assert.equal(emissive(30), 4, "lit screen: its glow as set");
	assert.ok(emissive(15) > 0 && emissive(15) < 4, "coming on");
	const [lit, off] = [lamps(8), lamps(11)];
	assert.ok(lit > 0 && off === 0 && lamps(1) > 0, `the light pulses (f8 ${lit}, f11 ${off}), as set before the key (f1 ${lamps(1)})`);
	assert.ok(Math.abs(lit - lamps(1) * 3) < 1e-9, "level 3 is three times the light as set");
});

const WATER = ["water", "splash", "drip", "foam"];

await check("water presets: known to the record and its schema, and named for the plan", () => {
	for (const name of WATER) {
		assert.ok(EFFECT_PRESETS[name], name);
		assert.ok(EFFECT_VALUE_SCHEMA.properties.preset.enum.includes(name), `schema enum ${name}`);
		const effect = normalizeEffect({ preset: name });
		assert.equal(effect.preset, name);
		for (const key of ["rate", "life", "size", "speed", "spread", "gravity", "opacity"]) assert.ok(Number.isFinite(effect[key]), `${name}.${key}`);
		assert.equal(effect.additive, false, `${name} is opaque, not additive (toon drops)`);
	}
	assert.ok(EFFECT_PRESETS.water.gravity > 0 && EFFECT_PRESETS.foam.gravity <= 0.1, "drops fall, foam stays");
	const text = fxDirection();
	for (const name of WATER) assert.ok(text.includes(name), `the plan's particle line names ${name}`);
	const message = effectsMessage([{ id: "S1", start: 0, end: 48, effects: WATER.map((preset) => ({ preset, startFrame: 0, durationFrames: 12, target: "l'évier" })) }]);
	for (const name of WATER) assert.ok(message.includes(`${name} (`), `${name} comes with its own advice`);
});

const emitter = (preset, over = {}) => ({ ...createSceneObject("effect", []), id: `fx-${preset}`, x: 0.5, y: 1.2, z: 0.3, effect: normalizeEffect({ preset, seed: 5, ...over }) });
const lookup = (records) => new Map(records.map((r) => [r.id, r]));
const particles = (record, frame) => {
	const seen = [];
	evaluateEffects([record], { lookup: lookup([record]), take: { fps: 24, objectTracks: new Map() } }, frame, { particle: (p) => seen.push([p.x, p.y, p.z, p.size, p.alpha].map((v) => Math.round(v * 1e6) / 1e6)) });
	return seen;
};

await check("water particles: a function of the frame alone, in any order; drops fall and end at the floor", () => {
	for (const name of WATER) {
		const record = emitter(name);
		const a = particles(record, 30), elsewhere = particles(record, 11), b = particles(record, 30);
		assert.ok(a.length > 0, `${name} has particles at f30`);
		assert.deepEqual(a, b, `${name}: the same frame twice, the same particles (after another frame between)`);
		assert.notDeepEqual(a, elsewhere, `${name}: another frame is another picture`);
		assert.ok(a.every((p) => p[1] >= 0), `${name}: nothing under the floor`);
	}
	const mean = (list) => list.reduce((s, p) => s + p[1], 0) / list.length;
	const early = particles(emitter("water", { speed: 0, spread: 0 }), 12), late = particles(emitter("water", { speed: 0, spread: 0 }), 36);
	assert.ok(mean(early) <= 1.2 + 0.05 && mean(early) > 0, "a stream with no push leaves from the emitter downward");
	assert.ok(late.every((p) => p[1] < 1.2 + 0.05), "drops go down, never above their mouth");
	const drops = particles(emitter("drip"), 60);
	assert.ok(drops.length >= 1 && drops.length <= 6, `a drip is a few single drops: ${drops.length}`);
	assert.ok(particles(emitter("splash"), 20).some((p) => p[1] > 1.2), "a splash throws drops up first");
	const seed6 = particles(emitter("water", { seed: 6 }), 30);
	assert.notDeepEqual(particles(emitter("water"), 30), seed6, "another seed, another spray");
});

console.log(failures === 0 ? "\nAll p88 checks passed." : `\n${failures} p88 check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
