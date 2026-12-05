import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadAssetLibraryEnv, parseDotEnv } from "../bin/agent/asset-library/env.mjs";
import { createAssetLibraryClient } from "../bin/agent/asset-library/client.mjs";
import { createAssetLibraryStudioTools } from "../bin/agent/asset-library/studio-tools.mjs";
import { assetLibraryTools } from "../mcp/asset-library.mjs";

const FAKE_GLB = Buffer.concat([Buffer.from("glTF", "ascii"), Buffer.alloc(24, 1)]);

function jsonResponse(data, status = 200) {
	return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

function binaryResponse(bytes, status = 200) {
	return new Response(bytes, {
		status,
		headers: { "content-type": "model/gltf-binary", "content-length": String(bytes.byteLength) },
	});
}

// 1. .env parsing and precedence (shell env wins over files)
{
	const parsed = parseDotEnv(`
		# comment
		POLYFORK_API_KEY="pf-secret"
		export POLYPIZZA_API_KEY='pp-secret'
		COZYCLAY_ASSET_CACHE_DIR=/tmp/custom-cache # trailing comment
	`);
	assert.equal(parsed.POLYFORK_API_KEY, "pf-secret");
	assert.equal(parsed.POLYPIZZA_API_KEY, "pp-secret");
	assert.equal(parsed.COZYCLAY_ASSET_CACHE_DIR, "/tmp/custom-cache");

	const dir = mkdtempSync(join(tmpdir(), "cozyclay-env-"));
	try {
		const envFile = join(dir, ".env");
		writeFileSync(envFile, "POLYFORK_API_KEY=from-file\nPOLYPIZZA_API_KEY=pp-from-file\n");
		const loaded = loadAssetLibraryEnv({ env: { POLYFORK_API_KEY: "from-shell" }, files: [envFile] });
		assert.equal(loaded.polyforkApiKey, "from-shell");
		assert.equal(loaded.polypizzaApiKey, "pp-from-file");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

// 2. Polyfork-first search, kit inspection, matching, and automatic Poly Pizza fallback
{
	const calls = [];
	const mockFetch = async (url, init = {}) => {
		const href = String(url);
		calls.push({ href, headers: init.headers ?? {} });
		if (href.startsWith("https://polyfork.dev/api/assets?")) {
			const q = new URL(href).searchParams.get("q");
			if (q === "chair") {
				return jsonResponse({
					total: 1,
					page: 1,
					assets: [{
						id: "chair-1",
						title: "Wooden Chair",
						class: "prop",
						triangles: 320,
						kit: "tavern-kit",
						free: true,
						size_m: { x: 0.5, y: 0.9, z: 0.5 },
						origin_y: 0,
						download: { glb: "https://polyfork.dev/cdn/chair-1.glb" },
					}],
				});
			}
			return jsonResponse({ total: 0, page: 1, assets: [] });
		}
		if (href === "https://polyfork.dev/api/kits") {
			return jsonResponse({
				kits: [{ id: "tavern-kit", title: "Medieval Tavern Kit", status: "published", parts_published: 20, parts_planned: 20, composition: { placements: 42, distinct_parts: 15 } }],
			});
		}
		if (href === "https://polyfork.dev/api/kits/tavern-kit") {
			return jsonResponse({
				id: "tavern-kit",
				title: "Medieval Tavern Kit",
				status: "published",
				parts_published: 2,
				parts: [
					{ id: "chair-1", title: "Wooden Chair", class: "prop", triangles: 320, size_m: { x: 0.5, y: 0.9, z: 0.5 } },
					{ id: "table-1", title: "Oak Table", class: "prop", triangles: 410, size_m: { x: 1.6, y: 0.75, z: 0.8 } },
				],
			});
		}
		if (href === "https://polyfork.dev/api/assets/chair-1/matching") {
			return jsonResponse({
				for: "chair-1",
				how: "same kit first",
				matches: [{ id: "table-1", title: "Oak Table", kit: "tavern-kit", match: { score: 150, why: "same kit" } }],
			});
		}
		if (href.startsWith("https://api.poly.pizza/v1.1/search/espresso")) {
			assert.equal(init.headers?.["x-auth-token"], "pp-token");
			assert.equal(new URL(href).searchParams.get("Limit"), "5");
			return jsonResponse({
				total: 1,
				results: [{
					ID: "abc123",
					Title: "Espresso Machine",
					Category: "Objects",
					Attribution: '"Espresso Machine" by Artist',
					Thumbnail: "https://static.poly.pizza/abc123.webp",
					Download: "https://static.poly.pizza/abc123.glb",
					"Tri Count": 950,
				}],
			});
		}
		if (href === "https://polyfork.dev/api/assets/chair-1") {
			return jsonResponse({
				id: "chair-1",
				title: "Wooden Chair",
				size_m: { x: 0.5, y: 0.9, z: 0.5 },
				download: { glb: "https://polyfork.dev/cdn/chair-1.glb" },
			});
		}
		if (href === "https://polyfork.dev/cdn/chair-1.glb") {
			return binaryResponse(FAKE_GLB);
		}
		if (href === "https://static.poly.pizza/abc123.glb") {
			assert.equal(init.headers?.["x-auth-token"], "pp-token");
			return binaryResponse(FAKE_GLB);
		}
		throw new Error(`Unexpected URL in mock: ${href}`);
	};

	const cacheDir = mkdtempSync(join(tmpdir(), "cozyclay-cache-"));
	try {
		const client = createAssetLibraryClient({
			env: { POLYPIZZA_API_KEY: "pp-token" },
			files: [],
			cacheDir,
			fetchImpl: mockFetch,
		});

		// Polyfork primary hit — should NOT call Poly Pizza
		const hit = await client.search({ query: "chair", limit: 5 });
		assert.equal(hit.source, "polyfork");
		assert.equal(hit.usedFallback, false);
		assert.equal(hit.items.length, 1);
		assert.equal(hit.items[0].sizeM.y, 0.9);
		assert.equal(calls.some((c) => c.href.includes("poly.pizza")), false);

		// Polyfork miss — should automatically fall back to Poly Pizza
		const fallback = await client.search({ query: "espresso", limit: 5 });
		assert.equal(fallback.source, "polypizza");
		assert.equal(fallback.usedFallback, true);
		assert.equal(fallback.items[0].id, "abc123");
		assert.equal(fallback.items[0].triangles, 950);

		// Kit listing & detail filtering
		const kits = await client.kit({ query: "tavern" });
		assert.equal(kits.kits.length, 1);
		const detail = await client.kit({ id: "tavern-kit", query: "table" });
		assert.equal(detail.parts.length, 1);
		assert.equal(detail.parts[0].id, "table-1");

		// Matching
		const match = await client.matching({ id: "chair-1" });
		assert.equal(match.items[0].id, "table-1");
		assert.equal(match.items[0].match.why, "same kit");

		// Download + disk cache hit
		const first = await client.downloadGlb({ source: "polyfork", id: "chair-1" });
		assert.equal(first.cached, false);
		assert.equal(first.byteLength, FAKE_GLB.byteLength);
		assert.ok(first.dataUrl.startsWith("data:model/gltf-binary;base64,"));

		const callsBeforeSecond = calls.length;
		const second = await client.downloadGlb({ source: "polyfork", id: "chair-1" });
		assert.equal(second.cached, true);
		assert.equal(calls.length, callsBeforeSecond);

		// Poly Pizza download passes auth header
		const ppDl = await client.downloadGlb({ source: "polypizza", id: "abc123", glbUrl: "https://static.poly.pizza/abc123.glb" });
		assert.equal(ppDl.cached, false);
		assert.equal(ppDl.source, "polypizza");

		// Reject untrusted host
		await assert.rejects(
			() => client.downloadGlb({ source: "polypizza", id: "bad", glbUrl: "https://evil.example/model.glb" }),
			/unexpected host/i,
		);
	} finally {
		rmSync(cacheDir, { recursive: true, force: true });
	}
}

// 3. Missing Poly Pizza key degrades cleanly on fallback
{
	const client = createAssetLibraryClient({
		env: {},
		files: [],
		fetchImpl: async () => jsonResponse({ total: 0, page: 1, assets: [] }),
	});
	const result = await client.search({ query: "unfindable-thing", includeKits: false });
	assert.equal(result.items.length, 0);
	assert.ok(result.notes.some((note) => note.includes("POLYPIZZA_API_KEY")));
}

// 4. Studio tools and MCP tools wiring
{
	const fakeClient = {
		async search(opts) { return { query: opts.query, source: "polyfork", usedFallback: false, kits: [], items: [{ source: "polyfork", id: "lamp-1", title: "Desk Lamp" }], total: 1, notes: [] }; },
		async kit(opts) { return { kit: { id: opts.id ?? "list" }, parts: [] }; },
		async matching(opts) { return { forId: opts.id, items: [{ source: "polyfork", id: "desk-1", title: "Desk" }] }; },
		async downloadGlb({ source, id }) {
			return {
				source,
				id,
				fileName: "Desk_Lamp.glb",
				mimeType: "model/gltf-binary",
				bytes: FAKE_GLB,
				byteLength: FAKE_GLB.byteLength,
				dataUrl: `data:model/gltf-binary;base64,${FAKE_GLB.toString("base64")}`,
				cached: false,
				meta: { title: "Desk Lamp", sizeM: { x: 0.2, y: 0.45, z: 0.2 }, credit: "Polyfork" },
			};
		},
	};

	const studioCalls = [];
	const studioTools = createAssetLibraryStudioTools({
		client: fakeClient,
		runAction: async (action, args, callId) => {
			studioCalls.push({ action, args, callId });
			return { ok: true, status: "completed", affectedIds: ["mesh-1"] };
		},
	});
	assert.deepEqual(studioTools.map((t) => t.name), ["asset_library_search", "asset_library_kit", "asset_library_import"]);
	const [sSearch, sKit, sImport] = studioTools;
	assert.equal((await sSearch.handler({ query: "lamp" })).items[0].id, "lamp-1");
	assert.equal((await sKit.handler({ matchAssetId: "lamp-1" })).items[0].id, "desk-1");
	const imported = await sImport.handler({ source: "polyfork", id: "lamp-1", x: 1.5, z: -2, rot: 90, clay: true }, { callId: "c1" });
	assert.equal(imported.ok, true);
	assert.equal(imported.library.heightM, 0.45);
	assert.equal(imported.library.clay, true);
	assert.equal(studioCalls[0].action, "asset.import");
	assert.equal(studioCalls[0].args.placeAs, "mesh");
	assert.equal(studioCalls[0].args.height, 0.45);
	assert.equal(studioCalls[0].args.clay, true);
	assert.equal(studioCalls[0].args.x, 1.5);
	assert.equal(studioCalls[0].args.z, -2);
	assert.equal(studioCalls[0].args.rot, 90);

	// MCP tools: disconnected vs connected
	let connected = false;
	const mcpCalls = [];
	const mcpList = assetLibraryTools({
		client: fakeClient,
		tool: (name, meta, handler) => ({ name, ...meta, handler }),
		text: (value) => ({ content: [{ type: "text", text: value }] }),
		hub: () => ({ connected }),
		runStudioCommand: async (options) => {
			mcpCalls.push(options);
			return { content: [{ type: "text", text: JSON.stringify({ ok: true, affectedIds: ["mesh-2"] }) }] };
		},
		noLiveEditor: (msg) => msg,
		liveError: (err) => ({ content: [{ type: "text", text: err.message }], isError: true }),
	});
	const mImport = mcpList.find((t) => t.name === "asset_library_import");
	const disconnectedRes = await mImport.handler({ source: "polyfork", id: "lamp-1" });
	assert.equal(disconnectedRes.isError, true);

	connected = true;
	const connectedRes = await mImport.handler({ source: "polyfork", id: "lamp-1", x: 0, z: 1, facing: 45, clay: false });
	assert.equal(connectedRes.isError, undefined);
	assert.equal(mcpCalls[0].action, "asset.import");
	assert.equal(mcpCalls[0].args.rot, 45);
	assert.equal(mcpCalls[0].args.clay, undefined);
	assert.equal(mcpCalls[0].args.height, 0.45);
}

// 5. Prompts instruct both Studio agent (old & lowvis) and coordinator to use Polyfork -> Poly Pizza with clay: false default
{
	const { STUDIO_SYSTEM_PROMPT } = await import("../bin/agent/studio-prompt.mjs");
	const { studioSystemPrompt } = await import("../bin/agent/studio-motion-reference.mjs");
	const { MAIN_SYSTEM_PROMPT, mainSystemPrompt } = await import("../bin/agent/main-prompt.mjs");
	for (const text of [STUDIO_SYSTEM_PROMPT, await studioSystemPrompt({ engine: "lowvis", motion: true })]) {
		assert.match(text, /asset_library_search/);
		assert.match(text, /asset_library_kit/);
		assert.match(text, /asset_library_import/);
		assert.match(text, /clay: false/);
	}
	for (const text of [MAIN_SYSTEM_PROMPT, mainSystemPrompt({ engine: "lowvis" })]) {
		assert.match(text, /External 3D assets:.*asset_library_search.*asset_library_import/s);
	}
}

console.log("verify-asset-library: ok");
