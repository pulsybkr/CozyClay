// The cast onto the saved project (between the director's steps, when the file is the Studio's latest save): each
// Studio character that is a cast member (its subject, or the motion tool's id lowvis-<name>) gets that figure as its
// skin (src/character-skin.js) and the .vrm as a project asset; and the expression keys of the plan's shots (each
// shot's faces: { <name>: "nervous > shy", … }, at the shot's own frames in its scene) as its faces; and the lines a
// shot gives it (says) as its mouth; episode.json springs: false marks each one springs: false (its hair and loose
// clothes stiff, src/character-skin.js), the mark going again without it. Returns whether the file changed: the page,
// which saved its live project into the file just before, then opens it again.
import { existsSync, readFileSync } from "node:fs";
import { withEpisodeLockSync, writeJsonAtomic } from "./episode-io.mjs";
import { join } from "node:path";
import { episodePaths } from "./episode.mjs";
import { castKey, readCast } from "./cast.mjs";
import { normToken } from "./plan-words.mjs";
import { autoSayRuns } from "./dialogue.mjs";

// The mouth. One narrator says the whole episode off screen: a figure's mouth moves only on a quoted line the plan gives
// it (shots[].says: { <name>: "J'ai toujours su danser" | [lines] }), found among its own shot's words, never on the
// narration. Each word opens the mouth at its first frame on one or two shapes of its vowels (the figure's aa ih ou ee
// oh), half closes on its last frame when the next word follows at once, shuts at its end when a silence follows.
const MOUTH_OPEN = 0.65; // a vowel's shape (the figure's own shape at 1 is a shout)
const MOUTH_FAINT = 0.25; // a word without a vowel the shapes know
const MOUTH_DIP = 0.3; // share of the open mouth left on the last frame of a word the next one follows at once
const VOWELS = [["eau", "oh"], ["oeu", "ee"], ["au", "oh"], ["ou", "ou"], ["oi", "aa"], ["ai", "ee"], ["ei", "ee"], ["eu", "ee"], ["a", "aa"], ["e", "ee"], ["i", "ih"], ["y", "ih"], ["o", "oh"], ["u", "ou"]];

/** The mouth shapes of a word: its first vowel's, and its last one's when another ("regarde" -> ee, aa); a final silent e dropped. */
function mouthShapes(word) {
	const w = String(word ?? "").toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");
	const shapes = [];
	for (let i = 0; i < w.length;) {
		const hit = VOWELS.find(([v]) => w.startsWith(v, i));
		if (hit && hit[1] !== shapes.at(-1)) shapes.push(hit[1]);
		i += hit ? hit[0].length : 1;
	}
	if (shapes.length > 1 && /[^aeiouy](e|es|ent)$/.test(w)) shapes.pop();
	return shapes.length > 1 && shapes.at(-1) !== shapes[0] ? [shapes[0], shapes.at(-1)] : shapes.slice(0, 1);
}

/** The words of `text` in a row among the shot's word indices `own` (case, accents, apostrophes and punctuation aside), none taken. */
function findLine(text, own, words, taken) {
	const needle = normToken(text);
	for (let s = 0; needle && s < own.length; s++) {
		if (!normToken(words[own[s]]?.w)) continue;
		let found = "";
		for (let j = s; j < own.length && (j === s || own[j] === own[j - 1] + 1) && !taken.has(own[j]); j++) {
			found += normToken(words[own[j]]?.w);
			if (!needle.startsWith(found)) break;
			if (found === needle) return own.slice(s, j + 1).filter((i) => normToken(words[i]?.w));
		}
	}
	return null;
}

const localFrame = (seg, frame, fps) => { const k = Math.max(0, Math.min(seg.durationFrames - 1, frame - seg.startFrame)); return Math.round((seg.fromSec || 0) * fps) + (seg.reverse ? seg.durationFrames - 1 - k : k); };
const short = (text) => { const t = String(text).trim(); return t.length > 40 ? `${t.slice(0, 40)}…` : t; };

/** shots[].says found in words.json: { lines: [{ shot, name, words: [indices] }], issues: [sentences for the agent] }. */
function sayLines(timeline, words) {
	const lines = [], issues = [], fps = Number(timeline?.fps) || 24;
	for (const shot of timeline?.shots ?? []) {
		const segments = (timeline.segments ?? []).filter((seg) => seg.shot === shot.id), taken = new Set();
		const own = [...new Set(segments.flatMap((seg) => seg.words ?? []))].sort((a, b) => a - b);
		const cast = [shot.subject, ...Object.keys(shot.faces ?? {})].filter(Boolean).map(castKey);
		for (const [name, value] of Object.entries(shot.says && typeof shot.says === "object" ? shot.says : {})) {
			if (!cast.includes(castKey(name))) { issues.push(`${shot.id} : says.${name} n'est pas un personnage de ce plan (subject ou faces) : une réplique va au personnage visible qui la dit`); continue; }
			for (const text of [value].flat().map(String)) {
				const found = findLine(text, own, words, taken), seg = found && segments.find((s) => s.words?.includes(found[0]));
				if (!found) { issues.push(`${shot.id} : la réplique de ${name} « ${short(text)} » n'est pas dans les mots de ce plan : recopie-la telle que la voix la dit, dans le plan où elle est dite`); continue; }
				const from = localFrame(seg, words[found[0]].fs, fps), to = localFrame(seg, words[found.at(-1)].fe - 1, fps), [lo, hi] = [Math.min(from, to), Math.max(from, to)];
				const again = segments.find((s) => s !== seg && Math.round((s.fromSec || 0) * fps) <= hi && Math.round((s.fromSec || 0) * fps) + s.durationFrames > lo);
				if (again) { issues.push(`${shot.id} : la réplique de ${name} « ${short(text)} » tombe sur des images du plan que ${again.id} montre aussi : la bouche bougerait sur la narration ; donne à ce passage un from différent dans edit, ou un autre plan`); continue; }
				found.forEach((i) => taken.add(i));
				lines.push({ shot: shot.id, name, words: found });
			}
		}
		// A dialogue episode: a character the shot shows says its own lines by itself (dialogue.mjs); a says by hand wins.
		for (const run of autoSayRuns(own, words, [shot.subject, ...Object.keys(shot.faces ?? {})].filter(Boolean), Object.keys(shot.says ?? {}), taken)) lines.push({ shot: shot.id, ...run });
	}
	return { lines, issues };
}

/** What the plan's says leave unmet (a line not among its shot's words, a name not of the shot, a line shown twice), for the setup's check. */
export const sayIssues = (timeline, words) => sayLines(timeline, Array.isArray(words) ? words : []).issues;

/** A line's keys in the episode's frames: [{ frame, shape, weight }], each word's shapes, a dip or a close at its end. */
function lineKeys(list) {
	const keys = [];
	list.forEach((word, n) => {
		const shapes = mouthShapes(word.w), next = list[n + 1], length = word.fe - word.fs, weight = shapes.length ? MOUTH_OPEN : MOUTH_FAINT;
		(shapes.length ? shapes : ["aa"]).slice(0, length >= 4 ? 2 : 1).forEach((shape, i) => keys.push({ frame: word.fs + Math.round((i * length) / 2), shape, weight }));
		if (!next || next.fs > word.fe) keys.push({ frame: word.fe, shape: keys.at(-1).shape, weight: 0 });
		else if (length >= 3) keys.push({ frame: word.fe - 1, shape: keys.at(-1).shape, weight: weight * MOUTH_DIP });
	});
	return keys;
}

/** A scene character's mouth keys from its lines: each frame of the line's segments as the clip shows it (from, reverse), in
 * the shot's own frames of its scene; a key where the mouth changes, shut again after each line. */
function mouthFor(name, scene, lines, timeline, words) {
	const rows = new Map((scene.shotDocument?.shots ?? []).map((row) => [row.id, row])), fps = Number(timeline?.fps) || 24, states = new Map();
	for (const line of lines.filter((l) => castKey(l.name) === castKey(name) && rows.has(l.shot))) {
		const row = rows.get(line.shot), keys = lineKeys(line.words.map((i) => words[i]));
		for (const seg of (timeline.segments ?? []).filter((s) => s.shot === line.shot && s.words?.some((i) => line.words.includes(i)))) {
			for (let f = seg.startFrame; f < seg.endFrame; f++) {
				const state = keys.findLast((key) => key.frame <= f), frame = row.startFrame + localFrame(seg, f, fps);
				if (state && frame <= row.endFrame) states.set(frame, state);
			}
		}
	}
	const track = [];
	let open = null, last = -2;
	for (const frame of [...states.keys()].sort((a, b) => a - b)) {
		const state = states.get(frame);
		if (open && frame !== last + 1) { track.push({ frame: last + 1, shape: open.shape, weight: 0 }); open = null; }
		if (state.weight > 0 ? state.shape !== open?.shape || state.weight !== open?.weight : open) track.push({ frame, shape: state.shape, weight: state.weight });
		open = state.weight > 0 ? state : null;
		last = frame;
	}
	if (open) track.push({ frame: last + 1, shape: open.shape, weight: 0 });
	return track;
}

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

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);

/** applyCastSkins({ slug, rootDir, dry? }) -> { changed, skinned: [names], unmatched: [character ids without a cast member], says?: [what the
 * plan's lines leave unmet] }; dry: nothing written. episode.json mouth: false keeps every mouth shut, springs: false every
 * figure's hair and loose clothes stiff. */
export function applyCastSkins({ slug, rootDir, dry = false }) {
	const paths = episodePaths(slug, { rootDir });
	return withEpisodeLockSync(paths, () => {
		const cast = readCast(slug, rootDir), members = Object.entries(cast.members ?? {});
	if (!members.length || !existsSync(paths.projectFile)) return { changed: false, skinned: [], unmatched: [] };
	const project = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	const timeline = readJson(paths.timelineFile), words = readJson(paths.wordsFile) ?? [];
	const planned = new Map((timeline?.shots ?? []).map((shot) => [shot.id, shot]));
	const episode = readJson(paths.episodeFile), stiff = episode?.springs === false;
	const said = episode?.mouth === false ? { lines: [], issues: [] } : sayLines(timeline, words);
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
			const mouth = mouthFor(name, scene, said.lines, timeline, words);
			if (JSON.stringify(mouth) !== JSON.stringify(character.mouth ?? [])) { if (mouth.length) character.mouth = mouth; else delete character.mouth; changed = true; }
			if (stiff !== (character.springs === false)) { if (stiff) character.springs = false; else delete character.springs; changed = true; }
			if (!assets.some((asset) => asset.id === member.assetId)) {
				if (!dry) assets.push({ id: member.assetId, type: "model/gltf-binary", bytes: readFileSync(join(paths.dir, member.file)).toString("base64"), name: `${name}.vrm` });
				changed = true;
			}
		}
	}
	if (changed && !dry) writeJsonAtomic(paths.projectFile, project);
	return { changed, skinned: [...skinned], unmatched, ...(said.issues.length ? { says: said.issues } : {}) };
	});
}
