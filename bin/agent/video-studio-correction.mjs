import { createHash } from "node:crypto";
import { readEpisode } from "../video-studio/episode.mjs";
import { renderEpisodeStills } from "../video-studio/stills.mjs";
import { openEpisodeInLiveStudio, saveEpisodeFromLiveStudio } from "./video-studio-live-bridge.mjs";

function fingerprint(text) {
	const document = JSON.parse(text);
	delete document.savedAt;
	return createHash("sha256").update(JSON.stringify(document)).digest("hex");
}

export async function correctFromStudio(options, live) {
	const { slug, rootDir } = options;
	const { episode } = readEpisode(slug, { rootDir });
	let snapshot;
	const saved = await saveEpisodeFromLiveStudio({ slug, rootDir, ...live, mustMatch: true,
		onSnapshot: text => { snapshot = fingerprint(text); } });
	if (!saved.saved) throw Error("Ouvrir le projet de cet épisode avant le recadrage.");
	const beforeCorrection = async () => {
		const current = await live.liveHub.command("export_project_text", { name: episode.title || slug }, live.workspaceHandle, { timeoutMs: 30000 });
		if (!current?.ok || fingerprint(current.text) !== snapshot) throw Error("Le Studio a changé pendant la revue. Aucun recadrage enregistré.");
	};
	const result = await renderEpisodeStills({ ...options, beforeCorrection });
	if (result.corrected?.length) {
		const opened = await openEpisodeInLiveStudio({ slug, rootDir, activeSceneId: saved.activeSceneId, ...live });
		result.openedInStudio = opened.openedInStudio;
	}
	return result;
}
