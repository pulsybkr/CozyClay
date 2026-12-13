#!/usr/bin/env node
// Video Studio p94 — (1) a character or object id an agent wrote from a name ("Émilie") is turned into a valid protocol id
// (^[A-Za-z0-9][A-Za-z0-9._:-]*$) by video_dress_set, with the name kept as subject and the change told in warnings, so
// video_stills never fails later on Modal; (2) a Modal error that arrives as a byte array / Buffer / printed dump reads as text.
// Mutations: M1 the id is kept as written; M2 the subject is lost; M3 the second call makes a second body; M4 two names share an id;
// M5 a Buffer is printed as numbers; M6 the whole dump is kept (no tail).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readProjectDocument } from "../src/project.js";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { toProtocolId } from "../bin/video-studio/protocol-id.mjs";
import { modalErrorText } from "../bin/video-studio/modal-error-text.mjs";
import { diagnosticDetail } from "../bin/video-studio/modal-client.mjs";

const PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
let failures = 0;
async function check(name, fn) {
	try { await fn(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.log(`FAIL ${name} - ${error.stack?.split("\n").slice(0, 3).join(" | ") ?? error.message}`); }
}

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p94-"));
try {
	createEpisode({ slug: "p94", title: "Accents", aspect: "9:16", script: ["Émilie entre dans le salon.", "Léo la regarde."], rootDir: tmpRoot });
	await generateEpisodeVoice({ slug: "p94", mock: true, rootDir: tmpRoot });
	const { episode, paths } = readEpisode("p94", { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon", environment: "Intérieur — salon" } };
	episode.shots = [
		{ id: "S1", set: "salon", kind: "scene", size: "MS", view: "front", move: "static", subject: "Émilie", present: ["Émilie", "Léo"] },
		{ id: "S2", set: "salon", kind: "scene", size: "CU", view: "front", move: "static", subject: "Léo", present: ["Émilie", "Léo"] },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "+48", shot: "S2" }];
	writeEpisode("p94", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p94", rootDir: tmpRoot });
	syncEpisodeScene({ slug: "p94", rootDir: tmpRoot });
	const sceneOf = () => readProjectDocument(readFileSync(paths.projectFile, "utf8")).project.scenesDocument.scenes.find((s) => s.id === "set-salon");
	const dress = (extra) => dressEpisodeSet({ slug: "p94", set: "salon", rootDir: tmpRoot, refitCameras: false, ...extra });

	await check("toProtocolId: accents, spaces and symbols become a valid ascii id; valid ids are untouched; names do not collide", () => {
		assert.deepEqual(toProtocolId("Émilie"), { id: "Emilie", changed: true });
		assert.equal(toProtocolId("Zoë Müller").id, "Zoe-Muller");
		assert.equal(toProtocolId("  ?!").id, "item");
		assert.deepEqual(toProtocolId("char-a"), { id: "char-a", changed: false });
		assert.equal(toProtocolId("Émilie", { taken: new Set(["Emilie"]) }).id, "Emilie-2");
		for (const raw of ["Émilie", "ça va", "_x", "名前", "a/b"]) assert.match(toProtocolId(raw).id, PATTERN);
	});

	await check("dress_set: a character id \"Émilie\" gets an ascii id, keeps the name as subject, and the change is told in warnings", async () => {
		const res = await dress({ characters: [{ id: "Émilie", x: -0.6, z: 0 }, { id: "Léo", subject: "Léo", x: 0.6, z: 0 }] });
		const chars = sceneOf().stage.characters;
		assert.equal(chars.length, 2, "M3: the stand-in is replaced, no extra body");
		const emilie = chars.find((c) => c.subject === "Émilie");
		assert.ok(emilie, "M2: the subject keeps the accent");
		assert.equal(emilie.id, "Emilie", "M1: the id is ascii");
		for (const c of chars) assert.match(c.id, PATTERN);
		assert.equal(new Set(chars.map((c) => c.id)).size, 2, "M4");
		assert.ok(res.warnings.some((w) => /"Émilie".*"Emilie"/.test(w)), "the conversion is told");
	});

	await check("dress_set again with the same name: the same character is updated, not duplicated", async () => {
		await dress({ characters: [{ id: "Émilie", x: -1, z: 0.2 }] });
		const chars = sceneOf().stage.characters;
		assert.equal(chars.length, 2);
		assert.equal(chars.find((c) => c.id === "Emilie").x, -1);
	});

	await check("shots subject/present still bind to the character after sync (framing aims at Émilie)", () => {
		syncEpisodeScene({ slug: "p94", rootDir: tmpRoot, resetCameras: ["set-salon"] });
		const scene = sceneOf();
		const shots = scene.shotDocument?.shots ?? [];
		assert.ok(shots.length >= 1);
		const emilie = scene.stage.characters.find((c) => c.subject === "Émilie");
		const s1 = episode.shots[0];
		assert.equal(s1.subject, "Émilie");
		assert.ok(emilie && s1.present.includes(emilie.subject));
	});

	await check("dress_set: a primitive id with accents and spaces becomes valid, the written name is kept as name, unique", async () => {
		const res = await dress({ primitives: [{ id: "Lampe à pied", kind: "cube", x: 2, z: 1 }, { id: "Lampe à pied", kind: "cube", x: 2.5, z: 1 }] });
		const ids = sceneOf().objects.map((o) => o.id);
		assert.ok(ids.includes("Lampe-a-pied") && ids.includes("Lampe-a-pied-2"));
		for (const id of ids) assert.match(id, PATTERN);
		assert.equal(sceneOf().objects.find((o) => o.id === "Lampe-a-pied").name, "Lampe à pied");
		assert.ok(res.warnings.some((w) => /primitives\[\]\.id/.test(w)));
	});

	await check("modalErrorText: Buffer, Uint8Array and number array decode to the ffmpeg text", () => {
		const text = "[vf#0:0 @ 0x2ba4900] Invalid too big or non positive size for width '1080' or height '1920'";
		assert.equal(modalErrorText(Buffer.from(text)), text);
		assert.equal(modalErrorText(new Uint8Array(Buffer.from(text))), text);
		assert.equal(modalErrorText([...Buffer.from(text)]), text, "M5");
	});

	await check("modalErrorText: a printed byte dump inside a message (cut mid-array) reads as text, a <Buffer ..> dump too", () => {
		const bytes = [...Buffer.from("scale_vulkan: Invalid too big or non positive size for width '1080'")];
		const printed = `Error: Command failed\n  stderr: ${bytes.join(",\n      ").replace(/^/, ", ")}`;
		const out = modalErrorText(printed);
		assert.match(out, /Invalid too big or non positive size for width '1080'/);
		assert.doesNotMatch(out, /\d+,\s*\d+,\s*\d+,/);
		const hex = `x <Buffer ${[...Buffer.from("no such file")].map((b) => b.toString(16)).join(" ")}> y`;
		assert.equal(modalErrorText(hex), "x no such file y");
		assert.equal(modalErrorText("1, 2, 3 is fine"), "1, 2, 3 is fine", "short number lists stay");
	});

	await check("modalErrorText: keeps the useful tail (about 600 chars, on a line boundary)", () => {
		const long = Array.from({ length: 200 }, (_, i) => `line ${i} of ffmpeg output`).join("\n");
		const out = modalErrorText(long);
		assert.ok(out.length <= 600, "M6");
		assert.match(out, /line 199 of ffmpeg output$/);
		assert.match(out, /^line \d+ of/);
	});

	await check("diagnosticDetail (the bridge's error text) decodes a dump in stderr", () => {
		const dump = [...Buffer.from("Chrome crashed: Target closed unexpectedly")].join(", ");
		assert.match(diagnosticDetail("", `modal failed ${dump}`), /Chrome crashed: Target closed unexpectedly/);
	});
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("ok");
