// Plan at most one reaction per shot. Keep the listener distinct from the
// speaker. The compiler only animates an otherwise idle character.
import { castKey } from "./cast.mjs";
import { resolveSetPresence } from "./presence.mjs";

const same = (a, b) => castKey(a) === castKey(b);
const reserved = /\b(still|freezes?|motionless|asleep|sleeps?|looks? away|ignores?|immobile|fige|endormi|dort|detourne|ignore)\b/;
const startled = /\b(shocked|surprised|scared|terrified|stunned|surpris|surprise|choque|choquee|effraye|effrayee|peur)\b/;

function reaction(shot, presence, fps) {
	const d = shot.direction, lead = shot.subject;
	if (!lead || shot.blocking === false || shot.blocking?.kind || shot.kind && shot.kind !== "scene") return;
	if (["pause", "transition"].includes(d.beat) || ["hands", "object", "space"].includes(d.focus)) return;
	if (reserved.test(castKey(shot.action).replaceAll("-", " "))) return;
	const state = presence.byShot.get(shot.id);
	const active = name => !presence.extraKeys.has(castKey(name)) && (!state ||
		!state.explicit && !state.presentKeys.size || state.presentKeys.has(castKey(name)));
	if (!active(lead)) return;
	const speakers = Object.keys(shot.says ?? {});
	if (speakers.length > 1) return;
	const partner = d.partner;
	let actor, target, lean;
	if (partner && !same(lead, partner) && active(partner)) {
		if (speakers.length && ![lead, partner].some(n => same(n, speakers[0]))) return;
		if (!speakers.length && !["pair", "shoulder"].includes(d.focus) && !["reaction", "reveal"].includes(d.beat)) return;
		target = speakers[0] ?? (d.beat === "reaction" ? partner : lead);
		actor = same(target, lead) ? partner : lead;
		if (d.focus === "pov" && same(actor, partner)) return;
	}
	if (!actor && !speakers.length && ["reaction", "reveal"].includes(d.beat) && !partner) actor = lead;
	if (!actor) return;
	const face = Object.entries(shot.faces ?? {}).find(([name]) => same(name, actor))?.[1];
	const emotion = same(actor, lead) ? d.emotionOut : String(face ?? "").split(">").at(-1);
	if (startled.test(castKey(emotion).replaceAll("-", " "))) lean = -5;
	if (!target && !lean) return;
	const frame = (d.edit?.frame ?? Math.floor(shot.neededFrames / 3)) + Math.max(1, Math.round(fps * 0.12));
	const over = Math.max(4, Math.round(fps * 0.28));
	if (!Number.isInteger(frame) || frame + over >= shot.neededFrames) return;
	const cue = [target && `${actor} porte le regard sur ${target}`, lean && `${actor} recule légèrement le buste`].filter(Boolean).join(" puis ");
	return { actor, ...(target && { target }), ...(lean && { lean }), frame, over, cue: `À l’image locale ${frame}, ${cue}.` };
}

export function directActing(timeline) {
	const sets = new Map();
	for (const shot of timeline.shots) {
		if (!shot.direction) continue;
		if (!sets.has(shot.set)) sets.set(shot.set, resolveSetPresence(timeline, shot.set));
		const plan = reaction(shot, sets.get(shot.set), timeline.fps || 24);
		if (plan) shot.direction.acting = plan;
		else delete shot.direction.acting;
	}
}

function resolve(scene, name, ids) {
	const key = castKey(name);
	const matches = scene.characters.filter(c =>
		[c.id, ids.characters?.[c.id], ids.cast?.[c.id]].flat().some(n => castKey(n).replace(/^char(?:acter)?-/, "") === key || castKey(n) === key));
	return matches.length === 1 ? matches[0] : null;
}

export function actShot(shot, scene, spec, ids = {}) {
	const plan = shot.direction?.acting;
	const skip = () => ({ spec, notes: [] });
	if (!plan || shot.blocking === false || !Array.isArray(scene?.characters) || !Number.isInteger(scene.frames)) return skip();
	const { actor, target, lean, frame, over } = plan;
	if (frame + over >= scene.frames || shot.present && [actor, target].filter(Boolean).some(n => !shot.present.some(p => same(n, p)))) return skip();
	const c = resolve(scene, actor, ids), other = target && resolve(scene, target, ids);
	if (!c || c.still || target && (!other || other === c) || ids.heldFromBefore?.some(h => h.who === c.id)) return skip();
	const keys = spec?.[c.id] ?? [];
	if (!Array.isArray(keys) || keys.some(k => !Array.isArray(k) || k[1] !== "idle" ||
		k[2] && Object.keys(k[2]).some(prop => prop !== "heading" || k[0] !== 0))) return skip();
	const heading = keys[0]?.[2]?.heading ?? c.heading;
	if (other && c.at && other.at && Number.isFinite(heading)) {
		const angle = Math.atan2(other.at[0] - c.at[0], other.at[1] - c.at[1]);
		if (Math.cos(angle - heading * Math.PI / 180) < 0) return skip();
	}
	const pose = { over, ...(other && { look: other.id }), ...(lean && { lean }) };
	const actions = [...keys, [frame, "pose", pose]];
	if (lean && frame + 3 * over < scene.frames) actions.push([frame + 2 * over, "pose", { lean: 0, over }]);
	return { spec: { ...spec, [c.id]: actions.sort(([a], [b]) => a - b) }, notes: [] };
}
