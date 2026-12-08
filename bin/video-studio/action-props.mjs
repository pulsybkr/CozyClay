// The props a shot's action needs (the phone held, the boxes carried), declared by the plan as shots[].props:
// ["téléphone"]. planProps keeps a well-formed list on the timeline's shot and refuses anything else; propIssues says,
// with no picture, which declared prop no object of the shot's built set is named after, by the name rule of a B-roll
// focus (focus.mjs resolveFocus), so "les cartons" finds "Carton" and "téléphone" finds "Phone".
import { resolveFocus } from "./focus.mjs";

const MAX_PROPS = 6, MAX_CHARS = 40;

/** { props } for a planned shot (trimmed names), {} when it declares none; throws when props is not a list of short names. */
export function planProps(def) {
	if (def?.props === undefined || def?.props === null) return {};
	const list = def.props;
	const short = (name) => typeof name === "string" && name.trim().length > 0 && name.trim().length <= MAX_CHARS;
	if (!Array.isArray(list) || list.length > MAX_PROPS || !list.every(short)) {
		throw new Error(`Shot "${def.id}": props must be a list of up to ${MAX_PROPS} short names (["téléphone"], ["carton"]), ${MAX_CHARS} characters or fewer each; got ${JSON.stringify(list)}.`);
	}
	return list.length ? { props: list.map((name) => name.trim()) } : {};
}

// a parsed project ({ scenesDocument }), the project file's JSON ({ scenes: { scenes } }) or a list of scenes
const scenesOf = (project) => (Array.isArray(project) ? project : project?.scenesDocument?.scenes ?? project?.scenes?.scenes ?? []);

/** True when an object's material is glass or its opacity is below 0.5 (nearly invisible in a hand). */
const isSeeThrough = (obj) => Boolean(obj && (String(obj.material ?? "").toLowerCase() === "glass" || (Number.isFinite(Number(obj.opacity)) && Number(obj.opacity) < 0.5)));

/**
 * propIssues(timeline, project, { set }?) -> one French line per declared prop that no object of its shot's set is
 * named after (a hidden object or a light does not count), or whose matched object is glass / low-opacity (invisible in hand).
 * set: only that set's shots. A set with no scene in the project yet says nothing: it is not built.
 */
export function propIssues(timeline, project, { set = null } = {}) {
	const scenes = scenesOf(project), issues = [];
	for (const shot of timeline?.shots ?? []) {
		if (!shot?.props?.length || (set && shot.set !== set)) continue;
		const name = timeline.sets?.[shot.set]?.name || shot.set;
		const scene = scenes.find((sc) => sc.id === `set-${shot.set}` || sc.id === shot.set) ?? scenes.find((sc) => sc.name === name);
		if (!scene) continue;
		for (const prop of shot.props) {
			const found = resolveFocus(scene, { focus: prop });
			if (!found.found) {
				issues.push(`${shot.id} : l'action demande « ${prop} », aucun objet de ce nom dans le décor « ${name} » : ajoute-le au décor sous ce nom (asset_library_search puis asset_library_import, ou video_dress_set sur le fichier) et fais-le tenir par le personnage (hold, ou carry s'il le porte en marchant)`);
			} else if (found.objects?.length && found.objects.every(isSeeThrough)) {
				const kind = String(found.object?.material ?? "").toLowerCase() === "glass" ? "en verre" : "transparent";
				issues.push(`${shot.id} : « ${prop} » est ${kind}, il ne se verra pas en main : donne-lui une matière opaque`);
			}
		}
	}
	return issues;
}
