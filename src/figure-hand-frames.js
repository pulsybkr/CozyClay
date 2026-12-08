// Live visible-hand attachment for held objects (G2).
// When a skinned figure (VroidSkin) holds a prop on a track (track.hand[f] > 0: 1 Left, 2 Right, 3 Both),
// the prop is placed in the visible figure's hand by applying the rigid delta M_fig * inv(M_skel) between the
// visible figure's palm frame and the canonical skeleton's palm frame. Outside held frames (hand[f] === 0)
// nothing is applied and the prop follows its track unchanged.
// Browser-safe and node-safe: no three.js, no node:* imports.
import { INDEX as J, JOINT_COUNT, REST, TIPS, qConj, qMul, qRotate } from "./lowvis/rig17.js";
import { add, apply, clamp, mul, quatFromMat, scale, sub, T } from "./motion3/compiler/math.js";
import { palmLocalOffset } from "./figure-arm-ik.js";

/** Frames of smooth fade at mid-clip pick-up / put-down when a hand delta is non-zero. */
const HOLD_FADE = 3;
const GRAB_NEAR = 0.14; // m (times character scale): max palm-to-prop-box gap when disambiguating 2-hand holds

const liveSkins = new Map(); // characterId -> (frame) => { Left, Right } in world space
const smoothstep = t => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };

const qUnit = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
function qSlerp(a, b, t) {
	if (t <= 0) return a;
	if (t >= 1) return b;
	let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
	const s = d < 0 ? -1 : 1;
	d *= s;
	if (d > 0.9995) return qUnit([a[0] * (1 - t) + b[0] * t * s, a[1] * (1 - t) + b[1] * t * s, a[2] * (1 - t) + b[2] * t * s, a[3] * (1 - t) + b[3] * t * s]);
	const th = Math.acos(clamp(d, -1, 1)), sn = Math.sin(th), w0 = Math.sin((1 - t) * th) / sn, w1 = (Math.sin(t * th) / sn) * s;
	return qUnit([a[0] * w0 + b[0] * w1, a[1] * w0 + b[1] * w1, a[2] * w0 + b[2] * w1, a[3] * w0 + b[3] * w1]);
}

/** Carriers (character indices) of prop `p` at frame `f`, following props it rides. */
function propCarriersAt(clip, prop, f, seen = new Set([prop.id])) {
	const index = new Map(clip.characters.map((c, i) => [c.id, i])), props = new Map((clip.props ?? []).map(q => [q.id, q]));
	return [...new Set((prop.by?.[f] ?? []).flatMap(id => index.has(id) ? [index.get(id)] : props.has(id) && !seen.has(id) ? propCarriersAt(clip, props.get(id), f, new Set([...seen, id])) : []))];
}

/** Distance from clip character `c`'s hand palm (`side`: 0 Left, 1 Right) to `prop`'s box at frame `f`. */
function palmGapToProp(c, side, prop, f) {
	const j = side === 0 ? J.LeftHand : J.RightHand, s = c.scale ?? 1;
	const tip = side === 0 ? TIPS.LeftHand : TIPS.RightHand, rest = REST[j];
	const dir = [tip[0] - rest[0], tip[1] - rest[1], tip[2] - rest[2]], dl = Math.hypot(...dir) || 1;
	const o = (f * JOINT_COUNT + j) * 3, qo = (f * JOINT_COUNT + j) * 4;
	const d = qRotate([c.quat[qo], c.quat[qo + 1], c.quat[qo + 2], c.quat[qo + 3]], [dir[0] / dl, dir[1] / dl, dir[2] / dl]);
	const palm = [c.pos[o] + d[0] * 0.08 * s, c.pos[o + 1] + d[1] * 0.08 * s, c.pos[o + 2] + d[2] * 0.08 * s];
	const last = prop.pos.length / 3 - 1, k = Math.min(f, last);
	const pq = [prop.quat[k * 4], prop.quat[k * 4 + 1], prop.quat[k * 4 + 2], prop.quat[k * 4 + 3]];
	const pp = [prop.pos[k * 3], prop.pos[k * 3 + 1], prop.pos[k * 3 + 2]];
	const loc = qRotate(qConj(pq), [palm[0] - pp[0], palm[1] - pp[1], palm[2] - pp[2]]);
	const half = prop.shape === "sphere" ? [prop.size[0] / 2, prop.size[0] / 2, prop.size[0] / 2] : [prop.size[0] / 2, prop.size[1] / 2, prop.size[2] / 2];
	return Math.hypot(Math.max(0, Math.abs(loc[0]) - half[0]), Math.max(0, Math.abs(loc[1]) - half[1]), Math.max(0, Math.abs(loc[2]) - half[2]));
}

/** Hand bitmask (0 none, 1 L, 2 R, 3 Both) for clip character `index` holding `prop` at frame `f`. */
function holdBitsAt(clip, prop, index, f) {
	const c = clip?.characters?.[index];
	if (!c) return 0;
	const h = (c.holds?.[f] ?? 0) & 3;
	if (h === 1 || h === 2) return h;
	if (h === 3) {
		const s = c.scale ?? 1, gL = palmGapToProp(c, 0, prop, f), gR = palmGapToProp(c, 1, prop, f), lim = GRAB_NEAR * s;
		const nearL = gL <= lim, nearR = gR <= lim;
		return nearL && nearR ? 3 : nearL ? 1 : nearR ? 2 : (gL <= gR ? 1 : 2);
	}
	return 0;
}

/**
 * Per-frame hand hold bitmask (`Uint8Array(F)`: 0 not held by owner, 1 Left, 2 Right, 3 Both) for moving `prop`
 * owned by clip character `ownerIndex`. Returns `null` when never held by `ownerIndex`.
 */
export function extractPropHoldHands(clip, prop, ownerIndex) {
	const c = clip?.characters?.[ownerIndex], F = clip?.frameCount ?? 0;
	if (!c || !prop?.by || F <= 0) return null;
	const out = new Uint8Array(F);
	for (let f = 0; f < F; f++) {
		if (!propCarriersAt(clip, prop, f).includes(ownerIndex)) continue;
		out[f] = holdBitsAt(clip, prop, ownerIndex, f);
	}
	return out.some(v => v !== 0) ? out : null;
}

/**
 * Full per-frame hold metadata `{ hand?, holders?, holder? }` for moving `prop` across ALL characters in `clip`.
 * When every held frame belongs to `ownerIndex`, omits `holders`/`holder` (0 extra bytes, legacy format).
 * When another character holds `prop` on any frame (e.g. same-shot handoff A -> B), records `holders` (Studio ids)
 * and 1-based per-frame `holder` index so each frame attaches to its true visible carrier.
 */
export function extractPropHoldTrack(clip, prop, ownerIndex, characterIds = null) {
	const F = clip?.frameCount ?? 0;
	if (!clip?.characters?.length || !prop?.by || F <= 0) return {};
	const hand = new Uint8Array(F), holder = new Uint8Array(F), holders = [], indexOf = new Map();
	const idOf = i => characterIds?.[i] ?? clip.characters[i]?.id ?? null;
	const ownerId = idOf(ownerIndex);
	for (let f = 0; f < F; f++) {
		const carriers = propCarriersAt(clip, prop, f);
		// Only attach when a single character unambiguously carries the prop on frame f.
		if (carriers.length !== 1) continue;
		const ci = carriers[0], bits = holdBitsAt(clip, prop, ci, f), cid = idOf(ci);
		if (!bits || !cid) continue;
		let slot = indexOf.get(cid);
		if (!slot) { holders.push(cid); slot = holders.length; indexOf.set(cid, slot); }
		hand[f] = bits;
		holder[f] = slot;
	}
	if (!holders.length) return {};
	const multi = holders.some(cid => cid !== ownerId);
	return multi ? { hand, holders, holder } : { hand };
}

/**
 * Canonical palm frames `{ Left, Right }` from `carryAcross` outputs: each has `{ skelPos, skelQuat, figPos, figQuat }`
 * in the character's canonical placement frame (both rotations in `from`'s canonical axes so they compare directly).
 */
export function canonicalPalmFrames(from, to, carryRest, src, out) {
	const res = {};
	for (const side of ["Left", "Right"]) {
		const hf = from.index[`${side}Hand`], ht = to.index[`${side}Hand`];
		if (hf === undefined || ht === undefined || !carryRest[ht]) continue;
		const skelPos = add(src.P[hf], apply(src.R[hf], palmLocalOffset(from, side)));
		const figPos = add(out.P[ht], apply(out.R[ht], palmLocalOffset(to, side)));
		const skelQuat = quatFromMat(src.R[hf]);
		const figQuat = quatFromMat(mul(out.R[ht], T(carryRest[ht])));
		res[side] = { skelPos, skelQuat, figPos, figQuat };
	}
	return res;
}

/** Transforms canonical palm frames into scene world space via parent rigid transform `{ pos, quat }` and `charScale`. */
export function worldPalmFrames(canonical, parentPos, parentQuat, charScale = 1) {
	const out = {};
	for (const side of ["Left", "Right"]) {
		const c = canonical?.[side];
		if (!c) continue;
		const toW = p => add(parentPos, qRotate(parentQuat, scale(p, charScale)));
		out[side] = {
			skelPos: toW(c.skelPos),
			skelQuat: qUnit(qMul(parentQuat, c.skelQuat)),
			figPos: toW(c.figPos),
			figQuat: qUnit(qMul(parentQuat, c.figQuat)),
		};
	}
	return out;
}

/**
 * Smooth edge weight (0..1) inside a held span so mid-clip pick-up / put-down or A->B handoff never teleports the prop.
 * Frames held from frame 0 (or through the last frame) get weight 1 immediately with no fade.
 */
export function holdEdgeWeight(handTrack, frame, fade = HOLD_FADE, holderTrack = null) {
	if (!handTrack?.length) return 0;
	const n = handTrack.length, f = Math.max(0, Math.min(n - 1, Math.round(frame) || 0));
	if (!handTrack[f]) return 0;
	if (fade <= 0) return 1;
	const curHolder = holderTrack ? holderTrack[f] : 0;
	const sameSpan = k => Boolean(handTrack[k]) && (!holderTrack || holderTrack[k] === curHolder);
	let start = f;
	while (start > 0 && sameSpan(start - 1)) start--;
	let end = f;
	while (end + 1 < n && sameSpan(end + 1)) end++;
	const wIn = start === 0 ? 1 : smoothstep((f - start + 1) / (fade + 1));
	const wOut = end === n - 1 ? 1 : smoothstep((end - f + 1) / (fade + 1));
	return Math.min(wIn, wOut);
}

/**
 * Rigid world delta `{ pos, quat }` mapping skeleton-palm world space to figure-palm world space:
 *   M_delta = M_fig * inv(M_skel)  (for 1 hand: Left=1 or Right=2)
 *   or midpoint translation (for both hands: 3), blended from identity by `weight`.
 */
export function heldObjectDelta(worldHands, handBits, weight = 1) {
	if (!worldHands || !(handBits > 0) || !(weight > 0)) return null;
	const w = clamp(weight, 0, 1);
	if (handBits === 3 && worldHands.Left && worldHands.Right) {
		const dL = sub(worldHands.Left.figPos, worldHands.Left.skelPos);
		const dR = sub(worldHands.Right.figPos, worldHands.Right.skelPos);
		return { pos: scale(add(dL, dR), 0.5 * w), quat: [0, 0, 0, 1] };
	}
	const h = handBits === 1 ? worldHands.Left : worldHands.Right;
	if (!h) return null;
	const qFull = qUnit(qMul(h.figQuat, qConj(h.skelQuat)));
	const q = qSlerp([0, 0, 0, 1], qFull, w);
	const pFull = sub(h.figPos, qRotate(qFull, h.skelPos));
	const pos = w >= 1 ? pFull : sub(add(h.skelPos, scale(sub(h.figPos, h.skelPos), w)), qRotate(q, h.skelPos));
	return { pos, quat: q };
}

/** Applies rigid `{ pos, quat }` delta to a prop's `{ pos, quat }` (for pure Node testing without three.js). */
export function applyRigidDelta(delta, propPos, propQuat) {
	if (!delta) return { pos: propPos.slice(), quat: propQuat.slice() };
	return { pos: add(delta.pos, qRotate(delta.quat, propPos)), quat: qUnit(qMul(delta.quat, propQuat)) };
}

/** Register a live VroidSkin hand-frame evaluator for `characterId`; returns an unregister function. */
export function registerFigureHands(characterId, evaluator) {
	if (!characterId || typeof evaluator !== "function") return () => {};
	liveSkins.set(characterId, evaluator);
	return () => { if (liveSkins.get(characterId) === evaluator) liveSkins.delete(characterId); };
}

/** Evaluates the held-object rigid world delta for scene object `id` at `frame`, or null when not held on a VroidSkin. */
export function heldTrackDelta(id, frame, take) {
	const track = take?.objectTracks?.get?.(id);
	if (!track?.hand) return null;
	const f = Math.max(0, Math.min(track.frameCount - 1, Math.round(frame) || 0));
	const bits = track.hand[f];
	if (!bits) return null;
	let holderId = track.characterId;
	if (track.holder) {
		const slot = track.holder[f];
		if (!slot) return null;
		holderId = track.holders?.[slot - 1] ?? null;
	}
	if (!holderId) return null;
	const evaluator = liveSkins.get(holderId);
	if (!evaluator) return null;
	const worldHands = evaluator(frame);
	return heldObjectDelta(worldHands, bits, holdEdgeWeight(track.hand, f, HOLD_FADE, track.holder ?? null));
}
