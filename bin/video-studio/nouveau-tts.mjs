// The :8005 voice service's calls (nouveau-voice.mjs decides when to make each): what audio the video already has
// (tts/check), a new take (tts/elevenlabs), and an audio's download with its word times (its transcript, else tts/transcribe).
// An audio imported into :8005 (made outside, several voices) is marked "upload" on any of source, voice or model.

import { loadVideoEnv } from "./nouveau-voice.mjs"; // a cycle, read at call time only

async function fetchJson(url, options, fetchImpl) {
	const res = await fetchImpl(url, options);
	if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
	return res.json();
}

const videoUrl = (baseUrl, videoId, rest) => `${baseUrl}/api/videos/${encodeURIComponent(videoId)}/${rest}`;

/** ElevenLabs v3 and v4 have no speed setting: it is not sent for them. */
export const modelTakesSpeed = (modelId) => !/^eleven_v[34]\b/i.test(String(modelId ?? ""));

/** The audio :8005 already holds for the video, or null: { audioPath, upload, voice, key, transcript }. `key` changes when a new
 *  audio is imported, so a cached take of the old one is not used; `dialogue` ({ words, script }) for a dialogue take. Throws when the service does not answer. */
export async function checkNouveauAudio({ baseUrl, videoId, fetchImpl }) {
	const chk = await fetchJson(videoUrl(baseUrl, videoId, "tts/check"), { signal: AbortSignal.timeout(15_000) }, fetchImpl);
	const audioPath = chk?.audioPath ?? chk?.audio_path ?? chk?.path;
	if (!audioPath || chk?.file_exists === false) return null;
	const upload = [chk?.source, chk?.voice, chk?.model, chk?.voiceId, chk?.voice_id].some((v) => String(v ?? "").toLowerCase() === "upload");
	const voice = String(chk?.voiceId ?? chk?.voice_id ?? chk?.voice ?? "").replace(/^elevenlabs:/i, "");
	const key = JSON.stringify([audioPath, chk?.id, chk?.duration ?? chk?.durationSec, chk?.size, chk?.mtime ?? chk?.updated_at ?? chk?.created_at]);
	const transcript = chk?.has_transcript && Array.isArray(chk?.transcript) ? chk.transcript : null;
	// a dialogue take (every character in one take, tts/dialogue): its words say who speaks; never read as one voice
	const dialogue = voice === "dialogue" ? { words: Array.isArray(chk?.words) ? chk.words : [], script: chk?.script ?? null } : null;
	return { audioPath, upload, voice, key, transcript, dialogue };
}

/** Downloads an audio of :8005 and its words: { mp3Bytes, asrWords }. */
export async function readNouveauAudio({ baseUrl, videoId, audioPath, transcript = null, lang, fetchImpl }) {
	const dlUrl = audioPath.startsWith("http") ? audioPath : `${baseUrl}${audioPath.startsWith("/") ? "" : "/"}${audioPath}`;
	const audioRes = await fetchImpl(dlUrl, { signal: AbortSignal.timeout(60_000) });
	if (!audioRes.ok) throw new Error(`:8005 audio download HTTP ${audioRes.status}`);
	const mp3Bytes = Buffer.from(await audioRes.arrayBuffer());
	const kept = (transcript ?? []).flatMap((seg) => (Array.isArray(seg?.words) ? seg.words : []));
	if (kept.length) return { mp3Bytes, asrWords: kept };
	const form = new FormData();
	form.append("file", new Blob([mp3Bytes], { type: "audio/mpeg" }), "audio.mp3");
	const tr = await fetchJson(videoUrl(baseUrl, videoId, `tts/transcribe?lang=${encodeURIComponent(lang)}`), { method: "POST", body: form, signal: AbortSignal.timeout(180_000) }, fetchImpl);
	const segs = Array.isArray(tr?.transcript) ? tr.transcript : Array.isArray(tr?.segments) ? tr.segments : [];
	return { mp3Bytes, asrWords: Array.isArray(tr?.words) ? tr.words : segs.flatMap((seg) => (Array.isArray(seg?.words) ? seg.words : [])) };
}

/** One new take of `text` (a paid request), then its download and words. */
export async function generateViaNouveau({ baseUrl, videoId, text, voiceId, modelId, speed, lang, fetchImpl }) {
	const body = { text, voiceId, modelId, stability: 0.5, similarityBoost: 0.75, style: 0, useSpeakerBoost: true };
	if (modelTakesSpeed(modelId)) body.speed = Math.max(0.7, Math.min(1.2, speed));
	const res = await fetchJson(videoUrl(baseUrl, videoId, "tts/elevenlabs"), {
		method: "POST",
		headers: { "content-type": "application/json", accept: "application/json" },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(180_000),
	}, fetchImpl);
	const audioPath = res?.audioPath ?? res?.audio_path ?? res?.path ?? res?.url;
	if (!audioPath) throw new Error(`:8005 TTS returned no audioPath for video "${videoId}".`);
	return { ...(await readNouveauAudio({ baseUrl, videoId, audioPath, lang, fetchImpl })), reused: false };
}

/** The narration proposal :8005 holds for a video (and, for a dialogue proposal, its whole dialogue.v1 script). */
export async function importProposalFromNouveau({ videoId, env = process.env, fetchImpl = globalThis.fetch } = {}) {
	const { nouveauUrl } = loadVideoEnv(env);
	const [video, translations] = await Promise.all([
		fetchJson(`${nouveauUrl}/api/videos/${encodeURIComponent(videoId)}`, { signal: AbortSignal.timeout(15_000) }, fetchImpl),
		fetchJson(`${nouveauUrl}/api/videos/${encodeURIComponent(videoId)}/translations`, { signal: AbortSignal.timeout(15_000) }, fetchImpl),
	]);
	const list = Array.isArray(translations?.proposals) ? translations.proposals : Array.isArray(translations) ? translations : [];
	const picked = list.find((p) => p?.selected || p?.is_selected) ?? list[0] ?? null;
	const text = String(picked?.text ?? picked?.content ?? picked?.translation ?? "").trim();
	if (!text) throw new Error(`No narration proposal found on :8005 for video "${videoId}".`);
	// a dialogue proposal (mode « dialogue » of :8005): its whole dialogue.v1 script, cast and lines
	const dialogue = String(picked?.prompt_type ?? "").startsWith("dialogue") && picked?.id != null
		? await fetchJson(`${nouveauUrl}/api/proposals/${encodeURIComponent(picked.id)}/dialogue`, { signal: AbortSignal.timeout(15_000) }, fetchImpl).catch(() => null) : null;
	return {
		videoId,
		...(dialogue?.schema === "dialogue.v1" ? { dialogue } : {}),
		title: String(picked?.title ?? video?.title ?? videoId),
		lang: String(picked?.lang ?? picked?.language ?? "fr").toLowerCase().slice(0, 2) === "en" ? "en" : "fr",
		script: text.split(/\n+/).map((l) => l.trim()).filter(Boolean),
	};
}
