// Two more visual warnings of video_plan (lot V3b, 18/12, advice only): a set where two cast members each have a shot but
// no shot shows them together, and a group or third-party reaction the voice tells on a shot that shows only one person.
// Who a shot shows: its subject, its present list, the names in faces and says (a tight CU / ECU shows one face only).
import { castKey } from "./cast.mjs";
import { normalizeSizeKey } from "./framing.mjs";

const plain = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
const list = (items, max = 4) => (items.length > max ? `${items.slice(0, max).join(", ")} +${items.length - max}` : items.join(", "));
const label = (seg) => `${seg.id} (${seg.shot})`;
const SHOULDER = /shoulder|epaule|\bots\b/;
const GROUP_NAME = /\s(?:et|and|&)\s|,|^(?:\S+\s+){3,}\S+$/i; // a subject that lists people or runs past four words
// the keywords of a reaction told by the voice (French and English, accents stripped): the group, the third party, the laugh
const REACTION = /\b(rit|rient|rire|rigol\w*|eclat\w* de rire|se moqu\w*|moquer|applaudi\w*|silence|se retourn\w*|tout le monde|la classe|les eleves|les collegues|la salle|la foule|laugh\w*|giggl\w*|mock\w*|applau\w*|clap\w*|silent|everyone|everybody|the class|the students|the crowd|the room|coworkers|colleagues|turn(?:s|ed)? around)\b/;

/** The cast names a scene shot shows: [castKey, name] pairs from subject, present, faces and says. */
function shownNames(shot) {
	const out = new Map();
	for (const n of [shot?.subject, ...(Array.isArray(shot?.present) ? shot.present : []), ...Object.keys(shot?.faces ?? {}), ...Object.keys(shot?.says ?? {})]) {
		const k = castKey(n);
		if (k && !out.has(k)) out.set(k, String(n));
	}
	return out;
}
// a shot that frames more than one face: not a CU / ECU / MCU, unless it is over the shoulder
const framesTwo = (seg, shot) => !["ECU", "CU", "MCU"].includes(normalizeSizeKey(seg.size)) || SHOULDER.test(plain(`${seg.view} ${shot?.view}`));

/** Per set: each pair of cast members with a shot of their own and no shot of that set showing both. One line. */
export function twoShotAdvice(scene, shots, words) {
	const bySet = new Map();
	for (const seg of scene) {
		const shot = shots.get(seg.shot), entry = bySet.get(seg.set) ?? bySet.set(seg.set, { names: new Map(), together: [] }).get(seg.set);
		const subject = castKey(shot.subject);
		if (subject && !GROUP_NAME.test(String(shot.subject))) entry.names.set(subject, shot.subject); // "Deux amis et une mère" names several people, not one
		for (const i of seg.words ?? []) { const w = words[i]; if (w?.kind === "dialogue" && w.who && castKey(w.who)) entry.names.set(castKey(w.who), w.who); }
		if (framesTwo(seg, shot)) entry.together.push(new Set(shownNames(shot).keys()));
	}
	const missing = [];
	for (const [set, { names, together }] of bySet) {
		const keys = [...names.keys()];
		for (let a = 0; a < keys.length; a++) for (let b = a + 1; b < keys.length; b++) {
			if (!together.some((s) => s.has(keys[a]) && s.has(keys[b]))) missing.push(`"${set}": ${names.get(keys[a])} + ${names.get(keys[b])}`);
		}
	}
	return missing.length ? [`Two-shot: no shot shows these characters together in the same set (${list(missing)}). Add a wide or an over-the-shoulder shot at the entry of the second one (present: ["<A>", "<B>"], size WS or MWS, or view over-the-shoulder).`] : [];
}

/** A group or third-party reaction told by the voice on a shot that shows one person, with no cutaway beside it. One line. */
export function reactionAdvice(scene, segments, shots, words) {
	const hit = [];
	for (const seg of scene) {
		const shot = shots.get(seg.shot), shown = shownNames(shot);
		const text = plain((seg.words ?? []).map((i) => words[i]?.w ?? "").join(" "));
		if (!REACTION.test(text) || shown.size > 1) continue;
		const at = segments.indexOf(seg), main = castKey(shot.subject);
		const cutaway = [segments[at - 1], segments[at + 1]].some((n) => n && (!shots.has(n.shot) || !castKey(shots.get(n.shot).subject) || castKey(shots.get(n.shot).subject) !== main || shownNames(shots.get(n.shot)).size > 1));
		if (!cutaway) hit.push(seg);
	}
	return hit.length ? [`Reaction: the voice tells a reaction of a group or of someone else (${list(hit.map(label))}) and the shot shows only ${shownNames(shots.get(hit[0].shot)).values().next().value ?? "the main character"}, with no cutaway beside it. Cut to those who react (a student who laughs, the room: kind "broll" or a scene shot of another subject) and give the cutaway its sound (laugh, applause, silence). Keywords only (rit, rigole, se moque, applaudit, silence, la classe, les élèves, tout le monde, laughs, applauds, the class, the room, everyone...): a reaction told in other words is not seen.`] : [];
}
