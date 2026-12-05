// Dress a 3D set directly inside episodes/<slug>/project.cclayproject (lighting, cast, primitives, Polyfork/Poly Pizza GLBs).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createProjectDocument, readProjectDocument } from "../../src/project.js";
import { meshIdForBytes, normalizeAsset } from "../../src/scene-assets.js";
import { createMeshObject, createSceneObject, OBJECT_LIBRARY } from "../../src/scene-objects.js";
import { createCharacterEntry, createSceneStage, NEW_CHARACTER_MODEL } from "../../src/scenes.js";
import { applyLightingRecipe, LIGHTING_PRESETS } from "../../src/stage-lighting.js";
import { createAssetLibraryClient } from "../agent/asset-library/client.mjs";
import { MAX_INLINE_GLB_BYTES } from "../agent/asset-library/studio-tools.mjs";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";

const PRIMITIVE_KINDS = new Set(OBJECT_LIBRARY.map((e) => e.kind));

function findSetScene(scenes, setName) {
	const needle = String(setName || "").trim().toLowerCase();
	return scenes.find((sc) =>
		sc.id === `set-${setName}` || sc.id === setName
		|| sc.id.toLowerCase() === `set-${needle}`
		|| String(sc.name || "").toLowerCase() === needle,
	) ?? null;
}

function applyCharacterUpdates(scene, chars) {
	const list = Array.isArray(scene.stage?.characters) ? [...scene.stage.characters] : [];
	for (const spec of chars) {
		if (!spec || typeof spec !== "object") continue;
		const id = spec.id ? String(spec.id) : `char-${list.length + 1}`;
		const idx = list.findIndex((c) => c.id === id);
		if (idx >= 0) {
			list[idx] = createCharacterEntry({ ...list[idx], ...spec, id }, idx);
		} else {
			list.push(createCharacterEntry({ model: NEW_CHARACTER_MODEL, ...spec, id }, list.length));
		}
	}
	scene.stage.characters = list;
}

function addPrimitives(scene, primitives) {
	const added = [];
	for (const spec of primitives) {
		if (!spec || typeof spec !== "object") continue;
		const rawKind = String(spec.kind || "cube").toLowerCase();
		const kind = PRIMITIVE_KINDS.has(rawKind) ? rawKind : (rawKind === "box" ? "cube" : "cube");
		const obj = createSceneObject(kind, scene.objects, {
			x: Number(spec.x) || 0,
			z: Number(spec.z) || 0,
			rot: Number(spec.rot) || 0,
		});
		if (!obj) continue;
		if (spec.id) obj.id = String(spec.id);
		if (spec.name) obj.name = String(spec.name);
		if (Number.isFinite(Number(spec.y))) obj.y = Number(spec.y);
		if (Number.isFinite(Number(spec.rotX))) obj.rotX = Number(spec.rotX);
		if (Number.isFinite(Number(spec.rotZ))) obj.rotZ = Number(spec.rotZ);
		if (Number.isFinite(Number(spec.scaleX))) obj.scaleX = Math.max(0.01, Number(spec.scaleX));
		if (Number.isFinite(Number(spec.scaleY))) obj.scaleY = Math.max(0.01, Number(spec.scaleY));
		if (Number.isFinite(Number(spec.scaleZ))) obj.scaleZ = Math.max(0.01, Number(spec.scaleZ));
		if (typeof spec.color === "string" && /^#[0-9a-fA-F]{6}$/.test(spec.color)) obj.color = spec.color;
		if (typeof spec.material === "string") obj.material = spec.material;
		if (typeof spec.finish === "string") obj.finish = spec.finish;
		scene.objects.push(obj);
		added.push({ id: obj.id, name: obj.name, kind });
	}
	return added;
}

async function addLibraryAssets(scene, projectAssets, libraryAssets, { env, client }) {
	if (!libraryAssets.length) return [];
	const lib = client ?? createAssetLibraryClient({ env, maxBytes: MAX_INLINE_GLB_BYTES });
	const byAssetId = new Map(projectAssets.map((a) => [a.id, a]));
	const added = [];

	for (const spec of libraryAssets) {
		if (!spec?.source || !spec?.id) continue;
		const downloaded = await lib.downloadGlb({
			source: spec.source,
			id: spec.id,
			glbUrl: spec.glbUrl ?? null,
			params: spec.params ?? null,
			want: spec.want ?? null,
		});
		const buf = Buffer.from(downloaded.dataUrl.slice(downloaded.dataUrl.indexOf(",") + 1), "base64");
		const bytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
		const assetId = await meshIdForBytes(bytes);
		if (!byAssetId.has(assetId)) {
			const record = normalizeAsset({ id: assetId, type: "model/gltf-binary", bytes, name: downloaded.fileName || `${spec.id}.glb` });
			if (record) { projectAssets.push(record); byAssetId.set(assetId, record); }
		}
		const sizeM = downloaded.meta?.sizeM;
		const height = Number.isFinite(Number(spec.height)) && Number(spec.height) > 0
			? Number(spec.height)
			: (Number.isFinite(sizeM?.y) && sizeM.y > 0 ? sizeM.y : 1.2);
		const footprint = Number.isFinite(sizeM?.x) && Number.isFinite(sizeM?.z) && sizeM.x > 0 && sizeM.z > 0
			? { width: sizeM.x, depth: sizeM.z }
			: { width: height, depth: height };

		const obj = createMeshObject({
			assetId,
			height,
			footprint,
			name: spec.name || downloaded.meta?.title || spec.id,
			clay: spec.clay === true,
		}, scene.objects, {
			x: Number(spec.x) || 0,
			z: Number(spec.z) || 0,
			rot: Number(spec.rot ?? spec.facing) || 0,
		});
		if (!obj) continue;
		if (Number.isFinite(Number(spec.y))) obj.y = Number(spec.y);
		if (Number.isFinite(Number(spec.scale))) {
			const s = Math.max(0.05, Number(spec.scale));
			obj.scaleX = s; obj.scaleY = s; obj.scaleZ = s;
		}
		scene.objects.push(obj);
		added.push({ id: obj.id, name: obj.name, assetId, source: downloaded.source, sourceId: downloaded.id, height });
	}
	return added;
}

export async function dressEpisodeSet({
	slug,
	set,
	lighting = null,
	characters = null,
	primitives = null,
	libraryAssets = null,
	removeIds = null,
	clearObjects = false,
	rootDir,
	env = process.env,
	client = null,
} = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.projectFile)) syncEpisodeScene({ slug, rootDir });

	const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}).`);
	const project = parsed.project;
	const scenes = project.scenesDocument.scenes ?? [];
	const scene = findSetScene(scenes, set);
	if (!scene) {
		throw new Error(`Set "${set}" not found in project (available: ${scenes.map((s) => s.id).join(", ")}).`);
	}

	scene.objects = Array.isArray(scene.objects) ? [...scene.objects] : [];
	scene.stage = createSceneStage(scene.stage);
	const projectAssets = Array.isArray(project.assets) ? [...project.assets] : [];

	if (clearObjects) scene.objects = [];
	if (Array.isArray(removeIds) && removeIds.length) {
		const rm = new Set(removeIds.map(String));
		scene.objects = scene.objects.filter((o) => !rm.has(o.id) && !rm.has(o.name));
	}
	if (lighting && LIGHTING_PRESETS.includes(String(lighting))) {
		const applied = applyLightingRecipe(scene.stage, String(lighting));
		scene.stage.lighting = applied.lighting;
		scene.stage.keyLight = applied.keyLight;
	}
	if (Array.isArray(characters) && characters.length) applyCharacterUpdates(scene, characters);
	const addedPrimitives = Array.isArray(primitives) ? addPrimitives(scene, primitives) : [];
	const addedLibrary = Array.isArray(libraryAssets) ? await addLibraryAssets(scene, projectAssets, libraryAssets, { env, client }) : [];

	const nextDoc = createProjectDocument({
		scenesDocument: project.scenesDocument,
		workspaceLayout: project.workspaceLayout,
		name: episode.title || paths.slug,
		castStyle: project.castStyle,
		assets: projectAssets,
		savedAt: Date.now(),
		workflow: project.workflow,
	});
	writeFileSync(paths.projectFile, `${JSON.stringify(nextDoc, null, 2)}\n`, "utf8");
	return {
		ok: true,
		slug: paths.slug,
		set,
		sceneId: scene.id,
		lighting: scene.stage.lighting?.preset ?? "studio",
		characterCount: scene.stage.characters.length,
		objectCount: scene.objects.length,
		addedPrimitives,
		addedLibrary,
	};
}
