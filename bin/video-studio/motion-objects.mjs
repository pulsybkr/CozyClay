// The set objects a shot's motion moves, for the file motion path (motion-shots.mjs). The Studio installs a clip with
// editor actions (src/lowvis/studio/install.js installClip): each moving prop that is a Studio object rides a track of
// the take of the character that handles it. Here the same installClip runs against a recorder instead of an editor: the
// raw take it hands to motion.v4.install for each character is the shot's take, object tracks included, and the stand-ins
// it would add are the props the motion moves that the set does not have. The episode's scene-long take then gets each
// object's track over the frames of the shots that move it, the object standing where the set puts it before the first.
// After a shot that moves it, a later shot whose spec does not name it leaves it where it was: held (hand bits set) at the
// last frame of that shot, it keeps its place in the holding hand (its pose relative to the hand bone of the canonical
// skeleton, as at that frame) over every frame where the holder has a take, so it follows the hand while the holder walks
// or gestures, hand bits kept, until a shot moves it again (a release, a place, a new hold); over a frame without a take
// of the holder (an insert, a shot without that character) and for an object nobody holds, it keeps its last place.
// No attach to a bone is made (the Studio's attach would hold for every shot of the set): it is all in the track.
import { encodeRawTrack, decodeRawTrack } from "../../src/motion-v4/track/codec.js";
import { cutReleases } from "./cut-releases.mjs";
import { sceneGrasps } from "./motion-grasps.mjs";
import { installClip } from "../../src/lowvis/studio/install.js";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { qAxisAngle, qConj, qMul, qRotate } from "../../src/lowvis/rig17.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { fk } from "../../src/motion3/compiler/skeleton.js";
import { quatFromMat } from "../../src/motion3/compiler/math.js";

const MADE = "\u0000stand-in:"; // the id the recorder gives a stand-in: no Studio object has it
const RAD = Math.PI / 180;

/**
 * shotTakes(clip, ids, look) -> { tracks: { <Studio character id, or the clip's id for a character the set lacks>:
 * encoded raw take }, missing: [<prop id>] }: the takes installClip would install for a clip written over the set's scene
 * (studioScene ids: a prop with a listed id IS that object), each with the tracks of the objects that character
 * handles; missing: the props the clip moves that are not objects of the set (a line by its id).
 */
export async function shotTakes(clip, ids, look, spec = null, scene = null) {
	const takes = {}, made = new Map();
	let n = 0;
	const run = (action, args) => {
		if (action === "object.sculpt" || action === "object.add") { const id = `${MADE}${++n}`; made.set(id, String(args?.name ?? "")); return { affectedIds: [id] }; }
		if (action === "motion.v4.install") takes[args.characterId] = args.raw;
		return { affectedIds: [] };
	};
	// every listed object as one others are grouped under: installClip then keeps it on a track, never on a bone
	const existing = { ...ids, props: Object.fromEntries(Object.entries(ids?.props ?? {}).map(([id, p]) => [id, { ...p, group: true }])) };
	const done = await installClip(clip, run, { existing, turn: true, body: look, spec, source: scene ? { scene, spec } : null });
	const moving = new Set(done.moving ?? []), missing = new Set();
	for (const [id, name] of made) if (moving.has(id)) missing.add(name.replace(/~\d+$/, ""));
	const tracks = {};
	clip.characters.forEach((c, i) => {
		const studioId = ids?.characters?.[c.id];
		const raw = studioId ? takes[studioId] : null;
		if (!raw) { tracks[c.id] = encodeRawTrack(clipTrack(clip, i, { spec, scene, existing })); return; }
		tracks[studioId] = { ...raw, objects: Object.fromEntries(Object.entries(raw.objects ?? {}).filter(([id]) => !id.startsWith(MADE))) };
	});
	// installClip omits vis when all frames are 1; keep an explicit `show` so stitching turns a carried `hide` back on
	const firstTrack = Object.values(tracks)[0];
	if (spec && typeof spec === "object" && firstTrack) {
		const allShown = Buffer.from(new Uint8Array(clip.frameCount).fill(1)).toString("base64");
		for (const [propKey, acts] of Object.entries(spec)) {
			const objId = ids?.props?.[propKey]?.id;
			if (!objId || !Array.isArray(acts) || !acts.some(a => Array.isArray(a) && a[1] === "show")) continue;
			if (Object.values(tracks).some(t => t.objects?.[objId]?.vis)) continue;
			const owner = Object.values(tracks).find(t => t.objects?.[objId]) ?? firstTrack;
			owner.objects = { ...(owner.objects ?? {}), [objId]: { ...(owner.objects?.[objId] ?? {}), vis: allShown } };
		}
	}
	return { tracks, missing: [...missing] };
}

/** Fills each frame `covered` (a Uint8Array) leaves out from the nearest covered frame, copy(to, from): the last covered
 *  frame before it, else (back) the first after it. A frame no compiled shot covers (a cutaway or an insert nobody
 *  animates) keeps what the body or object did next to it, not a rest pose. Nothing covered: nothing done. */
export function holdGaps(covered, copy, back = true) {
	const first = covered.indexOf(1);
	if (first < 0) return;
	for (let f = 0, last = -1; f < covered.length; f++) {
		if (covered[f]) last = f;
		else if (last >= 0) copy(f, last);
		else if (back) copy(f, first);
	}
}

/** A set object's place as a take's object track holds it: its base pivot and its turn (the Studio's XYZ degrees). */
const restOf = row => ({ pos: [Number(row.x) || 0, Number(row.y) || 0, Number(row.z) || 0], quat: qMul(qMul(qAxisAngle([1, 0, 0], (Number(row.rotX) || 0) * RAD), qAxisAngle([0, 1, 0], (Number(row.rot) || 0) * RAD)), qAxisAngle([0, 0, 1], (Number(row.rotZ) || 0) * RAD)) });

/**
 * handFrames(records, totalFrames, skeleton) -> (characterId, f, bits) -> { pos, quat } | null: the world frame of the
 * hand `bits` names (1 left, 2 right; 3 both: between the two hands, turned as the chest) at scene frame f in the take
 * of the shot that covers f for that character (the last such record, as motion-shots.mjs stitches the bodies), on the
 * canonical skeleton, joints scaled as the take's body; null when no record has a take of that character there.
 */
function handFrames(records, totalFrames, skeleton) {
	const sk = skeletonFor(skeleton?.model), shots = new Map(), takes = new Map();
	if (!sk) return () => null;
	const shotOf = characterId => {
		if (!shots.has(characterId)) {
			const at = new Int32Array(totalFrames).fill(-1);
			records.forEach(({ shotRow, data }, r) => {
				if (data.tracks?.[characterId]) at.fill(r, Math.max(0, Math.round(shotRow.startFrame ?? 0)), Math.min(totalFrames - 1, Math.round(shotRow.endFrame ?? (totalFrames - 1))) + 1);
			});
			shots.set(characterId, at);
		}
		return shots.get(characterId);
	};
	return (characterId, f, bits) => {
		const r = shotOf(characterId)[f];
		if (r < 0) return null;
		const key = `${r}\u0000${characterId}`;
		if (!takes.has(key)) takes.set(key, decodeRawTrack(records[r].data.tracks[characterId], skeleton));
		const t = takes.get(key), B = t.bones.length, k = Math.min(t.frameCount - 1, f - Math.max(0, Math.round(records[r].shotRow.startFrame ?? 0))), s = t.scale ?? 1;
		const st = fk(sk, Array.from({ length: B }, (_, b) => Array.from(t.rot.subarray((k * B + b) * 4, (k * B + b) * 4 + 4))), Array.from(t.hips.subarray(k * 3, k * 3 + 3)));
		const L = sk.index.LeftHand, R = sk.index.RightHand;
		const p = bits === 1 ? st.P[L] : bits === 2 ? st.P[R] : st.P[L].map((v, i) => (v + st.P[R][i]) / 2);
		return { pos: p.map(v => v * s), quat: quatFromMat(st.R[bits === 1 ? L : bits === 2 ? R : sk.index.Spine2 ?? sk.index.Hips]) };
	};
}

/**
 * sceneObjectTracks(scene, records, totalFrames, skeleton) -> Map(<character id> -> { <object id>: { pos, quat, vis? } }):
 * for every set object a shot's take moves, one track over the whole scene: the shot's poses over its frames, the set's
 * place elsewhere; it goes in the take of the character that moves it on the most frames (the Studio plays one track per
 * object). records: [{ shotRow, data }] as motion-shots.mjs stitches them.
 */
export function sceneObjectTracks(scene, records, totalFrames, skeleton, cinematic = false) {
	const releases = cinematic ? cutReleases(records) : new Map();
	const rows = new Map((scene.objects ?? []).map(row => [row.id, row])), order = (scene.stage?.characters ?? []).map(c => c.id), per = new Map();
	for (const { shotRow, data } of records) for (const [characterId, encoded] of Object.entries(data.tracks ?? {})) {
		if (!order.includes(characterId) || !Object.keys(encoded?.objects ?? {}).length) continue;
		const decoded = decodeRawTrack(encoded, skeleton), start = Math.max(0, Math.round(shotRow.startFrame ?? 0)), end = Math.min(totalFrames - 1, Math.round(shotRow.endFrame ?? (totalFrames - 1)));
		for (const [id, track] of Object.entries(decoded.objects)) {
			if (!rows.has(id)) continue;
			const entry = per.get(id) ?? per.set(id, { frames: new Map(), spans: [] }).get(id);
			entry.frames.set(characterId, (entry.frames.get(characterId) ?? 0) + end - start + 1);
			entry.spans.push({ start, end, track, F: decoded.frameCount, characterId });
		}
	}
	const out = new Map(), handAt = handFrames(records, totalFrames, skeleton);
	for (const [id, { frames, spans }] of per) {
		const owner = order.reduce((best, c) => ((frames.get(c) ?? 0) > (frames.get(best) ?? 0) ? c : best), order.find(c => frames.has(c)));
		const rest = restOf(rows.get(id)), pos = new Float32Array(totalFrames * 3), quat = new Float32Array(totalFrames * 4);
		const shown = spans.some(s => s.track.vis), vis = shown ? new Uint8Array(totalFrames).fill(1) : null;
		const lit = spans.some(s => s.track.lvl), lvl = lit ? new Float32Array(totalFrames).fill(1) : null; // how lit it is (0..4), 1 where no shot writes it
		const held = spans.some(s => s.track.hand), hand = held ? new Uint8Array(totalFrames) : null;
		const holder = held ? new Uint8Array(totalFrames) : null, holders = [], holderSlot = new Map(), covered = new Uint8Array(totalFrames);
		for (let f = 0; f < totalFrames; f++) { pos.set(rest.pos, f * 3); quat.set(rest.quat, f * 4); }
		for (const { start, end, track, F, characterId } of spans.slice().sort((a, b) => a.start - b.start)) for (let f = start; f <= end; f++) {
			const src = Math.min(F - 1, f - start);
			covered[f] = 1;
			if (track.pos) { pos.set(track.pos.subarray(src * 3, src * 3 + 3), f * 3); quat.set(track.quat.subarray(src * 4, src * 4 + 4), f * 4); }
			if (vis && track.vis) vis[f] = track.vis[src];
			if (lvl && track.lvl) lvl[f] = track.lvl[src];
			if (hand) {
				const bits = track.hand ? track.hand[src] : 0;
				const cid = !bits ? null : track.holder ? (track.holder[src] > 0 ? track.holders?.[track.holder[src] - 1] ?? null : null) : characterId;
				if (bits && cid) {
					let slot = holderSlot.get(cid);
					if (!slot) { holders.push(cid); slot = holders.length; holderSlot.set(cid, slot); }
					hand[f] = bits;
					holder[f] = slot;
				} else {
					hand[f] = 0;
					holder[f] = 0;
				}
			}
		}
		// after a shot that moved or hid it, the object stays where that shot left it (visibility included): held there, in
		// the holder's hand wherever the holder has a take (its pose relative to that hand as at the last held frame), else at
		// its last place; before, the set's
		// At a cut, an untracked release returns to the prop's authored set
		// placement. Carry visibility and light state across that cut.
		for (const [f, actor] of releases.get(id) ?? []) {
			if (!hand || f >= totalFrames || covered[f]) continue;
			let prev = f - 1;
			while (prev >= 0 && !covered[prev]) prev--;
			if (prev < 0 || !hand[prev] || holders[holder[prev] - 1] !== actor) continue;
			covered[f] = 1;
			if (vis) vis[f] = vis[prev];
			if (lvl) lvl[f] = lvl[prev];
		}
		let grip = null;
		holdGaps(covered, (to, from) => {
			if (vis) vis[to] = vis[from];
			if (lvl) lvl[to] = lvl[from];
			if (hand) {
				const shownNow = !vis || vis[to] === 1;
				hand[to] = shownNow ? hand[from] : 0;
				holder[to] = shownNow ? holder[from] : 0;
			}
			const bits = hand?.[to], cid = bits ? holders[holder[to] - 1] : null;
			if (cid && grip?.from !== from) {
				const h = handAt(cid, from, bits), p = Array.from(pos.subarray(from * 3, from * 3 + 3)), q = Array.from(quat.subarray(from * 4, from * 4 + 4));
				grip = { from, rel: h && { pos: qRotate(qConj(h.quat), [p[0] - h.pos[0], p[1] - h.pos[1], p[2] - h.pos[2]]), quat: qMul(qConj(h.quat), q) } };
			}
			const h = cid && grip.rel ? handAt(cid, to, bits) : null;
			if (!h) { pos.copyWithin(to * 3, (to - 1) * 3, to * 3); quat.copyWithin(to * 4, (to - 1) * 4, to * 4); return; } // the last place
			const o = qRotate(h.quat, grip.rel.pos);
			pos.set([h.pos[0] + o[0], h.pos[1] + o[1], h.pos[2] + o[2]], to * 3);
			quat.set(qMul(h.quat, grip.rel.quat), to * 4);
		}, false);
		const multi = Boolean(held && holders.some(cid => cid !== owner));
		(out.get(owner) ?? out.set(owner, {}).get(owner))[id] = { pos, quat, ...(vis ? { vis } : {}), ...(lvl && lvl.some(v => v !== 1) ? { lvl } : {}), ...(hand ? { hand } : {}), ...(multi ? { holders, holder } : {}) };
	}
	return out;
}

/** Stitches per-shot optional Uint8Array channels (`contacts`, `handPoses`) for `characterId` over `totalFrames`. */
export function sceneHandChannels(hits, characterId, totalFrames, skeleton, scale = 1) {
	const grips = sceneGrasps(totalFrames, scale);
	let contacts = null, handPoses = null, idle = null; // idle: the share of its own idling a VRM player adds (take.idle, 100 where a shot has none)
	const covered = new Uint8Array(totalFrames);
	for (const { shotRow, data } of hits) {
		const decoded = decodeRawTrack(data.tracks[characterId], skeleton);
		const startF = Math.max(0, Math.round(shotRow.startFrame ?? 0));
		const endF = Math.min(totalFrames - 1, Math.round(shotRow.endFrame ?? (totalFrames - 1)));
		covered.fill(1, startF, endF + 1);
		grips.put(decoded, startF, endF);
		for (let f = startF; f <= endF; f++) {
			const k = Math.min(decoded.frameCount - 1, f - startF);
			if (decoded.contacts) contacts ??= new Uint8Array(totalFrames);
			if (decoded.handPoses) handPoses ??= new Uint8Array(totalFrames);
			if (decoded.idle) idle ??= new Uint8Array(totalFrames).fill(100);
			if (contacts) contacts[f] = decoded.contacts?.[k] ?? 0;
			if (handPoses) handPoses[f] = decoded.handPoses?.[k] ?? 0;
			if (idle) idle[f] = decoded.idle?.[k] ?? 100;
		}
	}
	holdGaps(covered, (to, from) => {
		grips.copy(to, from);
		if (contacts) contacts[to] = contacts[from];
		if (handPoses) handPoses[to] = handPoses[from];
		if (idle) idle[to] = idle[from];
	});
	return { ...grips.channels(), ...(contacts ? { contacts } : {}), ...(handPoses ? { handPoses } : {}), ...(idle ? { idle } : {}) };
}
