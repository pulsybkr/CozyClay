// Studio Agent tools for searching and importing external 3D models (Polyfork primary, Poly Pizza fallback).
import { createAssetLibraryClient } from "./client.mjs";

// asset.import allows up to 8,000,000 chars for `source` data URLs (~5.9 MB raw GLB in base64).
export const MAX_INLINE_GLB_BYTES = 5_800_000;

export function buildAssetImportArgs({ downloaded, name, x, y, z, rot, height, clay }) {
	const resolvedName = typeof name === "string" && name.trim() ? name.trim() : (downloaded.meta?.title || downloaded.fileName);
	const resolvedHeight = Number.isFinite(height) && height > 0
		? height
		: Number.isFinite(downloaded.meta?.sizeM?.y) && downloaded.meta.sizeM.y > 0
			? downloaded.meta.sizeM.y
			: undefined;
	const liveArgs = {
		name: resolvedName,
		mimeType: downloaded.mimeType,
		source: downloaded.dataUrl,
		placeAs: "mesh",
	};
	if (clay === true) liveArgs.clay = true;
	if (Number.isFinite(x) || Number.isFinite(z)) {
		liveArgs.x = Number.isFinite(x) ? x : 0;
		liveArgs.z = Number.isFinite(z) ? z : 0;
	}
	if (Number.isFinite(y)) liveArgs.y = y;
	if (Number.isFinite(rot)) liveArgs.rot = rot;
	if (resolvedHeight !== undefined) liveArgs.height = resolvedHeight;
	return { liveArgs, resolvedName, resolvedHeight };
}

export function createAssetLibraryStudioTools({ env = process.env, runAction, client = null } = {}) {
	let cachedClient = client;
	const lib = () => (cachedClient ??= createAssetLibraryClient({ env, maxBytes: MAX_INLINE_GLB_BYTES }));

	const search = {
		type: "function",
		name: "asset_library_search",
		description:
			"Search external low-poly 3D GLB models and themed kits (Polyfork first, automatic fallback to Poly Pizza when Polyfork has no match). " +
			"Returns matching kits and compact asset rows (source, id, title, triangles, kit, sizeM, glbUrl, credit). " +
			"Import a chosen model with asset_library_import, then place extra copies with object.duplicate.",
		parameters: {
			type: "object",
			properties: {
				query: { type: "string", description: "English search keywords (e.g. 'wooden chair', 'oak tree', 'cafe table', 'sedan')" },
				source: { type: "string", enum: ["auto", "polyfork", "polypizza"], description: "auto (default: Polyfork first, Poly Pizza fallback), polyfork, or polypizza" },
				kit: { type: "string", description: "Optional Polyfork kit id to restrict results to one cohesive themed kit" },
				assetClass: { type: "string", description: "Optional Polyfork class (prop, building, vehicle, nature) or Poly Pizza category" },
				maxTriangles: { type: "integer", minimum: 100, maximum: 100000, description: "Max triangle budget for Polyfork search (default 15000)" },
				limit: { type: "integer", minimum: 1, maximum: 30, description: "Max results (default 10)" },
				includeKits: { type: "boolean", description: "Also return matching Polyfork themed kits (default true)" },
			},
			required: ["query"],
			additionalProperties: false,
		},
		handler: async (args) => lib().search({
			query: args?.query ?? "",
			source: args?.source ?? "auto",
			kit: args?.kit ?? null,
			assetClass: args?.assetClass ?? null,
			maxTriangles: args?.maxTriangles ?? 15_000,
			limit: args?.limit ?? 10,
			includeKits: args?.includeKits !== false,
		}),
	};

	const kit = {
		type: "function",
		name: "asset_library_kit",
		description:
			"Browse Polyfork themed kits or find visually matching Polyfork assets for style coherence. " +
			"Call with no ids (or just query) to list kits; pass kitId to list a kit's parts; or pass matchAssetId to find assets matching an already-chosen Polyfork asset.",
		parameters: {
			type: "object",
			properties: {
				kitId: { type: "string", description: "Polyfork kit id to inspect its parts" },
				matchAssetId: { type: "string", description: "Polyfork asset id to find style-matching companion assets" },
				query: { type: "string", description: "Optional keyword filter over kit titles or part names" },
				limit: { type: "integer", minimum: 1, maximum: 50, description: "Max kits or parts to return (default 20)" },
			},
			required: [],
			additionalProperties: false,
		},
		handler: async (args) => {
			if (typeof args?.matchAssetId === "string" && args.matchAssetId.trim()) {
				return lib().matching({ id: args.matchAssetId.trim(), limit: args?.limit ?? 10 });
			}
			return lib().kit({ id: args?.kitId?.trim() || null, query: args?.query ?? "", limit: args?.limit ?? 20 });
		},
	};

	const importAsset = {
		type: "function",
		name: "asset_library_import",
		description:
			"Download a GLB model from Polyfork or Poly Pizza (cached locally) and place it in the live CozyClay scene via asset.import. " +
			"Pass height in metres if the model has no sizeM (Polyfork assets automatically use their declared real-world height when omitted). " +
			"Set clay: false (default) to keep original textures/colours under CozyClay's toon finish, or clay: true for uniform matte clay. " +
			"For repeated props (trees, chairs, lamps), import once and place extra copies with object.duplicate.",
		parameters: {
			type: "object",
			properties: {
				source: { type: "string", enum: ["polyfork", "polypizza"], description: "Asset source from asset_library_search or asset_library_kit" },
				id: { type: "string", description: "Asset id from the search or kit result" },
				glbUrl: { type: "string", description: "Optional direct GLB URL from search results (recommended for Poly Pizza)" },
				name: { type: "string", description: "Optional scene object name (defaults to asset title)" },
				x: { type: "number", description: "Floor x in metres (z defaults to 0 if only x is given)" },
				z: { type: "number", description: "Floor z in metres (x defaults to 0 if only z is given)" },
				y: { type: "number", description: "Height above floor in metres (default 0)" },
				rot: { type: "number", description: "Yaw rotation in degrees (default 0)" },
				height: { type: "number", exclusiveMinimum: 0, description: "Standing height in metres (defaults to Polyfork sizeM.y when available)" },
				clay: { type: "boolean", description: "true replaces materials with matte clay; false keeps original colours/textures" },
			},
			required: ["source", "id"],
			additionalProperties: false,
		},
		handler: async (args, call = {}) => {
			const downloaded = await lib().downloadGlb({ source: args.source, id: args.id, glbUrl: args.glbUrl ?? null });
			const { liveArgs, resolvedName, resolvedHeight } = buildAssetImportArgs({
				downloaded,
				name: args.name,
				x: args.x,
				y: args.y,
				z: args.z,
				rot: args.rot,
				height: args.height,
				clay: args.clay,
			});
			const receipt = await runAction("asset.import", liveArgs, call.callId ?? call.toolCallId);
			return {
				...receipt,
				library: {
					source: downloaded.source,
					id: downloaded.id,
					title: resolvedName,
					byteLength: downloaded.byteLength,
					cached: downloaded.cached,
					clay: args.clay === true,
					heightM: resolvedHeight ?? null,
					credit: downloaded.meta?.credit ?? null,
				},
			};
		},
	};

	return [search, kit, importAsset];
}
