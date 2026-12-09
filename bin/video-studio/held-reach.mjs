// The hand on what it holds, for the action check of video_check_shots (action-view.mjs), by geometry alone: on the
// shot's measured frames, every object a cast member holds (the hand bits of its track in a take: 1 the left hand, 2 the
// right, 3 both; the holder named by the track when several hold it) or that the shot's motion makes ride a joint of a
// hand ([f, "ride", {joint: "RightHand", of}] in motions/<shot>.json, from its frame to the prop's next key) is measured
// from the palm of that hand (the wrist and the knuckles): its surface further than HOLD_MM is a fix, the object floats
// beside the hand on screen (a ride keeps a fixed place in the hand's frame, which turns with the wrist). The object is
// its box (or its drawn parts) where its track puts it, turned as the track turns it. Only a character's scene shot is
// measured (isCharacterShot), never a cutaway or an insert. Pure: nothing is read or written.
import { isCharacterShot } from "./shot-kind.mjs";
import { bodyOf, num, poseAt } from "./shot-body.mjs";
import { boxDistance, propObject } from "./action-target.mjs";
import { apply, matFromQuat, sub, T } from "../../src/motion3/compiler/math.js";

export const HOLD_MM = 100; // the object's surface that far from the palm of the hand that has it: it floats
const PALM = ["Hand", "HandMiddle1", "HandIndex1"];
const SIDES = { 1: ["Left"], 2: ["Right"], 3: ["Left", "Right"] };
const ORIGIN = { x: 0, y: 0, z: 0, rot: 0 };
const normId = (s) => String(s ?? "").normalize("NFD").toLowerCase().replace(/[^a-z0-9]+/g, "");
const cm = (metres) => `${Math.round(metres * 100)} cm`;

/** The cast member a lowvis character id stands for ("theo" -> "lowvis-theo", "char_a" -> "char-a"), or null. */
const castOf = (characters, id) => characters.find((c) => [normId(c.id), normId(c.id).replace(/^lowvis/, ""), normId(c.subject)].includes(normId(id))) ?? null;

/** The rides on a hand joint of a motion file: [{ id (its prop), who (cast member), bits, a, b }] in scene frames. */
function handRides(motion, characters, start) {
	const out = [];
	for (const [id, acts] of Object.entries(motion?.spec ?? {})) {
		const keys = (Array.isArray(acts) ? acts : []).filter((a) => Array.isArray(a) && Number.isFinite(Number(a[0]))).sort((x, y) => Number(x[0]) - Number(y[0]));
		keys.forEach(([f, verb, o], i) => {
			const side = /^(Left|Right)Hand/.exec(o?.joint ?? "")?.[1], who = verb === "ride" && side ? castOf(characters, o.of) : null;
			if (who) out.push({ id, who, bits: side === "Left" ? 1 : 2, a: start + Number(f), b: start + (keys[i + 1] ? Number(keys[i + 1][0]) : Infinity) });
		});
	}
	return out;
}

/** An object's track in the cast's takes: { track, owner } or null. */
function trackOf(characters, id) {
	for (const c of characters) { const track = bodyOf(c)?.raw.objects?.[id]; if (track?.pos) return { track, owner: c }; }
	return null;
}

/**
 * The French lines of a shot whose held objects float off the hand: (scene, { shot, row, motion }, frames) -> [sentences].
 * frames: the scene frames measured (action-view.mjs sampleFrames).
 */
export function heldReachLines(scene, { shot, row, motion = null }, frames) {
	if (!isCharacterShot(shot) || !row) return [];
	const characters = (scene.stage?.characters ?? []).filter((c) => !c.hidden && bodyOf(c)), rows = scene.objects ?? [];
	const rides = handRides(motion, characters, Math.round(num(row.startFrame)));
	const ids = new Set(rides.map((r) => propObject(rows, { studioIds: motion?.scene?.studioIds }, r.id)?.id).filter(Boolean));
	for (const c of characters) for (const [id, track] of Object.entries(bodyOf(c).raw.objects ?? {})) if (track.hand) ids.add(id);
	const lines = [];
	for (const id of ids) {
		const object = rows.find((r) => r.id === id), found = object && trackOf(characters, id);
		if (!found) continue;
		const { track, owner } = found, count = track.pos.length / 3, mine = rides.filter((r) => propObject(rows, { studioIds: motion?.scene?.studioIds }, r.id)?.id === id);
		// who has it on frame f, with which hands: its hold, else a ride on a hand
		const holderAt = (f) => {
			const k = Math.max(0, Math.min(count - 1, Math.round(f))), bits = track.hand?.[k] ?? 0;
			if (bits) { const cid = track.holders ? track.holders[(track.holder?.[k] ?? 0) - 1] : owner.id, who = characters.find((c) => c.id === cid); return who ? { who, bits, how: "hold" } : null; }
			const r = mine.find((x) => f >= x.a && f < x.b);
			return r ? { who: r.who, bits: r.bits, how: "ride" } : null;
		};
		const far = [];
		for (const frame of frames) {
			const h = holderAt(frame);
			if (!h) continue;
			const body = bodyOf(h.who), { P } = poseAt(body, frame), k = Math.max(0, Math.min(count - 1, Math.round(frame)));
			const pos = Array.from(track.pos.subarray(k * 3, k * 3 + 3)), back = T(matFromQuat(Array.from(track.quat.subarray(k * 4, k * 4 + 4))));
			const palm = SIDES[h.bits].flatMap((side) => PALM.map((bone) => body.sk.index[`${side}${bone}`])).filter((i) => i !== undefined).map((i) => P[i].map((v) => v * body.size));
			const d = Math.min(...palm.map((p) => Math.max(0, boxDistance(apply(back, sub(p, pos)), object, ORIGIN))));
			if (d * 1000 > HOLD_MM) far.push({ frame, d, ...h });
		}
		if (!far.length) continue;
		const worst = far.reduce((a, s) => (s.d > a.d ? s : a), far[0]), who = worst.who.subject || worst.who.name || worst.who.id;
		const hand = worst.bits === 3 ? "des mains" : `de la main ${worst.bits === 1 ? "gauche" : "droite"}`, name = `« ${object.name || object.id} »`;
		lines.push(worst.how === "ride"
			? `${shot.id} : ${name} flotte à ${cm(worst.d)} ${hand} de ${who} (accroché à la main par un ride, images ${far.map((s) => s.frame).join(", ")}) : un ride garde une place fixe dans le repère de la main, qui tourne avec le poignet ; fais-le tenir par la main (motion : hold sur ${name}, hand R, L ou both ; release pour le lâcher) au lieu du ride`
			: `${shot.id} : ${name} flotte à ${cm(worst.d)} ${hand} de ${who} alors qu'il le tient (images ${far.map((s) => s.frame).join(", ")}) : l'objet n'est pas dans la main ; reprends la prise (hold sur ${name}, la main sur l'objet) et vérifie la taille de l'objet`);
	}
	return lines;
}
