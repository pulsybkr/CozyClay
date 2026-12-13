#!/usr/bin/env node
// p81 (lot V2b): asset_library_search marks the models the current decor and the folder's recent episodes already use and
// ranks them after the unused ones of close relevance, flags parametric Polyfork models with their colorways, proposes
// substitutes from neighbour queries when few models match exactly, and the consigne reaches the MCP manual, the tool
// descriptions and the cozyclay-video skill. Fake client and fixtures only: no network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectAssetUsage, scanProjectAssets } from "../bin/agent/asset-library/asset-usage.mjs";
import { searchWithAdvice } from "../bin/agent/asset-library/search-advice.mjs";
import { neighbourQueries } from "../bin/agent/asset-library/substitutes.mjs";
import { createAssetLibraryClient } from "../bin/agent/asset-library/client.mjs";
import { createAssetLibraryStudioTools } from "../bin/agent/asset-library/studio-tools.mjs";
import { assetLibraryTools } from "../mcp/asset-library.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";

const root = mkdtempSync(join(tmpdir(), "cozyclay-p81-"));
const glbB64 = (json) => {
	const body = Buffer.from(JSON.stringify(json));
	const head = Buffer.alloc(20);
	head.write("glTF", 0, "ascii"); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + body.length, 8);
	head.writeUInt32LE(body.length, 12); head.write("JSON", 16, "ascii");
	return Buffer.concat([head, body]).toString("base64");
};
const polyforkGlb = (title, id) => glbB64({ asset: { version: "2.0", copyright: `${title} by Polyfork (https://polyfork.dev/asset/${id}), CC BY 4.0` } });
// straddle: pad the file so that asset record starts 10 bytes before the 1 MiB stream chunk boundary.
function writeEpisode(slug, scenes, assets, mtimeSec, straddle = null) {
	const dir = join(root, "episodes", slug);
	mkdirSync(dir, { recursive: true });
	const build = (padLen) => JSON.stringify({
		app: "cozyclay", kind: "project", version: 5,
		scenes: { version: 5, scenes: scenes.map(([id, refs]) => ({ id, name: id, objects: refs.map((assetId, i) => ({ id: `${id}-o${i}`, renderer: "mesh", assetId })) })) },
		assets: [...(padLen ? [{ id: "mesh-pad", type: "model/gltf-binary", bytes: "A".repeat(padLen), name: "Pad.glb" }] : []), ...assets],
	}, null, 2);
	let text = build(0);
	if (straddle) {
		const at = (t) => t.indexOf(`"id": "${straddle}"`);
		const first = build(1000);
		text = build(1000 + (1 << 20) - 10 - at(first));
		assert.equal(at(text), (1 << 20) - 10, "the record straddles the chunk boundary");
	}
	const file = join(dir, "project.cclayproject");
	writeFileSync(file, text);
	utimesSync(file, mtimeSec, mtimeSec);
}
const ART = { id: "mesh-art", type: "model/gltf-binary", bytes: polyforkGlb("Framed Wall Art", "framed-wall-art-d2c8a2"), name: "Framed_Wall_Art.glb" };
const FERN = { id: "mesh-fern", type: "model/gltf-binary", bytes: glbB64({ asset: { version: "2.0" } }), name: "Fern_Plant.glb" };
const now = Math.floor(Date.now() / 1000);
// An older episode whose art hangs 3 times; its embedded GLB record sits across two 1 MiB stream chunks.
writeEpisode("ep-old", [["set-salon", ["mesh-pad", "mesh-art", "mesh-art", "mesh-art"]]], [ART], now - 300, "mesh-art");
writeEpisode("ep-other", [["set-cafe", ["mesh-fern"]]], [FERN], now - 200);
// The current episode: the art once in the hall (the decor being dressed), the fern (no source URL: keyed by title) in the bar.
writeEpisode("cur", [["set-hall", ["mesh-art"]], ["set-bar", ["mesh-fern"]]], [ART, FERN], now - 100);

const item = (id, title, extra = {}) => ({ source: "polyfork", id, title, assetClass: "prop", ...extra });
const FIXTURES = {
	"wall art": { strongMatches: 3, items: [item("framed-wall-art-d2c8a2", "Framed Wall Art", { parametric: true }), item("canvas-wall-art-1", "Canvas Wall Art"), item("wall-art-print-2", "Wall Art Print"), item("art-deco-tower-3", "Art Deco Tower", { assetClass: "building" })] },
	buffet: { strongMatches: 0, items: [item("carving-chef-4", "Carving Chef")] },
	sideboard: { strongMatches: 1, items: [item("sideboard-5", "Sideboard", { parametric: true }), item("lab-bench-6", "Lab Bench")] },
	dresser: { strongMatches: 1, items: [item("chest-of-drawers-7", "Chest of Drawers")] },
	fountain: { strongMatches: 1, items: [item("lobby-fountain-8", "Lobby Tiered Fountain")] },
	ferns: { strongMatches: 3, items: [item("fern-plant-9", "Fern Plant"), item("fern-pot-10", "Fern Pot"), item("fern-tall-11", "Tall Fern")] },
};
const searches = [];
const fakeClient = {
	async search(args) {
		searches.push(args.query);
		const f = FIXTURES[args.query] ?? { strongMatches: 0, items: [] };
		return { query: args.query, source: "polyfork", usedFallback: false, kits: [], total: f.items.length, strongMatches: f.strongMatches, notes: [], items: f.items };
	},
	async params({ id }) { return { id, hasParams: true, knobs: [{ name: "colorway", options: ["brass-terracotta", "walnut-ink"] }, { name: "frameColor" }] }; },
};

try {
	// 1. The project scan: placements per scene, Polyfork id from the GLB header, title for a model without one.
	const scanned = await scanProjectAssets(join(root, "episodes", "ep-old", "project.cclayproject"));
	assert.equal(scanned.scenes["set-salon"]["polyfork:framed-wall-art-d2c8a2"], 3, "three placements of the art, its GLB record across a chunk boundary");
	const usage = await collectAssetUsage({ slug: "cur", set: "hall", rootDir: root });
	assert.equal(usage.sceneId, "set-hall");
	assert.equal(usage.inSet.get("polyfork:framed-wall-art-d2c8a2"), 1);
	assert.equal(usage.inEpisode.get("title:fern plant"), 1, "a model without a source URL is keyed by its title");
	assert.deepEqual(usage.episodes, ["ep-other", "ep-old"], "the folder's other episodes, most recent first");

	// 2. Already used: marked and ranked after the unused exact matches; partial matches stay last.
	const res = await searchWithAdvice({ client: fakeClient, args: { query: "wall art", limit: 10 }, context: { slug: "cur", set: "hall", rootDir: root } });
	assert.deepEqual(res.items.map((i) => i.id), ["canvas-wall-art-1", "wall-art-print-2", "framed-wall-art-d2c8a2", "art-deco-tower-3"]);
	const art = res.items.find((i) => i.id === "framed-wall-art-d2c8a2");
	assert.equal(art.used.inSet, 1);
	assert.deepEqual(art.used.recentEpisodes, ["ep-old"]);
	assert.equal(res.items[3].partial, true);
	assert.equal(res.alternatives, undefined, "three exact matches, two unused: no substitutes");
	assert.match(res.advice.join(" "), /never the same painting, poster or sign twice in one set/);
	assert.deepEqual(res.usage, { set: "set-hall", episodesCompared: ["ep-other", "ep-old"] });
	const fern = await searchWithAdvice({ client: fakeClient, args: { query: "ferns" }, context: { rootDir: root } });
	assert.equal(fern.items.at(-1).id, "fern-plant-9", "used in a recent episode (by title): after the unused ones");
	assert.match(fern.advice.join(" "), /Pass slug and set/);

	// 3. Variants: parametric flagged, colorways read for the first exact matches.
	assert.equal(art.parametric, true);
	assert.deepEqual(art.variants.colorway, ["brass-terracotta", "walnut-ink"]);
	assert.match(res.advice.join(" "), /params \{ colorway/);
	let pfCalls = 0;
	const realShape = createAssetLibraryClient({ env: {}, cacheDir: join(root, "cache"), fetchImpl: async () => {
		pfCalls += 1;
		return new Response(JSON.stringify({ total: 2, strong_matches: 1, assets: [{ id: "a-1", title: "A", remixable: true }, { id: "b-2", title: "B", remixable: false }], kits: [] }), { status: 200 });
	} });
	const raw = await realShape.search({ query: "a", includeKits: false });
	assert.equal(raw.items[0].parametric, true, "Polyfork remixable -> parametric");
	assert.equal(raw.items[1].parametric, undefined);
	assert.equal(raw.strongMatches, 1);
	assert.equal(pfCalls, 1);

	// 4. Substitutes: none or few exact matches -> neighbour queries and their exact matches, marked.
	assert.deepEqual(neighbourQueries("buffet").slice(0, 3), ["sideboard", "dresser", "cabinet"]);
	assert.deepEqual(neighbourQueries("fontaine de gala").slice(0, 3), ["fountain", "planter", "vase"]);
	searches.length = 0;
	const buffet = await searchWithAdvice({ client: fakeClient, args: { query: "buffet" }, context: { rootDir: root } });
	assert.equal(buffet.alternatives.reason, "none");
	assert.deepEqual(buffet.alternatives.items.map((i) => [i.id, i.substitute.via]), [["sideboard-5", "sideboard"], ["chest-of-drawers-7", "dresser"]]);
	assert.deepEqual(searches, ["buffet", "buffet", "sideboard", "dresser", "cabinet"], "the weak Polyfork answer adds one Poly Pizza search (same query), then three neighbour searches at most");
	assert.equal(buffet.alternatives.items[0].variants.colorway.length, 2, "a parametric substitute gets its colorways too");
	assert.match(buffet.advice.join(" "), /closest model rather than a primitive/);
	const empty = await searchWithAdvice({ client: fakeClient, args: { query: "fontaine de gala" }, context: { rootDir: root } });
	assert.equal(empty.items.length, 0);
	assert.deepEqual(empty.alternatives.items.map((i) => i.id), ["lobby-fountain-8"]);
	const off = await searchWithAdvice({ client: fakeClient, args: { query: "buffet" }, context: { rootDir: root, alternatives: false } });
	assert.equal(off.alternatives, undefined);

	// 5. Both surfaces: the MCP tool and the Studio tool answer through the same advice, and import passes params/want.
	const mcp = assetLibraryTools({
		client: fakeClient, tool: (name, meta, handler) => ({ name, ...meta, handler }), text: (v) => ({ content: [{ type: "text", text: v }] }),
		hub: () => ({ connected: false }), runStudioCommand: async () => ({}), noLiveEditor: (m) => m, liveError: (e) => ({ isError: true, content: [{ type: "text", text: e.message }] }),
	});
	const mSearch = mcp.find((t) => t.name === "asset_library_search");
	for (const key of ["slug", "set", "alternatives"]) assert.ok(mSearch.inputSchema[key], `MCP search takes ${key}`);
	assert.match(mSearch.description, /already used.*parametric.*substitutes/s);
	const mRes = JSON.parse((await mSearch.handler({ query: "wall art", slug: "cur", set: "hall", rootDir: root })).content[0].text);
	assert.equal(mRes.items[2].id, "framed-wall-art-d2c8a2");
	const downloads = [];
	const studio = createAssetLibraryStudioTools({
		env: { COZYCLAY_EPISODES_ROOT: join(root, "episodes") },
		runAction: async () => ({ ok: true }),
		client: { ...fakeClient, async downloadGlb(a) { downloads.push(a); return { source: a.source, id: a.id, fileName: "x.glb", mimeType: "model/gltf-binary", dataUrl: "data:model/gltf-binary;base64,Z2xURg==", byteLength: 4, meta: { title: "X" }, params: a.params }; } },
	});
	const sSearch = studio.find((t) => t.name === "asset_library_search");
	assert.ok(sSearch.parameters.properties.slug && sSearch.parameters.properties.set);
	assert.equal((await sSearch.handler({ query: "wall art", slug: "cur", set: "hall" })).items[2].used.inSet, 1);
	await studio.find((t) => t.name === "asset_library_import").handler({ source: "polyfork", id: "framed-wall-art-d2c8a2", params: { colorway: "walnut-ink" }, want: "dark frame" });
	assert.deepEqual([downloads[0].params, downloads[0].want], [{ colorway: "walnut-ink" }, "dark frame"]);

	// 6. The consigne exists on the MCP side: manual (both surfaces) and the cozyclay-video skill.
	for (const surface of ["mcp", "agent"]) {
		const manual = videoManual({ surface });
		for (const needle of ["asset_library_search { query, slug, set }", "never the same painting, poster or sign twice in one set", "variants.colorway", "rather than a primitive", "nyc-city-kit-fbca88", "coast-and-boardwalk-d883fd"]) {
			assert.ok(manual.includes(needle), `${surface} manual: ${needle}`);
		}
	}
	const skill = readFileSync(new URL("../plugins/cozyclay/skills/cozyclay-video/SKILL.md", import.meta.url), "utf8");
	assert.match(skill, /Library assets, varied and close.*`used`.*`parametric`.*`alternatives`/s);
	console.log("verify-video-studio-p81: ok");
} finally {
	rmSync(root, { recursive: true, force: true });
}
