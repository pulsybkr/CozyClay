// Voice synthesis & word-level alignment via local :8005 API (ElevenLabs v4 Hugo/Léa + Deepgram ASR),
// with a direct ElevenLabs path (elevenlabs-voice.mjs, for an episode without a :8005 videoId) and offline mock mode.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseDotEnv } from "../agent/asset-library/env.mjs";
import { ensureEpisodeDirs, readEpisode, scriptNarrationText, tokenizeScriptWords } from "./episode.mjs";
import { splitNarration, synthesizeChunked, voiceChunkChars } from "./voice-chunks.mjs";
import { synthesizeDirect } from "./elevenlabs-voice.mjs";

const DEFAULT_NOUVEAU_URL = "http://127.0.0.1:8005";
const SAMPLE_RATE = 44_100;
const VOICE_ALIASES = Object.freeze({
	hugo: "3Tp5mYhT9wrfnry9pzvV",
	male: "3Tp5mYhT9wrfnry9pzvV",
	lea: "KSyQzmsYhFbuOhqj1Xxv",
	"léa": "KSyQzmsYhFbuOhqj1Xxv",
	female: "KSyQzmsYhFbuOhqj1Xxv",
});

export function resolveVoiceId(raw) {
	const key = String(raw ?? "hugo").trim();
	return VOICE_ALIASES[key.toLowerCase()] ?? key;
}

export function loadVideoEnv(env = process.env, cwd = process.cwd()) {
	const fileValues = {};
	for (const file of [`${cwd}/.env.local`, `${cwd}/.env`]) {
		if (!existsSync(file)) continue;
		try { Object.assign(fileValues, parseDotEnv(readFileSync(file, "utf8"))); } catch { /* ignore */ }
	}
	const get = (k) => (env?.[k]?.trim() || fileValues[k]?.trim() || null);
	return {
		nouveauUrl: (get("COZYCLAY_VOICE_URL") || get("WHATIF_NOUVEAU_URL") || DEFAULT_NOUVEAU_URL).replace(/\/$/, ""),
		elevenlabsApiKey: get("ELEVENLABS_API_KEY"),
	};
}

const normWord = (w) => String(w ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

/** Align ASR word timings onto exact script tokens so script spelling always wins. */
export function realignWordsToScript(scriptTokens, asrWords, totalDurationSec, fps = 24) {
	if (!scriptTokens.length) return [];
	const dur = Math.max(0.2, Number(totalDurationSec) || scriptTokens.length * 0.25);
	const asr = Array.isArray(asrWords) ? asrWords.filter((w) => Number.isFinite(Number(w.s ?? w.start))) : [];
	const times = new Array(scriptTokens.length).fill(null);

	let cursor = 0;
	for (let i = 0; i < scriptTokens.length && cursor < asr.length; i += 1) {
		const target = normWord(scriptTokens[i].w);
		const windowEnd = Math.min(asr.length, cursor + 6);
		for (let j = cursor; j < windowEnd; j += 1) {
			const cand = normWord(asr[j].w ?? asr[j].word);
			if (target && cand && (cand === target || cand.startsWith(target) || target.startsWith(cand))) {
				times[i] = [Number(asr[j].s ?? asr[j].start), Number(asr[j].e ?? asr[j].end ?? (Number(asr[j].s ?? asr[j].start) + 0.12))];
				cursor = j + 1;
				break;
			}
		}
	}

	// Fill unmatched spans proportionally between matched neighbours.
	let idx = 0;
	while (idx < times.length) {
		if (times[idx]) { idx += 1; continue; }
		const startIdx = idx;
		while (idx < times.length && !times[idx]) idx += 1;
		const prevEnd = startIdx > 0 ? times[startIdx - 1][1] : 0;
		const nextStart = idx < times.length ? times[idx][0] : dur;
		const span = Math.max(0.06 * (idx - startIdx), nextStart - prevEnd);
		const step = span / (idx - startIdx);
		for (let k = startIdx; k < idx; k += 1) {
			const s = prevEnd + (k - startIdx) * step;
			times[k] = [s, s + step];
		}
	}

	return scriptTokens.map((tok, i) => {
		const [sRaw, eRaw] = times[i];
		const s = Number(Math.max(0, sRaw).toFixed(3));
		const e = Number(Math.max(s + 0.04, eRaw).toFixed(3));
		return { i, w: tok.w, ...(tok.p ? { p: tok.p } : {}), s, e, fs: Math.round(s * fps), fe: Math.max(Math.round(s * fps) + 1, Math.round(e * fps)) };
	});
}

function writeSilentWav(outPath, durationSec) {
	const samples = Math.max(1, Math.round(durationSec * SAMPLE_RATE));
	const dataSize = samples * 2;
	const buf = Buffer.alloc(44 + dataSize);
	buf.write("RIFF", 0); buf.writeUInt32LE(36 + dataSize, 4); buf.write("WAVE", 8);
	buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
	buf.writeUInt32LE(SAMPLE_RATE, 24); buf.writeUInt32LE(SAMPLE_RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
	buf.write("data", 36); buf.writeUInt32LE(dataSize, 40);
	writeFileSync(outPath, buf);
}

function transcodeToWav(inPath, outPath, tempo = 1.0) {
	const args = ["-y", "-v", "error", "-i", inPath];
	if (Math.abs(tempo - 1.0) >= 0.005) args.push("-af", `atempo=${tempo.toFixed(4)}`);
	args.push("-ac", "1", "-ar", String(SAMPLE_RATE), "-c:a", "pcm_s16le", outPath);
	execFileSync("ffmpeg", args, { stdio: "pipe", timeout: execTimeoutMs(180_000) });
}

function probeDurationSec(filePath) {
	const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath], { encoding: "utf8", timeout: execTimeoutMs(30_000) });
	return Number(out.trim()) || 0;
}

async function fetchJson(url, options, fetchImpl) {
	const res = await fetchImpl(url, options);
	if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
	return res.json();
}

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
	return {
		videoId,
		title: String(picked?.title ?? video?.title ?? videoId),
		lang: String(picked?.lang ?? picked?.language ?? "fr").toLowerCase().slice(0, 2) === "en" ? "en" : "fr",
		script: text.split(/\n+/).map((l) => l.trim()).filter(Boolean),
	};
}

async function synthesizeViaNouveau({ baseUrl, videoId, text, voiceId, modelId, speed, lang, force, fetchImpl }) {
	let audioPath = null;
	let reused = false;
	let cachedTranscript = null;
	if (!force) {
		try {
			const chk = await fetchJson(`${baseUrl}/api/videos/${encodeURIComponent(videoId)}/tts/check`, { signal: AbortSignal.timeout(15_000) }, fetchImpl);
			const existingPath = chk?.audioPath ?? chk?.audio_path ?? chk?.path;
			const rawVoice = String(chk?.voiceId ?? chk?.voice_id ?? chk?.voice ?? "").replace(/^elevenlabs:/i, "");
			if (existingPath && chk?.file_exists !== false && (chk?.source === "upload" || !rawVoice || rawVoice === voiceId)) {
				audioPath = existingPath;
				reused = true;
				if (chk?.has_transcript && Array.isArray(chk?.transcript)) cachedTranscript = chk.transcript;
			}
		} catch { /* fall through to generate */ }
	}
	if (!audioPath) {
		const res = await fetchJson(`${baseUrl}/api/videos/${encodeURIComponent(videoId)}/tts/elevenlabs`, {
			method: "POST",
			headers: { "content-type": "application/json", accept: "application/json" },
			body: JSON.stringify({ text, voiceId, modelId, speed: Math.max(0.7, Math.min(1.2, speed)), stability: 0.5, similarityBoost: 0.75, style: 0, useSpeakerBoost: true }),
			signal: AbortSignal.timeout(180_000),
		}, fetchImpl);
		audioPath = res?.audioPath ?? res?.audio_path ?? res?.path ?? res?.url;
		if (!audioPath) throw new Error(`:8005 TTS returned no audioPath for video "${videoId}".`);
	}
	const dlUrl = audioPath.startsWith("http") ? audioPath : `${baseUrl}${audioPath.startsWith("/") ? "" : "/"}${audioPath}`;
	const audioRes = await fetchImpl(dlUrl, { signal: AbortSignal.timeout(60_000) });
	if (!audioRes.ok) throw new Error(`:8005 audio download HTTP ${audioRes.status}`);
	const mp3Bytes = Buffer.from(await audioRes.arrayBuffer());

	if (cachedTranscript) {
		const asrWords = cachedTranscript.flatMap((seg) => Array.isArray(seg?.words) ? seg.words : []);
		if (asrWords.length) return { mp3Bytes, asrWords, reused, audioPath };
	}

	const form = new FormData();
	form.append("file", new Blob([mp3Bytes], { type: "audio/mpeg" }), "audio.mp3");
	const tr = await fetchJson(`${baseUrl}/api/videos/${encodeURIComponent(videoId)}/tts/transcribe?lang=${encodeURIComponent(lang)}`, {
		method: "POST",
		body: form,
		signal: AbortSignal.timeout(180_000),
	}, fetchImpl);
	const segs = Array.isArray(tr?.transcript) ? tr.transcript : Array.isArray(tr?.segments) ? tr.segments : [];
	const asrWords = Array.isArray(tr?.words)
		? tr.words
		: segs.flatMap((seg) => Array.isArray(seg?.words) ? seg.words : []);
	return { mp3Bytes, asrWords, reused, audioPath };
}

/** Where the narration is made: the :8005 service when the episode has a videoId, else ElevenLabs directly with the key
 *  of the server's .env (elevenlabs-voice.mjs); with neither, an error that says what to give and not to work around it. */
function voiceService(videoId, env) {
	const cfg = loadVideoEnv(env);
	if (videoId) return { provider: "nouveau-8005", synth: o => synthesizeViaNouveau({ baseUrl: cfg.nouveauUrl, videoId, ...o }) };
	if (cfg.elevenlabsApiKey) return { provider: "elevenlabs-direct", synth: o => synthesizeDirect({ apiKey: cfg.elevenlabsApiKey, ...o }) };
	throw new Error("No voice service: this episode has no :8005 videoId and ELEVENLABS_API_KEY is not set where the CozyClay server runs. Pass videoId (or set source.videoId in episode.json), or use mock: true for an offline dry-run; otherwise stop and tell the user. Do not call a TTS API yourself or read .env.");
}

export async function generateEpisodeVoice({
	slug,
	rootDir,
	videoId = null,
	voice = null,
	tempo = null,
	force = false,
	mock = false,
	env = process.env,
	fetchImpl = globalThis.fetch,
} = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	const text = scriptNarrationText(episode.script);
	if (!text) throw new Error(`Episode "${paths.slug}" has an empty script.`);
	const tokens = tokenizeScriptWords(episode.script);
	const resolvedVideoId = videoId || episode.source?.videoId || null;
	const voiceId = resolveVoiceId(voice ?? episode.voice?.voiceId ?? "hugo");
	const modelId = episode.voice?.modelId || "eleven_v4";
	const numOr = (v, fb) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : fb);
	const speed = numOr(episode.voice?.speed, 1.15);
	const effTempo = Math.max(0.5, Math.min(2.0, numOr(tempo, numOr(episode.voice?.tempo, 1.3))));
	const fps = Number(episode.fps || 24);
	const sig = createHash("sha256").update(JSON.stringify({ text, voiceId, modelId, speed, effTempo, resolvedVideoId, lang: episode.lang, mock })).digest("hex").slice(0, 16);

	if (!force && existsSync(paths.voiceMetaFile) && existsSync(paths.voiceWav) && existsSync(paths.wordsFile)) {
		try {
			const meta = JSON.parse(readFileSync(paths.voiceMetaFile, "utf8"));
			if (meta.signature === sig) {
				const words = JSON.parse(readFileSync(paths.wordsFile, "utf8"));
				return { ok: true, cached: true, ...meta, wordCount: words.length, words };
			}
		} catch { /* regenerate */ }
	}

	let words;
	let durationSec;
	let provider = "mock";
	let reused = false;
	// a long script goes to the service chunk by chunk (voice-chunks.mjs)
	const chunks = splitNarration(text.split("\n"), voiceChunkChars(env));

	if (mock) {
		const secPerWord = 0.34 / Math.max(0.8, effTempo);
		durationSec = Number((tokens.length * secPerWord + 0.3).toFixed(3));
		writeSilentWav(paths.voiceWav, durationSec);
		words = realignWordsToScript(tokens, [], durationSec - 0.2, fps);
	} else if (chunks.length > 1) {
		const via = voiceService(resolvedVideoId, env);
		provider = via.provider;
		const synth = (chunkText) => via.synth({ text: chunkText, voiceId, modelId, speed, lang: episode.lang || "fr", force: true, fetchImpl });
		const made = await synthesizeChunked({
			chunks, paths, voiceKey: { voiceId, modelId, speed, videoId: resolvedVideoId }, effTempo, fps, synth,
			tools: { transcodeToWav, probeDurationSec, writeSilentWav, realign: realignWordsToScript, tokenize: tokenizeScriptWords },
		});
		({ words, durationSec } = made);
		reused = made.cachedChunks === chunks.length;
	} else {
		const via = voiceService(resolvedVideoId, env);
		provider = via.provider;
		const synth = await via.synth({ text, voiceId, modelId, speed, lang: episode.lang || "fr", force, fetchImpl });
		reused = synth.reused;
		writeFileSync(paths.voiceRawMp3, synth.mp3Bytes);
		const rawDur = probeDurationSec(paths.voiceRawMp3);
		transcodeToWav(paths.voiceRawMp3, paths.voiceWav, effTempo);
		durationSec = probeDurationSec(paths.voiceWav);
		const ratio = rawDur > 0 && durationSec > 0 ? durationSec / rawDur : 1 / effTempo;
		const scaledAsr = synth.asrWords.map((w) => ({
			w: w.word ?? w.w,
			s: Number(w.start ?? w.s ?? 0) * ratio,
			e: Number(w.end ?? w.e ?? 0) * ratio,
		}));
		words = realignWordsToScript(tokens, scaledAsr, durationSec, fps);
	}

	writeFileSync(paths.wordsFile, `${JSON.stringify(words, null, 2)}\n`, "utf8");
	const meta = { signature: sig, provider, voiceId, modelId, tempo: effTempo, videoId: resolvedVideoId, reused, durationSec: Number(durationSec.toFixed(3)), fps, ...(chunks.length > 1 && !mock ? { chunks: chunks.length } : {}) };
	writeFileSync(paths.voiceMetaFile, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
	return { ok: true, cached: false, ...meta, wordCount: words.length, words };
}

export function formatIndexedWords(words) {
	return (Array.isArray(words) ? words : []).map((w) => `[${w.i}@${w.s.toFixed(2)}s/f${w.fs}] ${w.w}${w.p ?? ""}`).join(" ");
}
