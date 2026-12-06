// What a planned shot is for. "scene" (the default): a cast member (subject) does a visible action. "broll": a shot of a
// place or an ambience where no character is the point (an establishing shot, a street, the sky, an empty room, a
// cutaway, a transition between two places). "insert": a big close-up of one object or detail (a phone screen, a cup, a
// door handle). B-roll and inserts carry a `focus` (what the camera frames) instead of a subject, need no faces and no
// animated character; their camera is seeded on the focus (focus.mjs). Any other kind (a later layer's own) is kept
// as written and treated like B-roll: it asks for no cast member.

const ALIASES = { "b-roll": "broll", b_roll: "broll", broll: "broll", cutaway: "broll", establishing: "broll", detail: "insert", insert: "insert", scene: "scene" };

/** The kind a plan's shot definition declares: "scene" when absent, an alias (b-roll, cutaway, detail...) resolved, an unknown identifier kept. */
export function normalizeKind(value) {
	const raw = String(value ?? "").trim().toLowerCase();
	if (!raw) return "scene";
	if (Object.hasOwn(ALIASES, raw)) return ALIASES[raw];
	return /^[a-z][a-z0-9-]*$/.test(raw) ? raw : "scene";
}

const shotKind = (shot) => normalizeKind(shot?.kind);
/** True for a shot a cast member plays (subject, action, faces, animation). */
export const isCharacterShot = (shot) => shotKind(shot) === "scene";
/** True for the two kinds that frame a place or an object (they need a focus). */
export const isFocusShot = (shot) => ["broll", "insert"].includes(shotKind(shot));

/** The plan fields a shot definition adds beyond a scene shot's: kind (only when not "scene"), focus, an explicit focusAt point and focusSize (metres). */
export function kindFields(def) {
	const kind = shotKind(def), out = {};
	if (kind !== "scene") out.kind = kind;
	const focus = typeof def?.focus === "string" ? def.focus.trim() : "";
	if (focus) out.focus = focus;
	const at = def?.focusAt;
	const num = (value) => (value === null || value === undefined || value === "" ? NaN : Number(value));
	if (at && Number.isFinite(num(at.x)) && Number.isFinite(num(at.z))) {
		out.focusAt = { x: Number(at.x), y: Number.isFinite(num(at.y)) ? Number(at.y) : 1, z: Number(at.z) };
	}
	if (Number.isFinite(Number(def?.focusSize)) && Number(def.focusSize) > 0) out.focusSize = Number(def.focusSize);
	return out;
}

/** The words that stand for a shot's subject in a message or a label: the cast member and action, or the focus. */
export function shotWhat(shot) {
	if (isCharacterShot(shot)) return `${shot.subject || "?"} : ${shot.action || "?"}`;
	const label = shotKind(shot) === "insert" ? "plan d'insert" : "plan de coupe";
	return `${label} sur ${shot.focus || "?"}${shot.action ? ` : ${shot.action}` : ""}`;
}

const MIN_SHOTS_FOR_BROLL = 8;

/** What the plan still lacks for its B-roll: a focus for each cutaway or insert, and some of them in a video that has many shots. */
export function kindIssues(timeline) {
	const shots = timeline?.shots ?? [], issues = [];
	for (const shot of shots) {
		if (isFocusShot(shot) && !shot.focus && !shot.focusAt) issues.push(`${shot.id} est un plan de ${shotKind(shot) === "insert" ? "insert" : "coupe"} sans focus : dis ce que la caméra cadre (shots[].focus : un objet ou un lieu du décor)`);
	}
	if (shots.length >= MIN_SHOTS_FOR_BROLL && !shots.some((shot) => !isCharacterShot(shot))) {
		issues.push(`aucun plan de coupe dans ${shots.length} plans : ajoute des plans kind: "broll" (le lieu avant l'action, un extérieur, une transition) et kind: "insert" (un objet en très gros plan) pour le rythme et le souffle`);
	}
	return issues;
}
