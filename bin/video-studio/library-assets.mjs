// video_dress_set libraryAssets: download library GLBs (Polyfork / Poly Pizza) and place them in the set. An entry is never
// dropped silently: every one that is not imported (no source, no id, a move written as an import, a failed download)
// yields a warning saying why and what to write instead.
import { meshIdForBytes, normalizeAsset } from "../../src/scene-assets.js";
import { createMeshObject } from "../../src/scene-objects.js";
import { createAssetLibraryClient } from "../agent/asset-library/client.mjs";
import { MAX_INLINE_GLB_BYTES } from "../agent/asset-library/studio-tools.mjs";

// A Polyfork id is a slug and a 6-hex hash ("bed-6e10e8"); Poly Pizza ids are short opaque strings with no such suffix.
const POLYFORK_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-f]{6}$/;
const FORM = 'source: "polyfork" | "polypizza" and id: <the library id from asset_library_search>';

const label = (spec, i) => `libraryAssets[${i}]${spec?.id || spec?.name ? ` ("${spec.id ?? spec.name}")` : ""}`;

/** What to do with an entry: { spec } to import (maybe with a source inferred, then `note`), or { warning } when it is skipped. */
function checkLibraryEntry(spec, i, objects) {
	const who = label(spec, i);
	if (!spec || typeof spec !== "object") return { warning: `${who} is not an object: not imported. Write { ${FORM}, x, z, rot }.` };
	const key = String(spec.id ?? spec.name ?? "");
	const placed = key && objects.some((o) => o.id === key || o.name === key);
	if (!spec.source && (spec.assetId || placed)) {
		return { warning: `${who} has no source and looks like a move of an object already in the set: nothing was imported or moved. To move or turn a placed piece write updates: [{ id: "${key || "<object id>"}", x, z, rot }]; to import another copy write ${FORM}.` };
	}
	if (!spec.id) return { warning: `${who} has no id: not imported. Write ${FORM}.` };
	if (spec.source) return { spec };
	if (POLYFORK_ID.test(String(spec.id))) {
		return { spec: { ...spec, source: "polyfork" }, note: `${who} had no source: "polyfork" was inferred from the id format (slug-hash6). Write source: "polyfork" explicitly next time.` };
	}
	return { warning: `${who} has no source: not imported. Write ${FORM} (a Polyfork id looks like "bed-6e10e8", a Poly Pizza id has no such -hash suffix).` };
}

async function importOne(lib, scene, projectAssets, byAssetId, spec) {
	const downloaded = await lib.downloadGlb({
		source: spec.source, id: spec.id, glbUrl: spec.glbUrl ?? null, params: spec.params ?? null, want: spec.want ?? null,
	});
	const buf = Buffer.from(downloaded.dataUrl.slice(downloaded.dataUrl.indexOf(",") + 1), "base64");
	const bytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
	const assetId = await meshIdForBytes(bytes);
	if (!byAssetId.has(assetId)) {
		const record = normalizeAsset({ id: assetId, type: "model/gltf-binary", bytes, name: downloaded.fileName || `${spec.id}.glb` });
		if (record) { projectAssets.push(record); byAssetId.set(assetId, record); }
	}
	const sizeM = downloaded.meta?.sizeM;
	const height = spec.height != null && Number.isFinite(Number(spec.height)) && Number(spec.height) > 0
		? Number(spec.height) : (Number.isFinite(sizeM?.y) && sizeM.y > 0 ? sizeM.y : 1.2);
	const footprint = Number.isFinite(sizeM?.x) && Number.isFinite(sizeM?.z) && sizeM.x > 0 && sizeM.z > 0
		? { width: sizeM.x, depth: sizeM.z } : { width: height, depth: height };

	const obj = createMeshObject({
		assetId, height, footprint, name: spec.name || downloaded.meta?.title || spec.id, clay: spec.clay === true,
	}, scene.objects, { x: Number(spec.x) || 0, z: Number(spec.z) || 0, rot: Number(spec.rot ?? spec.facing) || 0 });
	if (!obj) return null;
	if (spec.y != null && Number.isFinite(Number(spec.y))) obj.y = Number(spec.y);
	if (spec.scale != null && Number.isFinite(Number(spec.scale))) {
		const s = Math.max(0.05, Number(spec.scale));
		obj.scaleX = s; obj.scaleY = s; obj.scaleZ = s;
	}
	scene.objects.push(obj);
	return { id: obj.id, name: obj.name, assetId, source: downloaded.source, sourceId: downloaded.id, height };
}

/** addLibraryAssets(scene, projectAssets, specs, { env, client }) -> { added, warnings }. One failing entry never stops the others. */
export async function addLibraryAssets(scene, projectAssets, libraryAssets, { env, client }) {
	if (!libraryAssets.length) return { added: [], warnings: [] };
	const lib = client ?? createAssetLibraryClient({ env, maxBytes: MAX_INLINE_GLB_BYTES });
	const byAssetId = new Map(projectAssets.map((a) => [a.id, a]));
	const added = [];
	const warnings = [];
	for (const [i, raw] of libraryAssets.entries()) {
		const checked = checkLibraryEntry(raw, i, scene.objects);
		if (checked.warning) { warnings.push(checked.warning); continue; }
		if (checked.note) warnings.push(checked.note);
		try {
			const item = await importOne(lib, scene, projectAssets, byAssetId, checked.spec);
			if (item) added.push(item);
			else warnings.push(`${label(raw, i)} was not placed (no room for the object).`);
		} catch (error) {
			warnings.push(`${label(raw, i)} (${checked.spec.source} "${checked.spec.id}") was not imported: ${error.message}. Search again (asset_library_search) for another id, or try the other source; the rest of the dress_set was applied.`);
		}
	}
	return { added, warnings };
}
