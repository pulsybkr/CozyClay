// Advice, never blocking, for an object of a changed state seen before the shot that causes it (audit of 2026-12-11: a puddle
// and a broken lock from the first shot, foam before the pouring, snow before the storm). Two readings of a set's shots in
// edit order, read from timeline.json and the built scene, nothing drawn:
//   - an object the plan declares as an "after" state (the becomes of shots[].changes, or an appears) that an earlier shot of the
//     set frames (its focus, its props) or tells in its action: its vis track hides it before its shot, but the picture of that
//     earlier shot names it, so the shot or the cause is misplaced;
//   - an object of the scene with a state in its name (renversé, cassé, flaque, ouvert, allumé, broken, spilled, puddle, open, a lamp lit,
//     ...) that no change, appears or gone of the plan handles: visible from the first shot of the set, and the shot whose action
//     tells it, if one does, comes later.
// Each line says what to write: changes on the shot that causes it, or gone until that shot and appears on it.
// stateIssues also says, as a fix, a changes name that is no object of the built set (the plan could not check it before the set was built).
import { findChangeObject } from "./shot-changes.mjs";

const fold = (text) => String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const STATE = /\b(renvers\w*|cass[eé]e?s?|bris[eé]e?s?|d[eé]chir[eé]e?s?|[eé]clat[eé]e?s?|fissur[eé]e?s?|flaques?|taches?|ouvert[e]?s?|allum[eé]e?s?|broken|spilled?|spilt|puddles?|opened|open|cracked|torn|shattered|smashed|burning|turned on|(?:lamp|lantern|candle|torch|screen|tv|neon|bulb|fire) lit|lit (?:lamp|lantern|candle|torch|screen|tv|neon|bulb|fire))\b/;
const STOP = new Set(["avec", "dans", "pour", "sans", "sous", "sur", "the", "and", "with", "from", "this", "that"]);
const split = (text) => fold(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w));
const words = (text) => { const own = split(text).filter((w) => !STATE.test(w)); return own.length ? own : split(text); }; // the words that tell what it is, else the state's own
const tellsOf = (shot) => fold([shot.action, shot.focus, ...(shot.props ?? [])].join(" "));
const frames = (shot) => fold([shot.focus, ...(shot.props ?? [])].join(" "));
const isState = (o) => { const name = fold(o.name).trim(); return STATE.test(name) && (name.split(/\s+/).length > 1 || name !== "open"); }; // a lone "Open" is a sign, a lone "Lit" a bed
const sceneOf = (scenes, timeline, set) => scenes.find((sc) => sc.id === `set-${set}` || sc.id === set) ?? scenes.find((sc) => sc.name === (timeline.sets?.[set]?.name || set));
const quoted = (names) => names.map((n) => `« ${n} »`).join(", ");

/**
 * stateIssues(timeline, scenes, { set }?) -> { fix: [], notes: [] } (French lines): fix for a changes name that no object of the
 * built set answers to, notes for an object of a state visible before the shot that causes it.
 */
export function stateIssues(timeline, scenes = [], { set = null } = {}) {
	const fix = [], notes = [], target = set ? String(set).replace(/^set-/, "") : null;
	for (const setId of [...new Set((timeline?.shots ?? []).map((s) => s.set))].filter((s) => !target || s === target)) {
		const scene = sceneOf(scenes, timeline, setId), shots = (timeline.shots ?? []).filter((s) => s.set === setId);
		if (!scene || !(scene.objects ?? []).length || shots.length < 2) continue;
		const rows = (scene.objects ?? []).filter((o) => o?.id && !o.hidden), nameOf = (key) => rows.find((o) => o.id === key || fold(o.name) === fold(key))?.name ?? key;
		const handled = new Set(), cause = new Map(); // the objects the plan handles, and the first shot that shows each as an "after"
		shots.forEach((shot, i) => {
			for (const c of shot.changes ?? []) {
				for (const n of [c.object, c.becomes]) { const r = findChangeObject(scene, n); if (r.error) fix.push(`${shot.id} : changes « ${n} » : ${r.error}`); else handled.add(r.object.id); }
				const r = findChangeObject(scene, c.becomes);
				if (r.object && !cause.has(r.object.id)) cause.set(r.object.id, { i, shot, how: `changes sur ${shot.id}` });
			}
			for (const n of shot.appears ?? []) { const r = findChangeObject(scene, n); if (r.object) { handled.add(r.object.id); if (!cause.has(r.object.id)) cause.set(r.object.id, { i, shot, how: `appears sur ${shot.id}` }); } }
			for (const n of shot.gone ?? []) { const r = findChangeObject(scene, n); if (r.object) handled.add(r.object.id); }
		});
		for (const [id, { i, shot, how }] of cause) {
			const name = nameOf(id), keys = words(name), early = shots.slice(0, i).find((s) => keys.some((w) => frames(s).includes(w)));
			if (early) notes.push(`${early.id} : « ${name} » est cadré ou tenu dans ${early.id}, avant ${shot.id} qui le fait apparaître (${how}) : cadre l'objet d'avant dans ${early.id}, ou déplace la cause (conseil, jamais bloquant)`);
		}
		const loose = rows.filter((o) => isState(o) && !handled.has(o.id) && o.renderer !== "light");
		for (const o of loose) {
			const keys = words(o.name), at = keys.length ? shots.findIndex((s, i) => i > 0 && keys.some((w) => tellsOf(s).includes(w))) : -1;
			if (at > 0) notes.push(`${shots[0].id} : « ${o.name} » est un état « après » visible dès ${shots[0].id}, avant ${shots[at].id} qui le cause : écris changes: [{ object: "<l'objet d'avant>", becomes: "${o.name}" }] sur ${shots[at].id}, ou gone: ["${o.name}"] jusqu'à ${shots[at].id} puis appears: ["${o.name}"] sur ${shots[at].id} (conseil, jamais bloquant)`);
		}
		const unplaced = loose.filter((o) => !words(o.name).length || shots.findIndex((s, i) => i > 0 && words(o.name).some((w) => tellsOf(s).includes(w))) < 0);
		if (unplaced.length) notes.push(`${shots[0].id} : ${quoted(unplaced.map((o) => o.name))} ${unplaced.length > 1 ? "sont des états" : "est un état"} « après » (cassé, renversé, ouvert, flaque, allumé...) visible${unplaced.length > 1 ? "s" : ""} dès le premier plan du décor : ${unplaced.length > 1 ? "s'ils ne doivent" : "s'il ne doit"} exister qu'après son événement, déclare changes: [{ object, becomes }] sur le plan qui le cause, ou gone jusqu'à ce plan puis appears sur celui-là (conseil, jamais bloquant)`);
	}
	return { fix, notes };
}
