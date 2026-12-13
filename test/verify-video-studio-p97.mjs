#!/usr/bin/env node
// Video Studio p97 — (1) video_dress_set never drops a libraryAssets entry silently: no source (inferred from a Polyfork id
// "slug-hash6" and said, else a warning with the form), a move written as an import (-> updates: [{ id, x, z, rot }]), no id,
// a failed download (a warning; the other entries still go in); (2) asset_library_search adds Poly Pizza results when no
// Polyfork result names the query's head noun, marked by source, and with slug marks the models this episode uses
// ("déjà utilisé N fois dans cet épisode") and orders unused equivalents first. Fake clients and fixtures only: no network.
// Mutations: M1 an entry without source is skipped again; M2 a move-like entry is imported; M3 a failed download throws;
// M4 a strong Polyfork answer also calls Poly Pizza; M5 the weak answer keeps only Polyfork rows; M6 used rows keep their rank.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { searchWithAdvice } from "../bin/agent/asset-library/search-advice.mjs";

let failures = 0;
async function check(name, fn) {
	try { await fn(); console.log(`PASS ${name}`); } catch (error) { failures += 1; console.log(`FAIL ${name} - ${error.stack?.split("\n").slice(0, 3).join(" | ") ?? error.message}`); }
}
const glbB64 = (json) => {
	const body = Buffer.from(JSON.stringify(json));
	const head = Buffer.alloc(20);
	head.write("glTF", 0, "ascii"); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + body.length, 8);
	head.writeUInt32LE(body.length, 12); head.write("JSON", 16, "ascii");
	return Buffer.concat([head, body]).toString("base64");
};
const downloads = [];
const dlClient = {
	async downloadGlb(a) {
		downloads.push(`${a.source}:${a.id}`);
		if (a.id === "broken-id") throw new Error("polyfork GLB download HTTP 500");
		const bytes = glbB64({ asset: { version: "2.0", generator: a.id } });
		return { source: a.source, id: a.id, fileName: `${a.id}.glb`, dataUrl: `data:model/gltf-binary;base64,${bytes}`, meta: { title: a.id, sizeM: { x: 1, y: 1, z: 1 } } };
	},
};

const root = mkdtempSync(join(tmpdir(), "cozyclay-p97-"));
try {
	createEpisode({ slug: "p97", title: "Biblio", aspect: "9:16", script: ["Le lit est dans la chambre."], rootDir: root });
	await generateEpisodeVoice({ slug: "p97", mock: true, rootDir: root });
	const { episode } = readEpisode("p97", { rootDir: root });
	episode.sets = { chambre: { name: "Chambre", environment: "Intérieur — chambre" } };
	episode.shots = [{ id: "S1", set: "chambre", kind: "broll", size: "MS", view: "front", move: "static", focus: "lit_betty" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode("p97", episode, { rootDir: root });
	planEpisode({ slug: "p97", rootDir: root });
	syncEpisodeScene({ slug: "p97", rootDir: root });
	const dress = (libraryAssets, extra = {}) => dressEpisodeSet({ slug: "p97", set: "chambre", rootDir: root, refitCameras: false, client: dlClient, libraryAssets, ...extra });
	const warn = (res, re) => (res.warnings ?? []).some((w) => re.test(w));

	await check("an entry without source whose id is a Polyfork id is imported and the inference is said", async () => {
		downloads.length = 0;
		const res = await dress([{ id: "bed-6e10e8", name: "lit_betty", x: -1.5, z: 1 }]);
		assert.equal(res.addedLibrary.length, 1);
		assert.deepEqual(downloads, ["polyfork:bed-6e10e8"]);
		assert.ok(warn(res, /no source.*"polyfork" was inferred from the id format/), JSON.stringify(res.warnings));
	});
	await check("an entry without source and an id of unknown format is a warning with the form to write", async () => {
		downloads.length = 0;
		const res = await dress([{ id: "eloHIrQgDXy", x: 0, z: 0 }]);
		assert.equal(res.addedLibrary.length, 0);
		assert.equal(downloads.length, 0);
		assert.ok(warn(res, /source: "polyfork" \| "polypizza" and id: <the library id from asset_library_search>/), JSON.stringify(res.warnings));
	});
	await check("an entry with no id is a warning", async () => {
		const res = await dress([{ source: "polyfork", x: 1 }]);
		assert.equal(res.addedLibrary.length, 0);
		assert.ok(warn(res, /has no id: not imported/));
	});
	await check("a move written as an import (assetId, or the id of a placed object) points to updates", async () => {
		downloads.length = 0;
		const placed = (await dress([])).objectCount;
		const res = await dress([
			{ assetId: "bed-6e10e8", id: "lit_betty", name: "lit_betty", rot: 90, x: -1.55, y: 0, z: 1.15 },
			{ id: "lit_betty", x: 0.5 },
		]);
		assert.equal(res.addedLibrary.length, 0);
		assert.equal(res.objectCount, placed);
		assert.equal(downloads.length, 0);
		const moves = (res.warnings ?? []).filter((w) => /looks like a move of an object already in the set/.test(w));
		assert.equal(moves.length, 2);
		assert.match(moves[0], /updates: \[\{ id: "lit_betty", x, z, rot \}\]/);
	});
	await check("a failing download is a warning and the other entries are still placed", async () => {
		const res = await dress([{ source: "polyfork", id: "broken-id" }, { source: "polypizza", id: "good-one", x: 1, z: 1 }]);
		assert.equal(res.addedLibrary.length, 1);
		assert.equal(res.addedLibrary[0].sourceId, "good-one");
		assert.ok(warn(res, /"broken-id"\) was not imported: polyfork GLB download HTTP 500/), JSON.stringify(res.warnings));
	});

	// ---- search ----
	const pf = (id, title, extra = {}) => ({ source: "polyfork", id, title, assetClass: "prop", ...extra });
	const pp = (id, title) => ({ source: "polypizza", id, title, assetClass: "props" });
	const calls = [];
	const FIX = {
		"bathroom scale": { polyfork: { strongMatches: 0, items: [pf("bathroom-sink-aaaaaa", "Bathroom Sink"), pf("towel-rack-bbbbbb", "Towel Rack")] }, polypizza: [pp("pp-scale", "Bathroom Scale"), pp("pp-other", "Weighing Scale")] },
		"wall art": { polyfork: { strongMatches: 3, items: [pf("framed-wall-art-d2c8a2", "Framed Wall Art"), pf("canvas-wall-art-111111", "Canvas Wall Art"), pf("wall-art-print-222222", "Wall Art Print")] }, polypizza: [pp("pp-art", "Wall Art")] },
	};
	const searchClient = {
		async search(a) {
			calls.push(`${a.source ?? "auto"}:${a.query}`);
			const f = FIX[a.query] ?? { polyfork: { strongMatches: 0, items: [] }, polypizza: [] };
			if (a.source === "polypizza") return { query: a.query, source: "polypizza", usedFallback: false, kits: [], items: f.polypizza, total: f.polypizza.length, notes: [] };
			return { query: a.query, source: "polyfork", usedFallback: false, kits: [], total: f.polyfork.items.length, notes: [], ...f.polyfork };
		},
	};
	await check("weak Polyfork results: Poly Pizza results join the answer, marked by source, and lead", async () => {
		calls.length = 0;
		const res = await searchWithAdvice({ client: searchClient, args: { query: "bathroom scale", source: "auto", limit: 10 }, context: { rootDir: root, alternatives: false } });
		assert.deepEqual(calls, ["auto:bathroom scale", "polypizza:bathroom scale"]);
		assert.equal(res.items.filter((i) => i.source === "polypizza").length, 2);
		assert.equal(res.items.filter((i) => i.source === "polyfork").length, 2, "the Polyfork rows stay");
		assert.equal(res.items[0].id, "pp-scale", "the Poly Pizza row that names the query leads the weak Polyfork rows");
		assert.deepEqual(res.polypizzaSupplement, { added: 2, reason: "weak-polyfork" });
		assert.ok(res.advice.some((l) => /Poly Pizza result/.test(l)));
	});
	await check("a Polyfork answer that names the head noun does not call Poly Pizza; an explicit source neither", async () => {
		calls.length = 0;
		await searchWithAdvice({ client: searchClient, args: { query: "wall art", source: "auto" }, context: { rootDir: root, alternatives: false } });
		await searchWithAdvice({ client: searchClient, args: { query: "bathroom scale", source: "polyfork" }, context: { rootDir: root, alternatives: false } });
		assert.deepEqual(calls, ["auto:wall art", "polyfork:bathroom scale"]);
	});
	await check("a Poly Pizza failure leaves the Polyfork answer and says so", async () => {
		const failing = { search: async (a) => { if (a.source === "polypizza") throw new Error("no key"); return searchClient.search(a); } };
		const res = await searchWithAdvice({ client: failing, args: { query: "bathroom scale", source: "auto" }, context: { rootDir: root, alternatives: false } });
		assert.equal(res.items.length, 2);
		assert.ok(res.advice.some((l) => /Poly Pizza gave none \(Poly Pizza search failed: no key\)/.test(l)));
	});

	await check("with slug, models this episode uses are marked (déjà utilisé N fois) and unused equivalents come first", async () => {
		const dir = join(root, "episodes", "cur");
		mkdirSync(dir, { recursive: true });
		const art = glbB64({ asset: { version: "2.0", copyright: "Framed Wall Art by Polyfork (https://polyfork.dev/asset/framed-wall-art-d2c8a2), CC BY 4.0" } });
		writeFileSync(join(dir, "project.cclayproject"), JSON.stringify({
			app: "cozyclay", kind: "project", version: 5,
			scenes: { version: 5, scenes: [{ id: "set-hall", name: "hall", objects: [0, 1].map((i) => ({ id: `o${i}`, renderer: "mesh", assetId: "mesh-art" })) }] },
			assets: [{ id: "mesh-art", type: "model/gltf-binary", bytes: art, name: "Framed_Wall_Art.glb" }],
		}, null, 2));
		const res = await searchWithAdvice({ client: searchClient, args: { query: "wall art" }, context: { slug: "cur", set: "hall", rootDir: root, alternatives: false } });
		const framed = res.items.find((i) => i.id === "framed-wall-art-d2c8a2");
		assert.equal(framed.used.episodeUses, 2);
		assert.equal(framed.used.note, "déjà utilisé 2 fois dans cet épisode");
		assert.equal(res.items[res.items.length - 1].id, "framed-wall-art-d2c8a2", "the used one drops after the unused equivalents, and stays listed");
		assert.equal(res.items.length, 3);
		assert.equal(res.items[0].used, undefined);
	});
} finally {
	rmSync(root, { recursive: true, force: true });
}
if (failures) { console.error(`${failures} failure(s)`); process.exit(1); }
console.log("verify-video-studio-p97: ok");
