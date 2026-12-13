// Special compositions use the same wall clearance, motion vocabulary and
// sampled lens fit as the default camera. The subject is the actor on screen.
// For a POV or an over-shoulder, the partner is the observer.
import { actingCharacter, bodyOf, characterShownAt } from "./shot-body.mjs";
import { framingMaker, plannedMove, moveKeyOf } from "./framing.mjs";
import { wallBoxes } from "./focus.mjs";
import { sidesOf } from "./action-target.mjs";

const distance = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
const centre = points => [0, 1, 2].map(k => {
	const values = points.map(p => p[k]);
	return (Math.min(...values) + Math.max(...values)) / 2;
});

function chooseHands(samples, { action, blocking }, partner) {
	const words = String(action ?? "").toLowerCase();
	const side = blocking?.hand ? Number(blocking.hand === "R") : /main gauche|left hand/.test(words) ? 0 : /main droite|right hand|handshake|poignée de main/.test(words) ? 1 : -1;
	if (!partner) return samples.map(s => side < 0 ? s.marks : [s.marks[side]]);
	// One pair for the entire action, never switch hands on a crossing.
	let best = Infinity, indices;
	for (const [k, s] of samples.entries()) for (const a of side < 0 ? [0, 1] : [side]) for (const b of blocking?.partnerHand ? [Number(blocking.partnerHand === "R")] : [0, 1]) {
		const d = distance(s.marks[a], partner[k].marks[b]);
		if (d < best) { best = d; indices = [a, b]; }
	}
	return samples.map((s, k) => [s.marks[indices[0]], partner[k].marks[indices[1]]]);
}

export function composeShot(ctx, shot, settings, marksAt, objects, objectMark) {
	const d = shot.direction, plan = d?.camera;
	if (!plan || plan.locked || Object.keys(settings).length) return null;
	const { samples, aspect, scene } = ctx;
	const partner = actingCharacter(scene, { subject: d.partner || shot.blocking?.partner });
	const visible = partner && partner !== ctx.character && characterShownAt(partner, samples[Math.floor(samples.length / 2)].frame);
	const body = visible && bodyOf(partner);
	const other = visible && samples.map(s => marksAt({ character: partner, body, hands: true }, s.frame));
	const a = centre(samples.map(s => s.head)), b = other && centre(other.map(s => s.head));
	const span = b && Math.hypot(b[0] - a[0], b[2] - a[2]);
	const paired = span > 0.1;
	const axis = plan.axis || 1;
	const forward = paired ? Math.atan2(b[0] - a[0], b[2] - a[2]) : samples[0].facing;
	const focus = d.focus;
	const close = shot.size === "CU";
	const narrow = aspect < 1;
	let azRad = forward, height, size, range, priority, contact, withdrawal = false;
	if (focus === "pair" && paired) {
		azRad += axis * (narrow ? 1.05 : 1.48);
		size = shot.size === "MWS" ? 2.45 : 1.85;
		priority = samples.map((s, i) => [s.head, other[i].head, ...s.marks, ...other[i].marks]);
	} else if (focus === "hands" && samples.every(s => s.marks.length === 2)) {
		const match = paired && other.every(s => s.marks.length === 2) ? other : null;
		priority = chooseHands(samples, shot, match);
		if (match) {
			const gaps = priority.map(([one, two]) => distance(one, two));
			// A close-up of a handshake lets the hands enter and leave. Fit
			// the common contact interval instead of framing both resting arms.
			if (Math.min(...gaps) < 0.32) contact = gaps.map(gap => gap <= 0.36);
		}
		azRad += match ? axis * Math.PI / 2 : -0.38;
		height = 0.38;
		size = close ? 0.66 : 0.95;
		// Leave room for the actor withdrawing after a sustained close-up.
		if (contact && narrow && !contact.at(-1) && samples.at(-1).frame - samples[0].frame >= 48) {
			withdrawal = true;
			azRad -= axis * 0.52;
			size = Math.max(size, 1.35);
		}
	} else if (focus === "object" && objects.length) {
		priority = samples.map(s => objects.map(o => objectMark(o, s.frame, ctx.cast)));
		azRad += paired ? axis * Math.PI / 2 : -0.38;
		height = 0.34;
		size = Math.max(close ? 0.5 : 0.85, ...objects.flatMap(sidesOf).map(v => 1.5 * v / Math.min(1, aspect)));
	} else if (paired && (focus === "pov" || focus === "shoulder")) {
		// Stop in front of the observer's face for POV, behind and just
		// outside the shoulder for OTS. Never place the lens inside a skull.
		if (span < 0.55) return null;
		priority = samples.map(s => [s.head]);
		const pov = focus === "pov";
		const along = span + (pov ? -0.22 : 0.64);
		const lateral = pov ? 0 : narrow ? 0.33 : 0.47;
		range = Math.hypot(along, lateral);
		azRad += axis * Math.atan2(lateral, along);
		height = b[1] - a[1] + (pov ? 0 : 0.04);
		size = pov ? 0.92 : Math.max(close ? 1.1 : 1.4, range * (narrow ? 0.88 : 0.55));
	} else if (paired && focus === "face") {
		priority = samples.map(s => [s.head]);
		azRad += axis * 0.6;
		size = close ? 0.86 : 1.25;
	} else return null;

	const detail = focus === "hands" || focus === "object";
	const points = priority.filter((_, i) => !contact || contact[i]).flat();
	const [x, y, z] = centre(points);
	const right = p => (p[0] - x) * Math.cos(azRad) - (p[2] - z) * Math.sin(azRad);
	for (const p of points) {
		const room = contact ? 0.095 : 0.16;
		size = Math.max(size, (Math.abs(right(p)) + room) * 2.35 / aspect, (Math.abs(p[1] - y) + 0.14) * 2.6);
	}
	const aim = { x, y: y + (withdrawal ? 0.05 : focus === "pair" ? -0.15 : -0.1) * size, z };
	const baseDist = range ?? size / (2 * Math.tan(Math.PI / 9));
	const fovDeg = Math.min(80, Math.max(19, 360 / Math.PI * Math.atan(size / (2 * baseDist))));
	const obstacles = wallBoxes(scene);
	const frames = samples.at(-1).frame - samples[0].frame + 1;
	// A prop in the way should not cause the camera to abandon the hands
	// and jump to a face. Keep all alternatives on the same side of the line.
	const variants = ["shoulder", "pov"].includes(focus) ? [[0, 0]] : [[0, 0], [0, 0.38], [0.26, 0], [-0.26, 0], [0.52, 0.25], [-0.52, 0.25]];
	function candidate([angle, rise]) {
		const makeFraming = framingMaker({ aim, azRad: azRad + angle, baseY: y + (height ?? 0.08) + rise, fovDeg, obstacles });
		const start = makeFraming(baseDist, 0, 0, 0);
		return plannedMove(moveKeyOf(shot.move), { makeFraming, baseDist, start, frames, seed: shot.id }) ?? { start, end: start };
	}
	for (const [i, sample] of samples.entries()) {
		sample.marks = priority[i];
		if (detail) sample.head = centre(priority[i]);
	}
	return { variants, candidate, detail, contact: contact && samples.filter((_, i) => contact[i]), ref: [x, y, z], focus };
}
