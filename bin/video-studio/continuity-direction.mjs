// Plan-time continuity only. The installed camera and actual screen positions
// are checked later by axis-check. Never change a take or move an edit here.
import { castKey } from "./cast.mjs";
import { normalizeViewKey } from "./framing.mjs";
import { resolveSetPresence } from "./presence.mjs";
import { isCharacterShot, normalizeKind } from "./shot-kind.mjs";

const faces = new Set(["face", "pair", "shoulder", "pov"]);
const pairFocus = new Set(["pair", "shoulder", "pov"]);
const contact = new Set(["handshake", "handoff", "hug", "approach"]);

// Only a strong reversal. Accessories such as sweat drops, or the order of
// two blended expressions, do not amount to a change of emotion.
function polarity(expression) {
	const keys = String(expression ?? "").split("+").map(castKey);
	const joy = keys.some(k => ["happy", "laughing", "joy", "heureux", "joie", "joyeux"].includes(k));
	const distress = keys.some(k => ["angry", "sad", "crying", "furious", "colere", "triste", "pleurs"].includes(k));
	return Number(joy) - Number(distress);
}

function side(shot) {
	const cam = shot.direction.camera;
	if (!cam?.locked) return cam?.axis;
	const view = normalizeViewKey(shot.view);
	return view.endsWith("l") ? -1 : view.endsWith("r") ? 1 : 0;
}

function checkCut(prev, shot, add) {
	const a = prev.direction, b = shot.direction;
	if (!faces.has(a.focus) || !faces.has(b.focus) || !prev.subject || !shot.subject) return;
	if (castKey(prev.subject) === castKey(shot.subject)) {
		if (b.beat === "action" && polarity(a.emotionOut) * polarity(b.emotionIn) < 0) {
			add("emotion-cut", `Après ${prev.id}, laisser ${shot.subject} garder un instant l’expression « ${a.emotionOut} » avant de passer à « ${b.emotionIn} », ou montrer le déclencheur du changement.`);
		}
		return;
	}
	if (castKey(a.partner) !== castKey(shot.subject) || castKey(b.partner) !== castKey(prev.subject)) return;
	if ([a, b].some(d => ["pov", "pair"].includes(d.focus))) return;
	if (side(prev) && side(prev) === side(shot)) {
		add("eyeline-cut", `Vérifier le contrechamp après ${prev.id}. Les deux angles prévus sont du même côté de chaque visage. Orienter les regards de ${prev.subject} et ${shot.subject} en sens opposés à l’écran.`);
	}
}

function checkCast(shot, state, add) {
	const d = shot.direction, partner = shot.blocking?.partner || d.partner;
	if (state.explicit && shot.subject && !state.presentKeys.has(castKey(shot.subject))) {
		add("absent-subject", `Le sujet ${shot.subject} est masqué. Corriger present sur ce plan ou choisir un sujet visible.`);
		return false;
	}
	if (!contact.has(shot.blocking?.kind) && !pairFocus.has(d.focus)) return true;
	if (!partner || castKey(partner) === castKey(shot.subject)) {
		add("missing-partner", `Préciser dans direction.partner qui partage le plan avec ${shot.subject} pour établir le raccord de regard.`);
		return false;
	}
	if (state.explicit && !state.presentKeys.has(castKey(partner))) {
		add("absent-partner", `Le partenaire ${partner} est masqué. L’ajouter à present ou corriger le partenaire du plan.`);
		return false;
	}
	if (d.partner && castKey(partner) !== castKey(d.partner)) {
		add("partner-mismatch", `La caméra vise ${d.partner} mais le geste implique ${partner}. Vérifier direction.partner et blocking.partner avant la prise.`);
		return false;
	}
	return true;
}

function checkProps(shot, state, add) {
	const props = new Map((shot.props ?? []).map(name => [castKey(name), name]));
	if (normalizeKind(shot.kind) === "insert" && shot.focus) props.set(castKey(shot.focus), shot.focus);
	const transfer = shot.blocking?.kind === "handoff" && shot.blocking.prop;
	if (transfer) props.set(castKey(transfer), transfer);
	const hidden = [];
	for (const [key, name] of props) {
		const cut = state.objectCuts.get(key);
		// With no explicit contact frame either state can be intentional.
		if (cut && !(transfer && key === castKey(transfer) && Number.isInteger(shot.blocking.frame))) continue;
		const visible = cut && shot.blocking.frame < cut.offset ? cut.before : state.objectVis.get(key);
		if (visible === 0) hidden.push(name);
	}
	if (hidden.length) add("hidden-prop", `Accessoire masqué au moment prévu (${hidden.join(", ")}). Vérifier appears, gone et le moment du changement d’objet avant la prise.`);
}

export function directContinuity(timeline, episode = {}) {
	const suggestions = [], seen = new Set(), sets = new Map();
	const shots = new Map(timeline.shots.map(s => [s.id, s]));
	const order = timeline.segments?.length ? timeline.segments : timeline.shots.map(s => ({ shot: s.id }));
	const labels = new Map((episode.shots ?? []).map(s => [s.id, s.direction?.sequence?.trim()]));
	const sequences = new Map((timeline.sequences ?? []).flatMap(seq => (seq.segmentIds ?? []).map(id => [id, seq.id])));
	let prev, prevAct, prevSequence;
	for (const seg of order) {
		const shot = shots.get(seg.shot);
		if (!shot?.direction) { prev = null; continue; }
		if (!sets.has(shot.set)) sets.set(shot.set, resolveSetPresence(timeline, shot.set).byShot);
		const state = sets.get(shot.set).get(shot.id);
		const add = (code, message) => {
			const key = JSON.stringify([shot.id, code]);
			if (seen.has(key)) return;
			seen.add(key);
			suggestions.push({ shot: shot.id, code, message });
		};
		checkProps(shot, state, add);
		const sequence = sequences.get(seg.id) ?? shot.direction.sequence ?? labels.get(shot.id);
		const valid = isCharacterShot(shot) && checkCast(shot, state, add);
		if (valid && prev && prev !== shot && prev.set === shot.set && prevAct === seg.act &&
			prevSequence === sequence) checkCut(prev, shot, add);
		prev = valid ? shot : null;
		prevAct = seg.act;
		prevSequence = sequence;
	}
	return suggestions;
}
