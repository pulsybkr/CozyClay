// The shot judge: TypeSafe's Jev (a fast "System One" model that answers typed questions about a picture with
// probabilities) reads each shot's still and says whether it shows a real problem: a body in the foreground hiding the
// view, a subject cut or too close, a subject seen from behind, a mostly empty frame. ~0.4 s a picture, all in
// parallel, and the pictures never enter the Studio agent's context: the director gets sentences back.
// Off without TYPESAFE_API_KEY (environment or the repository's .env), or with COZYCLAY_JUDGE=off: judgeStills answers
// { available: false }.
// The questions and thresholds were measured on a real episode's 11 stills (docs: https://docs.typesafe.ai).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ENDPOINT = "https://api.typesafe.ai/v1/systemone";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TIMEOUT_MS = 20_000;
/** At or above: the shot gets a correction. Between REVIEW and FIX: a note only. */
const JUDGE_FIX = 0.8;
const JUDGE_REVIEW = 0.65;
const KIND_SURE = 0.4;
const UNREADABLE = 1.2; // readability score (0-4) under which the shot is redone whatever the problem is

// Without it the model reads the box figures' two-line faces as no face at all (measured: much worse answers).
const STYLE = "Stylized 3D animation: characters are simple blocky mannequins made of boxes; a face is two short dark lines on the front of the box head.";
// The decor question's own wording (the shot verdicts above were measured with STYLE alone: one more clause there made
// them stricter, flagging a back three-quarter the plan asked for).
const DECOR_STYLE = `${STYLE} Furniture and props are simple stylized shapes.`;

const QUESTIONS = {
	problem: {
		type: "choice",
		instructions: "Following `style`, what is the main problem of `frame` as a film shot?",
		criteria: {
			none: "No real problem: the acting character and the action are clearly visible",
			foreground_blocker: "A body, head or object very close to the camera covers a big part of the frame",
			subject_too_close: "The subject is so close or so cut by the frame edges that we cannot tell what it does",
			turned_away: "The acting character shows its back or the side of its head instead of its face",
			empty: "Most of the frame is a bare wall, floor or empty space",
		},
	},
	any_problem: { type: "noul", instructions: "Following `style`, `frame` has at least one of these problems: a foreground body covering the view, a subject cut or too close, a subject seen from behind, or mostly empty space." },
	readability: { type: "score", instructions: "Following `style`, how clearly does `frame` show who is acting and what they are doing?", criteria: ["Unreadable", "Poor", "Acceptable", "Good", "Excellent"] },
};

// A B-roll or insert shot is judged on its focus (a place, an object), not on a character: the focus is read to the model.
const FOCUS_QUESTIONS = {
	problem: {
		type: "choice",
		instructions: "Following `style`, `frame` is a cutaway shot meant to show `focus`. What is its main problem as a film shot?",
		criteria: {
			none: "No real problem: `focus` is clearly visible and well framed",
			foreground_blocker: "A body or object very close to the camera covers a big part of the frame",
			lost: "`focus` is tiny, far away or hard to find in the frame",
			cut: "`focus` is cut by the frame edges so that we cannot tell what it is",
			empty: "Most of the frame is bare sky, floor, a wall or a void with nothing to look at",
		},
	},
	any_problem: { type: "noul", instructions: "Following `style`, `frame` does not show `focus` well: it is hidden, lost, cut by the edges, or the frame is mostly bare." },
	readability: { type: "score", instructions: "Following `style`, how clearly and attractively does `frame` show `focus`?", criteria: ["Unreadable", "Poor", "Acceptable", "Good", "Excellent"] },
};

const FOCUS_PROBLEM_FR = {
	foreground_blocker: "un corps ou un objet tout près de la caméra cache une grande partie de l'image : change d'angle ou de côté pour dégager le focus",
	lost: "le focus est trop petit ou trop loin dans l'image : rapproche la caméra ou serre la focale",
	cut: "le focus est coupé par le cadre : recule, ou recentre-le",
	empty: "l'image montre surtout du ciel nu, le sol ou un mur : recadre sur le focus, ou ajoute-lui de quoi regarder autour",
};

const PROBLEM_FR = {
	foreground_blocker: "un corps ou un objet tout près de la caméra cache une grande partie de l'image : change d'angle ou de côté pour dégager le sujet",
	subject_too_close: "le sujet est trop près ou trop coupé par le cadre : on ne comprend pas ce qu'il fait ; recule ou élargis",
	turned_away: "le personnage qui agit est vu de dos ou de profil : place la caméra du côté de son visage",
	empty: "l'image montre surtout un mur, le sol ou du vide : recadre sur l'action",
};

function readKey(env = process.env) {
	if (env.COZYCLAY_JUDGE === "off") return null;
	if (env.TYPESAFE_API_KEY) return env.TYPESAFE_API_KEY.trim();
	const file = join(REPO_ROOT, ".env");
	if (!existsSync(file)) return null;
	const line = readFileSync(file, "utf8").split("\n").find((row) => /^\s*TYPESAFE_API_KEY\s*=/.test(row));
	const value = line?.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
	return value || null;
}

/** Where video_check_shots keeps a set's last check (the director's gate reads it). */
export const checksFile = (paths, sceneId) => join(paths.outDir, "checks", `${sceneId}.json`);

/** One picture, one set of questions: Jev's whole answer ({ model, answers }). */
async function ask(id, png, questions, { key, fetchImpl, style = STYLE, focus = null }) {
	const ref = `${id}-frame`;
	const res = await fetchImpl(ENDPOINT, {
		method: "POST",
		headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "TypeSafe-Danger-Zone-Images": "true" },
		body: JSON.stringify({ model: "jev-latest", state: { style, frame: ref, ...(focus ? { focus } : {}) }, assets: { [ref]: { type: "image", format: "png", data_base64: png.toString("base64") } }, questions }),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(`Jev ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
	return data;
}

async function judgeOne(id, png, options) {
	const data = await ask(id, png, options.focus ? FOCUS_QUESTIONS : QUESTIONS, options);
	const a = data.answers ?? {};
	return {
		problem: a.problem?.choice ?? "none",
		confidence: Number(a.problem?.confidence ?? 0),
		anyProblem: Number(a.any_problem?.noul ?? 0),
		readability: Number(a.readability?.score ?? 2),
		...(options.focus ? { focus: true } : {}),
		model: data.model ?? null,
	};
}

/**
 * judgeStills([{ id, png, focus? }]) -> { available, model?, verdicts: { [id]: { problem, confidence, anyProblem, readability } | { error } } }
 * PNG buffers between 280 and 1568 px a side (a 9:16 still at half size, 540x960, fits).
 */
export async function judgeStills(frames, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
	const key = readKey(env);
	if (!key) return { available: false, verdicts: {} };
	const settled = await Promise.allSettled(frames.map(({ id, png, focus }) => judgeOne(id, png, { key, fetchImpl, focus })));
	const verdicts = {};
	settled.forEach((outcome, i) => { verdicts[frames[i].id] = outcome.status === "fulfilled" ? outcome.value : { error: outcome.reason?.message || String(outcome.reason) }; });
	return { available: true, model: Object.values(verdicts).find((v) => v.model)?.model ?? null, verdicts };
}

// How furnished the set looks on its widest shots, the characters aside. Measured on two runs of one episode: the
// richer sets averaged 2.1, the barer ones 1.7, and the two shots a viewer would call bare scored 1.0 and 1.5 with
// "bare" at 0.80 and 0.75; a small bathroom of the richer run stayed under the line (1.55, 0.68).
const RICHNESS_QUESTIONS = {
	richness: { type: "score", instructions: "Following `style`, how furnished, detailed and lived-in does the place in `frame` look (furniture, props, decorations, textures), ignoring the characters?", criteria: ["Bare: empty walls and floor, almost nothing", "Sparse: a few pieces of furniture, little detail", "Furnished: the main furniture is there", "Detailed: furniture plus several props and decorations", "Rich: a lived-in place full of meaningful details"] },
	bare: { type: "noul", instructions: "Following `style`, the place in `frame` looks bare or unfinished: large empty walls or floor areas with no furniture, props or decoration." },
};
// An open-air place is furnished by buildings, trees, props and its ground, not by furniture and walls.
const OPEN_RICHNESS_QUESTIONS = {
	richness: { type: "score", instructions: "Following `style`, how detailed and lived-in does the outdoor place in `frame` look (buildings, trees, props, ground, sky, depth), ignoring the characters?", criteria: ["Bare: a flat ground and an empty sky, almost nothing", "Sparse: a few objects, little depth", "Furnished: the main elements of the place are there", "Detailed: several kinds of elements at several distances", "Rich: a lived-in place with foreground, middle ground and background details"] },
	bare: { type: "noul", instructions: "Following `style`, the outdoor place in `frame` looks bare or unfinished: large flat empty ground or sky, a visible edge of the ground, or no buildings, trees or props at several distances." },
};
const BARE = 0.7;
const POOR = 1.3;

/** judgeRichness([{ id, png }]) -> { available, verdicts: { [id]: { richness, bare } | { error } } } */
export async function judgeRichness(frames, { env = process.env, fetchImpl = globalThis.fetch, open = false } = {}) {
	const key = readKey(env);
	if (!key) return { available: false, verdicts: {} };
	const settled = await Promise.allSettled(frames.map(({ id, png }) => ask(id, png, open ? OPEN_RICHNESS_QUESTIONS : RICHNESS_QUESTIONS, { key, fetchImpl, style: DECOR_STYLE })));
	const verdicts = {};
	settled.forEach((outcome, i) => {
		const a = outcome.value?.answers ?? {};
		verdicts[frames[i].id] = outcome.status === "fulfilled" ? { richness: Number(a.richness?.score ?? 2), bare: Number(a.bare?.noul ?? 0) } : { error: outcome.reason?.message || String(outcome.reason) };
	});
	return { available: true, verdicts };
}

/** The set looks bare on one of its widest shots: a sentence for the build correction, or none. */
export function richnessIssues(verdicts, { open = false } = {}) {
	const how = open
		? "ajoute des éléments à plusieurs distances là où ce plan regarde (bâtiments, arbres, haies, mobilier urbain, véhicules, détails au premier plan : asset_library_search avec preview: true), vérifie que le bord du sol n'apparaît pas, et varie hauteurs et écarts"
		: "ajoute des meubles et des accessoires reconnaissables de la bibliothèque (asset_library_search avec preview: true) là où ce plan regarde, et habille les murs";
	return Object.entries(verdicts ?? {}).filter(([, v]) => v && !v.error && (v.bare >= BARE || v.richness < POOR))
		.map(([id, v]) => `le lieu paraît nu sur le plan ${id} (richesse ${v.richness.toFixed(1)}/4, « vide » ${Math.round(v.bare * 100)} %) : ${how}`);
}

/** What the director sends back (fix) and what it only keeps (notes), as French sentences per shot. */
export function verdictIssues(verdicts) {
	const fix = [], notes = [];
	for (const [id, v] of Object.entries(verdicts ?? {})) {
		if (!v || v.error) continue;
		// The kind of problem is only named when the judge is sure of it (measured: an unreadable close-up got "empty" at 0.15).
		const what = (v.confidence >= KIND_SURE && (v.focus ? FOCUS_PROBLEM_FR : PROBLEM_FR)[v.problem]) || (v.focus ? "le focus se lit mal dans ce plan de coupe : recadre-le" : "le plan se lit mal : on ne voit pas clairement qui agit ni ce qu'il fait ; recadre");
		const line = `${id} : ${what} (juge : ${Math.round(v.anyProblem * 100)} %, lisibilité ${v.readability.toFixed(1)}/4)`;
		if (v.anyProblem >= JUDGE_FIX || v.readability < UNREADABLE) fix.push(line);
		else if (v.anyProblem >= JUDGE_REVIEW && v.problem !== "none") notes.push(line);
	}
	return { fix, notes };
}
