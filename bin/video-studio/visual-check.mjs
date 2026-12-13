import { faceAlert, overlapAlert } from "./visual-face.mjs";
import { compareFrames, inspectFrame } from "./visual-pixels.mjs";
import { actingCharacter, bodyOf, characterShownAt } from "./shot-body.mjs";
import { marksAt, onPicture } from "./shot-camera.mjs";

function checkFocus(scene, shot, sample, aspect, issues) {
	const { focus, partner, camera } = shot.direction ?? {};
	if (!["hands", "pair", "face", "shoulder", "pov"].includes(focus) || !shot.subject) return;
	const { frame, framing, local } = sample;
	const hands = focus === "hands";
	const targets = [shot.subject];
	if (partner && (hands || focus === "pair")) targets.push(partner);
	const names = [];
	for (const [i, subject] of targets.entries()) {
		const character = actingCharacter(scene, { subject });
		const side = i ? shot.blocking?.partnerHand : shot.blocking?.hand;
		if (!characterShownAt(character, frame)) {
			issues.push({ code: "missing", message: `Image ${local} — vérifier la présence de ${subject} dans la prise.` });
			continue;
		}
		const body = bodyOf(character);
		if (!body || !framing?.pos) {
			issues.push({ code: "unmeasured", message: `Image ${local} — cadrage de ${subject} à vérifier manuellement, caméra ou animation indisponible.` });
			continue;
		}
		const { head, marks } = marksAt({ character, body, hands }, frame);
		const points = hands ? marks.filter((_, n) => !side || n === Number(side === "R")) : [head];
		const visible = points.map(p => onPicture(framing, p, aspect)).filter(p => p && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1);
		if (!visible.length) names.push(subject);
		else if (visible.every(p => p.y < -1 + 2 * (camera?.subtitle ?? 0))) {
			issues.push({ code: "subtitle", message: `Image ${local} — remonter ${hands ? "le geste" : "le visage"} de ${subject} au-dessus de la zone des sous-titres.` });
		}
	}
	if (names.length) issues.push({ code: "outside", message: `Image ${local} — recadrer sur ${hands ? "les poignets" : "le visage"} de ${names.join(" et ")}.` });
}

export function inspectTake(scene, shot, frames, aspect) {
	const issues = [];
	const blank = frames.filter(f => inspectFrame(f.png).blank);
	const changes = frames.slice(1).map((f, i) => compareFrames(frames[i].png, f.png));
	if (blank.length) issues.push({ code: "blank", message: "Image presque uniforme. Vérifier la lumière ou un obstacle aux images " + blank.map(f => f.local).join(", ") + "." });
	const active = shot.direction?.acting || shot.blocking?.kind || shot.direction?.beat === "action";
	if (!blank.length && active && changes.length >= 2 && changes.every(c => c.change < 0.001 && c.difference < 0.001)) {
		issues.push({ code: "still", message: "Les images échantillonnées sont presque identiques. Vérifier la prise et la visibilité de l’action." });
	}
	const key = shot.blocking?.frame ?? shot.direction?.edit?.frame;
	const sample = frames.find(f => f.local === key) ?? frames[Math.floor(frames.length / 2)];
	if (sample) checkFocus(scene, shot, sample, aspect, issues);
	const face = faceAlert(scene, shot, frames);
	if (face) issues.push(face);
	const overlap = overlapAlert(scene, shot, frames);
	if (overlap) issues.push(overlap);
	return { issues, changes };
}

// Compare only actual cut boundaries. A selection can skip intermediate
// shots, and a trimmed or reversed take can start far from local frame 0.
export function checkCuts(timeline, shots) {
	const rows = new Map(shots.map(s => [s.id, s]));
	function edge(seg, end) {
		const local = Math.round((seg.fromSec ?? 0) * timeline.fps) + (Boolean(seg.reverse) === end ? 0 : seg.durationFrames - 1);
		return rows.get(seg.shot)?.frames.find(f => f.local === local);
	}
	for (const [i, seg] of timeline.segments.entries()) {
		const prior = timeline.segments[i - 1];
		if (!prior || prior.shot === seg.shot) continue;
		const a = edge(prior, true), b = edge(seg, false);
		if (!a || !b || inspectFrame(a.png).blank || inspectFrame(b.png).blank) continue;
		const change = compareFrames(a.png, b.png);
		const shot = rows.get(seg.shot);
		(shot.cuts ??= []).push({ from: prior.shot, segment: seg.id, ...change });
		if (change.change < 0.003 && change.difference < 0.002) {
			shot.issues.push({ code: "same-cut", message: `Coupe depuis ${prior.shot} presque invisible. Vérifier si le raccord est volontaire.` });
		}
	}
}
