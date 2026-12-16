// How long a video is meant to be, and what that changes. Two formats: "short" (15-60 s, the default: 6-10 short
// sentences, 2-4 sets) and "long" (a few minutes to a quarter of an hour: acts, many sets, many cuts). The episode keeps
// `format` and `targetSec`; the planner, the pace audit and the director's prompts read the profile built here.
// Words a second of the voice as made, before any speed: 3.5 is the median of 70 narrations voiced through :8005 (words.json
// count / voice duration × its tempo, measured 2026-12-16 on episodes/*; range 2.8 to 4.4). The old 2.7 was a writing figure
// tied to a ×1.3 speed. With no speed asked (voice-tempo.mjs) the budget is this; a speed multiplies it.
const RAW_WORDS_PER_SEC = 3.5;
export const spokenWordsPerSec = (tempo = 1) => Number((RAW_WORDS_PER_SEC * (Number(tempo) > 0 ? Number(tempo) : 1)).toFixed(2));
const DEFAULT_LONG_SEC = 360;
const MAX_TARGET_SEC = 1800;
const LONG_FROM_SEC = 120; // a target above this is long form

/** The What If seven-beat formula (what-if-animation/references/formula.md), with each beat's share of the running time. */
const BEATS = Object.freeze([
	{ n: 1, key: "cold-open", label: "Cold open", share: 0.05, brief: "en pleine action : un flash-forward vers le climax, ou trois ou quatre démonstrations rapides du pouvoir (le mot du pouvoir est dit à chaque fois)" },
	{ n: 2, key: "premise", label: "Prémisse et règles", share: 0.1, brief: "ce qui a changé cette nuit et les règles qui vont avec (la carte titre « Et si… » tombe ici)" },
	{ n: 3, key: "fun", label: "La partie amusante", share: 0.25, brief: "des victoires qui montent d'un cran dans la vie de tous les jours : petit et égoïste, puis utile, puis un peu inquiétant" },
	{ n: 4, key: "cost", label: "La partie moins amusante", share: 0.25, brief: "le coût : une vraie science, des vrais chiffres tissés dans l'histoire (au moins un fait vérifié et sourcé, suivi de « C'est réel. »)" },
	{ n: 5, key: "notices", label: "Quelqu'un de puissant remarque", share: 0.12, brief: "un homme en costume, des cambrioleurs, un gouvernement : la menace prend un visage" },
	{ n: 6, key: "choice", label: "Un choix moral", share: 0.15, brief: "une famille en jeu (souvent la petite sœur) : le héros doit choisir" },
	{ n: 7, key: "cliffhanger", label: "Cliffhanger", share: 0.08, brief: "jamais une résolution : une menace ou une question ouverte (« Partie 1 sur 2 », « et vous, qu'auriez-vous fait ? »)" },
]);

const round5 = (n) => Math.max(5, Math.round(n / 5) * 5);

/** { format, targetSec } from what a caller gave: a target over 2 minutes is long, "long" alone means 6 minutes, nothing means short. */
export function normalizeLength({ format = null, targetSec = null } = {}) {
	const asked = Number(targetSec);
	const hasTarget = targetSec !== null && targetSec !== undefined && targetSec !== "" && Number.isFinite(asked) && asked > 0;
	if (hasTarget) {
		const sec = Math.min(MAX_TARGET_SEC, Math.max(5, Math.round(asked)));
		return { format: sec > LONG_FROM_SEC ? "long" : "short", targetSec: sec };
	}
	if (String(format ?? "").toLowerCase() === "long") return { format: "long", targetSec: DEFAULT_LONG_SEC };
	return { format: "short", targetSec: null };
}

/** The numbers the planner and the audit scale with: opening window and pace, median shot, the hold that warns, the act count. */
export function lengthProfile(source) {
	const { format, targetSec } = normalizeLength(source ?? {});
	const long = format === "long";
	return {
		long, format, targetSec,
		openingSec: long ? 90 : 15, openingMinCutsPerMin: long ? 27 : 24,
		medianTargetSec: long ? 2.7 : null,
		holdWarnSec: long ? 12 : 4, // beyond this a shot warns; in long form 4 to 12 s are holds, fine with action inside
		minActCutsPerMin: long ? 18 : null,
		actHint: long && targetSec ? Math.max(7, Math.min(14, Math.round(targetSec / 60) + 2)) : null,
	};
}

/** What the script must weigh, beat by beat, for a target length: seconds and words (spokenWordsPerSec at that tempo). */
export function beatBudget(targetSec, tempo = 1) {
	const total = Math.max(1, Number(targetSec) || DEFAULT_LONG_SEC);
	return BEATS.map((beat) => ({ ...beat, sec: round5(total * beat.share), words: Math.round(total * beat.share * spokenWordsPerSec(tempo) / 10) * 10 }));
}

export const targetWords = (targetSec, tempo = 1) => Math.round((Number(targetSec) || DEFAULT_LONG_SEC) * spokenWordsPerSec(tempo) / 10) * 10;
