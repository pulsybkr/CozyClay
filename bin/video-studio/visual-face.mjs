import { actingCharacter, bodyOf, cameraTrack, characterShownAt, shotCast } from "./shot-body.mjs";
import { headAt, shotFace } from "./face-view.mjs";

// Match the sampled cue and reaction peak, not another frame where the
// character happens to turn away. The plan can explicitly request a back.
export function faceAlert(scene, shot, frames) {
	const d = shot.direction;
	if (!["face", "pov", "shoulder"].includes(d?.focus)) return null;
	const row = scene.shotDocument?.shots?.find(r => r.id === shot.id);
	const cue = d.edit?.frame ?? frames[Math.floor(frames.length / 2)]?.local;
	const peak = d.acting?.actor === shot.subject ? d.acting.frame + d.acting.over : null;
	for (const { frame, local } of frames) {
		if (local !== cue && local !== peak) continue;
		const view = shotFace(scene, { shot, row, frame })?.views[0];
		if (!view?.hidden) continue;
		const why = view.hidden === "bowed" ? "visage incliné vers le bas" : `visage tourné de ${view.turn}° par rapport à la caméra`;
		return { code: "face-" + view.hidden, message: `Image ${local} — ${shot.subject}, ${why}. Vérifier la lisibilité de l’expression et l’angle de caméra.` };
	}
	return null;
}

// An unobstructed line to the head centre matters even if both characters
// are facing the camera. Approximate the foreground head by a small sphere.
export function overlapAlert(scene, shot, frames) {
	const d = shot.direction;
	if (!["face", "pair", "shoulder"].includes(d?.focus)) return null;
	const row = scene.shotDocument?.shots?.find(r => r.id === shot.id);
	if (!row) return null;
	const cam = cameraTrack(scene, row, shotCast(scene, row.endFrame));
	for (const { frame, local } of frames) {
		const actor = local === d.edit?.frame ? shot.subject :
			local === d.acting?.frame + d.acting?.over ? d.acting.actor : null;
		if (!actor) continue;
		const c = actingCharacter(scene, { subject: actor });
		if (!c || !characterShownAt(c, frame) || !bodyOf(c)) continue;
		const pos = cam(frame)?.pos;
		if (!pos) continue;
		const origin = [pos.x, pos.y, pos.z];
		const ray = headAt(bodyOf(c), frame).pos.map((v, k) => v - origin[k]);
		const length = Math.hypot(...ray);
		if (length < 0.1) continue;
		for (const other of scene.stage.characters) {
			if (other === c || !characterShownAt(other, frame) || !bodyOf(other)) continue;
			const offset = headAt(bodyOf(other), frame).pos.map((v, k) => v - origin[k]);
			const along = offset.reduce((s, v, k) => s + v * ray[k], 0) / length;
			if (along <= 0 || along >= length) continue;
			const gap = Math.hypot(...offset.map((v, k) => v - ray[k] * along / length));
			if (gap < 0.12 * bodyOf(other).size) return { code: "overlap", message: `Image ${local} — le visage de ${actor} risque d’être masqué par ${other.subject || other.name || other.id}. Décaler la caméra ou les partenaires.` };
		}
	}
	return null;
}
