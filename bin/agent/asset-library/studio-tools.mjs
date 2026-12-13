// Studio Agent tools for searching, previewing, baking variants, and importing external 3D models (Polyfork / Poly Pizza).
import { createAssetLibraryClient } from "./client.mjs";
import { importCompositionIntoStudio, selectCompositionSubset } from "./composition.mjs";
import { previewCandidates, SEARCH_CONTEXT_DOC, searchWithAdvice } from "./search-advice.mjs";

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

async function attachPreviews(result, items, client, previewLimit = 6) {
	const thumbs = await client.thumbnails(items, { limit: previewLimit });
	return {
		...result,
		thumbnailOrder: thumbs.thumbnailOrder,
		...(thumbs.skipped ? { thumbnailsSkipped: thumbs.skipped } : {}),
		...(thumbs.dataUrls.length ? { dataUrls: thumbs.dataUrls } : {}),
	};
}

export function createAssetLibraryStudioTools({ env = process.env, runAction, client = null } = {}) {
	let cachedClient = client;
	const lib = () => (cachedClient ??= createAssetLibraryClient({ env, maxBytes: MAX_INLINE_GLB_BYTES }));

	const search = {
		type: "function",
		name: "asset_library_search",
		description:
			"Search external low-poly 3D GLB models and themed kits (Polyfork first, automatic fallback to Poly Pizza when Polyfork has no match). " +
			"Pass preview: true to attach up to 6 thumbnail images so you can visually inspect candidates BEFORE importing. " +
			"Import a chosen model with asset_library_import, then place extra copies with object.duplicate. " +
			"Use the library for recognizable props, furniture, vehicles, trees, buildings and themed sets (kits first: asset_library_kit, or includeKits: true with limit 6-10); keep CozyClay primitives for ground, roads, walls and room shells, and object.createKit for held props. " +
			"Read each candidate's title and description: never a movie-set facade when the building is seen from the side. When nothing fits, search again with source \"polypizza\" or broader English keywords before sculpting. " +
			"After importing, look at the model on a capture: adjust it, or remove it and import a better one, when it looks wrong. " +
			"When no Polyfork result names the query's main noun (small props: phone, scale, keys, box), Poly Pizza results are added to the same answer (source: \"polypizza\"). With slug, a model this episode already uses says \"déjà utilisé N fois dans cet épisode\" (used.note) and comes after the unused ones of equal relevance. " +
			"The answer marks models already used (used; pass slug and set) and ranks them after unused ones, flags parametric models (variants: import with params or want) and adds substitutes when few match exactly (alternatives): read its advice.",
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
				preview: { type: "boolean", description: "true attaches up to 6 candidate thumbnail images to inspect visually before importing" },
				slug: { type: "string", description: SEARCH_CONTEXT_DOC.slug },
				set: { type: "string", description: SEARCH_CONTEXT_DOC.set },
				alternatives: { type: "boolean", description: SEARCH_CONTEXT_DOC.alternatives },
			},
			required: ["query"],
			additionalProperties: false,
		},
		handler: async (args) => {
			const context = { slug: args?.slug ?? null, set: args?.set ?? null, alternatives: args?.alternatives, env };
			const res = await searchWithAdvice({ client: lib(), context, args: {
				query: args?.query ?? "",
				source: args?.source ?? "auto",
				kit: args?.kit ?? null,
				assetClass: args?.assetClass ?? null,
				maxTriangles: args?.maxTriangles ?? 15_000,
				limit: args?.limit ?? 10,
				includeKits: args?.includeKits !== false,
			} });
			const candidates = previewCandidates(res);
			return args?.preview === true && candidates.length ? attachPreviews(res, candidates, lib()) : res;
		},
	};

	const kit = {
		type: "function",
		name: "asset_library_kit",
		description:
			"Inspect Polyfork themed kits, style-matching assets, parametric knobs, or kit composition layouts. " +
			"Call with no ids (or query) to list kits; kitId to inspect a kit's parts (add layout: true to inspect its composed placement layout); " +
			"matchAssetId to find style-matching companions; or paramsAssetId to read an asset's parametric knobs/colorways before baking a variant. " +
			"Pass preview: true to attach up to 6 part thumbnails.",
		parameters: {
			type: "object",
			properties: {
				kitId: { type: "string", description: "Polyfork kit id to inspect its parts or composition layout" },
				matchAssetId: { type: "string", description: "Polyfork asset id to find style-matching companion assets" },
				paramsAssetId: { type: "string", description: "Polyfork asset id to read its parametric knobs (colorway, roofRise, season, etc.)" },
				layout: { type: "boolean", description: "With kitId: inspect the kit's composed placement layout (requires free POLYFORK_API_KEY in .env)" },
				center: { type: "object", properties: { x: { type: "number" }, z: { type: "number" } }, required: ["x", "z"], additionalProperties: false, description: "Optional { x, z } centre for layout preview crop" },
				radius: { type: "number", exclusiveMinimum: 0, description: "Optional radius in metres around center for layout preview crop" },
				query: { type: "string", description: "Optional keyword filter over kit titles or part names" },
				limit: { type: "integer", minimum: 1, maximum: 50, description: "Max kits, parts, or layout rows to return (default 20)" },
				preview: { type: "boolean", description: "true attaches up to 6 part thumbnail images" },
			},
			required: [],
			additionalProperties: false,
		},
		handler: async (args) => {
			if (typeof args?.paramsAssetId === "string" && args.paramsAssetId.trim()) {
				return lib().params({ id: args.paramsAssetId.trim() });
			}
			if (typeof args?.matchAssetId === "string" && args.matchAssetId.trim()) {
				const res = await lib().matching({ id: args.matchAssetId.trim(), limit: args?.limit ?? 10 });
				return args?.preview === true && res.items?.length ? attachPreviews(res, res.items, lib()) : res;
			}
			if (args?.layout === true && typeof args?.kitId === "string" && args.kitId.trim()) {
				const res = await lib().layout({ kitId: args.kitId.trim() });
				if (!res.ok) return res;
				const subset = selectCompositionSubset(res.placements, { center: args.center ?? null, radius: args.radius ?? null, maxParts: args.limit ?? 30 });
				return {
					ok: true,
					kitId: res.kitId,
					title: res.title,
					totalPlacements: res.totalPlacements,
					bounds: subset.bounds,
					center: subset.center,
					matchedInRegion: subset.totalAvailable,
					truncated: subset.truncated,
					placements: subset.selected,
				};
			}
			const res = await lib().kit({ id: args?.kitId?.trim() || null, query: args?.query ?? "", limit: args?.limit ?? 20 });
			return args?.preview === true && res.parts?.length ? attachPreviews(res, res.parts, lib()) : res;
		},
	};

	const importAsset = {
		type: "function",
		name: "asset_library_import",
		description:
			"Download (or parametrically bake from Polyfork .mjs) a GLB model from Polyfork or Poly Pizza (cached locally) and place it in the live CozyClay scene via asset.import. " +
			"For Polyfork parametric variants (different colorway, roof, season, etc.), pass params (read options with asset_library_kit { paramsAssetId }) or plain-word want. " +
			"Set clay: false (default) to keep original colours/textures under CozyClay's toon finish. For repeated identical props, import once and use object.duplicate.",
		parameters: {
			type: "object",
			properties: {
				source: { type: "string", enum: ["polyfork", "polypizza"], description: "Asset source from asset_library_search or asset_library_kit" },
				id: { type: "string", description: "Asset id from the search or kit result" },
				glbUrl: { type: "string", description: "Optional direct GLB URL from search results (recommended for Poly Pizza)" },
				params: { type: "object", additionalProperties: true, description: "Optional Polyfork parametric knobs (e.g. { colorway: 'mint-ranch' }); bakes a custom cached .glb from .mjs" },
				want: { type: "string", description: "Optional Polyfork variant hint in English words (e.g. 'mint-ranch') resolved via /variant before baking" },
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
			const downloaded = await lib().downloadGlb({
				source: args.source,
				id: args.id,
				glbUrl: args.glbUrl ?? null,
				params: args.params ?? null,
				want: args.want ?? null,
			});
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
					baked: downloaded.baked === true,
					...(downloaded.params ? { params: downloaded.params } : {}),
					clay: args.clay === true,
					heightM: resolvedHeight ?? null,
					credit: downloaded.meta?.credit ?? null,
				},
			};
		},
	};

	const importComposition = {
		type: "function",
		name: "asset_library_import_composition",
		description:
			"Import a spatial subset of a Polyfork kit's pre-arranged composition layout into the live scene in one batched call (requires a free POLYFORK_API_KEY in .env). " +
			"Each distinct (part, params) variant is downloaded or baked once, repeated placements are duplicated in a batch, and all parts are grouped under one Empty.",
		parameters: {
			type: "object",
			properties: {
				kitId: { type: "string", description: "Polyfork kit id (e.g. 'medieval-village-kit-ca0b43')" },
				center: { type: "object", properties: { x: { type: "number" }, z: { type: "number" } }, required: ["x", "z"], additionalProperties: false, description: "Optional { x, z } centre inside the kit layout (defaults to layout centroid)" },
				radius: { type: "number", exclusiveMinimum: 0, description: "Optional crop radius in metres around center" },
				maxParts: { type: "integer", minimum: 1, maximum: 40, description: "Max placements to import (default 24, max 40)" },
				offset: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } }, required: [], additionalProperties: false, description: "World position offset { x, y, z } where the cropped composition centre lands" },
				rot: { type: "number", description: "Optional scene-level yaw rotation in degrees applied around the composition centre" },
				includeParts: { type: "array", items: { type: "string" }, description: "Optional part-id substrings to keep" },
				excludeParts: { type: "array", items: { type: "string" }, description: "Optional part-id substrings to skip" },
				clay: { type: "boolean", description: "true replaces materials with matte clay; false (default) keeps original colours" },
				groupName: { type: "string", description: "Optional parent Empty group name" },
			},
			required: ["kitId"],
			additionalProperties: false,
		},
		handler: async (args, call = {}) => importCompositionIntoStudio({
			client: lib(),
			kitId: args.kitId,
			center: args.center ?? null,
			radius: args.radius ?? null,
			maxParts: args.maxParts ?? 24,
			offset: args.offset ?? null,
			rot: args.rot ?? 0,
			includeParts: args.includeParts ?? null,
			excludeParts: args.excludeParts ?? null,
			clay: args.clay === true,
			groupName: args.groupName ?? null,
			runAction,
			callId: call.callId ?? call.toolCallId,
		}),
	};

	return [search, kit, importAsset, importComposition];
}
