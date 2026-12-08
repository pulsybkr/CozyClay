// The cast onto the saved project (between the director's steps, when the file is the Studio's latest save): each
// Studio character that is a cast member (its subject, or the motion tool's id lowvis-<name>) gets that figure as its
// skin (src/character-skin.js) and the .vrm as a project asset; and the expression keys of the plan's shots (each
// shot's faces: { <name>: "nervous > shy", … }, at the shot's own frames in its scene) as its faces. Returns whether the
// file changed: the page, which saved its live project into the file just before, then opens it again.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { episodePaths } from "./episode.mjs";
import { castKey, readCast } from "./cast.mjs";

/** The figures' expressions a plan may name (a VRoid figure has them all); "a+b" mixes two. */
export const FACES = ["neutral", "happy", "angry", "sad", "relaxed", "surprised", "excited", "shocked", "smug", "shy", "determined", "skeptical", "thinking", "nervous", "laughing", "cat_smile", "star_eyes", "blush", "sweat_drop", "anger_vein", "sparkle", "gloom", "crying", "heart_eyes", "spiral_eyes"];

/** The faces of one shot's value: "nervous > shy+blush" -> ["nervous", "shy+blush"] (unknown names dropped). */
export function faceSteps(value) {
	const steps = Array.isArray(value) ? value : String(value ?? "").split(">");
	return steps.map((step) => String(step).trim().toLowerCase().split("+").map((n) => n.trim().replace(/\s+/g, "_")).filter((n) => FACES.includes(n)).join("+")).filter(Boolean);
}

/** Expression names of a plan that are not the figures' (for the setup's check). */
export function unknownFaces(timeline) {
	const bad = new Set();
	for (const shot of timeline?.shots ?? []) {
		for (const value of Object.values(shot.faces ?? {})) {
			for (const step of Array.isArray(value) ? value : String(value).split(">")) for (const name of String(step).split("+")) { const n = name.trim().toLowerCase().replace(/\s+/g, "_"); if (n && !FACES.includes(n)) bad.add(n); }
		}
	}
	return [...bad];
}

/** True when a Studio character is the cast member `name` (its subject, or the motion tool's id lowvis-<name>). */
export const isCastMember = (character, name) => [castKey(character?.subject), castKey(String(character?.id ?? "").replace(/^lowvis-/, ""))].includes(castKey(name));
const memberOf = (character, members) => members.find(([name]) => isCastMember(character, name)) ?? null;

/** A scene character's keys from its set's shots: each step of a shot's face at its share of the shot, the first in place
 * at the cut (cut: true), the next ones easing in; a shot that plans no face after one that did goes back to neutral at
 * its cut (a key holds until the next one: the last shot's face would stay). */
function facesFor(name, scene, planned) {
	const keys = [];
	for (const row of [...(scene.shotDocument?.shots ?? [])].sort((a, b) => a.startFrame - b.startFrame)) {
		const shot = planned.get(row.id);
		const value = Object.entries(shot?.faces ?? {}).find(([who]) => castKey(who) === castKey(name))?.[1];
		const steps = faceSteps(value), length = Math.max(1, row.endFrame - row.startFrame + 1);
		if (!steps.length && keys.length && keys.at(-1).face !== "neutral") steps.push("neutral");
		steps.forEach((face, i) => keys.push({ frame: row.startFrame + Math.round((i * length) / steps.length), face, weight: 1, ...(i ? {} : { cut: true }) }));
	}
	return keys;
}

/** applyCastSkins({ slug, rootDir, dry? }) -> { changed, skinned: [names], unmatched: [character ids without a cast member] }; dry: nothing written. */
export function applyCastSkins({ slug, rootDir, dry = false }) {
	const paths = episodePaths(slug, { rootDir }), cast = readCast(slug, rootDir), members = Object.entries(cast.members ?? {});
	if (!members.length || !existsSync(paths.projectFile)) return { changed: false, skinned: [], unmatched: [] };
	const project = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	const timeline = existsSync(paths.timelineFile) ? JSON.parse(readFileSync(paths.timelineFile, "utf8")) : null;
	const planned = new Map((timeline?.shots ?? []).map((shot) => [shot.id, shot]));
	const assets = (project.resources ??= { assets: [] }).assets ??= [];
	const skinned = new Set(), unmatched = [];
	let changed = false;
	for (const scene of project.scenes?.scenes ?? []) {
		for (const character of scene.stage?.characters ?? []) {
			if (character.hidden) continue;
			const hit = memberOf(character, members);
			if (!hit) { unmatched.push(character.id); continue; }
			const [name, member] = hit;
			skinned.add(name);
			if (character.skin?.rigImport?.assetId !== member.assetId) { character.skin = member.skin; changed = true; }
			const faces = facesFor(name, scene, planned);
			if (JSON.stringify(faces) !== JSON.stringify(character.faces ?? [])) { if (faces.length) character.faces = faces; else delete character.faces; changed = true; }
			if (!assets.some((asset) => asset.id === member.assetId)) {
				if (!dry) assets.push({ id: member.assetId, type: "model/gltf-binary", bytes: readFileSync(join(paths.dir, member.file)).toString("base64"), name: `${name}.vrm` });
				changed = true;
			}
		}
	}
	if (changed && !dry) writeFileSync(paths.projectFile, `${JSON.stringify(project, null, 2)}\n`, "utf8");
	return { changed, skinned: [...skinned], unmatched };
}
