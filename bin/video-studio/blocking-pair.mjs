// Meet on a common mark and clock. A hand's explicit surface, world or
// joint target takes precedence over replanning a body-relative gesture.
function reserve(spec, c, hands, start, end) {
	for (const [f, verb, o] of spec[c.id]) {
		if (verb !== "pose" || !o) continue;
		if (o.hands != null) return false;
		for (const h of hands) {
			if (o[h] && !Array.isArray(o[h]) && o[h] !== "rest") return false;
			if (f >= start && f <= end) delete o[h];
		}
	}
	return true;
}

// Let a deliberately different greeting read until contact, then loosen
// the fingers around the other hand unless the director keyed a response.
function settleGrip(actions, h, frame) {
	const code = o => typeof o?.hand === "string" ? o.hand : o?.hand?.[h];
	if (!actions.some(([, , o]) => code(o)) || actions.some(([f, , o]) => f >= frame && code(o))) return;
	actions.push([frame, "pose", { hand: { [h]: "relaxed" }, over: 4 }]);
}

function pass(spec, [a, b], [hand, other], prop, frame, last, mid, size, carried) {
	if (frame < 30 || last - frame < 14) return "Laisser le temps de saisir, transmettre et lâcher.";
	const angle = ((prop.turn ?? 0) - a.heading) * Math.PI / 180;
	const axis = Math.abs(Math.cos(angle)) > Math.abs(Math.sin(angle)) ? 2 : 0;
	const sign = Math.sign(axis === 2 ? Math.cos(angle) : -Math.sin(angle));
	const half = prop.size[axis] / 2;
	if (half > 0.21 * size || half < 0.025 * size) return "Choisir deux prises adaptées à la taille de cet objet.";
	const grip = side => [0, 0, 0].map((_, j) => j === axis ? sign * side * half : 0);
	const place = [mid[0], size * 1.16, mid[1]];
	if (!carried && (Math.hypot(prop.at[0] - a.at[0], prop.at[2] - a.at[1]) > 0.61 * (a.scale ?? 1) || prop.at[1] < 0.55 * size || prop.at[1] > 1.55 * size)) return "Rapprocher l’accessoire du premier personnage.";
	const p = prop.id, t = (prop.turn ?? 0) * Math.PI / 180;
	const [x, , z] = grip(-1);
	const shifted = [place[0] + Math.cos(t) * x + Math.sin(t) * z, place[1], place[2] + Math.cos(t) * z - Math.sin(t) * x];
	if (carried?.at?.[hand]) spec[a.id].push([0, "pose", { [hand]: carried.at[hand], over: 0 }]);
	spec[a.id].push([0, "hold", { prop: p, hand, ...(carried ? { over: 0 } : { at: grip(-1), over: 14 }) }],
		[14, "pose", { [hand]: { world: shifted }, over: frame - 22 }],
		[frame + 5, "release", { prop: p }], [frame + 6, "pose", { [hand]: "rest", over: Math.min(12, last - frame - 6) }]);
	spec[b.id].push([frame - 14, "hold", { prop: p, hand: other, at: grip(1), over: 14 }],
		[frame + 7, "pose", { [other]: [other === "L" ? 0.17 : -0.17, 0.2, 0.32], over: Math.min(12, last - frame - 7) }]);
}

export function pairGesture(spec, actors, cfg, mid, size, frames, prop, notes) {
	const last = frames - 1, hug = cfg.kind === "hug", passProp = cfg.kind === "handoff";
	const hands = [cfg.hand ?? "R", cfg.partnerHand ?? "R"];
	if (hands.some(h => !["L", "R"].includes(h))) return "Choisir L ou R pour chaque main.";
	const f = cfg.frame ?? Math.round(last * (passProp ? 0.6 : 0.43));
	if (f < 8 || last - f < 6) return "Prévoir au moins huit images avant le contact et six après.";
	const start = Math.max(0, f - 14), stop = Math.min(f + 22, last - Math.min(13, Math.floor((last - f) / 2)));
	for (const [i, c] of actors.entries()) {
		if (!reserve(spec, c, hug ? ["L", "R"] : [hands[i]], passProp ? 0 : start, last)) return "Une main a déjà une cible explicite.";
	}
	notes.push(`${actors[0].id} et ${actors[1].id} · ${cfg.kind} · contact prévu à l’image ${f} du plan.`);
	if (passProp) return pass(spec, actors, hands, prop, f, last, mid, size, cfg.carried);
	const target = { world: [mid[0], size * 1.12, mid[1]], with: "palm", fingers: [0, 0, 1] };
	for (const [i, c] of actors.entries()) {
		const actions = spec[c.id], of = actors[1 - i].id, h = hands[i];
		const begin = i ? start : Math.max(0, start - 4);
		if (hug) {
			const back = side => ({ joint: "Spine2", of, at: [side * 0.13, side * 0.09, -0.09], with: "palm" });
			actions.push([begin, "pose", { L: back(-1), R: back(1), over: f - begin }],
				[stop, "pose", { L: "rest", R: "rest", over: last - stop }]);
		} else {
			settleGrip(actions, h, f);
			actions.push([begin, "pose", { [h]: target, over: f - begin }],
				[f, "pose", { [h]: target, shake: stop - f >= 16 ? 2 : 1, over: stop - f }],
				[stop, "pose", { [h]: "rest", over: last - stop }]);
		}
	}
}
