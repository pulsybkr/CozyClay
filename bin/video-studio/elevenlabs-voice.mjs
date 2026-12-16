// The narration straight from ElevenLabs, for an episode with no :8005 videoId (nouveau-voice.mjs). The key is read
// where the CozyClay server runs (.env, loadVideoEnv) and never reaches the agent; the words' times come from the
// answer's character alignment, so no transcription is needed.
import { modelTakesSpeed } from "./nouveau-tts.mjs";

const TTS_URL = "https://api.elevenlabs.io/v1/text-to-speech";

/** The spoken words of an ElevenLabs character alignment, [{ w, s, e }] in seconds: a run of characters between
 *  spaces is a word, and the characters of a v4 direction ([warm], <fast>, </fast>) are not spoken. */
export function alignmentWords(al) {
	const chars = al?.characters, starts = al?.character_start_times_seconds, ends = al?.character_end_times_seconds;
	if (!Array.isArray(chars) || !Array.isArray(starts) || !Array.isArray(ends)) throw new Error("ElevenLabs answered with no character alignment.");
	const words = [];
	let cur = null, square = 0, angle = 0;
	const close = () => { if (cur) words.push(cur); cur = null; };
	for (const [k, ch] of chars.entries()) {
		if (ch === "[" || ch === "<") { close(); if (ch === "[") square++; else angle++; continue; }
		if (ch === "]" || ch === ">") { close(); if (ch === "]") square = Math.max(0, square - 1); else angle = Math.max(0, angle - 1); continue; }
		if (square || angle) continue;
		if (/\s/.test(ch)) { close(); continue; }
		if (!cur) cur = { w: ch, s: Number(starts[k]), e: Number(ends[k]) };
		else { cur.w += ch; cur.e = Number(ends[k]); }
	}
	close();
	return words;
}

/** One request: { mp3Bytes, asrWords, reused: false }, the shape synthesizeViaNouveau answers (voice-chunks.mjs reads it). */
export async function synthesizeDirect({ apiKey, text, voiceId, modelId, speed, fetchImpl = globalThis.fetch }) {
	const res = await fetchImpl(`${TTS_URL}/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`, {
		method: "POST",
		headers: { "xi-api-key": apiKey, "content-type": "application/json" },
		body: JSON.stringify({ text, model_id: modelId, voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, ...(modelTakesSpeed(modelId) ? { speed: Math.max(0.7, Math.min(1.2, speed)) } : {}) } }),
		signal: AbortSignal.timeout(180_000),
	});
	if (!res.ok) throw new Error(`ElevenLabs TTS HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
	const body = await res.json();
	if (!body?.audio_base64) throw new Error("ElevenLabs TTS answered with no audio.");
	return { mp3Bytes: Buffer.from(body.audio_base64, "base64"), asrWords: alignmentWords(body.alignment ?? body.normalized_alignment), reused: false };
}
