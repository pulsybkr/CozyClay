import assert from "node:assert/strict";
import { directContinuity } from "../../bin/video-studio/continuity-direction.mjs";
import { directScenes } from "../../bin/video-studio/scene-direction.mjs";
import { directCameras } from "../../bin/video-studio/camera-direction.mjs";

const shot = (id, fields = {}) => ({ id, set: "bal", subject: "Éva", action: "Éva écoute", ...fields });
function check(shots, order = shots.map(s => s.id)) {
	const episode = { shots: structuredClone(shots) };
	const timeline = { sets: { bal: { cast: ["Éva", "Paul"], extras: ["Voisin"] } },
		shots: structuredClone(shots), segments: order.map((shot, i) => ({ id: String(i), shot, set: "bal" })) };
	directScenes(timeline, episode);
	directCameras(timeline, episode);
	const before = structuredClone(timeline);
	const notes = directContinuity(timeline, episode);
	assert.deepEqual(timeline, before);
	assert(notes.every(n => n.message.length > 10));
	return notes.map(n => [n.shot, n.code]);
}

const pair = { focus: "pair", partner: "Paul" };
assert.deepEqual(check([
	shot("A", { present: ["Eva"] }),
	shot("B", { direction: pair }),
	shot("C", { subject: "Paul" }),
	shot("D", { direction: { ...pair, partner: "Voisin" } }),
	shot("E", { present: ["Eva", "Paul"], direction: pair }),
]), [["B", "absent-partner"], ["C", "absent-subject"]]);
assert.deepEqual(check([shot("A", { direction: pair, blocking: { kind: "hug", partner: "Voisin" } })]), [["A", "partner-mismatch"]]);
assert.deepEqual(check([shot("A", { present: ["Eva"], direction: { focus: "shoulder" } })]), [["A", "missing-partner"]]);

const change = { object: "clé", becomes: "clé cassée", offset: 12 };
const transfer = frame => ({ kind: "handoff", partner: "Paul", prop: "cle", frame });
assert.deepEqual(check([
	shot("A", { props: ["clé cassée"] }),
	shot("B", { changes: [change], props: ["clé", "clé cassée"], blocking: transfer(11) }),
	shot("C", { kind: "insert", focus: "CLE" }),
	shot("D", { appears: ["clé"], props: ["clé"] }),
], ["A", "B", "C", "D", "C"]), [["A", "hidden-prop"], ["C", "hidden-prop"]]);
assert.deepEqual(check([shot("B", { changes: [change], blocking: transfer(12) })]), [["B", "hidden-prop"]]);

const look = { motivation: "Angle auteur", focus: "face" };
const one = shot("one", { view: "front34L", direction: { ...look, partner: "Paul" } });
const two = shot("two", { subject: "Paul", view: "sideL", direction: { ...look, partner: "Eva" } });
assert.deepEqual(check([one, two]), [["two", "eyeline-cut"]]);
assert.deepEqual(check([one, { ...two, view: "sideR" }]), []);
assert.deepEqual(check([one, two], ["one", "card", "two"]), []);

const a = shot("a", { faces: { Eva: "relaxed > happy+sparkle" } });
const b = shot("b", { faces: { Eva: "sad+thinking" } });
assert.deepEqual(check([b, a], ["a", "b"]), [["b", "emotion-cut"]]);
assert.deepEqual(check([a, { ...b, direction: { sequence: "lendemain" } }]), []);
assert.deepEqual(check([a, { ...b, direction: { beat: "reaction" } }]), []);
assert.deepEqual(check([a, { ...b, faces: { Eva: "sparkle+happy" } }]), []);
console.log("PASS cinematic continuity, presence, handoffs, inserts, eyelines and emotional cuts");
