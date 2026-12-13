// The picture check on stills already drawn (the MCP surface's video_check_shots): which planned shots each set
// checks, whether a still on disk is still the shot as the project now stands, and the verdict on the pictures:
// brightness measured on every one (exposure.mjs), the judge asked when it has a key (judge.mjs). Pure: the caller
// reads the stills and writes the record (judge.mjs checksFile); the thresholds and the correction sentences stay in
// judge.mjs and exposure.mjs. A shot without a fresh still, or that the judge gave no verdict for, is a fix, never a pass.
import { normalizeSizeKey } from "./framing.mjs";
import { declaredOpenAir, isOpenAir } from "./open-air.mjs";
import { exposureIssues } from "./exposure.mjs";
import { colorFadeIssues } from "./color-fade.mjs";
import { isFocusShot } from "./shot-kind.mjs";
import { judgeRichness, judgeStills, richnessIssues, unjudged, verdictIssues } from "./judge.mjs";
import { stillTarget } from "./stills.mjs";
import { actionMoment } from "./action-view.mjs";

export const SIZE_ORDER = ["EWS", "WS", "MWS", "MS", "MCU", "CU", "ECU"];
const DECOR_SHOTS = 2; // the set's widest shots, the ones that show the most of the place
const WIDE_SIZES = ["EWS", "WS", "MWS"]; // the only sizes that show a place: a medium or closer shot is a face before a wall, which no furniture can fix

/** The set's widest items (DECOR_SHOTS of them, whatever their size): the ones the decor check takes pictures of. */
export function widestOf(items, sizeOf) {
	return [...items].sort((a, b) => SIZE_ORDER.indexOf(normalizeSizeKey(sizeOf(a))) - SIZE_ORDER.indexOf(normalizeSizeKey(sizeOf(b)))).slice(0, DECOR_SHOTS);
}

function shotLooks(shot, timeline) {
	if (!timeline) return [];
	const segs = (timeline.segments ?? []).filter((s) => s.shot === shot.id);
	const looks = new Set(segs.map((s) => s.look).filter(Boolean));
	for (const g of timeline.grades ?? []) {
		if (segs.some((s) => Math.min(g.endFrame, s.endFrame) > Math.max(g.startFrame, s.startFrame))) looks.add(g.look);
	}
	return [...looks];
}

/** A frame for the checks: the capture, its normalised size (the decor judge takes the wide ones only), a focus for a broll or insert shot. */
export function frameOf(shot, png, timeline = null) {
	const looks = shotLooks(shot, timeline);
	const target = shot.direction?.focus;
	const detail = target === "hands" ? "the acting hands" : target === "object" ? "the object in use" : null;
	return {
		id: shot.id, png, size: normalizeSizeKey(shot.size),
		...(isFocusShot(shot) ? { focus: shot.focus || "the place" } : detail ? { focus: [detail, shot.action].filter(Boolean).join(" — ") } : {}),
		...(looks.length ? { looks } : {}),
	};
}

/** The project scene a planned shot is drawn in (as video_stills finds it: id, set-<id>, name, else the first). */
function sceneOf(scenes, set) {
	const key = String(set ?? "");
	return scenes.find((sc) => sc.id === key || sc.id === `set-${key}`) ?? scenes.find((sc) => sc.name && sc.name.toLowerCase() === key.toLowerCase()) ?? scenes[0] ?? null;
}

/** What the characters are drawn as in the pictures: "anime" once every shown one wears a cast figure, "mannequin" for the boxes, null when mixed or unknown. */
export function figureLook(scene) {
	const shown = (scene?.stage?.characters ?? []).filter((c) => !c.hidden);
	if (!shown.length) return null;
	const skinned = shown.filter((c) => c.skin).length;
	if (skinned === shown.length) return "anime";
	return skinned || shown.some((c) => c.rigImport) ? null : "mannequin";
}

/**
 * The sets to check: [{ scene, setId, open, shots: [{ shot, row }] }], in the timeline's order. set: one set only (its
 * timeline id, set-<id> or name). decor: each set's widest shots only.
 */
export function setsToCheck({ timeline, scenes, set = null, decor = false }) {
	const bySet = new Map(), wanted = set == null ? null : String(set).toLowerCase();
	for (const shot of timeline?.shots ?? []) {
		const scene = sceneOf(scenes, shot.set);
		if (!scene) continue;
		if (wanted !== null && ![String(shot.set), scene.id, String(scene.name ?? "")].some((name) => name.toLowerCase() === wanted || name.toLowerCase() === `set-${wanted}`)) continue;
		if (!bySet.has(scene.id)) bySet.set(scene.id, { scene, setId: String(shot.set), shots: [] });
		bySet.get(scene.id).shots.push({ shot, row: (scene.shotDocument?.shots ?? []).find((r) => r.id === shot.id) ?? null });
	}
	return [...bySet.values()].map((entry) => ({
		...entry,
		open: isOpenAir(entry.scene, { open: declaredOpenAir(timeline.sets?.[entry.setId]) }),
		shots: decor ? widestOf(entry.shots, (s) => s.shot.size) : entry.shots,
	}));
}

/**
 * A still's state against the project as it stands: "fresh", "missing", "mock" (a placeholder, not the 3D picture),
 * "moment" (the shot's action has a contact, and the still was drawn at another frame: stills.mjs stillTarget) or
 * "stale" (the set or the camera changed since it was drawn).
 */
export function stillState({ scene, row, shot, entry, exists }) {
	if (!exists || !entry?.hash) return "missing";
	if (entry.provider === "mock") return "mock";
	const moment = actionMoment(scene, shot, row);
	if (moment !== null && entry.frame !== moment) return "moment";
	const start = row?.startFrame ?? 0, end = row?.endFrame ?? Math.max(0, (shot?.neededFrames || 24) - 1);
	const sample = end > start ? (entry.frame - start) / (end - start) : 0;
	const { hash } = stillTarget({ scene, shotRow: row, shot, output: { width: entry.width, height: entry.height }, sample, occlusion: Boolean(entry.occlusion), line: entry.line ?? "color" });
	return hash === entry.hash ? "fresh" : "stale";
}

/** One line per kind of still that cannot be checked in a set: the shots to draw again with video_stills. */
export function stillLines({ slug, scene, states }) {
	const ids = (state) => Object.entries(states).filter(([, s]) => s === state).map(([id]) => id);
	const again = (list) => `video_stills { slug: "${slug}", shots: [${list.map((id) => `"${id}"`).join(", ")}]${list.some((id) => states[id] !== "missing") ? ", force: true" : ""} }`;
	const where = `décor « ${scene.name || scene.id} »`;
	const lines = [];
	if (ids("missing").length) lines.push(`${where} : pas d'image pour ${ids("missing").join(", ")} (out/stills) : rien n'a été contrôlé pour ces plans ; lance ${again(ids("missing"))}, puis relance video_check_shots`);
	if (ids("mock").length) lines.push(`${where} : ${ids("mock").join(", ")} n'ont qu'une image factice (mock), pas le rendu 3D : lance ${again(ids("mock"))} sans mock, puis relance video_check_shots`);
	if (ids("moment").length) lines.push(`${where} : l'image de ${ids("moment").join(", ")} n'est pas prise au moment où l'action se fait (le contact de la main avec son objet) : lance ${again(ids("moment"))}, puis relance video_check_shots`);
	if (ids("stale").length) lines.push(`${where} : l'image de ${ids("stale").join(", ")} date d'avant le dernier changement du décor ou de la caméra : lance ${again(ids("stale"))}, puis relance video_check_shots`);
	return lines;
}

/** judged: true, "partiel" (some shots without a verdict), or false (no judge, or no verdict at all), with the shots left unjudged. */
export function judgedState(judged) {
	const missing = judged.available ? unjudged(judged.verdicts) : [];
	const total = Object.keys(judged.verdicts ?? {}).length;
	return { judged: judged.available && (!missing.length ? true : missing.length < total ? "partiel" : false), unjudged: missing };
}

/**
 * The verdict on one set's pictures: [{ id, png, size?, focus? }] -> { judged, unjudged, model, verdicts, fix, notes, available, noWide }.
 * decor: how furnished the place looks, judged on the wide shots only (open: an open-air place); a decor with none is
 * not judged (a note, no fix, noWide: true); else each shot's framing. Brightness on every frame either way.
 * judge: { env, fetchImpl, pauseMs } for judge.mjs; measure: exposure.mjs's luma measure (tests).
 */
export async function checkFrames(frames, { decor = false, open = false, look = null, judge = {}, measure, measureColor = null, looksOf = null } = {}) {
	if (!frames.length) return { judged: false, unjudged: [], model: null, verdicts: {}, fix: [], notes: [], available: false, noWide: false };
	const bright = () => exposureIssues(frames, measure ? { measure } : {}); // every picture's brightness, measured (no judge needed)
	const fade = () => (measure && !measureColor ? [] : colorFadeIssues(frames, { ...(measureColor ? { measure: measureColor } : {}), looksOf }));
	const wide = decor ? frames.filter((f) => WIDE_SIZES.includes(f.size)) : frames;
	if (decor && !wide.length) {
		const note = `décor non jugé : aucun plan large dans ce décor (plans : ${frames.map((f) => `${f.id} ${f.size}`).join(", ")}) ; un plan moyen ou rapproché montre un visage devant un mur, pas le lieu : ajoute un plan large (très large, large ou moyen-large) si le lieu doit paraître habité`;
		return { judged: false, unjudged: [], model: null, verdicts: {}, fix: bright(), notes: [note, ...fade()], available: false, noWide: true };
	}
	const judged = decor ? await judgeRichness(wide, { ...judge, open, look }) : await judgeStills(wide, { ...judge, look });
	const { fix, notes } = decor ? { fix: richnessIssues(judged.verdicts, { open }), notes: [] } : verdictIssues(judged.verdicts);
	fix.push(...bright());
	notes.push(...fade());
	return { ...judgedState(judged), model: judged.model ?? null, verdicts: judged.verdicts, fix, notes, available: judged.available, noWide: false };
}

/** What to do next on the MCP surface, from every checked set's outcome (noWide: no set had a wide shot to judge). */
export function nextStep({ decor, fixCount, unjudgedIds, stillFix, available, noWide = false }) {
	const again = `video_check_shots${decor ? " { decor: true }" : ""}`;
	const stills = stillFix ? "Les images manquantes ou périmées d'abord : lance video_stills comme indiqué. " : "";
	if (fixCount > unjudgedIds.length + stillFix) {
		const how = decor
			? "enrichis le décor là où ces plans regardent (video_dress_set : libraryAssets, primitives) et éclaire-le s'il est trop sombre (video_dress_set lighting { exposure, ambient } et lights)"
			: "la lumière et le décor avec video_dress_set (lighting { exposure, ambient }, lights, libraryAssets), le cadrage avec video_sync_scene { resetCameras: true } ou frame_shot dans un éditeur connecté";
		return `${stills}Corrige ces plans : ${how} ; puis video_stills et ${again}${unjudgedIds.length ? " (les plans « non jugé » seront jugés à nouveau)" : ""}. Corrige jusqu'à ce qu'il passe.`;
	}
	if (stillFix) return `${stills}Puis relance ${again} ; corrige jusqu'à ce qu'il passe.`;
	if (noWide) return "Décor non jugé : aucun plan large (très large, large ou moyen-large) dans ce décor ; ce n'est ni un défaut ni un succès. Ajoute un plan large si le lieu doit être contrôlé, sinon passe à la suite.";
	if (unjudgedIds.length) return `Le juge n'a pas répondu pour ${unjudgedIds.join(", ")} : ces plans ne sont pas validés ; relance ${again}.`;
	if (!available) return "Juge indisponible (pas de TYPESAFE_API_KEY) : seule la luminosité a été mesurée ; regarde les plans avec video_storyboard { attachImage: true }.";
	return decor ? "Le décor paraît habité sur ses plans les plus larges." : "Les plans contrôlés passent le contrôle.";
}
