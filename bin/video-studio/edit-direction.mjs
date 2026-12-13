// Pick a source-frame cue for each take. Reusing the take in the edit must
// never shift its animation or rewrite the voice, cuts or subtitle times.
const cues = {
	setup: "Établir les positions avant le geste",
	action: "Faire aboutir le geste",
	reveal: "Rendre l’indice lisible puis tenir le cadre",
	reaction: "Marquer le changement de regard puis laisser lire la réaction",
	pause: "Suspendre le geste et laisser respirer le plan",
	transition: "Installer le nouveau repère visuel",
};
const fractions = { setup: 0.2, action: 0.4, reveal: 0.48, reaction: 0.3, pause: 0.5, transition: 0.4 };
const clamp = (n, length) => Math.max(0, Math.min(length - 1, n));
const tokens = text => String(text ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const skip = new Set("dans sans devant derrière ensemble entre sous vers chez encore après avant pour avec alors cette quand mais comme leur elle elles nous vous plus fait tout that this with they from".split(" "));

function windowOf(seg, fps) {
	const offset = Math.round((seg.fromSec || 0) * fps);
	const length = seg.durationFrames ?? seg.endFrame - seg.startFrame;
	const flip = n => seg.reverse ? length - 1 - n : n;
	return { length, source: n => offset + flip(n), local: f => flip(f - offset) };
}

function moment(shot, seg, fps, words) {
	const { beat, focus, reveal } = shot.direction;
	const cue = focus === "hands" ? "Montrer le geste des mains puis son résultat" : cues[beat] ?? cues.action;
	if (Number.isInteger(shot.blocking?.frame)) return { cue, frame: shot.blocking.frame };
	// Match the source take used by blocking-pair, even on a trimmed edit.
	if (["handoff", "hug", "handshake"].includes(shot.blocking?.kind) && shot.neededFrames) {
		const frame = Math.round((shot.neededFrames - 1) * (shot.blocking.kind === "handoff" ? 0.6 : 0.43));
		return { cue, frame };
	}
	const { length, source } = windowOf(seg, fps);
	const target = Math.round((length - 1) * (fractions[beat] ?? 0.4));
	const keys = new Set(tokens([shot.action, reveal, ...(shot.props ?? [])].join(" ")).filter(w => w.length >= 4 && !skip.has(w)));
	for (const name of tokens([shot.subject, shot.direction.partner].join(" "))) keys.delete(name);
	let anchor;
	if (["action", "reveal"].includes(beat)) for (const id of seg.words ?? []) {
		const word = words.get(id);
		if (!word || !tokens(word.w).some(w => keys.has(w))) continue;
		const at = (word.fs ?? Math.round(word.s * fps)) - seg.startFrame;
		if (!(at >= 0 && at < length)) continue;
		if (!anchor || Math.abs(target - at) < Math.abs(target - anchor.at)) anchor = { at, text: word.w };
	}
	const frame = clamp(source(anchor?.at ?? target), shot.neededFrames ?? Infinity);
	return { cue: anchor ? cue + " sur « " + anchor.text + " »" : cue, frame };
}

export function directEdit(timeline, episode, words = []) {
	const fps = timeline.fps || episode?.fps || 24;
	const byWord = new Map(words.map((w, i) => [w.i ?? i, w]));
	const shots = new Map(timeline.shots.map(s => [s.id, s]));
	const uses = new Map(), advice = [];
	let previous, run = 0;
	for (const seg of timeline.segments) {
		const shot = shots.get(seg.shot);
		if (!shot?.direction) { previous = null; run = 0; continue; }
		if (!uses.has(shot)) uses.set(shot, []);
		uses.get(shot).push(seg);
		const signature = JSON.stringify([shot.set, shot.direction.sequence, shot.subject, shot.direction.focus, seg.size, seg.view, seg.move]);
		run = previous === signature ? run + 1 : 1;
		previous = signature;
		if (run === 3 && !shot.direction.camera?.locked && shot.subject) {
			advice.push({ shot: shot.id, code: "repeated-framing", message: "Trois cadres similaires sur " + shot.subject + ". Essayer un contrechamp sur l’écoute ou réunir les prises." });
		}
	}
	for (const [shot, segments] of uses) {
		const d = shot.direction;
		d.edit = moment(shot, segments[0], fps, byWord);
		const remaining = segments.map(seg => {
			const { local, length } = windowOf(seg, fps), at = local(d.edit.frame);
			return at >= 0 && at < length ? length - at : 0;
		});
		const hold = Math.max(...remaining);
		const suggest = (code, message) => advice.push({ shot: shot.id, code, message });
		if (["handoff", "hug", "handshake"].includes(shot.blocking?.kind) && (d.edit.frame < 8 || shot.neededFrames - 1 - d.edit.frame < 6)) {
			suggest("contact-margin", "Prévoir huit images avant le contact et six après pour le geste à deux.");
		} else if (!hold) suggest("missed-beat", "Le montage exclut l’image clé " + d.edit.frame + ". Vérifier les bornes de la prise.");
		else if (d.beat === "reaction" && hold < fps * 0.32) suggest("short-reaction", "Laisser le visage à l’écran un peu plus longtemps après le changement de regard.");
		else if ((d.beat === "reveal" || d.focus === "hands") && hold < fps * 0.25) suggest("early-cut", "Avancer le moment clé ou retarder la coupe pour en montrer le résultat.");
		else if (d.beat === "action" && segments[0].durationFrames > fps * 5 && !shot.says && !d.camera?.locked) {
			suggest("long-action", "Le geste occupe plus de cinq secondes. Essayer un insert sur sa conséquence ou une réaction du partenaire.");
		}
	}
	return advice;
}
