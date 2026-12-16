// A long narration (5-15 minutes, 1000+ words) is not sent to the :8005 voice service in one request: its text limit and its
// 3-minute request timeout are sized for a short. The script is cut into chunks at line (then sentence) boundaries, each chunk
// is synthesized and transcribed on its own (and kept on disk, so an interrupted run does not pay for a chunk twice), then the
// audio is joined with a short breath between chunks and the words' timings are shifted onto the joined timeline.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFAULT_MAX_CHARS = 2500;
const CHUNK_GAP_SEC = 0.35;

export const voiceChunkChars = (env = process.env) => {
	const asked = Number(env.COZYCLAY_VOICE_CHUNK_CHARS);
	return Number.isFinite(asked) && asked >= 200 ? Math.round(asked) : DEFAULT_MAX_CHARS;
};

/** A line longer than the limit, cut at sentence ends, then at spaces. */
function splitLongLine(line, maxChars) {
	const out = [];
	let cur = "";
	for (const piece of line.split(/(?<=[.!?…»])\s+/)) {
		const parts = [];
		for (let rest = piece; rest.length > 0;) {
			if (rest.length <= maxChars) { parts.push(rest); break; }
			const space = rest.lastIndexOf(" ", maxChars), cut = space > maxChars / 2 ? space : maxChars;
			parts.push(rest.slice(0, cut));
			rest = rest.slice(cut).trimStart();
		}
		for (const part of parts) {
			if (cur && cur.length + 1 + part.length > maxChars) { out.push(cur); cur = ""; }
			cur = cur ? `${cur} ${part.trim()}` : part.trim();
		}
	}
	if (cur) out.push(cur);
	return out;
}

/** The script's lines packed into chunks of at most maxChars characters, in order, never splitting a line when it fits. */
export function splitNarration(lines, maxChars = DEFAULT_MAX_CHARS) {
	const chunks = [];
	let cur = [], size = 0;
	for (const raw of lines) {
		for (const line of String(raw).length > maxChars ? splitLongLine(String(raw), maxChars) : [String(raw)]) {
			if (cur.length && size + 1 + line.length > maxChars) { chunks.push(cur); cur = []; size = 0; }
			cur.push(line);
			size += (size ? 1 : 0) + line.length;
		}
	}
	if (cur.length) chunks.push(cur);
	return chunks;
}

/** Words of each chunk (timed from its own start) onto the joined timeline: offsets in seconds, indexes renumbered, frames recomputed. */
export function joinChunkWords(parts, fps = 24) {
	const words = [];
	for (const { words: own, offsetSec } of parts) {
		for (const w of own) {
			const s = Number((w.s + offsetSec).toFixed(3)), e = Number((w.e + offsetSec).toFixed(3));
			words.push({ ...w, i: words.length, s, e, fs: Math.round(s * fps), fe: Math.max(Math.round(s * fps) + 1, Math.round(e * fps)) });
		}
	}
	return words;
}

const concatWavs = (files, listFile, out) => {
	writeFileSync(listFile, `${files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n")}\n`, "utf8");
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", out], { stdio: "pipe", timeout: execTimeoutMs(120_000) });
};

/**
 * Synthesize a long script chunk by chunk and join it.
 * synth(text) -> { mp3Bytes, asrWords } (one request to the service); tools: the ffmpeg helpers of nouveau-voice.mjs
 * (transcodeToWav, probeDurationSec, writeSilentWav, realign, tokenize). Writes paths.voiceWav; returns { words, durationSec, cachedChunks }.
 * Each chunk's mp3 and ASR words are kept in audio/voice-chunks/, keyed by its text and the voice's settings: a run that stopped
 * halfway starts again from the first chunk not on disk.
 */
export async function synthesizeChunked({ chunks, paths, voiceKey, effTempo, fps, synth, tools, onChunk = null }) {
	const dir = join(paths.audioDir, "voice-chunks");
	mkdirSync(dir, { recursive: true });
	const wavs = [], parts = [];
	const gapWav = join(dir, "gap.wav");
	tools.writeSilentWav(gapWav, CHUNK_GAP_SEC);
	let offsetSec = 0, cachedChunks = 0;
	for (let i = 0; i < chunks.length; i += 1) {
		const text = chunks[i].join("\n");
		// the speed is not part of a take: another speed reuses the chunk's mp3 and words, only its wav is made again
		const key = createHash("sha256").update(JSON.stringify({ text, voiceKey })).digest("hex").slice(0, 16);
		const mp3 = join(dir, `${key}.mp3`), asrFile = join(dir, `${key}.json`), wav = join(dir, `${key}-t${effTempo}.wav`);
		let asrWords;
		if (existsSync(mp3) && existsSync(asrFile)) {
			asrWords = JSON.parse(readFileSync(asrFile, "utf8"));
			cachedChunks += 1;
		} else {
			const made = await synth(text);
			writeFileSync(mp3, made.mp3Bytes);
			asrWords = made.asrWords;
			writeFileSync(asrFile, JSON.stringify(asrWords));
		}
		const rawDur = tools.probeDurationSec(mp3);
		tools.transcodeToWav(mp3, wav, effTempo);
		const chunkDur = tools.probeDurationSec(wav);
		const ratio = rawDur > 0 && chunkDur > 0 ? chunkDur / rawDur : 1 / effTempo;
		const scaled = asrWords.map((w) => ({ w: w.word ?? w.w, s: Number(w.start ?? w.s ?? 0) * ratio, e: Number(w.end ?? w.e ?? 0) * ratio }));
		parts.push({ words: tools.realign(tools.tokenize(chunks[i]), scaled, chunkDur, fps), offsetSec });
		if (i > 0) wavs.push(gapWav);
		wavs.push(wav);
		offsetSec += chunkDur + (i + 1 < chunks.length ? CHUNK_GAP_SEC : 0);
		onChunk?.({ index: i + 1, total: chunks.length, seconds: chunkDur });
	}
	concatWavs(wavs, join(dir, "concat.txt"), paths.voiceWav);
	return { words: joinChunkWords(parts, fps), durationSec: tools.probeDurationSec(paths.voiceWav), cachedChunks };
}
