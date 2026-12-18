// Visual advice in video_plan's answer (lot V1, 18/12, never a refusal): the rules the manual only wrote were forgotten,
// so each becomes a pace warning computed on the timeline, one line per kind with the shots it names and what to write.
// Faces on a spoken line, a close shot on a line, a seated/low posture in a set with a seat, camera moves, one effect,
// wide-then-tight cuts in a short video, then (group-advice.mjs) a pair never shown together, a group reaction with no cutaway and a character inside a vehicle (vehicle-advice.mjs). The posture is read from the shot's action text and, once the shot is
// animated, from its motion spec (motions/<shot>.json): a text with no posture word reads as standing.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { castKey } from "./cast.mjs";
import { faceSteps } from "./cast-skins.mjs";
import { dialogueAdvice } from "./dialogue.mjs";
import { moveKeyOf, normalizeSizeKey, plannedMove } from "./framing.mjs";
import { isGraphicKind } from "./overlay-cues.mjs";
import { reactionAdvice, twoShotAdvice } from "./group-advice.mjs";
import { isCharacterShot } from "./shot-kind.mjs";
import { vehicleAdvice } from "./vehicle-advice.mjs";

/** More scene shots than this in a row, all standing, in a set with a seat, warn. */
export const STANDING_RUN = 5;
/** A share of scene shots with no camera move above this warns. */
const STATIC_SHARE = 0.7;
/** In a video under SHORT_VIDEO_SEC, a scene shot longer than SPLIT_SEC with a line or an action is advised a cut. */
const SHORT_VIDEO_SEC = 120;
const SPLIT_SEC = 3.5;

const TIGHT = new Set(["ECU", "CU", "MCU"]);
const plain = (s) => String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// the seat words of motion-gate.mjs (SEAT_PROP), matched on a set's description and its built objects
const SEAT = /(?:^|[^a-z])(chair|chaise|stool|tabouret|bench|banc|sofa|canape|couch|fauteuil|armchair|loveseat|divan|pouf|banquette|seat|siege|bed|lit|matelas|mattress|recliner|transat|bleacher|gradin)s?(?:[^a-z]|$)/;
const LOW_TEXT = /\b(assis\w*|assoi\w*|asseoi\w*|assie\w*|attabl\w*|sit|sits|sitting|seated|sat|genou\w*|agenouill\w*|kneel\w*|knelt|accroupi\w*|crouch\w*|squat\w*|pench\w*|lean\w*|bend\w*|bent|inclin\w*|allong\w*|couche\w*|lying|lies|etendu\w*)\b/;
const LOW_VERBS = new Set(["sit", "kneel", "lie", "crouch", "squat"]);
const STILL_FRAME = { pos: { x: 0, y: 1, z: 0 }, yaw: 0, pitch: 0, fovDeg: 40 };
const list = (items, max = 5) => (items.length > max ? `${items.slice(0, max).join(", ")} +${items.length - max}` : items.join(", "));
const label = (seg) => `${seg.id} (${seg.shot})`;

/** True when a plan's move word moves the camera (framing.mjs's own table: push, pull, orbit, handheld, crash, whip…). */
export const isMovingCamera = (move) => plannedMove(moveKeyOf(move), { makeFraming: () => STILL_FRAME, baseDist: 1, start: STILL_FRAME, frames: 24, seed: "x" }) !== null;

/** True when the shot's action text or its motion spec puts a body lower than standing (sit, kneel, crouch, lean, lie). */
export function lowPosture(shot, spec) {
	if (LOW_TEXT.test(plain(shot?.action))) return true;
	return Object.values(spec ?? {}).some((keys) => Array.isArray(keys) && keys.some((k) => LOW_VERBS.has(k?.[1]) || (k?.[1] === "pose" && Number(k?.[2]?.bow) >= 20)));
}

function spokenBy(seg, shot, words) {
	const names = new Map(Object.keys(shot.says ?? {}).map((n) => [castKey(n), n]));
	const shown = new Set([shot.subject, ...Object.keys(shot.faces ?? {})].filter(Boolean).map(castKey));
	for (const i of seg.words ?? []) {
		const w = words[i];
		if (w?.kind === "dialogue" && w.who && shown.has(castKey(w.who)) && !names.has(castKey(w.who))) names.set(castKey(w.who), w.who);
	}
	return [...names.values()];
}

function facesAdvice(scene, shots, words) {
	const bare = new Set();
	for (const seg of scene) {
		const shot = shots.get(seg.shot);
		for (const name of spokenBy(seg, shot, words)) {
			const value = Object.entries(shot.faces ?? {}).find(([who]) => castKey(who) === castKey(name))?.[1];
			const steps = faceSteps(value);
			if (!steps.length || steps.every((s) => s === "neutral")) bare.add(`${shot.id} (${name})`);
		}
	}
	return bare.size ? [`Faces: a line is spoken with no face or only "neutral" on ${list([...bare])}. Write shots[].faces { "<name>": "neutral > shocked" } (24 expressions, ">" changes during the shot).`] : [];
}

function closeAdvice(scene, shots, words) {
	const tight = (seg) => seg.size && TIGHT.has(normalizeSizeKey(seg.size));
	if (!scene.some(tight)) return ["Close-ups: no CU or MCU of a face in the whole video. Add one on the main line or reaction as an extra cut (the wide stays)."];
	const spoken = scene.filter((seg) => spokenBy(seg, shots.get(seg.shot), words).length);
	if (spoken.length && !spoken.some(tight)) return [`Close-ups: no spoken line is framed CU or MCU (${list(spoken.map(label))}). Cut to a close shot of who speaks or who listens, keep the wide too.`];
	return [];
}

function postureAdvice(scene, shots, seats, specs) {
	const seated = scene.filter((seg) => seats.has(seg.set));
	if (!seated.length) return [];
	const low = (seg) => lowPosture(shots.get(seg.shot), specs.get(seg.shot));
	const fix = `Write it in the action ("assis sur le canapé", "penché sur le bureau", "à genoux", "accroupi").`;
	const sets = [...new Set(seated.map((s) => s.set))].filter((set) => !seated.some((seg) => seg.set === set && low(seg)));
	if (sets.length) return [`Posture: set ${sets.map((s) => `"${s}"`).join(", ")} has a seat and every shot there stands (${list(seated.filter((seg) => sets.includes(seg.set)).map(label))}). ${fix}`];
	let run = [], worst = [];
	for (const seg of scene) {
		run = seats.has(seg.set) && !low(seg) ? [...run, seg] : [];
		if (run.length > worst.length) worst = run;
	}
	return worst.length > STANDING_RUN ? [`Posture: ${worst.length} scene shots in a row stand in a set with a seat (${worst[0].id} to ${worst.at(-1).id}). Sit, kneel or lean someone in one of them. ${fix}`] : [];
}

function cameraAdvice(scene) {
	if (scene.length < 3) return [];
	const still = scene.filter((seg) => !isMovingCamera(seg.move));
	if (still.length / scene.length <= STATIC_SHARE) return [];
	const pick = [...still].sort((a, b) => b.durationSec - a.durationSec).slice(0, 3).sort((a, b) => a.index - b.index);
	const moves = ["push", "handheld", "orbit_r"];
	return [`Camera: ${still.length} of ${scene.length} scene shots (${Math.round((100 * still.length) / scene.length)}%) have no camera move. Try ${pick.map((seg, i) => `move "${moves[i]}" on ${seg.shot}`).join(", ")}.`];
}

function effectAdvice(timeline, scene, words, dialogue) {
	const segs = timeline.segments ?? [];
	if ([timeline.fx, timeline.transitions, timeline.grades, timeline.particles].some((a) => a?.length) || segs.some((s) => s.look)) return [];
	if (!scene.length) return [];
	const reveal = (dialogue?.lines ?? []).filter((l) => l.beat === "reveal").map((l) => words.findIndex((w) => w.line === l.id)).filter((i) => i >= 0).at(-1);
	const shots = new Map((timeline.shots ?? []).map((s) => [s.id, s]));
	const found = (reveal !== undefined && scene.find((seg) => (seg.words ?? []).includes(reveal)))
		|| [...scene].reverse().find((seg) => shots.get(seg.shot)?.direction?.beat === "reveal");
	const last = found || scene.at(-1);
	const moments = [`the hook (${scene[0].shot})`, ...(last !== scene[0] ? [`${found ? "the last reveal" : "the final beat"} (${last.shot})`] : [])];
	return [`Effects: no fx, transition, grade or look in the whole video. Put one on ${moments.join(" or ")}: fx { at: "<shot>", type: "impact" | "crash_zoom" | "shake" }.`];
}

function splitAdvice(timeline, scene, shots) {
	if (!(timeline.durationSec > 0 && timeline.durationSec < SHORT_VIDEO_SEC)) return [];
	const flagged = (seg) => (timeline.pace?.warnings ?? []).some((w) => w.startsWith(`Long shot ${seg.id} `)); // auditPace already says it
	const long = scene.filter((seg) => seg.durationSec > SPLIT_SEC && !flagged(seg) && ((seg.words ?? []).length || String(shots.get(seg.shot)?.action ?? "").trim()));
	return long.length ? [`Short video: ${list(long.map((seg) => `${label(seg)} ${seg.durationSec.toFixed(1)}s`))} hold a line or an action in one shot over ${SPLIT_SEC}s. Cut it wide then tight (two edit entries).`] : [];
}

/**
 * The visual warnings of a planned timeline: at most one line per kind. words: words.json (dialogue words carry who and
 * kind), dialogue: episode.dialogue, seats: the set names with a seat, specs: Map shot id -> motion spec (animated shots).
 */
export function visualAdvice(timeline, { words = [], dialogue = null, seats = new Set(), specs = new Map(), setTexts = new Map() } = {}) {
	const shots = new Map((timeline?.shots ?? []).map((s) => [s.id, s]));
	const scene = (timeline?.segments ?? []).filter((seg) => !isGraphicKind(seg.kind) && shots.has(seg.shot) && isCharacterShot(shots.get(seg.shot)));
	return [
		...facesAdvice(scene, shots, words), ...closeAdvice(scene, shots, words), ...postureAdvice(scene, shots, seats, specs),
		...cameraAdvice(scene), ...effectAdvice(timeline, scene, words, dialogue), ...splitAdvice(timeline, scene, shots),
		...twoShotAdvice(scene, shots, words), ...reactionAdvice(scene, timeline?.segments ?? [], shots, words),
		...vehicleAdvice(scene, shots, setTexts),
	];
}

/** The set names whose description or built objects name a seat. */
export function seatSets(sets = {}, projectFile) {
	let scenes;
	try { scenes = projectFile && existsSync(projectFile) ? JSON.parse(readFileSync(projectFile, "utf8")).scenes?.scenes ?? [] : []; } catch { scenes = []; }
	const out = new Set();
	for (const [key, set] of Object.entries(sets ?? {})) {
		const scene = scenes.find((sc) => sc.id === `set-${key}` || sc.id === key) ?? scenes.find((sc) => sc.name === (set?.name || key));
		const text = [set?.name, set?.environment, set?.prompt, ...(scene?.objects ?? []).flatMap((o) => [o.name, o.id])].map(plain).join(" | ");
		if (SEAT.test(text)) out.add(key);
	}
	return out;
}

function motionSpecs(dir, shots) {
	const specs = new Map();
	for (const shot of shots ?? []) {
		const file = join(dir, "motions", `${shot.id}.json`);
		if (!existsSync(file)) continue;
		try { specs.set(shot.id, JSON.parse(readFileSync(file, "utf8")).spec ?? null); } catch { /* a broken motion file reads as no spec */ }
	}
	return specs;
}

/** All of video_plan's advice on the cast: the dialogue hints (dialogue.mjs) then the visual warnings. */
export function planAdvice(timeline, words, episode, paths) {
	const seats = seatSets(episode?.sets, paths?.projectFile), specs = paths?.dir ? motionSpecs(paths.dir, timeline.shots) : new Map();
	const setTexts = new Map(Object.entries(episode?.sets ?? {}).map(([key, set]) => [key, [set?.name, set?.environment].join(" ")]));
	return [...dialogueAdvice(timeline, words, episode?.dialogue), ...visualAdvice(timeline, { words, dialogue: episode?.dialogue, seats, specs, setTexts })];
}
