// Plan in Lowvis world metres before compiling the individual shot. Reject
// ambiguous casts and blocked paths without changing the director's input.
import { castKey } from "./cast.mjs";
import { pairGesture } from "./blocking-pair.mjs";

const key = s => castKey(s).replace(/^char(?:acter)?-/, "");
const names = (c, ids) => [c.id, ids.characters?.[c.id], ids.cast?.[c.id]].flat().map(key).filter(Boolean);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const toPoint = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const scale = c => c.scale ?? 1;
const heading = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
const still = actions => actions.every(([, v, o]) => ["pose", "idle"].includes(v) && !o?.still && !o?.feet && !o?.tilt && !o?.shift);

function infer(action) {
	const text = castKey(action).replaceAll("-", " ");
	if (/\b(no|not|never|doesn|won|without|refus\w*|avoid\w*|almost|miss\w*|pas|jamais|sans|evite|ne|aucun\w*|manque|hesit\w*)\b/.test(text)) return null;
	if (/\b(handshake|shak(?:e|es|ing) (?:\w+ )?hands?|poignee de main|serr(?:e|ent) la main)\b/.test(text)) return "handshake";
	if (/\b(hug|hugs|hugging|embraces|accolade|enlace|enlacent|serre dans ses bras)\b/.test(text)) return "hug";
	return null;
}

// A conservative swept disk against oriented furniture footprints. Low
// floor slabs and lights above the actors do not occupy walking space.
function obstacle(scene, a, b, radius, height, pair, excluded) {
	const d = distance(a, b), steps = Math.max(1, Math.ceil(d / 0.06));
	for (let i = 0; i <= steps; i++) {
		const [x, z] = a.map((v, j) => v + (b[j] - v) * i / steps);
		for (const c of scene.characters) if (!pair.includes(c) && distance(c.at, [x, z]) < radius + 0.2 * scale(c)) return c.id;
		for (const p of scene.props ?? []) {
			if (!p.size || !p.at || / light$/.test(p.kind) || p.id === excluded || p.at[1] + p.size[1] / 2 < 0.06 || p.at[1] - p.size[1] / 2 > height) continue;
			const t = (Array.isArray(p.turn) ? p.turn[1] : p.turn ?? 0) * Math.PI / 180;
			const dx = x - p.at[0], dz = z - p.at[2], cs = Math.cos(t), sn = Math.sin(t);
			const u = Math.max(0, Math.abs(dx * cs - dz * sn) - p.size[0] / 2);
			const v = Math.max(0, Math.abs(dx * sn + dz * cs) - p.size[2] / 2);
			if (Math.hypot(u, v) < radius) return p.id;
		}
	}
}

// An approach stops at conversational distance. An entrance starts at
// the authored entrance mark and an exit goes to the director's mark.
function travel(scene, spec, a, b, cfg) {
	const actions = spec[a.id] ??= [];
	if (!still(actions)) return "Trajet ou posture déjà défini.";
	const d = b && distance(a.at, b.at);
	const end = cfg.to ?? (cfg.kind === "approach" && d > 0
		? b.at.map((v, j) => v + (a.at[j] - v) / d * 0.55 * (scale(a) + scale(b))) : null);
	if (!toPoint(end)) return "Indiquer la marque d’arrivée to [x,z].";
	if (distance(a.at, end) < 0.05 || (cfg.kind === "approach" && !cfg.to && distance(b.at, end) >= d)) return "Personnage déjà à portée.";
	const stop = cfg.frame ?? scene.frames - 1;
	if (distance(a.at, end) > stop * 0.105 * scale(a)) return "Durée de marche insuffisante.";
	const blocked = obstacle(scene, a.at, end, 0.2 * scale(a), 1.8 * scale(a), [a]);
	if (blocked) return "Passage occupé par " + blocked;
	spec[a.id] = actions.filter(([, verb]) => verb !== "idle");
	spec[a.id].push([0, "walk", { to: end, heading: heading(a.at, end) }], [stop, "idle"]);
}

export function blockShot(shot, input, original, ids = {}) {
	const cfg = { ...shot.blocking }, kind = cfg.kind ?? infer(shot.action);
	const skip = message => ({ scene: input, spec: original, notes: message ? [message] : [] });
	if (!kind || shot.blocking === false || shot.kind && shot.kind !== "scene") return skip();
	if (!Number.isInteger(input?.frames) || input.frames < 12 || !Array.isArray(input.characters)) return skip("Plan trop court ou sans distribution.");
	if (cfg.frame != null && (!Number.isInteger(cfg.frame) || cfg.frame < 1 || cfg.frame >= input.frames)) return skip("Image de contact hors du plan.");
	const scene = structuredClone(input), spec = structuredClone(original ?? {});
	const resolve = n => {
		const matches = scene.characters.filter(c => names(c, ids).includes(key(n)));
		return matches.length === 1 ? matches[0] : null;
	};
	const a = resolve(shot.subject), b = resolve(cfg.partner ?? shot.direction?.partner);
	const pair = !["exit", "enter"].includes(kind);
	if (!a || pair && (!b || a === b)) return skip("Identifier sans ambiguïté le sujet et son partenaire.");
	for (const c of [a, b].filter(Boolean)) {
		if (!toPoint(c.at) || !(scale(c) > 0) || c.still || (shot.present && !shot.present.some(n => names(c, ids).includes(key(n))))) return skip("Personnage absent, immobile ou sans position valide.");
		spec[c.id] ??= [];
	}
	const notes = [];
	if (["exit", "enter", "approach"].includes(kind)) {
		const error = travel(scene, spec, a, b, { ...cfg, kind });
		if (error) return skip(error);
	} else {
		if (!["handshake", "hug", "handoff"].includes(kind)) return skip("Interaction inconnue.");
		const handoff = kind === "handoff", prop = handoff && scene.props?.find(p => p.id === cfg.prop || ids.props?.[p.id]?.id === cfg.prop);
		if (handoff && (!cfg.prop || !prop?.size || !prop?.at || prop.hollow)) return skip("Indiquer un accessoire mobile du décor.");
		const actors = [a, b], body = ids.body ?? 1, size = body * (scale(a) + scale(b)) / 2, d = distance(a.at, b.at);
		if (!d || d > 2.2 * size || Math.max(scale(a), scale(b)) > Math.min(scale(a), scale(b)) * 1.4) return skip("Écart trop grand. Prévoir un rapprochement ou une posture adaptée.");
		if (ids.heldFromBefore?.some(h => actors.some(c => c.id === h.who) && (h.prop !== prop?.id || h.who !== a.id || h.hand !== (cfg.hand ?? "R")))) return skip("Prise du plan précédent conservée.");
		if (prop) {
			prop.moves = true;
			cfg.carried = ids.heldFromBefore?.find(h => h.prop === prop.id && h.who === a.id);
		}
		if (!actors.every(c => still(spec[c.id]))) return skip("Trajet, posture ou objet déjà animé. Vérifier le contact manuellement.");
		const axis = b.at.map((v, j) => (v - a.at[j]) / d), mid = b.at.map((v, j) => (v + a.at[j]) / 2);
		const gap = kind === "hug" ? 0.46 : 1.02;
		for (const [i, c] of actors.entries()) {
			const end = mid.map((v, j) => v + (i ? 1 : -1) * gap * body * scale(c) * axis[j] / 2);
			const blocked = obstacle(scene, c.at, end, 0.2 * scale(c), 1.8 * scale(c), actors, prop?.id);
			if (blocked) return skip("Placement occupé par " + blocked);
			c.at = end;
			c.heading = heading(end, mid);
		}
		const blocked = obstacle(scene, a.at, b.at, 0.1 * size, 1.35 * size, actors, prop?.id);
		if (blocked) return skip("Contact masqué par " + blocked);
		const error = pairGesture(spec, actors, { ...cfg, kind }, mid, size, scene.frames, prop, notes);
		if (error) return skip(error);
	}
	for (const [c, other, delay] of [[a, b, 0], [b, a, 4]]) {
		if (!c || !other || kind === "exit" && c === a) continue;
		const actions = spec[c.id];
		if (!actions.some(([, , o]) => o?.look != null || o?.aim != null)) {
			actions.push([delay, "pose", { look: other.id, over: 7 }]);
			if (kind === "approach" && c === b && actions.length === 1 && scene.frames >= 24) {
				actions.push([Math.min(cfg.frame ?? scene.frames - 12, scene.frames - 12), "pose", { nod: 1, over: 11 }]);
			}
		}
	}
	for (const c of [a, b]) if (c) spec[c.id].sort(([x], [y]) => x - y);
	return { scene, spec, notes };
}
