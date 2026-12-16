// Voice synthesis & word-level alignment via local :8005 API (ElevenLabs v4 Hugo/Léa + Deepgram ASR),
// with a direct ElevenLabs path (elevenlabs-voice.mjs, for an episode without a :8005 videoId) and offline mock mode.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseDotEnv } from "../agent/asset-library/env.mjs";
import { ensureEpisodeDirs, readEpisode, scriptNarrationText, tokenizeScriptWords, writeEpisode } from "./episode.mjs";
import { splitNarration, synthesizeChunked, voiceChunkChars } from "./voice-chunks.mjs";
import { synthesizeDirect } from "./elevenlabs-voice.mjs";
import { checkNouveauAudio, fetchJson, generateViaNouveau, readNouveauAudio } from "./nouveau-tts.mjs";
import { spokenWordsPerSec } from "./length.mjs";
import { resolveTempo, retimeVoice, tempoForWpm, wordsPerMinute } from "./voice-tempo.mjs";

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

/** Where a new take is made: the :8005 service when the episode has a videoId, else ElevenLabs directly with the key
 *  of the server's .env (elevenlabs-voice.mjs); with neither, an error that says what to give and not to work around it. */
function voiceService(videoId, env) {
	const cfg = loadVideoEnv(env);
	if (videoId) return { provider: "nouveau-8005", baseUrl: cfg.nouveauUrl, synth: o => generateViaNouveau({ baseUrl: cfg.nouveauUrl, videoId, ...o }) };
	if (cfg.elevenlabsApiKey) return { provider: "elevenlabs-direct", synth: o => synthesizeDirect({ apiKey: cfg.elevenlabsApiKey, ...o }) };
	throw new Error("No voice service: this episode has no :8005 videoId and ELEVENLABS_API_KEY is not set where the CozyClay server runs. Pass videoId (or set source.videoId in episode.json), or use mock: true for an offline dry-run; otherwise stop and tell the user. Do not call a TTS API yourself or read .env.");
}

const readJson = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };
const sha = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

/** The audio :8005 holds for the video, or { failed } when the service did not answer (never a reason to pay). */
async function existingAudio(videoId, env, fetchImpl) {
	try { return await checkNouveauAudio({ baseUrl: loadVideoEnv(env).nouveauUrl, videoId, fetchImpl }); }
	catch (error) { return { failed: true, error }; }
}

/**
 * The narration as voice.wav and words.json. An audio imported into :8005 is used as it is, whatever the text's length or the
 * voice named; only force: true makes a new take, and a :8005 that does not answer is an error, never a paid take. The original take is kept (audio/voice_raw.*, voice_raw_words.json) and the
 * speed (voice-tempo.mjs: none by default) is applied to it, so another speed costs no new take.
 */
export async function generateEpisodeVoice({
	slug, rootDir, videoId = null, voice = null, tempo = null, targetWpm = null, force = false, mock = false, env = process.env, fetchImpl = globalThis.fetch,
} = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	const text = scriptNarrationText(episode.script);
	if (!text) throw new Error(`Episode "${paths.slug}" has an empty script.`);
	const tokens = tokenizeScriptWords(episode.script);
	const resolvedVideoId = videoId || episode.source?.videoId || null;
	const wantUpload = [voice, episode.voice?.voiceId].some((v) => String(v ?? "").toLowerCase() === "upload");
	const voiceId = resolveVoiceId(voice ?? episode.voice?.voiceId ?? "hugo");
	const modelId = episode.voice?.modelId || "eleven_v4";
	const numOr = (v, fb) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : fb);
	const speed = numOr(episode.voice?.speed, 1);
	const pace = resolveTempo({ tempo, targetWpm, stored: episode.voice });
	const fps = Number(episode.fps || 24);
	const oldMeta = readJson(paths.voiceMetaFile);
	const warnings = [];

	// an episode voiced before the original take was kept: its own signature still answers from its files
	const legacySig = sha({ text, voiceId, modelId, speed: numOr(episode.voice?.speed, 1.15), effTempo: pace.tempo, resolvedVideoId, lang: episode.lang, mock });
	if (!force && oldMeta?.signature === legacySig && !oldMeta.voiceSignature && existsSync(paths.voiceWav) && existsSync(paths.wordsFile)) {
		const words = readJson(paths.wordsFile) ?? [];
		return { ok: true, cached: true, source: "cache", warnings, ...oldMeta, wordsPerMinute: wordsPerMinute(words.length, oldMeta.durationSec), wordCount: words.length, words };
	}

	if (mock) {
		const t = pace.tempo ?? 1, durationSec = Number((tokens.length / spokenWordsPerSec(t) + 0.3).toFixed(3));
		const sig = sha({ text, voiceId, modelId, t, resolvedVideoId, lang: episode.lang, mock });
		if (!force && oldMeta?.signature === sig && existsSync(paths.voiceWav) && existsSync(paths.wordsFile)) {
			const words = readJson(paths.wordsFile) ?? [];
			return { ok: true, cached: true, ...oldMeta, source: "cache", warnings, wordCount: words.length, words };
		}
		writeSilentWav(paths.voiceWav, durationSec);
		const words = realignWordsToScript(tokens, [], durationSec - 0.2, fps);
		return finish({ paths, words, durationSec, warnings, meta: { signature: sig, provider: "mock", source: "generated", voiceId, modelId, tempo: t, videoId: resolvedVideoId, reused: false, durationSec, fps } });
	}

	const existing = resolvedVideoId && !force ? await existingAudio(resolvedVideoId, env, fetchImpl) : null;
	if (existing?.failed) throw new Error(`The :8005 service did not say which audio video "${resolvedVideoId}" holds (${existing.error?.message ?? "no answer"}), so nothing was generated: an imported audio may be there. Check that :8005 runs, then call again; force: true makes a new paid take instead.`);
	if (wantUpload && !existing?.upload) {
		throw new Error(`voice "upload": video "${resolvedVideoId ?? "(no videoId)"}" has no imported audio on :8005, so nothing was generated. Import the audio into :8005 first, or name a voice and pass force: true for a new paid take.`);
	}
	if (existing?.upload && voice && !wantUpload && resolveVoiceId(voice) !== resolveVoiceId(episode.voice?.voiceId ?? "hugo")) {
		warnings.push(`voice "${voice}" was not used: video "${resolvedVideoId}" has an imported audio on :8005, which is kept. Pass force: true to pay for a new take in that voice.`);
	}
	const usesExisting = existing?.audioPath && (existing.upload || !existing.voice || existing.voice === voiceId);
	const voiceSig = sha({ text, voiceId: usesExisting && existing.upload ? "upload" : voiceId, modelId, videoId: resolvedVideoId, lang: episode.lang });
	const rawWordsFile = join(paths.audioDir, "voice_raw_words.json");
	const keyMatches = !existing?.audioPath || existing.key === oldMeta?.audioKey || oldMeta?.source === "generated" && !existing.upload;

	let raw, provider, source, reused;
	if (!force && oldMeta?.voiceSignature === voiceSig && keyMatches && oldMeta.rawFile && existsSync(join(paths.audioDir, oldMeta.rawFile)) && existsSync(rawWordsFile)) {
		raw = { file: join(paths.audioDir, oldMeta.rawFile), words: readJson(rawWordsFile), sec: oldMeta.rawDurationSec };
		({ provider } = oldMeta); source = "cache"; reused = true;
	} else if (usesExisting) {
		const got = await readNouveauAudio({ baseUrl: loadVideoEnv(env).nouveauUrl, videoId: resolvedVideoId, audioPath: existing.audioPath, transcript: existing.transcript, lang: episode.lang || "fr", fetchImpl });
		raw = takeFromMp3(paths, got, tokens, fps);
		provider = "nouveau-8005"; source = existing.upload ? "upload" : "generated"; reused = true;
	} else {
		const via = voiceService(resolvedVideoId, env);
		provider = via.provider; source = "generated";
		const synth = (chunkText) => via.synth({ text: chunkText, voiceId, modelId, speed, lang: episode.lang || "fr", fetchImpl });
		const chunks = splitNarration(text.split("\n"), voiceChunkChars(env));
		if (chunks.length > 1) {
			const file = join(paths.audioDir, "voice_raw.wav");
			const made = await synthesizeChunked({ chunks, paths: { ...paths, voiceWav: file }, voiceKey: { voiceId, modelId, speed, videoId: resolvedVideoId }, effTempo: 1, fps, synth, tools: VOICE_TOOLS });
			raw = { file, words: made.words, sec: made.durationSec, chunks: chunks.length };
			reused = made.cachedChunks === chunks.length;
		} else {
			raw = takeFromMp3(paths, await synth(text), tokens, fps);
			reused = false;
		}
	}
	writeFileSync(rawWordsFile, JSON.stringify(raw.words), "utf8");

	const t = pace.targetWpm ? tempoForWpm(pace.targetWpm, raw.words.length, raw.sec) : pace.tempo;
	if (pace.targetWpm) warnings.push(`targetWpm ${pace.targetWpm}: tempo ${t} chosen from the take's own pace (${wordsPerMinute(raw.words.length, raw.sec)} words per minute).`);
	const { words, durationSec } = retimeVoice({ rawFile: raw.file, rawWords: raw.words, rawSec: raw.sec, tempo: t, wavOut: paths.voiceWav, fps, transcode: transcodeToWav, probe: probeDurationSec });
	if (oldMeta?.durationSec && Math.abs(oldMeta.durationSec - durationSec) > 0.05 && (existsSync(paths.timelineFile) || existsSync(paths.clipsDir) && readdirSync(paths.clipsDir).length)) {
		warnings.push(`The voice now lasts ${durationSec.toFixed(2)} s (was ${oldMeta.durationSec} s): cuts follow the words on the next video_plan, but motions timed to frames, clips and the mix are to be checked again. Nothing was deleted.`);
	}
	if (tempo != null || targetWpm != null) saveVoicePace(slug, rootDir, pace);
	const meta = {
		signature: sha({ voiceSig, t }), voiceSignature: voiceSig, provider, source, voiceId: source === "upload" ? "upload" : voiceId, modelId, tempo: t,
		...(pace.targetWpm ? { targetWpm: pace.targetWpm } : {}), videoId: resolvedVideoId, reused, audioKey: existing?.key ?? oldMeta?.audioKey ?? null,
		rawFile: basename(raw.file), rawDurationSec: Number(raw.sec.toFixed(3)), durationSec: Number(durationSec.toFixed(3)), fps, ...(raw.chunks ? { chunks: raw.chunks } : {}),
	};
	return finish({ paths, words, durationSec, warnings, meta });
}

const VOICE_TOOLS = { transcodeToWav, probeDurationSec, writeSilentWav, realign: realignWordsToScript, tokenize: tokenizeScriptWords };

/** A one-piece take written as voice_raw.mp3, with the script's words timed on it (all of them, whatever the length). */
function takeFromMp3(paths, got, tokens, fps) {
	writeFileSync(paths.voiceRawMp3, got.mp3Bytes);
	const sec = probeDurationSec(paths.voiceRawMp3);
	const asr = got.asrWords.map((w) => ({ w: w.word ?? w.w, s: Number(w.start ?? w.s ?? 0), e: Number(w.end ?? w.e ?? 0) }));
	return { file: paths.voiceRawMp3, words: realignWordsToScript(tokens, asr, sec, fps), sec };
}

function saveVoicePace(slug, rootDir, pace) {
	const { episode } = readEpisode(slug, { rootDir });
	const v = { ...(episode.voice ?? {}) };
	delete v.tempo; delete v.targetWpm;
	writeEpisode(slug, { ...episode, voice: { ...v, ...pace } }, { rootDir });
}

function finish({ paths, words, durationSec, warnings, meta }) {
	const out = { ...meta, durationSec: Number(durationSec.toFixed(3)), wordsPerMinute: wordsPerMinute(words.length, durationSec), warnings };
	writeFileSync(paths.wordsFile, `${JSON.stringify(words, null, 2)}\n`, "utf8");
	writeFileSync(paths.voiceMetaFile, `${JSON.stringify(out, null, 2)}\n`, "utf8");
	return { ok: true, cached: false, ...out, wordCount: words.length, words };
}

/** What video_voice answers, the same on the MCP and in the Studio agent. */
export const voiceAnswer = (slug, res) => ({
	ok: true, slug, cached: res.cached, provider: res.provider, reused: res.reused, source: res.source, voiceId: res.voiceId, tempo: res.tempo,
	...(res.targetWpm ? { targetWpm: res.targetWpm } : {}), wordsPerMinute: res.wordsPerMinute, durationSec: res.durationSec, warnings: res.warnings ?? [],
	wordCount: res.wordCount, indexedWords: formatIndexedWords(res.words),
});

export function formatIndexedWords(words) {
	return (Array.isArray(words) ? words : []).map((w) => `[${w.i}@${w.s.toFixed(2)}s/f${w.fs}] ${w.w}${w.p ?? ""}`).join(" ");
}
