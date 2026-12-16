// The voice of a dialogue episode (dialogue.mjs): every character in one take, never read by a single voice. With a
// :8005 videoId, the dialogue take made there (POST /api/videos/{id}/tts/dialogue, words with who speaks); without one,
// ElevenLabs' text-to-dialogue straight from here with the server's key, under the same cost rules: one request per
// chunk of at most 2 000 characters cut between two lines, each chunk kept on disk and never paid twice, a failed or
// slow request never sent again by itself.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execTimeoutMs } from "./process-guard.mjs";
import { readNouveauAudio } from "./nouveau-tts.mjs";

const DIALOGUE_URL = "https://api.elevenlabs.io/v1/text-to-dialogue/with-timestamps?output_format=mp3_44100_128";
const MAX_CHARS = 2000;

/** Lines in chunks of at most MAX_CHARS characters, cut between two lines. */
export function dialogueChunks(lines, max = MAX_CHARS) {
	const out = [];
	let cur = [], size = 0;
	for (const l of lines) {
		if (cur.length && size + l.text.length > max) { out.push(cur); cur = []; size = 0; }
		cur.push(l); size += l.text.length;
	}
	if (cur.length) out.push(cur);
	return out;
}

/** The spoken words of a dialogue answer's alignment, each with its line: [{ w, s, e, line }] (tags are not words). */
function alignedWords(body, chunk, offset) {
	const al = body?.alignment ?? body?.normalized_alignment ?? {};
	const chars = al.characters ?? [], st = al.character_start_times_seconds ?? [], en = al.character_end_times_seconds ?? [];
	const owner = new Array(chars.length).fill(-1);
	for (const seg of body?.voice_segments ?? []) for (let k = Math.max(0, seg.character_start_index); k < Math.min(chars.length, seg.character_end_index); k++) owner[k] = seg.dialogue_input_index;
	let pos = 0;
	const bounds = chunk.map((l, i) => { const b = [pos, pos + l.text.length, i]; pos += l.text.length + 1; return b; });
	const words = [];
	let cur = null, depth = 0;
	const close = () => { if (cur && /[\p{L}\p{N}]/u.test(cur.w)) words.push(cur); cur = null; };
	chars.forEach((ch, k) => {
		if (ch === "[" || ch === "<") { close(); depth += 1; return; }
		if (ch === "]" || ch === ">") { close(); depth = Math.max(0, depth - 1); return; }
		if (depth) return;
		const i = owner[k] >= 0 ? owner[k] : (bounds.find(([a, b]) => k >= a && k < b)?.[2] ?? chunk.length - 1), line = chunk[i]?.id;
		if (/\s/.test(ch) || (cur && cur.line !== line)) { close(); if (/\s/.test(ch)) return; }
		if (!cur) cur = { w: ch, s: Number(st[k]) + offset, e: Number(en[k]) + offset, line };
		else { cur.w += ch; cur.e = Number(en[k]) + offset; }
	});
	close();
	return words;
}

const probe = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", f], { encoding: "utf8", timeout: execTimeoutMs(30_000) }).trim()) || 0;

/** ElevenLabs text-to-dialogue from here (no :8005 videoId): { mp3Bytes, asrWords: [{ w, s, e, line }] }. */
async function directDialogue({ dialogue, apiKey, dir, fetchImpl }) {
	const voices = new Map(dialogue.cast.map((c) => [c.id, c.voiceId]));
	const missing = dialogue.cast.filter((c) => !c.voiceId).map((c) => c.name);
	if (missing.length) throw new Error(`Dialogue: no voice for ${missing.join(", ")} in episode.dialogue.cast (choose one on the :8005 voice cast page). A dialogue is never read by a single voice.`);
	mkdirSync(dir, { recursive: true });
	const parts = [], words = [], previous = [];
	let offset = 0;
	for (const [n, chunk] of dialogueChunks(dialogue.lines).entries()) {
		const inputs = chunk.map((l) => ({ text: l.text, voice_id: voices.get(l.speaker) }));
		const key = createHash("sha256").update(JSON.stringify(inputs)).digest("hex").slice(0, 16), mp3 = join(dir, `${key}.mp3`), meta = join(dir, `${key}.json`);
		let body;
		if (existsSync(mp3) && existsSync(meta)) body = JSON.parse(readFileSync(meta, "utf8"));
		else {
			const res = await fetchImpl(DIALOGUE_URL, { method: "POST", headers: { "xi-api-key": apiKey, "content-type": "application/json" }, body: JSON.stringify({ inputs, model_id: "eleven_v4", language_code: "fr", ...(previous.length ? { previous_request_ids: previous.slice(-3) } : {}) }), signal: AbortSignal.timeout(300_000) })
				.catch((e) => { throw new Error(`ElevenLabs dialogue chunk ${n + 1}: ${e.message}. It is not sent again by itself: it may have been billed; check the ElevenLabs history first.`); });
			if (!res.ok) throw new Error(`ElevenLabs dialogue HTTP ${res.status} on chunk ${n + 1} (${n} kept, never paid twice): ${(await res.text()).slice(0, 300)}`);
			body = await res.json();
			if (!body?.audio_base64) throw new Error("ElevenLabs dialogue answered with no audio.");
			writeFileSync(mp3, Buffer.from(body.audio_base64, "base64"));
			delete body.audio_base64;
			body.requestId = res.headers?.get?.("request-id") ?? null;
			writeFileSync(meta, JSON.stringify(body));
		}
		if (body.requestId) previous.push(body.requestId);
		words.push(...alignedWords(body, chunk, offset));
		offset += probe(mp3);
		parts.push(mp3);
	}
	const joined = join(dir, "joined.mp3");
	if (parts.length === 1) writeFileSync(joined, readFileSync(parts[0]));
	else {
		writeFileSync(join(dir, "list.txt"), parts.map((p) => `file '${p}'`).join("\n"));
		execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "list.txt"), "-c:a", "libmp3lame", "-q:a", "2", joined], { timeout: execTimeoutMs(120_000) });
	}
	return { mp3Bytes: readFileSync(joined), asrWords: words };
}

/** The take of a dialogue episode: { got: { mp3Bytes, asrWords }, provider, source, reused }. */
export async function dialogueTake({ dialogue, existing, videoId, nouveauUrl, apiKey, lang, paths, fetchImpl }) {
	if (videoId) {
		if (!existing?.dialogue) {
			throw new Error(`Dialogue episode: video "${videoId}" has no dialogue take on :8005, so nothing was generated. Make it there first (POST /api/videos/${videoId}/tts/dialogue with the proposal, estimateOnly: true for its price), then call video_voice again. A dialogue is never read by a single voice.`);
		}
		const transcript = [{ words: existing.dialogue.words.map((w) => ({ word: w.w ?? w.word, start: w.s ?? w.start, end: w.e ?? w.end })) }];
		const got = await readNouveauAudio({ baseUrl: nouveauUrl, videoId, audioPath: existing.audioPath, transcript, lang, fetchImpl });
		return { got: { ...got, src: existing.dialogue.words }, provider: "nouveau-8005", source: "dialogue", reused: true };
	}
	if (!apiKey) throw new Error("Dialogue episode with no :8005 videoId and ELEVENLABS_API_KEY not set where the CozyClay server runs: give the videoId of its :8005 proposal, or stop and tell the user. Do not call a TTS API yourself or read .env.");
	const got = await directDialogue({ dialogue, apiKey, dir: join(paths.audioDir, "dialogue-chunks"), fetchImpl });
	return { got: { ...got, src: got.asrWords }, provider: "elevenlabs-dialogue", source: "generated", reused: false };
}
