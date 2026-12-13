// External 3D asset library tools (Polyfork primary, Poly Pizza fallback) exposed to MCP clients.
import { z } from "zod";
import { createAssetLibraryClient } from "../bin/agent/asset-library/client.mjs";
import { buildAssetImportArgs, MAX_INLINE_GLB_BYTES } from "../bin/agent/asset-library/studio-tools.mjs";
import { importCompositionIntoStudio, selectCompositionSubset } from "../bin/agent/asset-library/composition.mjs";
import { previewCandidates, SEARCH_CONTEXT_DOC, searchWithAdvice } from "../bin/agent/asset-library/search-advice.mjs";

export const ASSET_LIBRARY_TOOL_ANNOTATIONS = Object.freeze({
	asset_library_search: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	asset_library_kit: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	asset_library_import: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
	asset_library_import_composition: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
});

export const ASSET_LIBRARY_LIVE_TOOLS = ["asset_library_import", "asset_library_import_composition"];

async function withMcpPreviews(result, items, client, preview) {
	if (!preview || !Array.isArray(items) || !items.length) {
		return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
	}
	const thumbs = await client.thumbnails(items, { limit: 6 });
	const body = {
		...result,
		thumbnailOrder: thumbs.thumbnailOrder,
		...(thumbs.skipped ? { thumbnailsSkipped: thumbs.skipped } : {}),
	};
	return {
		content: [
			{ type: "text", text: JSON.stringify(body, null, 2) },
			...thumbs.images.map((img) => ({ type: "image", data: img.base64, mimeType: img.mimeType })),
		],
	};
}

/**
 * assetLibraryTools(deps) -> MCP tool definitions matching tool-handlers.mjs's `tool` registry contract.
 * deps: { tool, text, hub(), runStudioCommand(options), runAction(action, args), noLiveEditor(message), liveError(error), client? }.
 */
export function assetLibraryTools({ tool, text, hub, runStudioCommand, runAction = null, noLiveEditor, liveError, client = null }) {
	let cachedClient = client;
	const lib = () => (cachedClient ??= createAssetLibraryClient({ maxBytes: MAX_INLINE_GLB_BYTES }));

	return [
		tool(
			"asset_library_search",
			{
				title: "Search external 3D asset libraries (Polyfork / Poly Pizza)",
				description:
					"Search low-poly 3D GLB assets and themed kits online: queries Polyfork first (free, real-world metres) and automatically falls back to Poly Pizza if Polyfork has no results (requires POLYPIZZA_API_KEY in .env). " +
					"Pass preview: true to attach up to 6 thumbnail images so you can visually inspect candidates before importing. " +
					"When no Polyfork result names the query's main noun (small props: phone, scale, keys, box), Poly Pizza results are added to the same answer (source: \"polypizza\"). With slug, a model this episode already uses says \"déjà utilisé N fois dans cet épisode\" (used.note) and comes after the unused ones of equal relevance. " +
					"The answer marks models already used (used: in this set, this episode, the folder's recent episodes; pass slug and set) and ranks them after unused ones of close relevance; " +
					"flags parametric Polyfork models (parametric, variants.colorway: import with params or want); and, when few models match exactly, adds substitutes from neighbour queries (alternatives). Read its advice.",
				inputSchema: {
					query: z.string().min(1).describe("English search keywords (e.g. 'wooden chair', 'oak tree', 'cafe table')"),
					source: z.enum(["auto", "polyfork", "polypizza"]).optional().describe("auto (default: Polyfork first, Poly Pizza fallback), polyfork, or polypizza"),
					kit: z.string().min(1).optional().describe("Optional Polyfork kit id to restrict results to one cohesive kit"),
					assetClass: z.string().min(1).optional().describe("Optional Polyfork class (prop, building, vehicle, nature) or Poly Pizza category"),
					maxTriangles: z.number().int().min(100).max(100000).optional().describe("Max triangle budget for Polyfork search (default 15000)"),
					limit: z.number().int().min(1).max(30).optional().describe("Max results (default 10)"),
					includeKits: z.boolean().optional().describe("Also return matching Polyfork themed kits (default true)"),
					preview: z.boolean().optional().describe("true attaches up to 6 candidate thumbnail images to inspect visually"),
					slug: z.string().min(1).max(64).optional().describe(SEARCH_CONTEXT_DOC.slug),
					set: z.string().min(1).max(64).optional().describe(SEARCH_CONTEXT_DOC.set),
					alternatives: z.boolean().optional().describe(SEARCH_CONTEXT_DOC.alternatives),
					rootDir: z.string().optional(),
				},
			},
			async ({ query, source, kit, assetClass, maxTriangles, limit, includeKits, preview, slug, set, alternatives, rootDir }) => {
				try {
					const result = await searchWithAdvice({ client: lib(), context: { slug, set, rootDir, alternatives }, args: {
						query,
						source: source ?? "auto",
						kit: kit ?? null,
						assetClass: assetClass ?? null,
						maxTriangles: maxTriangles ?? 15_000,
						limit: limit ?? 10,
						includeKits: includeKits !== false,
					} });
					return await withMcpPreviews(result, previewCandidates(result), lib(), preview === true);
				} catch (error) {
					return { content: [{ type: "text", text: `asset_library_search failed: ${error.message}` }], isError: true };
				}
			},
		),

		tool(
			"asset_library_kit",
			{
				title: "Browse Polyfork kits, matching assets, params, or layouts",
				description:
					"List Polyfork themed kits, inspect a kit's parts (kitId) or composed layout (kitId + layout: true), find style-matching companions (matchAssetId), or inspect an asset's parametric knobs/colorways (paramsAssetId). " +
					"Read-only; pass preview: true to attach up to 6 part thumbnails.",
				inputSchema: {
					kitId: z.string().min(1).optional().describe("Polyfork kit id to inspect its parts or composition layout"),
					matchAssetId: z.string().min(1).optional().describe("Polyfork asset id to find style-matching companion assets"),
					paramsAssetId: z.string().min(1).optional().describe("Polyfork asset id to read its parametric knobs (colorway, roofRise, season, etc.)"),
					layout: z.boolean().optional().describe("With kitId: inspect the kit's composed placement layout (requires free POLYFORK_API_KEY in .env)"),
					center: z.object({ x: z.number(), z: z.number() }).optional().describe("Optional { x, z } centre for layout crop"),
					radius: z.number().positive().optional().describe("Optional crop radius in metres for layout"),
					query: z.string().optional().describe("Optional keyword filter over kit titles or part names"),
					limit: z.number().int().min(1).max(50).optional().describe("Max kits, parts, or layout rows to return (default 20)"),
					preview: z.boolean().optional().describe("true attaches up to 6 part thumbnail images"),
				},
			},
			async ({ kitId, matchAssetId, paramsAssetId, layout, center, radius, query, limit, preview }) => {
				try {
					if (paramsAssetId) return text(JSON.stringify(await lib().params({ id: paramsAssetId }), null, 2));
					if (matchAssetId) {
						const res = await lib().matching({ id: matchAssetId, limit: limit ?? 10 });
						return await withMcpPreviews(res, res.items, lib(), preview === true);
					}
					if (layout && kitId) {
						const res = await lib().layout({ kitId });
						if (!res.ok) return text(JSON.stringify(res, null, 2));
						const subset = selectCompositionSubset(res.placements, { center: center ?? null, radius: radius ?? null, maxParts: limit ?? 30 });
						return text(JSON.stringify({ ok: true, kitId: res.kitId, title: res.title, totalPlacements: res.totalPlacements, bounds: subset.bounds, center: subset.center, matchedInRegion: subset.totalAvailable, truncated: subset.truncated, placements: subset.selected }, null, 2));
					}
					const res = await lib().kit({ id: kitId ?? null, query: query ?? "", limit: limit ?? 20 });
					return await withMcpPreviews(res, res.parts, lib(), preview === true);
				} catch (error) {
					return { content: [{ type: "text", text: `asset_library_kit failed: ${error.message}` }], isError: true };
				}
			},
		),

		tool(
			"asset_library_import",
			{
				title: "Download or parametrically bake a 3D GLB asset into the live scene",
				description:
					"Unlike import_mesh (which reads a local file), asset_library_import downloads (or parametrically bakes from Polyfork .mjs when params/want are given) a GLB model from Polyfork or Poly Pizza (with local disk cache) and places it into the connected CozyClay editor via asset.import. " +
					"Set clay: false (default) to keep original colours/textures under CozyClay's toon finish.",
				inputSchema: {
					source: z.enum(["polyfork", "polypizza"]).describe("Asset source from asset_library_search or asset_library_kit"),
					id: z.string().min(1).describe("Asset id from the search or kit result"),
					glbUrl: z.string().url().optional().describe("Optional direct GLB URL from search results (recommended for Poly Pizza)"),
					params: z.record(z.string(), z.unknown()).optional().describe("Optional Polyfork parametric knobs (e.g. { colorway: 'mint-ranch' }); bakes a cached custom .glb from .mjs"),
					want: z.string().min(1).optional().describe("Optional Polyfork variant hint in English words resolved via /variant before baking"),
					name: z.string().min(1).optional().describe("Optional display name; defaults to asset title"),
					x: z.number().optional().describe("Floor x in metres; z defaults to 0 when only x is given"),
					z: z.number().optional().describe("Floor z in metres; x defaults to 0 when only z is given"),
					y: z.number().optional().describe("Height above the floor in metres"),
					facing: z.number().optional().describe("Yaw in degrees (default 0)"),
					height: z.number().positive().optional().describe("Standing height in metres (defaults to Polyfork sizeM.y when available)"),
					clay: z.boolean().optional().describe("true replaces the model's materials with matte clay; false keeps original colours/textures"),
				},
			},
			async ({ source, id, glbUrl, params, want, name, x, z: zPos, y, facing, height, clay, ...admission }) => {
				if (!hub()?.connected) {
					return liveError(new Error(noLiveEditor("asset_library_import requires a connected CozyClay editor. Open the Studio, then call asset_library_import again.")));
				}
				let downloaded;
				try {
					downloaded = await lib().downloadGlb({ source, id, glbUrl: glbUrl ?? null, params: params ?? null, want: want ?? null });
				} catch (error) {
					return { content: [{ type: "text", text: `asset_library_import download failed: ${error.message}` }], isError: true };
				}
				const { liveArgs, resolvedName, resolvedHeight } = buildAssetImportArgs({
					downloaded, name, x, y, z: zPos, rot: facing, height, clay,
				});
				try {
					const result = await runStudioCommand({ ...admission, action: "asset.import", args: liveArgs });
					const metaLine = JSON.stringify({
						library: {
							source: downloaded.source, id: downloaded.id, title: resolvedName, byteLength: downloaded.byteLength,
							cached: downloaded.cached, baked: downloaded.baked === true,
							...(downloaded.params ? { params: downloaded.params } : {}),
							clay: clay === true, heightM: resolvedHeight ?? null, credit: downloaded.meta?.credit ?? null,
						},
					});
					return { ...result, content: [...(result.content ?? []), { type: "text", text: metaLine }] };
				} catch (error) {
					return liveError(error);
				}
			},
		),

		tool(
			"asset_library_import_composition",
			{
				title: "Import a Polyfork kit composition subset into the live scene",
				description:
					"Import a spatial subset of a Polyfork kit's pre-arranged composition layout into the connected CozyClay editor in one batched call (requires a free POLYFORK_API_KEY in .env). " +
					"Deduplicates variants, bakes custom params, duplicates repeated placements, and groups everything under one Empty.",
				inputSchema: {
					kitId: z.string().min(1).describe("Polyfork kit id (e.g. 'medieval-village-kit-ca0b43')"),
					center: z.object({ x: z.number(), z: z.number() }).optional().describe("Optional { x, z } centre inside the kit layout"),
					radius: z.number().positive().optional().describe("Optional crop radius in metres around center"),
					maxParts: z.number().int().min(1).max(40).optional().describe("Max placements to import (default 24, max 40)"),
					offset: z.object({ x: z.number().optional(), y: z.number().optional(), z: z.number().optional() }).optional().describe("World position offset { x, y, z }"),
					facing: z.number().optional().describe("Optional scene-level yaw rotation in degrees"),
					includeParts: z.array(z.string()).optional().describe("Optional part-id substrings to keep"),
					excludeParts: z.array(z.string()).optional().describe("Optional part-id substrings to skip"),
					clay: z.boolean().optional().describe("true replaces materials with matte clay; false (default) keeps original colours"),
					groupName: z.string().min(1).optional().describe("Optional parent Empty group name"),
				},
			},
			async ({ kitId, center, radius, maxParts, offset, facing, includeParts, excludeParts, clay, groupName }) => {
				if (!hub()?.connected) {
					return liveError(new Error(noLiveEditor("asset_library_import_composition requires a connected CozyClay editor. Open the Studio, then call it again.")));
				}
				const exec = runAction ?? (async (action, args) => {
					const res = await runStudioCommand({ action, args });
					if (res?.isError) throw new Error(res.content?.[0]?.text ?? `${action} failed`);
					try { return JSON.parse(res.content?.[0]?.text ?? "{}"); } catch { return {}; }
				});
				try {
					const summary = await importCompositionIntoStudio({
						client: lib(), kitId, center: center ?? null, radius: radius ?? null, maxParts: maxParts ?? 24,
						offset: offset ?? null, rot: facing ?? 0, includeParts: includeParts ?? null, excludeParts: excludeParts ?? null,
						clay: clay === true, groupName: groupName ?? null, runAction: exec,
					});
					return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }], ...(summary.ok === false ? { isError: true } : {}) };
				} catch (error) {
					return liveError(error);
				}
			},
		),
	];
}
