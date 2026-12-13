import assert from "node:assert/strict";
import { directScenes } from "../../bin/video-studio/scene-direction.mjs";

const actors = ["Élie", "Léa"];
const shot = (id, action, rest) => ({ id, set: "porte", subject: "Élie", action, ...rest });
const shots = [
	shot("hello", "Élie salue Léa", { present: actors, faces: { Elie: "happy" } }),
	shot("test", "Élie propose sa poignée secrète à Léa", { faces: { Elie: "skeptical > shocked" } }),
	shot("answer", "Lea recoils in shock", { subject: "Léa", faces: { Lea: "shocked" } }),
	shot("hold", "Élie se fige", { props: ["lettre"], faces: { Elie: "sad" } }),
	shot("leave", "Elle sort", { set: "rue", kind: "b-roll", subject: null, focus: "rue" }),
	shot("close", "Élie montre sa lettre", { props: ["lettre"] }),
];
const order = ["hello", "test", "answer", "hold", "caption", "leave", "hello", "close"];
const segments = order.map((id, i) => ({
	id: "seg" + i, shot: id, set: id === "leave" ? "rue" : "porte", startFrame: i * 48, endFrame: (i + 1) * 48,
	act: i < 7 ? "A" : "B", subtitleText: id === "hold" ? "" : "Mots",
}));
const timeline = { sets: { porte: { cast: actors } }, shots, segments, acts: [{ id: "A", beat: "Identifier le visiteur" }] };
const episode = { shots: structuredClone(shots) };
const before = structuredClone(timeline), original = structuredClone(episode);
assert.equal(directScenes(timeline, episode), timeline);
assert.deepEqual(episode, original);
assert.deepEqual(timeline.segments, before.segments);
assert.deepEqual(timeline.shots.map(({ direction, ...s }) => s), before.shots);
const [opening, test, reply, pause, street, close] = shots.map(s => s.direction);
assert.equal(opening.beat, "setup");
assert.equal(test.focus, "hands");
assert.equal(test.partner, "Léa");
assert.equal(test.beat, "reveal");
assert.equal(test.reveal, shots[1].action);
assert.equal(reply.beat, "reaction");
assert.equal(reply.focus, "face");
assert.equal(pause.beat, "pause");
assert.equal(pause.focus, "face", "carrying a letter does not force an insert");
assert.equal(street.focus, "space");
assert.equal(close.focus, "object");
const groups = timeline.sequences;
assert.equal(groups.length, 4, "set changes, returns and act breaks split the edit");
assert.equal(groups[0].goal, "Identifier le visiteur");
assert.equal(groups[0].emotionIn, "happy");
assert.equal(groups[0].emotionOut, "sad");
assert.equal(groups[0].endFrame, 240);
assert.equal(groups[0].beats[4].beat, "transition", "caption without a camera");
assert.deepEqual(groups.flatMap(g => g.segmentIds), segments.map(s => s.id));
assert.equal(opening.sequence, groups[0].id);
assert.deepEqual(groups[2].shotIds, ["hello"]);
const firstPass = structuredClone(timeline);
assert.deepEqual(directScenes(timeline, episode), firstPass);

const manual = { sequence: "rupture", goal: "Establish doubt", beat: "reaction", focus: "pov", partner: "Léa",
	emotionIn: "trust", emotionOut: "doubt", reveal: "The sign", cut: "After her reply", motivation: "See through his eyes" };
episode.shots[1].direction = manual;
const directed = directScenes(structuredClone(before), episode);
assert.deepEqual(directed.shots[1].direction, manual);
assert.equal(directed.sequences[1].goal, manual.goal);
assert.equal(directed.sequences[1].id, directed.shots[2].direction.sequence);
assert.equal(directed.sequences[1].emotionIn, "trust");
const legacy = directScenes({ shots: [
	shot("S1", "Elie hugs Lea", { present: actors }),
	shot("S2", "A handshake", { present: [...actors, "Alix"] }),
	shot("S3", "Holds a drink", { present: actors }),
	shot("S4", "Greets her", { blocking: { kind: "handshake", partner: "Léa" } }),
] });
assert.equal(legacy.shots[0].direction.focus, "pair");
assert.equal(legacy.shots[0].direction.partner, "Léa");
assert.equal(legacy.shots[1].direction.partner, undefined, "do not guess between partners");
assert.equal(legacy.shots[2].direction.partner, undefined, "presence alone is insufficient");
assert.equal(legacy.shots[3].direction.focus, "hands");
assert.equal(legacy.shots[3].direction.partner, "Léa");
console.log("PASS scene direction, continuity, actor changes, authored overrides and reused clips");
