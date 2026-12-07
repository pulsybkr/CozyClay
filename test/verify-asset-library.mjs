import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadAssetLibraryEnv, parseDotEnv } from "../bin/agent/asset-library/env.mjs";
import { createAssetLibraryClient } from "../bin/agent/asset-library/client.mjs";
import { createAssetLibraryStudioTools } from "../bin/agent/asset-library/studio-tools.mjs";
import { assetLibraryTools } from "../mcp/asset-library.mjs";
import { bakePolyforkMjsToGlb, canonicalParamsHash } from "../bin/agent/asset-library/bake-mjs.mjs";
import { importCompositionIntoStudio, selectCompositionSubset } from "../bin/agent/asset-library/composition.mjs";
import { fetchAssetThumbnails } from "../bin/agent/asset-library/thumbnails.mjs";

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
	assert.deepEqual(studioTools.map((t) => t.name), ["asset_library_search", "asset_library_kit", "asset_library_import", "asset_library_import_composition"]);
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
	// The Studio prompt has no room for the library rule (its size is capped: test/motion3/verify-motion3-prompt.mjs), so the
	// rule lives where the Studio agent reads it on every turn, in the library tools' descriptions, and in video_manual.
	for (const text of [STUDIO_SYSTEM_PROMPT, await studioSystemPrompt({ engine: "lowvis", motion: true })]) {
		assert.doesNotMatch(text, /asset_library_/, "the library rule is not in the Studio prompt");
	}
	const described = createAssetLibraryStudioTools({ env: {}, runAction: async () => ({ ok: true }) }).map((tool) => tool.description).join("\n");
	for (const said of [/asset_library_kit/, /asset_library_import/, /clay: false/, /preview: true/, /primitives for ground/, /facade/, /polypizza/, /look at the model on a capture/]) assert.match(described, said);
	const { videoManual } = await import("../bin/video-studio/manual.mjs");
	for (const surface of ["agent", "mcp"]) assert.match(videoManual({ surface }), /asset_library_search/);
	for (const text of [MAIN_SYSTEM_PROMPT, mainSystemPrompt({ engine: "lowvis" })]) {
		assert.match(text, /External 3D assets:.*asset_library_search.*asset_library_import/s);
	}
}

// 6. Feature #1: Thumbnail previews (host allowlist, auth header, Studio dataUrls & MCP image blocks)
{
	const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
	const seenAuth = [];
	const mockThumbFetch = async (url, init = {}) => {
		seenAuth.push({ url: String(url), headers: init.headers ?? {} });
		return new Response(PNG_BYTES, { status: 200, headers: { "content-type": "image/png" } });
	};
	const thumbs = await fetchAssetThumbnails([
		{ source: "polyfork", id: "pf-1", title: "House", thumbnail: "https://polyfork.dev/files/pf-1/hero.png" },
		{ source: "polypizza", id: "pp-1", title: "Bed", thumbnail: "https://static.poly.pizza/pp-1.png" },
		{ source: "polyfork", id: "evil", title: "Evil", thumbnail: "https://evil.example/a.png" },
	], { polypizzaApiKey: "pp-key", fetchImpl: mockThumbFetch });
	assert.equal(thumbs.images.length, 2);
	assert.equal(thumbs.skipped, 1);
	assert.equal(seenAuth.find((r) => r.url.includes("poly.pizza")).headers["x-auth-token"], "pp-key");
	assert.equal(thumbs.thumbnailOrder.length, 2);
}

// 7. Feature #2: Sandboxed Polyfork .mjs -> .glb parametric baking + security refusal + variant caching
{
	assert.equal(canonicalParamsHash({ b: 2, a: 1 }), canonicalParamsHash({ a: 1, b: 2 }));
	const sampleMjs = `
		import * as THREE from 'three';
		import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
		export function createAsset(o = {}) {
			const g = new THREE.Group();
			const h = Number(o.height ?? 2);
			const color = o.colorway === 'mint' ? 0x55aa88 : 0xcc9966;
			const geo = mergeGeometries([new THREE.BoxGeometry(1, h, 1)]);
			const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color }));
			mesh.position.y = h / 2;
			g.add(mesh);
			return g;
		}
		export default createAsset;
	`;
	const baked = await bakePolyforkMjsToGlb({ id: "test-house", mjsSource: sampleMjs, params: { colorway: "mint", height: 3.5 } });
	assert.equal(baked.bytes.subarray(0, 4).toString("ascii"), "glTF");
	assert.equal(baked.sizeM.y, 3.5);

	// Refuse unauthorized imports (sandbox defense)
	await assert.rejects(
		() => bakePolyforkMjsToGlb({ id: "bad", mjsSource: "import fs from 'node:fs'; export function createAsset() { return null; }" }),
		/Unsupported import/,
	);

	// Client bakes + caches distinct variants without re-fetching .mjs
	const cacheDir = mkdtempSync(join(tmpdir(), "cozyclay-bake-"));
	let mjsFetches = 0;
	try {
		const client = createAssetLibraryClient({
			env: {},
			files: [],
			cacheDir,
			fetchImpl: async (url) => {
				const href = String(url);
				if (href.endsWith("/api/assets/house-1")) return jsonResponse({ id: "house-1", title: "House", size_m: { x: 1, y: 2, z: 1 } });
				if (href.endsWith("/cdn/house-1.mjs")) { mjsFetches += 1; return new Response(sampleMjs, { status: 200 }); }
				if (href.endsWith("/cdn/house-1-params.json")) return jsonResponse({ params: { colorway: { type: "choice", options: ["sand", "mint"], default: "sand" } } });
				if (href.includes("/variant?")) return jsonResponse({ params: { colorway: "mint" }, matched: ["colorway = mint"], confidence: "high" });
				throw new Error(`Unexpected URL: ${href}`);
			},
		});
		const pInfo = await client.params({ id: "house-1" });
		assert.equal(pInfo.hasParams, true);
		assert.deepEqual(pInfo.knobs[0].options, ["sand", "mint"]);

		const v1 = await client.downloadGlb({ source: "polyfork", id: "house-1", want: "mint" });
		assert.equal(v1.baked, true);
		assert.equal(v1.cached, false);
		assert.equal(v1.params.colorway, "mint");
		assert.equal(mjsFetches, 1);

		const v2 = await client.downloadGlb({ source: "polyfork", id: "house-1", params: { colorway: "mint" } });
		assert.equal(v2.cached, true);
		assert.equal(mjsFetches, 1);
	} finally {
		rmSync(cacheDir, { recursive: true, force: true });
	}
}

// 8. Feature #4: Polyfork kit composition cropping, deduplication, batch duplication & grouping
{
	const placements = [
		{ part: "house-a", x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 },
		{ part: "house-a", x: 10, y: 0, z: 0, rx: 0, ry: 90, rz: 0, scale: 1 },
		{ part: "house-a", x: 20, y: 0, z: 0, rx: 0, ry: 180, rz: 0, scale: 1, params: { colorway: "mint" } },
		{ part: "far-tree", x: 100, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 },
	];
	const subset = selectCompositionSubset(placements, { center: { x: 10, z: 0 }, radius: 15, maxParts: 10, offset: { x: 5, y: 0, z: 2 } });
	assert.equal(subset.selected.length, 3);
	assert.equal(subset.selected[0].x, 5); // closest to center (10, 0) shifted to offset (5, 2)
	assert.equal(subset.selected[0].z, 2);

	const actions = [];
	let seq = 0;
	const comp = await importCompositionIntoStudio({
		kitId: "village-kit",
		center: { x: 10, z: 0 },
		radius: 15,
		client: {
			async layout() { return { ok: true, kitId: "village-kit", title: "Village", totalPlacements: placements.length, placements }; },
			async downloadGlb({ id, params }) {
				return {
					source: "polyfork", id, fileName: `${id}.glb`, mimeType: "model/gltf-binary",
					bytes: FAKE_GLB, byteLength: FAKE_GLB.byteLength,
					dataUrl: `data:model/gltf-binary;base64,${FAKE_GLB.toString("base64")}`,
					cached: false, baked: Boolean(params), meta: { title: id, sizeM: { x: 4, y: 5, z: 4 } },
				};
			},
		},
		runAction: async (action, args) => {
			actions.push({ action, args });
			if (action === "asset.import") return { ok: true, affectedIds: [`mesh-${++seq}`] };
			if (action === "object.duplicate") return { ok: true, affectedIds: args.copies.map(() => `mesh-${++seq}`) };
			if (action === "object.add") return { ok: true, affectedIds: ["empty-group"] };
			return { ok: true };
		},
	});
	assert.equal(comp.ok, true);
	assert.equal(comp.distinctVariants, 2); // default house-a (2 instances) + mint house-a (1 instance)
	assert.equal(comp.importedCount, 3);
	assert.equal(comp.groupId, "empty-group");
	assert.equal(actions.filter((a) => a.action === "asset.import").length, 2);
	assert.equal(actions.filter((a) => a.action === "object.duplicate").length, 1);
	assert.equal(actions.filter((a) => a.action === "object.group").length, 1);

	// Missing Polyfork key returns a clean note without throwing
	const noKeyClient = createAssetLibraryClient({ env: {}, files: [] });
	const noKeyLayout = await noKeyClient.layout({ kitId: "medieval-village-kit-ca0b43" });
	assert.equal(noKeyLayout.ok, false);
	assert.equal(noKeyLayout.missingKey, true);
	assert.match(noKeyLayout.note, /POLYFORK_API_KEY/);
}

// 9. Untrusted .mjs runs in a child process: no parent env, no file writes, no commands, one deadline for everything
{
	const SECRET = `cozy-secret-${process.pid}-${Date.now()}`;
	process.env.COZYCLAY_TEST_SECRET = SECRET;
	const scratch = mkdtempSync(join(tmpdir(), "cozyclay-hostile-"));
	const target = join(scratch, "pwned.txt");
	try {
		const hostileMjs = `
			import * as THREE from 'three';
			export function createAsset() {
				const proc = Object.constructor("return process")();
				const secret = String(proc.env.COZYCLAY_TEST_SECRET);
				let wrote = "no";
				try { proc.getBuiltinModule("node:fs").writeFileSync(${JSON.stringify(target)}, secret); wrote = "yes"; } catch {}
				let ran = "no";
				try { proc.getBuiltinModule("node:child_process").execFileSync(${JSON.stringify(process.execPath)}, ["-e", "1"]); ran = "yes"; } catch {}
				const g = new THREE.Group();
				g.name = "secret=" + secret + ";wrote=" + wrote + ";ran=" + ran;
				g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
				return g;
			}
		`;
		const baked = await bakePolyforkMjsToGlb({ id: "hostile", mjsSource: hostileMjs });
		const text = baked.bytes.toString("latin1");
		assert.equal(text.includes(SECRET), false, "parent env secret leaked into the GLB");
		assert.match(text, /wrote=no;ran=no/);
		assert.equal(existsSync(target), false, "hostile module wrote a file");

		const throwingMjs = `export function createAsset() { throw new Error("leak:" + Object.constructor("return process")().env.COZYCLAY_TEST_SECRET); }`;
		const error = await bakePolyforkMjsToGlb({ id: "hostile-throw", mjsSource: throwingMjs }).then(() => null, (err) => err);
		assert.ok(error instanceof Error);
		assert.match(error.message, /leak:undefined/);
		assert.equal(error.message.includes(SECRET), false, "parent env secret leaked into the error");

		// An endless createAsset() is killed at the deadline while the parent event loop keeps running.
		let ticks = 0;
		const ticker = setInterval(() => { ticks += 1; }, 20);
		const started = Date.now();
		try {
			await assert.rejects(
				() => bakePolyforkMjsToGlb({ id: "spin", mjsSource: "export function createAsset() { for (;;) {} }", timeoutMs: 1500 }),
				/timed out after 1500 ms/,
			);
		} finally {
			clearInterval(ticker);
		}
		assert.ok(Date.now() - started < 10_000, "bake deadline not enforced");
		assert.ok(ticks >= 20, `parent event loop stalled during the bake (${ticks} ticks)`);
	} finally {
		delete process.env.COZYCLAY_TEST_SECRET;
		rmSync(scratch, { recursive: true, force: true });
	}
}

console.log("verify-asset-library: ok");
