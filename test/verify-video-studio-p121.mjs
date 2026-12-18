#!/usr/bin/env node
// Lot véhicules (18/12): video_plan's "Vehicle" warning (vehicle-advice.mjs, via visual-advice.mjs), never a refusal.
import assert from "node:assert/strict";
import { visualAdvice } from "../bin/video-studio/visual-advice.mjs";
import { insideVehicle } from "../bin/video-studio/vehicle-advice.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";

function tl(shots) {
	let t = 0;
	const segments = shots.map((s, i) => { const seg = { index: i, id: `seg${i + 1}`, shot: s.id, set: s.set ?? "rue", size: "MS", view: "front", move: "push", kind: null, startSec: t, durationSec: 2, words: [] }; t += 2; return seg; });
	return { fps: 24, shots, segments, durationSec: t, fx: [{ type: "impact" }], transitions: [], grades: [], particles: [], pace: { warnings: [] } };
}
const shot = (id, action, more = {}) => ({ id, subject: "Lea", size: "MS", action, faces: { Lea: "happy" }, ...more });
const vehicle = (timeline, opts) => visualAdvice(timeline, opts).filter((w) => w.startsWith("Vehicle:"));

for (const text of ["Léa est dans la voiture et pleure", "Il conduit en silence", "Elle est au volant", "assise sur le siège passager", "à l'arrière de la voiture", "dans le bus", "dans le taxi", "dans le camion", "coincés dans l'ascenseur", "dans la cabine",
	"Lea is in the car", "Max is driving home", "hands at the wheel", "in the passenger seat", "inside the bus", "in the taxi", "stuck in the elevator", "in the back of the truck"]) {
	assert.ok(insideVehicle(text), text);
}
for (const text of ["debout à côté de la voiture", "devant le bus", "elle monte dans la voiture", "il descend de la voiture", "elle sort de l'ascenseur", "gets into the taxi", "steps out of the car", "next to the car, in front of the bus", "in the car park", "regarde le mur"]) {
	assert.ok(!insideVehicle(text), text);
}

const [w] = vehicle(tl([shot("S1", "regarde le mur"), shot("S2", "Léa pleure dans la voiture"), shot("S3", "Lea sits in the taxi")]));
assert.match(w ?? "", /seg2 \(S2\), seg3 \(S3\)/);
assert.ok(!/seg1/.test(w));
assert.match(w, /beside the vehicle/);
assert.match(w, /never build it in blocks/);
assert.match(w, /B-roll of the vehicle seen from outside/);
assert.equal(vehicle(tl([shot("S1", "debout près de la portière de la voiture")])).length, 0, "beside it is the fix");
const inCar = vehicle(tl([shot("S1", "parle", { set: "voiture" })]), { setTexts: new Map([["voiture", "L'intérieur d'une voiture, dans la voiture de nuit"]]) });
assert.equal(inCar.length, 1, "a set described inside a car");
assert.equal(vehicle(tl([shot("S1", "parle", { set: "rue" })]), { setTexts: new Map([["voiture", "dans la voiture"]]) }).length, 0, "another set");

const text = JSON.stringify(videoManual({ surface: "mcp", step: "plan" }));
assert.match(text, /bus, taxi, truck or lift/);
assert.ok(!text.includes("a car ride ="), "the old line is gone");

console.log("video-studio p121: vehicle advice OK");
