// What the video director (director.mjs) reads back from the saved episode after each step's turn: the plan, the
// project's scenes, the last video_check_shots records, the final MP4. gate() says what a step left unmet, as
// sentences the correction turn carries; openFixes() what the checks still ask for when the review starts.
import { existsSync, readFileSync, statSync } from "node:fs";
import { readProjectDocument } from "../../src/project.js";
import { episodePaths } from "./episode.mjs";
import { assessSet } from "./set-quality.mjs";
import { checksFile } from "./judge.mjs";
import { plannedNames, readCast } from "./cast.mjs";
import { isCastMember, unknownFaces } from "./cast-skins.mjs";
import { longSetupIssues } from "./director-long.mjs";
import { declaredOpenAir } from "./open-air.mjs";
import { isCharacterShot, kindIssues } from "./shot-kind.mjs";
import { lightIssues } from "./director-light.mjs";
import { roomIssues } from "./room-bounds.mjs";
import { propIssues } from "./director-props.mjs";
import { openingIssues } from "./video-cues.mjs";

const MIN_ENVIRONMENT_CHARS = 40;

export const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);

/** What the episode holds now: timeline (planned sets and shots) and the saved project's scenes. */
export function episodeFacts(slug, rootDir) {
	const paths = episodePaths(slug, { rootDir });
	const timeline = readJson(paths.timelineFile);
	let scenes = [];
	if (existsSync(paths.projectFile)) {
		const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
		if (parsed.ok) scenes = parsed.project.scenesDocument?.scenes ?? [];
	}
	return { timeline, scenes, hasProject: existsSync(paths.projectFile), paths, cast: readCast(slug, rootDir) };
}

/** Sets in the order the edit first visits them. */
export function setOrder(timeline) {
	const order = [];
	for (const shot of timeline?.shots ?? []) if (shot.set && !order.includes(shot.set)) order.push(shot.set);
	for (const id of Object.keys(timeline?.sets ?? {})) if (!order.includes(id)) order.push(id);
	return order;
}

const sceneOf = (scenes, setId, name) => scenes.find((sc) => sc.id === `set-${setId}` || sc.id === setId) ?? scenes.find((sc) => name && sc.name === name) ?? null;
const text = (value) => (Array.isArray(value) ? value.map((v) => (typeof v === "string" ? v : Object.values(v ?? {}).join(" "))).join(" ; ") : typeof value === "object" && value ? Object.values(value).join(" ") : String(value ?? ""));

export function setView(facts, setId) {
	const meta = facts.timeline?.sets?.[setId] ?? {};
	const scene = sceneOf(facts.scenes, setId, meta.name);
	const planned = (facts.timeline?.shots ?? []).filter((shot) => shot.set === setId);
	const placed = new Map((scene?.shotDocument?.shots ?? []).map((shot) => [shot.id, shot]));
	let cursor = 0;
	const shots = planned.map((shot) => {
		const live = placed.get(shot.id);
		const length = Math.max(12, Math.round(shot.neededFrames || 48));
		const start = live?.startFrame ?? cursor, end = live?.endFrame ?? start + length - 1;
		cursor = end + 1;
		const words = (facts.timeline?.segments ?? []).filter((seg) => seg.shot === shot.id).map((seg) => seg.subtitleText).filter(Boolean).join(" ");
		return { id: shot.id, start, end, size: shot.size, view: shot.view, move: shot.move, subject: shot.subject, action: shot.action, kind: shot.kind, focus: shot.focus, words, effects: shot.effects ?? [] };
	});
	return {
		set: { id: setId, name: meta.name || setId, sceneId: scene?.id ?? `set-${setId}`, environment: text(meta.environment), cast: text(meta.cast), light: text(meta.light ?? meta.style), open: declaredOpenAir(meta) },
		scene, shots, frameCount: scene?.shotDocument?.frameCount ?? cursor,
	};
}

/** What video_check_shots last said (record name: the scene id, or "<id>.decor"): missing or older than the step's message means it was not run. */
function checkIssues(facts, name, sentAt, missing) {
	const record = readJson(checksFile(facts.paths, name));
	if (!record || (sentAt && Date.parse(record.at) < Date.parse(sentAt))) return [missing];
	return record.fix ?? [];
}

function cameraIssues(shots) {
	const issues = [];
	const first = (shot) => shot.cameraKeys?.[0]?.framing;
	shots.forEach((shot, i) => {
		if (!first(shot)) { if (!shot.camera?.mode || shot.camera.mode === "keys") issues.push(`${shot.id} n'a pas de caméra`); return; } // a rail or a follow camera has no keys
		const prev = i > 0 ? first(shots[i - 1]) : null, cur = first(shot);
		if (prev && Math.hypot(prev.pos.x - cur.pos.x, prev.pos.y - cur.pos.y, prev.pos.z - cur.pos.z) < 0.3 && Math.abs((prev.fovDeg ?? 0) - (cur.fovDeg ?? 0)) < 3) {
			issues.push(`${shots[i - 1].id} et ${shot.id} ont le même cadrage : change l'angle, la focale ou le sujet de ${shot.id}`);
		}
	});
	return issues;
}

// A cut lands where a sentence ends (the eye follows the voice), and no shot is too short to read.
const MIN_SHOT_FRAMES = 29; // 1,2 s at 24 fps
const SENTENCE_END = /[.!?…»:]["»)\s]*$/;

function cutIssues(timeline) {
	const segments = timeline?.segments ?? [], fps = Number(timeline?.fps) || 24, issues = [];
	segments.forEach((seg, i) => {
		const next = segments[i + 1];
		if (next && next.shot !== seg.shot && !SENTENCE_END.test(String(seg.subtitleText ?? "").trim())) {
			const tail = String(seg.subtitleText ?? "").trim().split(/\s+/).slice(-3).join(" "), head = String(next.subtitleText ?? "").trim().split(/\s+/).slice(0, 3).join(" ");
			issues.push(`la coupe ${seg.shot} → ${next.shot} tombe au milieu d'une phrase (« …${tail} | ${head}… ») : place edit.at de ${next.shot} au début d'une phrase`);
		}
		const frames = seg.endFrame - seg.startFrame;
		if (frames < MIN_SHOT_FRAMES) issues.push(`${seg.shot} ne dure que ${(frames / fps).toFixed(1).replace(".", ",")} s (« ${String(seg.subtitleText ?? "").trim()} ») : au moins 1,2 s ; fusionne-le avec le plan voisin ou déplace sa coupe`);
	});
	return issues;
}

/** The setup's cast: a figure for each planned character (unless the service was away) and faces the figures have. */
function castIssues(facts) {
	if (String(process.env.COZYCLAY_VROID ?? "").toLowerCase() === "off" || facts.cast?.unavailable) return [];
	const made = Object.keys(facts.cast?.members ?? {}), missing = plannedNames(facts.timeline).filter((n) => !made.includes(n));
	const issues = missing.length ? [`sans figure anime : ${missing.join(", ")} ; appelle video_cast { characters } pour eux`] : [];
	const unknown = unknownFaces(facts.timeline);
	if (unknown.length) issues.push(`expressions inconnues dans faces : ${unknown.join(", ")} ; prends-les dans la liste donnée`);
	const shots = (facts.timeline?.shots ?? []).filter((shot) => shot.subject && isCharacterShot(shot)), bare = shots.filter((shot) => !Object.keys(shot.faces ?? {}).length);
	if (bare.length > shots.length / 2) issues.push(`${bare.length} plans sur ${shots.length} n'ont pas de faces : donne à chaque personnage visible l'expression de ce moment (video_plan shots[].faces)`);
	return issues;
}

/** What a finished step left unmet, read from the saved episode. Empty: the step passes. */
export function gate(step, facts, sentAt) {
	if (step.kind === "setup") {
		if (!facts.timeline) return ["timeline.json n'existe pas : video_plan n'a pas abouti"];
		const sets = Object.entries(facts.timeline.sets ?? {});
		const issues = sets.length ? [] : ["aucun décor dans le plan (sets est vide)"];
		for (const [id, meta] of sets) {
			if (text(meta?.environment).length < MIN_ENVIRONMENT_CHARS) issues.push(`sets.${id}.environment manque ou est trop court : décris le lieu concrètement (meubles, objets, matières, lumière)`);
		}
		if (!facts.hasProject) issues.push("le projet 3D n'existe pas : appelle video_sync_scene");
		return [...issues, ...cutIssues(facts.timeline), ...kindIssues(facts.timeline), ...openingIssues(facts.timeline), ...longSetupIssues(facts), ...castIssues(facts)];
	}
	if (step.kind === "finish") {
		const fresh = existsSync(facts.paths.finalMp4) && (!sentAt || statSync(facts.paths.finalMp4).mtimeMs >= Date.parse(sentAt));
		return fresh ? [] : [`le MP4 final (${facts.paths.finalMp4}) n'a pas été écrit : appelle video_render_clips, video_subtitles et video_master chacun directement, un appel à la fois, jamais dans script`];
	}
	if (!step.set) return [];
	const view = setView(facts, step.set);
	if (!view.scene) return ["la scène de ce décor n'est pas dans le projet sauvegardé : termine par video_save_project"];
	if (step.kind === "build") return [...assessSet(view.scene, facts.scenes, { open: view.set.open, acting: view.shots.some(isCharacterShot) || !view.shots.length }).issues, ...lightIssues(view.scene), ...checkIssues(facts, `${view.scene.id}.decor`, sentAt, "video_check_shots { decor: true } n'a pas été lancé à la fin de la construction : lance-le et enrichis le décor s'il le demande")];
	if (step.kind !== "shoot") return [];
	// A set whose shots are all B-roll or inserts animates no character: only its cameras are checked.
	const acting = view.shots.some(isCharacterShot);
	const still = acting ? (view.scene.stage?.characters ?? []).filter((c) => !c.hidden && !c.motionTake).map((c) => c.subject || c.id) : [];
	const issues = still.length ? [`sans animation : ${still.join(", ")} ; lance l'outil motion pour eux`] : [];
	const names = Object.keys(facts.cast?.members ?? {}), nameless = names.length && acting ? (view.scene.stage?.characters ?? []).filter((c) => !c.hidden && !names.some((n) => isCastMember(c, n))).map((c) => c.id) : [];
	if (nameless.length) issues.push(`${nameless.join(", ")} ne porte aucun nom du cast (${names.join(", ")}) : donne-lui le sien avec patch_elements character.subject, sinon il reste une figure sans visage`);
	issues.push(...cameraIssues(view.scene.shotDocument?.shots ?? []));
	issues.push(...propIssues(view.scene, view.shots));
	if (view.set.open !== true) issues.push(...roomIssues(view.scene, view.scene.shotDocument?.shots ?? []));
	return [...issues, ...checkIssues(facts, view.scene.id, sentAt, "video_check_shots n'a pas été lancé après le cadrage de ce décor : lance-le et corrige ce qu'il signale")];
}

/** Per set, what its last video_check_shots records still ask to fix (the review starts from these, not from a guess). */
export function openFixes(facts) {
	return setOrder(facts.timeline).map((id) => {
		const view = setView(facts, id);
		const fixes = [view.set.sceneId, `${view.set.sceneId}.decor`].flatMap((name) => readJson(checksFile(facts.paths, name))?.fix ?? []);
		return { ...view.set, fixes };
	});
}
