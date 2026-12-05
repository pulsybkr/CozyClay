import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { readProjectDocument } from "../../src/project.js";
import { readEpisode } from "../video-studio/episode.mjs";
import { emitVideoStudioEvent } from "./video-studio-routes.mjs";

const STUDIO_PROJECT_TIMEOUT_MS = 30_000;

export async function openEpisodeInLiveStudio({
	slug,
	rootDir,
	liveHub,
	workspaceHandle,
	admission,
	studioIdentity,
	activeSceneId = null,
} = {}) {
	if (!liveHub?.command || !workspaceHandle) {
		emitVideoStudioEvent({ type: "project.updated", slug, sceneId: activeSceneId, step: "sync" });
		return { openedInStudio: false };
	}
	const { paths } = readEpisode(slug, { rootDir });
	if (!existsSync(paths.projectFile)) return { openedInStudio: false };
	const text = readFileSync(paths.projectFile, "utf8");
	const opened = await liveHub.command(
		"open_project_text",
		{ text, ...(activeSceneId ? { activeSceneId } : {}) },
		workspaceHandle,
		{ timeoutMs: STUDIO_PROJECT_TIMEOUT_MS },
	);
	if (opened?.host && admission) {
		admission.host = typeof studioIdentity === "function" ? studioIdentity(opened.host) : opened.host;
		if (Number.isSafeInteger(opened.revision)) admission.revision = opened.revision;
		await admission.refresh?.().catch(() => null);
	}
	return {
		openedInStudio: Boolean(opened?.ok),
		activeSceneId: opened?.activeSceneId ?? null,
		scenes: opened?.scenes ?? [],
	};
}

export async function saveEpisodeFromLiveStudio({
	slug,
	rootDir,
	liveHub,
	workspaceHandle,
} = {}) {
	if (!liveHub?.command || !workspaceHandle) return { ok: true, saved: false, reason: "no_live_studio" };
	const { episode, paths } = readEpisode(slug, { rootDir });
	const exported = await liveHub.command(
		"export_project_text",
		{ name: episode.title || paths.slug },
		workspaceHandle,
		{ timeoutMs: STUDIO_PROJECT_TIMEOUT_MS },
	);
	if (!exported?.ok || typeof exported.text !== "string") {
		throw new Error("Live Studio export_project_text returned no project data.");
	}
	const parsed = readProjectDocument(exported.text);
	if (!parsed.ok) throw new Error(`Exported Studio project is invalid (${parsed.reason || "unknown"}).`);
	writeFileSync(paths.projectFile, exported.text, "utf8");
	emitVideoStudioEvent({ type: "episode.saved", slug: paths.slug });
	const scenes = (parsed.project.scenesDocument?.scenes ?? []).map((sc) => ({
		id: sc.id,
		name: sc.name,
		objectCount: (sc.objects ?? []).length,
		characterCount: (sc.stage?.characters ?? []).length,
		shotCount: (sc.shotDocument?.shots ?? []).length,
	}));
	return {
		ok: true,
		saved: true,
		slug: paths.slug,
		projectFile: paths.projectFile,
		sceneCount: scenes.length,
		scenes,
	};
}
