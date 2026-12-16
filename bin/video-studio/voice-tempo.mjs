// The narration's speed, chosen in plain words: no acceleration unless asked (spec 2026-12-16, voix importée et vitesse).
// The speed keeps the voice's pitch (ffmpeg atempo) and is always applied to the original take (audio/voice_raw.*), never to
// an audio already sped up, so a change of speed costs no new voice and never stacks.
const TEMPO_NAMES = Object.freeze({ normal: 1, dynamique: 1.1, rapide: 1.2, "tres-rapide": 1.3 });
const MIN_TEMPO = 0.7, MAX_TEMPO = 2, WPM_MIN_TEMPO = 0.9, WPM_MAX_TEMPO = 1.4;

const given = (v) => v != null && v !== "";
const nameKey = (v) => String(v).trim().toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "-");

/** A tempo as asked: a name of TEMPO_NAMES or a number between 0.7 and 2. */
export function parseTempo(value) {
	if (typeof value === "string" && !/^\s*-?\d+([.,]\d+)?\s*$/.test(value)) {
		const n = TEMPO_NAMES[nameKey(value)];
		if (n == null) throw new Error(`Unknown tempo "${value}": use ${Object.keys(TEMPO_NAMES).map((k) => `"${k}"`).join(", ")} or a number between ${MIN_TEMPO} and ${MAX_TEMPO}.`);
		return n;
	}
	const n = Number(String(value).replace(",", "."));
	if (!(n >= MIN_TEMPO && n <= MAX_TEMPO)) throw new Error(`tempo ${value} is out of range: a number between ${MIN_TEMPO} and ${MAX_TEMPO}, or a name (${Object.keys(TEMPO_NAMES).join(", ")}).`);
	return n;
}

/** What the speed is to be: { tempo } or { targetWpm }. The call's own setting wins, then the episode's stored one; nothing
 *  stored is 1 (an old episode keeps its stored 1.3). tempo and targetWpm together are an error. */
export function resolveTempo({ tempo = null, targetWpm = null, stored = null } = {}) {
	if (given(tempo) && given(targetWpm)) throw new Error("Give tempo or targetWpm, not both.");
	if (given(targetWpm)) {
		const n = Number(targetWpm);
		if (!(n >= 60 && n <= 400)) throw new Error(`targetWpm ${targetWpm} is out of range (60 to 400 words per minute).`);
		return { targetWpm: n };
	}
	if (given(tempo)) return { tempo: parseTempo(tempo) };
	if (given(stored?.targetWpm) && Number(stored.targetWpm) > 0) return { targetWpm: Number(stored.targetWpm) };
	return { tempo: given(stored?.tempo) && Number.isFinite(Number(stored.tempo)) ? Number(stored.tempo) : 1 };
}

/** The tempo that brings a take of `wordCount` words lasting `rawSec` to `targetWpm`, kept between 0.9 and 1.4. */
export function tempoForWpm(targetWpm, wordCount, rawSec) {
	const rawWpm = rawSec > 0 ? (wordCount / rawSec) * 60 : 0;
	if (!(rawWpm > 0)) return 1;
	return Number(Math.max(WPM_MIN_TEMPO, Math.min(WPM_MAX_TEMPO, targetWpm / rawWpm)).toFixed(3));
}

export const wordsPerMinute = (wordCount, sec) => (sec > 0 ? Math.round((wordCount / sec) * 60) : 0);

/** The original take at `tempo`: writes wavOut from rawFile and moves the original words' times by the real length ratio. */
export function retimeVoice({ rawFile, rawWords, rawSec, tempo, wavOut, fps, transcode, probe }) {
	transcode(rawFile, wavOut, tempo);
	const durationSec = probe(wavOut);
	const ratio = rawSec > 0 && durationSec > 0 ? durationSec / rawSec : 1 / tempo;
	const words = rawWords.map((w) => {
		const s = Number((w.s * ratio).toFixed(3)), e = Number(Math.max(s + 0.04, w.e * ratio).toFixed(3));
		return { ...w, s, e, fs: Math.round(s * fps), fe: Math.max(Math.round(s * fps) + 1, Math.round(e * fps)) };
	});
	return { words, durationSec };
}
