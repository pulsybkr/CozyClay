// Dialogue episodes (spec 2026-12-16, mode dialogue, lot B): a dialogue.v1 script written on :8005, one voice per
// character. episode.script stays a list of texts (one per line, so nothing else changes); episode.dialogue keeps
// { videoType, cast, lines }. The words of words.json carry who says them (speaker, who, line, kind), so a figure's
// mouth follows its own lines (says filled by itself), subtitles never mix two characters and give each one its colour,
// and the plan gets two hints. An episode with one narrator has no episode.dialogue and none of this runs.
import { tokenizeScriptWords } from "./episode.mjs";
import { castKey } from "./cast.mjs";

const KINDS = new Set(["narration", "dialogue"]);
const NEW_IMAGE_BEATS = new Set(["hook", "relance", "rehook", "reveal"]);

/** episode.dialogue from a dialogue.v1 script ({ schema, videoType, cast, lines }), or null for anything else. */
export function dialogueOf(script) {
	if (!script || typeof script !== "object" || script.schema !== "dialogue.v1" || !Array.isArray(script.lines) || !script.lines.length) return null;
	const cast = (script.cast ?? []).filter((c) => c?.id).map((c) => ({
		id: String(c.id), name: String(c.name || c.id), ...(c.voiceId ? { voiceId: String(c.voiceId) } : {}),
		...(c.gender ? { gender: c.gender } : {}), ...(c.look ? { look: String(c.look) } : {}), ...(c.subtitleColor ? { subtitleColor: String(c.subtitleColor) } : {}),
	}));
	const lines = script.lines.filter((l) => String(l?.text ?? "").trim()).map((l, i) => ({
		id: String(l.id || `l${i + 1}`), speaker: String(l.speaker ?? ""), kind: KINDS.has(l.kind) ? l.kind : "dialogue",
		beat: String(l.beat || "none"), text: String(l.text).trim(), ...(l.image ? { image: String(l.image) } : {}),
	}));
	return { videoType: String(script.videoType || ""), title: String(script.title || ""), cast, lines };
}

/** The episode's script lines from its dialogue: one text per line, as said (voice tags kept, stripped by the tokenizer). */
export const dialogueScript = (dialogue) => dialogue.lines.map((l) => l.text);

/** Each word tagged with the line it belongs to and who says it: { line, speaker, who, kind }. The script has one text
 *  per dialogue line, so a word's line is found by counting each line's words; when the counts disagree (an edited
 *  script), by time against the voice's own words (srcWords: [{ s, e, line }]). */
export function tagDialogueWords(words, dialogue, srcWords = []) {
	if (!dialogue?.lines?.length || !Array.isArray(words)) return words;
	const byId = new Map(dialogue.lines.map((l) => [l.id, l]));
	const names = new Map((dialogue.cast ?? []).map((c) => [c.id, c.name]));
	const tag = (w, line) => (line ? { ...w, line: line.id, speaker: line.speaker, who: names.get(line.speaker) ?? line.speaker, kind: line.kind } : w);
	const counts = dialogue.lines.map((l) => tokenizeScriptWords([l.text]).length);
	if (counts.reduce((a, b) => a + b, 0) === words.length) {
		const out = [];
		dialogue.lines.forEach((line, i) => { for (let k = 0; k < counts[i]; k++) out.push(tag(words[out.length], line)); });
		return out;
	}
	const timed = srcWords.filter((w) => w?.line && byId.has(w.line));
	return words.map((w) => {
		const mid = (w.s + w.e) / 2;
		const near = timed.reduce((best, x) => { const d = mid < x.s ? x.s - mid : mid > x.e ? mid - x.e : 0; return !best || d < best.d ? { d, x } : best; }, null);
		return tag(w, near && byId.get(near.x.line));
	});
}

/** The words a figure's mouth says by itself in one shot: runs of dialogue words of a character the shot shows (subject
 *  or faces), not taken by a says written by hand, and not of a character the shot gives a says by hand. */
export function autoSayRuns(own, words, cast, manualNames, taken) {
	const keys = new Map(cast.map((n) => [castKey(n), n])), manual = new Set(manualNames.map(castKey));
	const runs = [];
	for (const i of own) {
		const w = words[i];
		if (!w || w.kind !== "dialogue" || !w.who || taken.has(i)) continue;
		const k = castKey(w.who);
		if (!keys.has(k) || manual.has(k)) continue;
		const last = runs.at(-1);
		if (last && last.key === k && last.line === w.line && last.words.at(-1) === i - 1) last.words.push(i);
		else runs.push({ key: k, name: keys.get(k), line: w.line, words: [i] });
	}
	return runs.map(({ name, words: idx }) => ({ name, words: idx }));
}

// Subtitle colours (ASS &HAABBGGRR): light, readable on a light or a dark picture, none near the active word's yellow
// (&H0000D7FF); narration stays white.
const PALETTE = ["&H00FFD37F&", "&H00C88FFF&", "&H008CF08C&", "&H00FFA6C3&", "&H0080E6FF&"].filter((c) => c !== "&H0000D7FF&");
export const NARRATION_COLOUR = "&H00FFFFFF&";

/** The subtitle colour of a word: white for narration and for a one-voice episode; a character's own colour (its
 *  subtitleColor, kept for a recurring character, else one of the palette by cast order). colors: false turns them off. */
export function subtitleColourOf(word, dialogue, { colors = true } = {}) {
	if (!dialogue || colors === false || word?.kind !== "dialogue") return NARRATION_COLOUR;
	const i = (dialogue.cast ?? []).findIndex((c) => c.id === word.speaker);
	if (i < 0) return NARRATION_COLOUR;
	return dialogue.cast[i].subtitleColor || PALETTE[i % PALETTE.length];
}

/** Two hints for the plan, never a block: a line is heard on who says it, who listens, or what it is about; a hook,
 *  relance, rehook or reveal deserves a new image (a cut near its start). */
export function dialogueAdvice(timeline, words, dialogue) {
	if (!dialogue?.lines?.length || !Array.isArray(words) || !words.length) return [];
	const out = [], fps = Number(timeline?.fps) || 24, segs = timeline?.segments ?? [], shots = new Map((timeline?.shots ?? []).map((s) => [s.id, s]));
	const names = new Set((dialogue.cast ?? []).map((c) => castKey(c.name)));
	for (const line of dialogue.lines) {
		const idx = words.map((w, i) => (w.line === line.id ? i : -1)).filter((i) => i >= 0);
		if (!idx.length) continue;
		const over = segs.filter((s) => (s.words ?? []).some((i) => idx.includes(i)));
		if (line.kind === "dialogue" && over.length) {
			const shows = over.some((s) => { const sh = shots.get(s.shot) ?? {}; return sh.kind === "insert" || sh.kind === "broll" || [sh.subject, ...Object.keys(sh.faces ?? {})].some((n) => n && names.has(castKey(n))); });
			if (!shows) out.push(`Réplique ${line.id} (${words[idx[0]].who}) : elle s'entend sur celui qui parle, celui qui écoute, ou l'objet dont on parle ; aucun de ses plans ne montre un personnage du dialogue.`);
		}
		if (NEW_IMAGE_BEATS.has(line.beat) && idx[0] > 0) {
			const start = Math.round(words[idx[0]].s * fps);
			if (!segs.some((s) => Math.abs(s.startFrame - start) <= Math.round(fps * 0.6))) out.push(`Réplique ${line.id} (${line.beat}) : ce moment mérite une image nouvelle ; une coupe près de « ${words[idx[0]].w} » (sans en faire une suite de visages centrés).`);
		}
	}
	return out;
}

export const DIALOGUE_GUIDE = "Dialogue episode (episode.dialogue): each character speaks with its own voice; there is no off-screen narrator for the lines in kind dialogue (a narration line stays told to the viewer, mouth shut). Shot-reverse-shot between the two who talk, a reaction shot on who listens, both always seen from the same side of the line between them (180° rule), and cut preferably where the speaker changes; a hook, relance, rehook or reveal gets a new image. Keep the variety: cutaways, inserts on what they talk about, wide shots and varied angles, never a row of centred faces. Mouths follow the lines by themselves (says filled from words.json for a character the shot shows); a says written by hand wins. Subtitles never mix two characters and give each one its colour, narration in white.";
