import { existsSync, linkSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { readProjectDocument } from "../../src/project.js";
import { readEpisode } from "../video-studio/episode.mjs";
import { EPISODE_MARK } from "../video-studio/sync-scene.mjs";
import { readDirector } from "../video-studio/director.mjs";
import { mergeOpenScene } from "../video-studio/project-merge.mjs";
import { guardProjectText } from "../video-studio/light-guard.mjs";
import { emitVideoStudioEvent } from "./video-studio-routes.mjs";

const STUDIO_PROJECT_TIMEOUT_MS = 30_000;

/** The episode a parsed project names in its workspace envelope (EPISODE_MARK), or null. */
export const episodeMarkOf = (project) => (typeof project?.workspaceLayout?.[EPISODE_MARK] === "string" ? project.workspaceLayout[EPISODE_MARK] : null);

/**
 * The project text handed to a Studio, marked with its episode (workspace.videoEpisode), other workspace fields kept: a project
 * whose workspace is absent would otherwise leave the tab's previous mark in place. The file on disk is not rewritten. Projects
 * weigh up to 180 MB: when the mark is already right (a bounded text test at the workspace field) the text is returned as is,
 * else it is parsed and written back once.
 */
export function markProjectText(text, slug) {
	const at = text.indexOf('"workspace":');
	if (at >= 0) {
		const right = new RegExp(`\\s*\\{[^{}]*?"${EPISODE_MARK}"\\s*:\\s*"${slug.replace(/[^\w-]/g, "")}"`, "y");
		right.lastIndex = at + 12;
		if (right.test(text)) return text;
	}
	const doc = JSON.parse(text);
	const kept = doc.workspace && typeof doc.workspace === "object" && !Array.isArray(doc.workspace) ? doc.workspace : {};
	return JSON.stringify({ ...doc, workspace: { ...kept, [EPISODE_MARK]: slug } });
}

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
	const text = markProjectText(readFileSync(paths.projectFile, "utf8"), paths.slug);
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

// The new project goes to a temporary file of the same folder, then takes the file's name in one rename; the old file stays
// as .bak through a hard link (a project weighs 40 to 180 MB: no copy), or a rename where links are not supported.
export function writeProjectSafely(file, text) {
	const tmp = `${file}.${process.pid}-${Date.now()}.tmp`;
	try { writeFileSync(tmp, text, "utf8"); } catch (error) { rmSync(tmp, { force: true }); throw error; }
	if (existsSync(file)) {
		rmSync(`${file}.bak`, { force: true });
		try { linkSync(file, `${file}.bak`); } catch { renameSync(file, `${file}.bak`); }
	}
	renameSync(tmp, file);
}

const hasWork = (scenes) => scenes.some((sc) => (sc.objects ?? []).length > 0 || (sc.stage?.characters ?? []).length > 0);

/**
 * Before a tool replaces the Studio's project with the episode's file, the Studio's work on this episode goes into that file.
 * replace: null (dress, animate: another project in the Studio is replaced, as before), false (sync: another project that
 * holds objects or characters is refused, code OTHER_PROJECT_OPEN), true (sync: replace it anyway).
 */
export async function keepStudioWork({ replace = null, ...live }) {
	let kept;
	try { kept = await saveEpisodeFromLiveStudio({ ...live, mustMatch: true }); }
	catch (error) {
		if (replace === true) return { ok: true, saved: false, reason: "replaced" };
		throw new Error(`Le Studio n'a pas pu être sauvegardé avant cette modification (${error.message}). Rien n'a été écrit : ${replace === false ? "sauve le travail du Studio, ou rappelle video_sync_scene avec replaceOpenProject: true pour le remplacer sans le sauver." : "fais la modification avec les outils natifs du Studio, puis video_save_project."}`, { cause: error });
	}
	if (replace === false && kept.reason === "other_project" && !kept.openProjectEmpty) {
		const held = kept.openEpisode ? `l'épisode « ${kept.openEpisode} »` : "un autre projet";
		throw Object.assign(new Error(`Le Studio tient ${held}, pas l'épisode « ${kept.slug} », et ce projet contient des objets ou des personnages : il n'a pas été remplacé et rien n'a été écrit. Si ce travail compte, sauve-le d'abord${kept.openEpisode ? ` (video_save_project { slug: "${kept.openEpisode}" })` : " (Fichier > Enregistrer)"} ; pour le remplacer quand même par l'épisode « ${kept.slug} », rappelle video_sync_scene avec replaceOpenProject: true.`), { code: "OTHER_PROJECT_OPEN" });
	}
	return kept;
}

/**
 * The Studio's project into the episode's file. Refused (reason other_project, nothing written) when the export names another
 * episode (EPISODE_MARK), or, without that mark (older projects), when the file shares no scene with it. mustMatch: a missing
 * file is written only from an export that names this episode.
 */
export async function saveEpisodeFromLiveStudio({
	slug,
	rootDir,
	liveHub,
	workspaceHandle,
	mustMatch = false, onSnapshot,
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
	onSnapshot?.(exported.text);
	const parsed = readProjectDocument(exported.text);
	if (!parsed.ok) throw new Error(`Exported Studio project is invalid (${parsed.reason || "unknown"}).`);
	// The Studio may hold another project than this episode: its episode mark says so; an unmarked export is written only
	// when it shares a scene with the episode's file (scene ids are set-<name>: two episodes often share one, hence the mark).
	const liveScenes = parsed.project.scenesDocument?.scenes ?? [];
	const openEpisode = episodeMarkOf(parsed.project);
	const other = (note) => ({ ok: true, saved: false, reason: "other_project", slug: paths.slug, openEpisode, openProjectEmpty: !hasWork(liveScenes), note });
	if (openEpisode && openEpisode !== paths.slug) return other(`Le Studio tient l'épisode « ${openEpisode} », pas « ${paths.slug} » : le fichier de l'épisode n'a pas été touché.`);
	if (existsSync(paths.projectFile)) {
		const onFile = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
		const ids = new Set((onFile.ok ? onFile.project.scenesDocument?.scenes ?? [] : []).map((sc) => sc.id));
		if (ids.size && !liveScenes.some((sc) => ids.has(sc.id))) return other("The Studio holds another project than this episode; the episode file was left as it was.");
	} else if (mustMatch && openEpisode !== paths.slug) return other(`L'épisode « ${paths.slug} » n'a pas encore de projet et le Studio ne le tient pas : rien n'a été écrit.`);
	// Two tabs at work on this episode (the director's two lanes): this tab writes its open scene only.
	const lanes = readDirector({ slug: paths.slug, rootDir });
	const merged = lanes?.status === "running" && lanes.input?.lanes === 2 && existsSync(paths.projectFile)
		? mergeOpenScene(readFileSync(paths.projectFile, "utf8"), exported.text) : null;
	const guarded = guardProjectText(merged?.text ?? exported.text);
	writeProjectSafely(paths.projectFile, guarded.text);
	emitVideoStudioEvent({ type: "episode.saved", slug: paths.slug });
	const scenes = liveScenes.map((sc) => ({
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
		activeSceneId: parsed.project.scenesDocument?.activeSceneId ?? null, // this tab's open scene (the file's may be another tab's)
		sceneCount: scenes.length,
		scenes,
		...(guarded.warnings.length ? { warnings: guarded.warnings } : {}),
	};
}
