// Dress a 3D set inside episodes/<slug>/project.cclayproject (atmosphere/lighting, practical lights, textures, cast, primitives, Polyfork/Poly Pizza GLBs).
import { existsSync, readFileSync } from "node:fs";
import { withEpisodeLock, writeJsonAtomic } from "./episode-io.mjs";
import { MATERIAL_FINISHES, MATERIAL_PRESETS } from "../../src/material-presets.js";
import { normalizeObjectLight } from "../../src/object-look.js";
import { createProjectDocument, readProjectDocument } from "../../src/project.js";
import { meshIdForBytes, normalizeAsset } from "../../src/scene-assets.js";
import { createMeshObject, createSceneObject, OBJECT_LIBRARY } from "../../src/scene-objects.js";
import { createCharacterEntry, createSceneStage, NEW_CHARACTER_MODEL } from "../../src/scenes.js";
import { applyLightingRecipe, createKeyLight, LIGHTING_PRESETS, normalizeLighting } from "../../src/stage-lighting.js";
import { createAssetLibraryClient } from "../agent/asset-library/client.mjs";
import { MAX_INLINE_GLB_BYTES } from "../agent/asset-library/studio-tools.mjs";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";
import { assessSet } from "./set-quality.mjs";
import { declaredOpenAir } from "./open-air.mjs";
import { roomIssues } from "./room-bounds.mjs";
import { placementFacts } from "./placement-facts.mjs";
import { floorInfo, recalibrateFloorSlabs } from "./floor-height.mjs";
import { guardPracticalLight } from "./light-guard.mjs";
import { addBaseboards, addRugs, restyleObjects } from "./set-trim.mjs";
import { addMarks } from "./set-marks.mjs";
import { addBreaks } from "./set-breaks.mjs";
import { addAfters } from "./set-afters.mjs";
import { toProtocolId } from "./protocol-id.mjs";

const PRIMITIVE_KINDS = new Set(OBJECT_LIBRARY.map((e) => e.kind));
const LIGHT_KINDS = new Set(["point-light", "spot-light", "directional-light"]);

function findSetScene(scenes, setName) {
	const needle = String(setName || "").trim().toLowerCase();
	return scenes.find((sc) =>
		sc.id === `set-${setName}` || sc.id === setName
		|| sc.id.toLowerCase() === `set-${needle}`
		|| String(sc.name || "").toLowerCase() === needle,
	) ?? null;
}

function applyLightingConfig(stage, lighting) {
	if (!lighting) return;
	if (typeof lighting === "string") {
		if (LIGHTING_PRESETS.includes(lighting)) {
			const applied = applyLightingRecipe(stage, lighting);
			stage.lighting = applied.lighting;
			stage.keyLight = applied.keyLight;
		}
		return;
	}
	if (typeof lighting === "object") {
		const preset = typeof lighting.preset === "string" && LIGHTING_PRESETS.includes(lighting.preset) ? lighting.preset : null;
		if (preset) {
			const applied = applyLightingRecipe(stage, preset);
			stage.lighting = applied.lighting;
			stage.keyLight = applied.keyLight;
		}
		const { keyLight: keyPatch, ...rest } = lighting;
		stage.lighting = normalizeLighting({ ...(stage.lighting ?? {}), ...rest });
		if (keyPatch && typeof keyPatch === "object") {
			stage.keyLight = createKeyLight({ ...(stage.keyLight ?? {}), ...keyPatch });
		}
	}
}

function applyCharacterUpdates(scene, chars, notes = []) {
	const list = Array.isArray(scene.stage?.characters) ? [...scene.stage.characters] : [];
	const chars2 = chars.map((c) => c?.id && toProtocolId(c.id).id);
	for (const raw of chars) {
		if (!raw || typeof raw !== "object") continue;
		let spec = raw, id = raw.id ? String(raw.id) : `char-${list.length + 1}`;
		const fixed = raw.id ? toProtocolId(id, { fallback: "char", taken: new Set(list.filter((c) => (c.subject || c.id) !== (raw.subject || id)).map((c) => c.id)) }) : null;
		if (fixed?.changed) {
			// the id is ASCII from here on, the name stays in subject (shots bind to it by subject / present / faces / says)
			spec = { ...raw, subject: raw.subject || id };
			notes.push(`characters[].id "${id}" is not a valid id (letters, digits, . _ : -): used "${fixed.id}" and kept "${spec.subject}" as the subject; refer to the character by that name in shots`);
			id = fixed.id;
		}
		let idx = list.findIndex((c) => c.id === id);
		// A named cast member takes over the stand-in video_sync_scene seeded (char-a at the origin, no subject) rather
		// than leaving it in the set as a second body
		if (idx < 0 && spec.subject) idx = list.findIndex((c) => !c.subject && /^char-[a-z]$/.test(c.id) && !chars2.includes(c.id));
		if (idx >= 0) list[idx] = createCharacterEntry({ ...list[idx], ...spec, id }, idx);
		else list.push(createCharacterEntry({ model: NEW_CHARACTER_MODEL, ...spec, id }, list.length));
	}
	scene.stage.characters = list;
}

function addPrimitives(scene, primitives, notes = []) {
	const added = [];
	for (const spec of primitives) {
		if (!spec || typeof spec !== "object") continue;
		const rawKind = String(spec.kind || "cube").toLowerCase();
		const kind = PRIMITIVE_KINDS.has(rawKind) ? rawKind : "cube";
		const obj = createSceneObject(kind, scene.objects, { x: Number(spec.x) || 0, z: Number(spec.z) || 0, rot: Number(spec.rot) || 0 });
		if (!obj) continue;
		if (spec.id) {
			const fixed = toProtocolId(spec.id, { fallback: kind, taken: new Set(scene.objects.map((o) => o.id)) });
			obj.id = fixed.id;
			if (fixed.changed) notes.push(`primitives[].id "${spec.id}" is not a valid id (letters, digits, . _ : -): used "${fixed.id}"${spec.name ? "" : `, and "${spec.id}" as its name`}`);
			if (fixed.changed && !spec.name) obj.name = String(spec.id);
		}
		if (spec.name) obj.name = String(spec.name);
		if (spec.y != null && Number.isFinite(Number(spec.y))) obj.y = Number(spec.y);
		if (spec.rotX != null && Number.isFinite(Number(spec.rotX))) obj.rotX = Number(spec.rotX);
		if (spec.rotZ != null && Number.isFinite(Number(spec.rotZ))) obj.rotZ = Number(spec.rotZ);
		if (spec.scaleX != null && Number.isFinite(Number(spec.scaleX))) obj.scaleX = Math.max(0.01, Number(spec.scaleX));
		if (spec.scaleY != null && Number.isFinite(Number(spec.scaleY))) obj.scaleY = Math.max(0.01, Number(spec.scaleY));
		if (spec.scaleZ != null && Number.isFinite(Number(spec.scaleZ))) obj.scaleZ = Math.max(0.01, Number(spec.scaleZ));
		if (typeof spec.color === "string" && /^#[0-9a-fA-F]{6}$/.test(spec.color)) obj.color = spec.color;
		if (typeof spec.material === "string" && MATERIAL_PRESETS.includes(spec.material)) obj.material = spec.material;
		if (typeof spec.finish === "string" && MATERIAL_FINISHES.includes(spec.finish)) obj.finish = spec.finish;
		if (spec.glow && typeof spec.glow === "object") obj.glow = { color: spec.glow.color || "#ffbe73", intensity: Number(spec.glow.intensity) || 3, halo: Number(spec.glow.halo) || 1.2 };
		scene.objects.push(obj);
		added.push({ id: obj.id, name: obj.name, kind, ...(obj.material ? { material: obj.material } : {}) });
	}
	return added;
}

function addPracticalLights(scene, lights) {
	const added = [];
	const warnings = [];
	for (const spec of lights) {
		if (!spec || typeof spec !== "object") continue;
		const rawKind = String(spec.kind || spec.type || "point-light").toLowerCase();
		const kind = LIGHT_KINDS.has(rawKind) ? rawKind : (rawKind === "spot" ? "spot-light" : rawKind === "directional" ? "directional-light" : "point-light");
		const obj = createSceneObject(kind, scene.objects, { x: Number(spec.x) || 0, z: Number(spec.z) || 0, rot: Number(spec.rot) || 0 });
		if (!obj) continue;
		if (spec.name) obj.name = String(spec.name);
		if (spec.y != null && Number.isFinite(Number(spec.y))) obj.y = Number(spec.y);
		const typeHint = kind.replace("-light", "");
		const rawLight = normalizeObjectLight({ ...(obj.light ?? {}), ...(spec.light && typeof spec.light === "object" ? spec.light : {}), ...spec, type: typeHint }, typeHint);
		const guarded = guardPracticalLight(rawLight, { id: obj.id, name: obj.name });
		obj.light = guarded.light;
		if (guarded.warning) warnings.push(guarded.warning);
		scene.objects.push(obj);
		added.push({ id: obj.id, name: obj.name, kind, shadow: obj.light.shadow });
	}
	return { added, warnings };
}

async function addLibraryAssets(scene, projectAssets, libraryAssets, { env, client }) {
	if (!libraryAssets.length) return [];
	const lib = client ?? createAssetLibraryClient({ env, maxBytes: MAX_INLINE_GLB_BYTES });
	const byAssetId = new Map(projectAssets.map((a) => [a.id, a]));
	const added = [];

	for (const spec of libraryAssets) {
		if (!spec?.source || !spec?.id) continue;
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
		if (!obj) continue;
		if (spec.y != null && Number.isFinite(Number(spec.y))) obj.y = Number(spec.y);
		if (spec.scale != null && Number.isFinite(Number(spec.scale))) {
			const s = Math.max(0.05, Number(spec.scale));
			obj.scaleX = s; obj.scaleY = s; obj.scaleZ = s;
		}
		scene.objects.push(obj);
		added.push({ id: obj.id, name: obj.name, assetId, source: downloaded.source, sourceId: downloaded.id, height });
	}
	return added;
}

export async function dressEpisodeSet({
	slug, set, lighting = null, characters = null, primitives = null, lights = null,
	libraryAssets = null, removeIds = null, clearObjects = false, refitCameras = true, baseboards = null, rugs = null, marks = null, updates = null, breaks = null, afters = null,
	rootDir, env = process.env, client = null,
} = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	return withEpisodeLock(paths, async () => {
		ensureEpisodeDirs(paths);
		if (!existsSync(paths.projectFile)) syncEpisodeScene({ slug, rootDir });

	const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}).`);
	const project = parsed.project;
	const scenes = project.scenesDocument.scenes ?? [];
	const scene = findSetScene(scenes, set);
	if (!scene) throw new Error(`Set "${set}" not found in project (available: ${scenes.map((s) => s.id).join(", ")}).`);

	scene.objects = Array.isArray(scene.objects) ? [...scene.objects] : [];
	scene.stage = createSceneStage(scene.stage);
	const projectAssets = Array.isArray(project.assets) ? [...project.assets] : [];

	const idNotes = []; // ids turned into valid ones (protocol-id.mjs), told in warnings
	if (clearObjects) scene.objects = [];
	if (Array.isArray(removeIds) && removeIds.length) {
		const rm = new Set(removeIds.map(String));
		scene.objects = scene.objects.filter((o) => !rm.has(o.id) && !rm.has(o.name));
		// a character is removed by its id too (the placement advice names it so: "char-a")
		if (Array.isArray(scene.stage?.characters)) scene.stage.characters = scene.stage.characters.filter((c) => !rm.has(c.id) && !rm.has(c.subject));
	}
	applyLightingConfig(scene.stage, lighting);
	if (Array.isArray(characters) && characters.length) applyCharacterUpdates(scene, characters, idNotes);
	const addedPrimitives = Array.isArray(primitives) ? addPrimitives(scene, primitives, idNotes) : [];
	const restyled = restyleObjects(scene, updates);
	const { added: addedLights, warnings: lightWarnings } = Array.isArray(lights) ? addPracticalLights(scene, lights) : { added: [], warnings: [] };
	const addedLibrary = Array.isArray(libraryAssets) ? await addLibraryAssets(scene, projectAssets, libraryAssets, { env, client }) : [];
	// the "after" states (broken, torn, tipped, open, full, empty) copy objects as they stand now, once the set is dressed
	const stateAfters = [addBreaks(scene, breaks, projectAssets), addAfters(scene, afters)];
	const addedAfters = stateAfters.flatMap((r) => r.added);
	const recalibratedFloors = recalibrateFloorSlabs(scene);
	const addedTrim = [...addBaseboards(scene, baseboards), ...addRugs(scene, rugs)]; // after the floor's height is final
	const { added: addedMarks, warnings: markWarnings } = addMarks(scene, marks); // flat marks last: a mark sits on the floor at its final height
	lightWarnings.push(...idNotes, ...markWarnings, ...stateAfters.flatMap((r) => r.warnings));

	const nextDoc = createProjectDocument({
		scenesDocument: project.scenesDocument, workspaceLayout: project.workspaceLayout,
		name: episode.title || paths.slug, castStyle: project.castStyle,
		assets: projectAssets, savedAt: Date.now(), workflow: project.workflow,
	});
	writeJsonAtomic(paths.projectFile, nextDoc);
	let activeScene = scene;
	// Cameras follow what was dressed: a cast member moved, or set pieces added or removed (a B-roll or insert aims at an
	// object of the set), and only this set's cameras are seeded again
	const reshaped = (Array.isArray(characters) && characters.length) || addedPrimitives.length || addedLibrary.length || restyled.some((r) => r.moved) || clearObjects || (Array.isArray(removeIds) && removeIds.length);
	if (refitCameras && reshaped && existsSync(paths.timelineFile)) {
		lightWarnings.push(...(syncEpisodeScene({ slug, rootDir, resetCameras: [scene.id] }).focusNotes ?? []));
		const refreshed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
		if (refreshed.ok) activeScene = findSetScene(refreshed.project.scenesDocument.scenes ?? [], set) ?? scene;
	}
	// What this set still lacks (set-quality.mjs + room-bounds.mjs): the agent fixes these before moving on; an empty list means the set passes.
	const setMeta = episode.sets?.[set] ?? episode.sets?.[String(activeScene.id).replace(/^set-/, "")] ?? null;
	const open = declaredOpenAir(setMeta);
	const aspect = episode.aspect === "16:9" ? 16 / 9 : 9 / 16;
	const quality = assessSet(activeScene, scenes, { open, aspect, place: `${setMeta?.name ?? ""} ${setMeta?.environment ?? ""}` });
	const room = roomIssues(activeScene, activeScene.shotDocument?.shots ?? [], { open, aspect });
	const issues = [...quality.issues, ...room];
	const placement = placementFacts(activeScene); // measured facts (a body in a piece of furniture, outside the walls...), nothing is blocked; absent when the set reads clean
	const floor = floorInfo(activeScene);
	return {
		ok: true, slug: paths.slug, set, sceneId: activeScene.id,
		lighting: activeScene.stage.lighting?.preset ?? "studio",
		characterCount: activeScene.stage.characters.length, objectCount: activeScene.objects.length,
		floorTopY: floor.topY, ...(recalibratedFloors.length ? { recalibratedFloors } : {}),
		addedPrimitives, addedLights, addedLibrary, ...(restyled.length ? { restyled } : {}), ...(addedTrim.length ? { addedTrim } : {}), ...(addedMarks.length ? { addedMarks } : {}), ...(addedAfters.length ? { afters: addedAfters, next: `Write shots[].changes [{ object: from, becomes: name, at }] on the shot of the action (from and name of afters: ${addedAfters.map((a) => `"${a.from}" -> "${a.name}"`).join(", ")}).` } : {}), ...(lightWarnings.length ? { warnings: lightWarnings } : {}), ...(placement.length ? { placement } : {}),
		quality: {
			interior: quality.interior,
			...(quality.area != null ? { area: Math.round(quality.area * 10) / 10, propCount: quality.propCount, density: Math.round(quality.density * 100) / 100 } : {}),
			...(quality.seenDensity != null ? { seenDensity: Math.round(quality.seenDensity * 100) / 100 } : {}),
			issues,
			...(issues.length ? { next: "Corrige chaque point de quality.issues avant de passer à la suite." } : {}),
			...(quality.advice.length ? { advice: quality.advice } : {}), // advice only (surface-advice.mjs): weigh it, never blocks
		},
	};
	});
}
