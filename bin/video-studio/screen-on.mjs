// overlays[].on: a screen overlay shown on an object of the 3D set (a TV, a laptop, a phone in a hand) instead of laid flat over
// the picture. resolveScreenOn turns the name the plan gives (the exact name or id, else the words of the focus rule, as for
// shots[].changes and focus) into the id of the object of the set the overlay starts in, once the set is built; applyScreenFeeds
// (screen-feed.mjs) then writes what each object shows into the project at render time.
import { existsSync, readFileSync } from "node:fs";
import { findChangeObject } from "./shot-changes.mjs";

const sceneOf = (scenes, set, name) => scenes.find((sc) => sc.id === `set-${set}` || sc.id === set) ?? scenes.find((sc) => sc.name === (name || set));

/**
 * resolveScreenOn({ overlays, segments, sets, projectFile }): for each overlay with `on`, the object of the set of the shot it
 * starts in (an unbuilt set keeps the name as given); throws when the set is built and has no such object, or names several.
 * Mutates the overlays.
 */
export function resolveScreenOn({ overlays, segments, sets = {}, projectFile }) {
	const todo = overlays.filter((ov) => ov.on);
	if (!todo.length) return;
	const scenes = existsSync(projectFile) ? JSON.parse(readFileSync(projectFile, "utf8")).scenes?.scenes ?? [] : [];
	for (const ov of todo) {
		const seg = segments.find((s) => ov.startFrame >= s.startFrame && ov.startFrame < s.endFrame);
		const scene = seg && sceneOf(scenes, seg.set, sets[seg.set]?.name);
		if (!scene || !(scene.objects ?? []).length) continue;
		const found = findChangeObject(scene, ov.on);
		if (found.error) throw new Error(`Overlay ${ov.id} (screen, on): ${found.error}.`);
		ov.on = found.object.id;
	}
}
