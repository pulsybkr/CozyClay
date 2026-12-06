// Two Studio tabs on one episode (the video director's two lanes, director-help.mjs): each tab's export holds every
// scene, but only its open scene is its work; the others are what the file held when the tab opened it. Saving the
// whole export would undo the other tab's set. mergeOpenScene writes the open scene into the file's project and adds
// the export's assets the file lacks (meshes imported from the library), leaving every other scene as the file has it.

/** mergeOpenScene(fileText, liveText) -> { text, sceneId } (the merged project), or null when the export has no open scene. */
export function mergeOpenScene(fileText, liveText) {
	const file = JSON.parse(fileText), live = JSON.parse(liveText);
	const sceneId = live.scenes?.activeSceneId;
	const scene = (live.scenes?.scenes ?? []).find((entry) => entry.id === sceneId);
	if (!scene || !Array.isArray(file.scenes?.scenes)) return null;
	const at = file.scenes.scenes.findIndex((entry) => entry.id === sceneId);
	if (at === -1) file.scenes.scenes.push(scene); else file.scenes.scenes[at] = scene;
	const assets = file.resources?.assets;
	if (Array.isArray(assets)) {
		const have = new Set(assets.map((asset) => asset?.id));
		for (const asset of live.resources?.assets ?? []) if (asset?.id && !have.has(asset.id)) assets.push(asset);
	} else if (live.resources?.assets) {
		file.resources = { ...(file.resources ?? {}), assets: live.resources.assets };
	}
	if (live.savedAt) file.savedAt = live.savedAt;
	return { text: JSON.stringify(file), sceneId };
}
