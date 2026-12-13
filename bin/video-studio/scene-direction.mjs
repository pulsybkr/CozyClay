// Plan in edit order. A set can be revisited, and a single rendered shot can
// appear several times. Sequences describe the edit; each camera belongs to
// its first occurrence. Timing, dialogue, actors and props remain untouched.
import { castKey } from "./cast.mjs";
import { resolveSetPresence } from "./presence.mjs";
import { normalizeKind } from "./shot-kind.mjs";

const beats = {
	setup: "Quand le lieu et la position des personnages sont lisibles",
	action: "Sur la conséquence visible du geste",
	reveal: "Une fois l’indice lisible, passer à sa conséquence",
	reaction: "Après le changement d’expression ou de regard",
	pause: "Laisser passer le silence avant de reprendre l’action",
	transition: "Quand le nouveau repère est établi",
};
const priorities = {
	hands: "Garder les mains et leur point de rencontre visibles pendant le geste",
	face: "Suivre le regard et le changement d’expression",
	object: "Dégager le détail utile et laisser le temps de le lire",
	pair: "Montrer les deux partenaires et la distance qui les sépare",
	space: "Laisser lire les positions et la profondeur du lieu",
	pov: "Révéler ce que voit le personnage dans l’axe de son regard",
	shoulder: "Garder l’interlocuteur visible au-delà de l’épaule",
};
const clean = value => typeof value === "string" ? value.trim() : "";
const words = text => castKey(text).replaceAll("-", " ");
const handContact = /\b(hand ?shake|shak(?:e|es|ing) hands|poignee (?:de main|secrete)|serr(?:e|ent) la main|high five|hands? over|passe a|donne a|takes? .* hand)\b/;
const embrace = /\b(hug|hugs|hugging|embrace|embraces|embracing|accolade|dans (ses|les) bras|enlace|etreint)\b/;
const evidence = /\b(reveals?|discovers?|realizes?|finds out|secret|decouvre|comprend|realise|revele|soudain|surprise|secrete)\b/;
const reaction = /\b(reacts?|flinches|startled|in shock|recoils?|gasps?|stunned|looks away|reagit|sursaute|recule|sous le choc|detourne le regard|fronce les sourcils|froncant les sourcils|deception|winces)\b/;
const objectAction = /\b(montre|presente|tend|depose|place|pointe|revele|ouvre|referme|compare|ecran|affiche|appuie|presse|tape|saisit|attrape|lache|souleve|screens?|presses|types|hands|grabs|puts|places|drops|picks up|shows|holds up|holds .{1,35} up|opens|compares|closes)\b/;
const pause = /\b(silence|silently|pause|pauses|freezes|motionless|hesitates?|hesite|immobile|se fige|sans un mot)\b/;

function namedPartner(shot, action, presence, pair) {
	if (!shot.subject) return "";
	const state = presence.byShot.get(shot.id);
	const others = (state?.present ?? []).filter(name => castKey(name) !== castKey(shot.subject) && !presence.extraKeys.has(castKey(name)));
	const named = others.filter(name => (" " + action + " ").includes(" " + words(name) + " "));
	if (named.length === 1) return named[0];
	return pair && others.length === 1 ? others[0] : "";
}

function directShot(shot, seg, authored, presence, first) {
	const kind = normalizeKind(shot.kind), scene = kind === "scene";
	const action = words(shot.action), spoken = words(seg.subtitleText);
	const move = shot.blocking?.kind;
	const hands = move ? ["handshake", "handoff"].includes(move) : handContact.test(action);
	const hug = move ? move === "hug" : embrace.test(action);
	const specifiedFocus = clean(authored.focus);
	const partner = clean(authored.partner) || clean(shot.blocking?.partner) || namedPartner(shot, action, presence, hands || hug || move === "approach" || ["pair", "shoulder"].includes(specifiedFocus));
	const goal = clean(authored.goal) || clean(shot.action) || clean(shot.focus) || clean(seg.subtitleText) || clean(shot.subject) || shot.set;
	const silent = seg.subtitleText === "" && !Object.keys(shot.says ?? {}).length && !action;
	const inferBeat = () => {
		if (clean(authored.reveal)) return "reveal";
		if (kind === "broll") return first ? "setup" : "transition";
		if (kind === "insert" || shot.changes?.length || evidence.test(action) || evidence.test(spoken)) return "reveal";
		if (reaction.test(action)) return "reaction";
		if (silent || pause.test(action)) return "pause";
		return first ? "setup" : "action";
	};
	const beat = Object.hasOwn(beats, clean(authored.beat)) ? clean(authored.beat) : inferBeat();
	const inferFocus = () => {
		if (!scene) return kind === "insert" ? "object" : "space";
		if (hands) return "hands";
		if ((hug || move === "approach") && partner) return "pair";
		if (move === "enter" || move === "exit") return "space";
		if (beat === "reaction") return "face";
		if (shot.changes?.length || (shot.props?.length && objectAction.test(action))) return "object";
		if (partner && /\b(while|together|ensemble|tous les deux|face a face|se regardent|both)\b/.test(action)) return "pair";
		if (["WS", "MWS", "EWS"].includes(shot.size)) return partner ? "pair" : "space";
		return "face";
	};
	const focus = Object.hasOwn(priorities, specifiedFocus) ? specifiedFocus : inferFocus();
	const face = Object.entries(shot.faces ?? {}).find(([name]) => castKey(name) === castKey(shot.subject));
	const emotions = clean(face?.[1]).split(">").map(clean).filter(Boolean);
	const emotionIn = clean(authored.emotionIn) || emotions[0];
	const emotionOut = clean(authored.emotionOut) || emotions.at(-1);
	const reveal = clean(authored.reveal) || (beat === "reveal" ? clean(shot.focus) || goal : "");
	return {
		goal, beat, focus, cut: clean(authored.cut) || beats[beat], motivation: clean(authored.motivation) || priorities[focus],
		...(partner && { partner }), ...(emotionIn && { emotionIn }), ...(emotionOut && { emotionOut }), ...(reveal && { reveal }),
	};
}

export function directScenes(timeline, episode = {}) {
	const authored = new Map((Array.isArray(episode?.shots) ? episode.shots : []).filter(s => s?.id).map(s => [String(s.id), s.direction ?? {}]));
	const shots = new Map(timeline.shots.map(shot => [shot.id, shot]));
	const acts = new Map((timeline.acts ?? []).map(act => [act.id, act]));
	const sets = new Map(), seen = new Set(), ids = new Set(), sequences = [];
	const labels = new Set([...authored.values()].map(d => clean(d.sequence)).filter(Boolean));
	let seq, label, lead;
	const occurrences = timeline.segments?.length ? timeline.segments : timeline.shots.map(shot => ({ shot: shot.id, set: shot.set }));
	for (const seg of occurrences) {
		const shot = shots.get(seg.shot);
		const manual = authored.get(seg.shot) ?? {};
		const set = seg.set ?? shot?.set, name = clean(manual.sequence);
		if (!seq || set !== seq.set || seq.act !== seg.act || (name && name !== label)) {
			label = name;
			lead = null;
			const base = name || "seq" + (sequences.length + 1);
			let id = base, n = 1;
			while (ids.has(id) || (!name && labels.has(id))) id = base + "-" + (++n);
			ids.add(id);
			seq = { id, set, ...(seg.act && { act: seg.act }), startFrame: seg.startFrame, shotIds: [], segmentIds: [], beats: [] };
			sequences.push(seq);
		}
		seq.endFrame = seg.endFrame;
		if (seg.id) seq.segmentIds.push(seg.id);
		const act = acts.get(seg.act);
		seq.goal ||= clean(manual.goal) || clean(act?.beat) || clean(act?.title);
		if (!shot) {
			// Graphic interludes have no camera or character in the 3D plan.
			seq.beats.push({ shot: seg.shot, segment: seg.id, beat: "transition", focus: "object", cut: beats.transition });
			continue;
		}
		if (!sets.has(set)) sets.set(set, resolveSetPresence(timeline, set));
		const d = directShot(shot, seg, manual, sets.get(set), !seq.shotIds.length);
		if (!seen.has(shot.id)) {
			shot.direction = { sequence: seq.id, ...d };
			seen.add(shot.id);
		}
		seq.shotIds.push(shot.id);
		seq.beats.push({ shot: shot.id, segment: seg.id, beat: d.beat, focus: d.focus, cut: d.cut });
		if (d.reveal) seq.reveal ||= d.reveal;
		// Track the same protagonist through reaction shots and inserts.
		if (!lead && shot.subject) seq.subject = lead = shot.subject;
		if (lead && castKey(lead) === castKey(shot.subject)) {
			if (d.emotionIn) seq.emotionIn ||= d.emotionIn;
			if (d.emotionOut) seq.emotionOut = d.emotionOut;
		}
	}
	for (const group of sequences) {
		group.goal ||= group.reveal || shots.get(group.shotIds[0])?.direction.goal || group.set;
	}
	timeline.sequences = sequences;
	return timeline;
}
