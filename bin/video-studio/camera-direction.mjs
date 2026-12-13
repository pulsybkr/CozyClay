// Plan in edit order. A reused setup gets one camera even when it occurs in
// several segments. The scene director may have filled in a default motivation,
// so only a motivation in the author's own shot locks its camera choices.
import { shotAspectRatio } from "../../src/shot.js";
import { normalizeSizeKey, normalizeViewKey } from "./framing.mjs";
import { isCharacterShot } from "./shot-kind.mjs";

function movement(shot, last) {
	const { focus, beat } = shot.direction;
	if (shot.move === "static") return ["static", "Cadre fixe demandé"];
	if (focus === "hands" || focus === "object") return ["static", "Laisser lire le geste et son résultat"];
	if (focus === "shoulder" || focus === "pov") return ["static", "Garder le regard sur le partenaire"];
	if (beat === "pause" || beat === "reaction") return ["static", "Laisser durer la réaction"];
	if (beat === "reveal") return ["push", "Isoler l’indice révélé"];
	if (beat === "setup" && focus === "space") return ["pull", "Découvrir le lieu"];
	if (beat === "transition") return ["static", "Marquer la transition"];
	if (focus === "pair") return ["static", "Laisser les deux acteurs jouer dans le même cadre"];
	if (shot.move && last?.move !== shot.move) return [shot.move, "Accompagner l’action"];
	return ["static", "Faire respirer la coupe"];
}

function choose(shot, last, portrait, axis) {
	const { focus, beat } = shot.direction;
	const side = axis < 0 ? "L" : "R";
	if (!isCharacterShot(shot)) return;
	if (focus === "hands" || focus === "object") {
		shot.size = "CU";
		shot.view = axis ? "side" + side : "high";
	} else if (focus === "pair") {
		shot.size = portrait ? "MWS" : "MS";
		shot.view = "side" + side;
	} else if (focus === "shoulder" || focus === "pov") {
		shot.size = focus === "shoulder" ? "MCU" : "CU";
		shot.view = focus === "shoulder" ? "front34" + side : "front";
	} else if (focus === "space") {
		shot.size = normalizeSizeKey(shot.size) === "EWS" ? "EWS" : "WS";
	} else {
		if (beat === "reaction" || beat === "reveal") shot.size = portrait ? "MCU" : "CU";
		if (axis) shot.view = "front34" + side;
	}
	if (last && normalizeSizeKey(last.size) === normalizeSizeKey(shot.size) && normalizeViewKey(last.view) === normalizeViewKey(shot.view)) {
		// Keep the line and change shot size rather than reversing screen direction.
		const change = { EWS: "WS", WS: "EWS", MWS: "MS", MS: "MWS", MCU: "CU", CU: "MCU", ECU: "CU" };
		shot.size = change[normalizeSizeKey(shot.size)];
	}
}

export function directCameras(timeline, episode) {
	const authored = new Map((episode?.shots ?? []).map(s => [s.id, s]));
	const shots = new Map(timeline.shots.map(s => [s.id, s]));
	const portrait = shotAspectRatio(timeline.aspect) < 1;
	const axes = new Map();
	const order = new Set([...(timeline.segments ?? []).map(s => s.shot), ...shots.keys()]);
	let previous;
	for (const id of order) {
		const shot = shots.get(id);
		if (!shot?.direction) continue;
		const d = shot.direction, partner = d.partner || shot.blocking?.partner;
		const motivation = authored.get(id)?.direction?.motivation?.trim();
		const last = previous?.set === shot.set ? previous : null;
		let axis = 0;
		if (partner && shot.subject && partner !== shot.subject) {
			const key = JSON.stringify([shot.set, ...[partner, shot.subject].sort()]);
			if (!axes.has(key)) axes.set(key, { first: shot.subject, sign: normalizeViewKey(shot.view).endsWith("l") ? -1 : 1 });
			const { first, sign } = axes.get(key);
			axis = shot.subject === first ? sign : -sign;
		}
		const [move, reason] = motivation ? [shot.move, motivation] : movement(shot, last);
		if (!motivation) choose(shot, last, portrait, axis);
		shot.move = move ?? "static";
		d.camera = { reason, axis, locked: Boolean(motivation), subtitle: portrait ? 0.22 : 0.16 };
		previous = shot;
	}
	for (const segment of timeline.segments ?? []) {
		const shot = shots.get(segment.shot);
		if (!shot?.direction?.camera) continue;
		for (const field of ["size", "view", "move"]) segment[field] = shot[field];
	}
	return timeline;
}
