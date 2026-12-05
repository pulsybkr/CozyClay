// External 3D asset library tools (Polyfork primary, Poly Pizza fallback) exposed to MCP clients.
import { z } from "zod";
import { createAssetLibraryClient } from "../bin/agent/asset-library/client.mjs";
import { buildAssetImportArgs, MAX_INLINE_GLB_BYTES } from "../bin/agent/asset-library/studio-tools.mjs";

export const ASSET_LIBRARY_TOOL_ANNOTATIONS = Object.freeze({
	asset_library_search: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	asset_library_kit: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	asset_library_import: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
});

export const ASSET_LIBRARY_LIVE_TOOLS = ["asset_library_import"];

/**
 * assetLibraryTools(deps) -> MCP tool definitions matching tool-handlers.mjs's `tool` registry contract.
 * deps: { tool, text, hub(), runStudioCommand(options), noLiveEditor(message), liveError(error), client? }.
 */
export function assetLibraryTools({ tool, text, hub, runStudioCommand, noLiveEditor, liveError, client = null }) {
	let cachedClient = client;
	const lib = () => (cachedClient ??= createAssetLibraryClient({ maxBytes: MAX_INLINE_GLB_BYTES }));

	return [
		tool(
			"asset_library_search",
			{
				title: "Search external 3D asset libraries (Polyfork / Poly Pizza)",
				description:
					"Search low-poly 3D GLB assets and themed kits online: queries Polyfork first (free, real-world metres) and automatically falls back to Poly Pizza if Polyfork has no results (requires POLYPIZZA_API_KEY in .env). " +
					"Does not modify the scene; import a chosen asset with asset_library_import.",
				inputSchema: {
					query: z.string().min(1).describe("English search keywords (e.g. 'wooden chair', 'oak tree', 'cafe table')"),
					source: z.enum(["auto", "polyfork", "polypizza"]).optional().describe("auto (default: Polyfork first, Poly Pizza fallback), polyfork, or polypizza"),
					kit: z.string().min(1).optional().describe("Optional Polyfork kit id to restrict results to one cohesive kit"),
					assetClass: z.string().min(1).optional().describe("Optional Polyfork class (prop, building, vehicle, nature) or Poly Pizza category"),
					maxTriangles: z.number().int().min(100).max(100000).optional().describe("Max triangle budget for Polyfork search (default 15000)"),
					limit: z.number().int().min(1).max(30).optional().describe("Max results (default 10)"),
					includeKits: z.boolean().optional().describe("Also return matching Polyfork themed kits (default true)"),
				},
			},
			async ({ query, source, kit, assetClass, maxTriangles, limit, includeKits }) => {
				try {
					const result = await lib().search({
						query,
						source: source ?? "auto",
						kit: kit ?? null,
						assetClass: assetClass ?? null,
						maxTriangles: maxTriangles ?? 15_000,
						limit: limit ?? 10,
						includeKits: includeKits !== false,
					});
					return text(JSON.stringify(result, null, 2));
				} catch (error) {
					return { content: [{ type: "text", text: `asset_library_search failed: ${error.message}` }], isError: true };
				}
			},
		),

		tool(
			"asset_library_kit",
			{
				title: "Browse Polyfork kits or style-matching assets",
				description:
					"List Polyfork themed kits, inspect the parts inside a specific kit (kitId), or find visually matching companion assets (matchAssetId) for style coherence. " +
					"Read-only; import chosen parts with asset_library_import.",
				inputSchema: {
					kitId: z.string().min(1).optional().describe("Polyfork kit id to inspect its parts"),
					matchAssetId: z.string().min(1).optional().describe("Polyfork asset id to find style-matching companion assets"),
					query: z.string().optional().describe("Optional keyword filter over kit titles or part names"),
					limit: z.number().int().min(1).max(50).optional().describe("Max kits or parts to return (default 20)"),
				},
			},
			async ({ kitId, matchAssetId, query, limit }) => {
				try {
					const result = matchAssetId
						? await lib().matching({ id: matchAssetId, limit: limit ?? 10 })
						: await lib().kit({ id: kitId ?? null, query: query ?? "", limit: limit ?? 20 });
					return text(JSON.stringify(result, null, 2));
				} catch (error) {
					return { content: [{ type: "text", text: `asset_library_kit failed: ${error.message}` }], isError: true };
				}
			},
		),

		tool(
			"asset_library_import",
			{
				title: "Download and import a 3D GLB asset into the live scene",
				description:
					"Unlike import_mesh (which reads a local file), asset_library_import downloads a GLB model from Polyfork or Poly Pizza (with local disk cache) and places it into the connected CozyClay editor via asset.import. " +
					"Uses Polyfork's declared real-world height when height is omitted. Set clay: false (default) to keep original textures/colours, or clay: true for uniform matte clay.",
				inputSchema: {
					source: z.enum(["polyfork", "polypizza"]).describe("Asset source from asset_library_search or asset_library_kit"),
					id: z.string().min(1).describe("Asset id from the search or kit result"),
					glbUrl: z.string().url().optional().describe("Optional direct GLB URL from search results (recommended for Poly Pizza)"),
					name: z.string().min(1).optional().describe("Optional display name; defaults to asset title"),
					x: z.number().optional().describe("Floor x in metres; z defaults to 0 when only x is given"),
					z: z.number().optional().describe("Floor z in metres; x defaults to 0 when only z is given"),
					y: z.number().optional().describe("Height above the floor in metres"),
					facing: z.number().optional().describe("Yaw in degrees (default 0)"),
					height: z.number().positive().optional().describe("Standing height in metres (defaults to Polyfork sizeM.y when available)"),
					clay: z.boolean().optional().describe("true replaces the model's materials with matte clay; false keeps original colours/textures"),
				},
			},
			async ({ source, id, glbUrl, name, x, z: zPos, y, facing, height, clay, ...admission }) => {
				if (!hub()?.connected) {
					return liveError(new Error(noLiveEditor("asset_library_import requires a connected CozyClay editor. Open the Studio, then call asset_library_import again.")));
				}
				let downloaded;
				try {
					downloaded = await lib().downloadGlb({ source, id, glbUrl: glbUrl ?? null });
				} catch (error) {
					return { content: [{ type: "text", text: `asset_library_import download failed: ${error.message}` }], isError: true };
				}
				const { liveArgs, resolvedName, resolvedHeight } = buildAssetImportArgs({
					downloaded,
					name,
					x,
					y,
					z: zPos,
					rot: facing,
					height,
					clay,
				});
				try {
					const result = await runStudioCommand({ ...admission, action: "asset.import", args: liveArgs });
					const metaLine = JSON.stringify({
						library: {
							source: downloaded.source,
							id: downloaded.id,
							title: resolvedName,
							byteLength: downloaded.byteLength,
							cached: downloaded.cached,
							clay: clay === true,
							heightM: resolvedHeight ?? null,
							credit: downloaded.meta?.credit ?? null,
						},
					});
					return { ...result, content: [...(result.content ?? []), { type: "text", text: metaLine }] };
				} catch (error) {
					return liveError(error);
				}
			},
		),
	];
}
