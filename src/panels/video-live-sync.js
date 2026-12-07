// The Video Studio panel's live sync (VideoStudioPanel.jsx): what an event of /agent/video/events does in this page.
// Every Studio tab hears every episode's events; only the panel open on that very episode reloads its project, so another
// tab's or another episode's update never replaces the project open here.

/**
 * liveSyncAction({ open, slug, ev }) -> { kind: "open", slug, sceneId } | { kind: "refresh", select } | { kind: "ignore" }.
 * open: the panel is shown; slug: the episode selected in it. project.updated opens the episode's project only when the
 * panel is open on ev.slug. episode.saved always refreshes the list; it selects ev.slug only in an open panel with no
 * episode selected.
 */
export function liveSyncAction({ open = false, slug = "", ev = null } = {}) {
	if (!ev?.slug) return { kind: "ignore" };
	if (ev.type === "project.updated") return open && slug && ev.slug === slug ? { kind: "open", slug: ev.slug, sceneId: ev.sceneId ?? null } : { kind: "ignore" };
	if (ev.type === "episode.saved") return { kind: "refresh", select: open && !slug ? ev.slug : null };
	return { kind: "ignore" };
}

/** The episode's saved project into this page's Studio, on sceneId. Throws an error with a French message when it cannot. */
export async function openLiveProject({ slug, sceneId = null, studio = globalThis.window?.__cozyclayProject, fetchImpl = globalThis.fetch }) {
	if (!studio?.open) throw new Error("Studio 3D non prêt : le projet de l'épisode n'a pas été rechargé.");
	const res = await fetchImpl(`/agent/video/episodes/${encodeURIComponent(slug)}/project`);
	if (!res.ok) throw new Error(`Projet de l'épisode « ${slug} » introuvable (HTTP ${res.status}).`);
	const project = await res.json();
	if (sceneId && project?.scenes) project.scenes.activeSceneId = sceneId;
	const opened = await studio.open(JSON.stringify(project));
	if (!opened?.ok) throw new Error(`Le projet de l'épisode « ${slug} » n'a pas pu être rouvert dans le Studio (${opened?.reason || "raison inconnue"}).`);
	return opened;
}
