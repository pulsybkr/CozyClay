// shots[].changes: [{ object, becomes, at? }]: a thing of the set changes into another (a glass into a broken glass, a door
// into an open door, a dry floor into a puddle), the two being two objects of the set. Before `at` (a cue of edit.at inside the
// shot: "S3+6", a word, "f:96", "s:4.2"; by default the start of the shot) `object` is shown and `becomes` hidden, in this
// shot and in the shots before it in the same set; from `at`, the other way round, in this shot and the shots after it, up to
// another change of them. planChanges reads the plan's list (the shape, no set needed); resolveChanges, once the cues are
// known, turns each name into the id of the object of the shot's set (the exact name or id wins, as for props and focus) and
// says how many frames into the shot the change falls (offset); presence.mjs reads the result as gone / appears (offset 0)
// or as a cut inside the shot, so the vis track of each object (presence-vis.mjs) is hidden or shown from that frame.
import { existsSync, readFileSync } from "node:fs";
import { resolveFocus } from "./focus.mjs";

const MAX_CHANGES = 6, MAX_CHARS = 60;
const fold = (text) => String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** { changes: [{ object, becomes, at? }] } for a planned shot (trimmed), {} when it declares none; throws on any other shape. */
export function planChanges(def) {
	if (def?.changes === undefined || def.changes === null) return {};
	const list = def.changes, name = (v) => typeof v === "string" && v.trim().length > 0 && v.trim().length <= MAX_CHARS;
	const cue = (v) => v === undefined || (typeof v === "string" && v.trim().length > 0) || (typeof v === "number" && Number.isFinite(v) && v >= 0);
	if (!Array.isArray(list) || list.length > MAX_CHANGES || !list.every((c) => c && typeof c === "object" && name(c.object) && name(c.becomes) && fold(c.object) !== fold(c.becomes) && cue(c.at))) {
		throw new Error(`Shot "${def.id}": changes must be a list of up to ${MAX_CHANGES} { object, becomes, at? }, two different object names of the set of up to ${MAX_CHARS} characters ([{ "object": "vase", "becomes": "vase brisé" }]) and at, if any, a cue of edit.at inside the shot ("S3+6", a word, "f:96", "s:4.2"); got ${JSON.stringify(list)}.`);
	}
	return list.length ? { changes: list.map((c) => ({ object: c.object.trim(), becomes: c.becomes.trim(), ...(c.at !== undefined ? { at: c.at } : {}) })) } : {};
}

/** { object } | { error } : the object of a scene a plan names, by id, by its exact name, else by the words of the focus rule (one object only). */
export function findChangeObject(scene, wanted) {
	const rows = (scene.objects ?? []).filter((o) => o?.id), key = fold(wanted);
	const exact = rows.find((o) => o.id === wanted) ?? rows.find((o) => fold(o.id) === key) ?? rows.find((o) => fold(o.name) === key);
	if (exact) return { object: exact };
	const found = new Set(rows.map((o) => o.id)), close = (resolveFocus(scene, { focus: wanted }).objects ?? []).filter((o) => found.has(o.id));
	if (close.length === 1) return { object: close[0] };
	const list = (close.length ? close : rows).slice(0, 8).map((o) => `"${o.name || o.id}"`).join(", ");
	return { error: close.length ? `"${wanted}" names ${close.length} objects (${list}): give the exact name or the id of one` : `no object of the set is named "${wanted}" (objects: ${list}${rows.length > 8 ? ", ..." : ""}): add it to the set under that name (video_dress_set) or use its exact name or id` };
}

const sceneOf = (scenes, set, name) => scenes.find((sc) => sc.id === `set-${set}` || sc.id === set) ?? scenes.find((sc) => sc.name === (name || set));

/**
 * resolveChanges({ shots, segments, sets, projectFile, resolveAt }): for each planned shot with changes, replaces the names
 * with ids when the project holds the shot's set with objects, and adds offset (frames into the shot) when the change falls
 * after its start; throws when `at` is not inside the shot or a name is not an object of the built set. Mutates the shots.
 * resolveAt(cue, segment) -> the frame of an `at` for the shot's first segment.
 */
export function resolveChanges({ shots, segments, sets = {}, projectFile, resolveAt }) {
	const todo = shots.filter((s) => s.changes?.length);
	if (!todo.length) return;
	const scenes = existsSync(projectFile) ? JSON.parse(readFileSync(projectFile, "utf8")).scenes?.scenes ?? [] : [];
	for (const shot of todo) {
		const seg = segments.find((g) => g.shot === shot.id), scene = sceneOf(scenes, shot.set, sets[shot.set]?.name), built = (scene?.objects ?? []).length > 0;
		shot.changes = shot.changes.map((c) => {
			const frame = c.at === undefined ? seg.startFrame : resolveAt(c.at, seg);
			if (frame < seg.startFrame || frame >= seg.endFrame) throw new Error(`Shot "${shot.id}": changes at ${JSON.stringify(c.at)} falls at frame ${frame}, outside the shot (frames ${seg.startFrame}-${seg.endFrame - 1}): give a cue inside it ("${shot.id}+6", a word it says, "f:<frame>").`);
			const [from, to] = [c.object, c.becomes].map((n) => (built ? findChangeObject(scene, n) : { object: { id: n } }));
			for (const [r, n] of [[from, c.object], [to, c.becomes]]) if (r.error) throw new Error(`Shot "${shot.id}": changes ${n === c.object ? "object" : "becomes"}: ${r.error}.`);
			return { object: from.object.id, becomes: to.object.id, ...(c.at !== undefined ? { at: c.at } : {}), ...(frame > seg.startFrame ? { offset: frame - seg.startFrame } : {}) };
		});
	}
}
