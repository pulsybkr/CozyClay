// The presence check of video_check_shots, by geometry alone (no picture, no judge): within each visit (consecutive shots
// of the edit in one set), a visible non-extra character framed in a scene shot before the first shot of the visit that
// names it, never named in that visit, or still framed after a shot whose action says it leaves, draws a note in French
// proposing to park or move the character out of frame. When the caller supplies an explicit schema-agnostic
// `expectedPresent` resolver for a scene shot, an unexpected framed character is promoted to a blocking defect (`fix`),
// while expected characters draw neither fix nor note. Background extras (`sets.<id>.extras`), B-roll, inserts and
// establishing shots are always exempt. Never pushes toward tighter framing. Character matching normalizes case, accents
// and the lowvis- prefix so lowvis-Julie matches "Julie". Occlusion tests walls and large static furniture only (never
// small or handheld props). Pure: nothing is read or written.
import { castAimPoint } from "../../src/camera-direction.js";
import { bodyScale } from "../../src/lowvis/studio/figure.js";
import { shotAspectRatio, SUBJECT_HEIGHT_M } from "../../src/shot.js";
import { inObject, sidesOf } from "./action-target.mjs";
import { castKey } from "./cast.mjs";
import { extraKeysForSet, isExtraCharacter } from "./presence-extras.mjs";
import { expectedPresentFor } from "./presence.mjs";
import { isWallLike } from "./set-quality.mjs";
import { bodyOf, cameraTrack, characterShownAt, num, shotCast } from "./shot-body.mjs";
import { isCharacterShot, isFocusShot } from "./shot-kind.mjs";
import { stateIssues } from "./state-advice.mjs";

const DEG = Math.PI / 180;
const SAMPLES = 5; // frames sampled across each scene shot
const HEAD_UP = 0.45; // metres from chest (castAimPoint) to head middle, per unit of scale
const MIN_HEIGHT = 0.15; // minimum projected body height as a share of frame height
const MIN_FRAMED = 3; // out of SAMPLES frames in frame
const MIN_CLEAR = 2; // out of SAMPLES frames unoccluded by walls or large furniture
const EXIT_VERB = /\bsort(?:ent)?\b|s[’'][eé]loign|s[’']en va|\bquitt|\bpart(?:ent)?\b|dispara[iî]|\bleaves?\b|\bexits?\b|walks?\s+(?:away|out)|goes?\s+away|steps?\s+out/i;
const GENERIC_ID = /^(?:char-[a-z0-9]+|character-[a-z0-9-]+)$/i;
const NON_SOLID = new Set(["light", "effect", "empty"]);

const sceneOf = (scenes, timeline, set) => scenes.find((sc) => sc.id === `set-${set}` || sc.id === set) ?? scenes.find((sc) => sc.name === (timeline.sets?.[set]?.name || set));
const foldText = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const stripLowvis = (id) => String(id ?? "").replace(/^lowvis-/i, "");
const nameOf = (c) => String(c?.subject || c?.name || stripLowvis(c?.id) || c?.id || "").trim();

/** Normalized cast keys identifying a character (subject, name, lowvis-stripped id, or non-generic id). */
function charKeys(c) {
	const rawId = String(c?.id ?? ""), stripped = /^lowvis-/i.test(rawId) ? castKey(stripLowvis(rawId)) : "";
	const keys = [castKey(c?.subject), castKey(c?.name), stripped].filter(Boolean);
	if (!keys.length && rawId && !GENERIC_ID.test(rawId)) { const k = castKey(rawId); if (k) keys.push(k); }
	return [...new Set(keys)];
}

/** True when a cast name (subject, faces key, says key) refers to character `c`. */
function matchesName(c, rawName) {
	const key = castKey(rawName);
	if (!key) return false;
	return charKeys(c).includes(key) || castKey(stripLowvis(c?.id)) === key;
}

/** True when `shot` (or its scene row) mentions character `c` via subject, faces, says, subjectIds or action text. */
function mentionedInShot(c, shot, row) {
	if (row?.subjectIds?.includes(c.id)) return true;
	if (shot?.subject && matchesName(c, shot.subject)) return true;
	if (Object.keys(shot?.faces ?? {}).some((n) => matchesName(c, n))) return true;
	if (Object.keys(shot?.says ?? {}).some((n) => matchesName(c, n))) return true;
	const action = foldText(shot?.action);
	if (!action) return false;
	return charKeys(c).some((key) => key.length >= 2 && new RegExp(`(?:^|[^a-z0-9])${key.replace(/-/g, "[\\s_-]+")}(?:[^a-z0-9]|$)`).test(action));
}

/** World point projected on the camera picture ({ x, y } in -1..1 inside, plus depth and tanV), or null behind it. */
function project(cam, p, aspect) {
	const yaw = num(cam.yaw), pitch = num(cam.pitch), roll = num(cam.rollDeg) * DEG;
	const f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
	const r0 = [Math.cos(yaw), 0, -Math.sin(yaw)], u0 = [Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)];
	const r = r0.map((v, k) => v * Math.cos(roll) + u0[k] * Math.sin(roll)), u = u0.map((v, k) => -r0[k] * Math.sin(roll) + v * Math.cos(roll));
	const v = [p.x - cam.pos.x, p.y - cam.pos.y, p.z - cam.pos.z], dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
	const depth = dot(f), tanV = Math.tan((num(cam.fovDeg, 45) * DEG) / 2);
	return depth <= 0.1 ? null : { x: dot(r) / (depth * tanV * aspect), y: dot(u) / (depth * tanV), depth, tanV };
}

const inside = (q) => Boolean(q) && Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1;

/** Walls and large static furniture that can hide a character (excludes small/handheld props and tracked objects). */
function occludersOf(scene) {
	const tracked = new Set((scene.stage?.characters ?? []).flatMap((c) => Object.keys(bodyOf(c)?.raw?.objects ?? {})));
	const boxes = [];
	for (const row of scene.objects ?? []) {
		if (!row || row.hidden || row.attach || NON_SOLID.has(row.renderer) || tracked.has(row.id)) continue;
		const [w, h, d] = sidesOf(row);
		if (w <= 0 || h <= 0 || d <= 0) continue;
		if (!isWallLike(row) && !(h >= 0.75 && Math.max(w, d) >= 0.6 && !(w >= 4 && d >= 4))) continue;
		boxes.push({ at: { x: num(row.x), y: num(row.y), z: num(row.z), rot: num(row.rot) }, half: [w / 2, h, d / 2] });
	}
	return boxes;
}

/** True when the segment from camPos to pt intersects the oriented box strictly between them (camera outside box). */
function hitsBox(camPos, pt, { at, half: [hw, h, hd] }) {
	const a = inObject(camPos, at), b = inObject(pt, at);
	if (a[0] >= -hw && a[0] <= hw && a[1] >= 0 && a[1] <= h && a[2] >= -hd && a[2] <= hd) return false;
	const mins = [-hw, 0, -hd], maxs = [hw, h, hd];
	let t0 = 0.02, t1 = 0.98;
	for (let i = 0; i < 3; i++) {
		const d = b[i] - a[i];
		if (Math.abs(d) < 1e-8) { if (a[i] < mins[i] || a[i] > maxs[i]) return false; continue; }
		let lo = (mins[i] - a[i]) / d, hi = (maxs[i] - a[i]) / d;
		if (lo > hi) [lo, hi] = [hi, lo];
		t0 = Math.max(t0, lo);
		t1 = Math.min(t1, hi);
		if (t0 > t1) return false;
	}
	return true;
}

/** Measure each visible character over SAMPLES frames of one shot row: Map(charId -> { framed, clear }). */
function measureShot(scene, row, chars, occluders) {
	const start = Math.round(num(row.startFrame)), end = Math.max(start, Math.round(num(row.endFrame, start)));
	const cast = shotCast(scene, end), camAt = cameraTrack(scene, row, cast), aspect = shotAspectRatio(scene.stage?.shotAspect);
	const frames = Array.from({ length: SAMPLES }, (_, i) => Math.round(start + ((end - start) * i) / (SAMPLES - 1)));
	const counts = new Map(chars.map((c) => [c.id, { framed: 0, clear: 0 }]));
	for (const frame of frames) {
		const cam = camAt(frame);
		if (!cam?.pos) continue;
		const camPos = [cam.pos.x, cam.pos.y, cam.pos.z];
		for (const c of chars) {
			if (!characterShownAt(c, frame)) continue;
			const chest = castAimPoint(c.id, frame, cast);
			if (!chest) continue;
			const s = bodyScale(c), head = { x: chest.x, y: chest.y + HEAD_UP * s, z: chest.z };
			const pChest = project(cam, chest, aspect), pHead = project(cam, head, aspect);
			const headIn = inside(pHead), chestIn = inside(pChest);
			if (!headIn && !chestIn) continue;
			const ref = headIn ? pHead : pChest;
			const bodyH = Math.min(SUBJECT_HEIGHT_M * s, Math.max(0.6 * s, head.y - num(c.y) + 0.1 * s));
			if (bodyH / (2 * ref.depth * ref.tanV) < MIN_HEIGHT) continue;
			const stat = counts.get(c.id);
			stat.framed += 1;
			const open = (pt) => !occluders.some((box) => hitsBox(camPos, [pt.x, pt.y, pt.z], box));
			if ((headIn && open(head)) || (chestIn && open(chest))) stat.clear += 1;
		}
	}
	return counts;
}

/** Group timeline.shots into consecutive visits of the same set: [{ set, startIdx, endIdx, shots }]. */
function groupVisits(shots) {
	const visits = [];
	shots.forEach((shot, index) => {
		const last = visits.at(-1);
		if (last && last.set === shot.set) { last.shots.push(shot); last.endIdx = index; }
		else visits.push({ set: shot.set, startIdx: index, endIdx: index, shots: [shot] });
	});
	return visits;
}

function noteText(name, shotId, framed, reason, refShotId) {
	const tail = "place-le hors du décor dans ce plan ou sors-le du champ (note géométrique, jamais bloquante)";
	if (reason === "before") return `${shotId} : ${name} est à l'image dans ${shotId} (${framed} images sur ${SAMPLES}) mais n'entre qu'en ${refShotId} : ${tail}`;
	if (reason === "after") return `${shotId} : ${name} est à l'image dans ${shotId} (${framed} images sur ${SAMPLES}) alors qu'il sort en ${refShotId} : ${tail}`;
	return `${shotId} : ${name} est à l'image dans ${shotId} (${framed} images sur ${SAMPLES}) mais n'est pas annoncé dans cette visite : s'il ne doit pas être là, ${tail}`;
}

function fixText(name, shotId, framed) {
	return `${shotId} : ${name} est à l'image dans ${shotId} (${framed} images sur ${SAMPLES}) alors qu'il n'est pas attendu dans ce plan : place-le hors du décor ou masque-le pour ce plan`;
}

/** Normalize an explicit expected-present entry for one shot into a Set of castKeys, or null to fall back to heuristics. */
function expectedKeysForShot(expectedPresent, shot, visit) {
	if (!expectedPresent || !shot?.id) return null;
	let raw;
	if (typeof expectedPresent === "function") raw = expectedPresent(shot, visit);
	else if (expectedPresent instanceof Map) raw = expectedPresent.has(shot.id) ? expectedPresent.get(shot.id) : null;
	else if (typeof expectedPresent === "object" && Object.prototype.hasOwnProperty.call(expectedPresent, shot.id)) raw = expectedPresent[shot.id];
	else return null;
	if (raw == null) return null;
	const items = typeof raw === "string" ? [raw] : typeof raw[Symbol.iterator] === "function" ? raw : [];
	const keys = new Set();
	for (const item of items) {
		const key = castKey(typeof item === "string" ? item : item?.name ?? "");
		if (key) keys.add(key);
	}
	return keys;
}

const isExpected = (c, expectedKeys) => charKeys(c).some((k) => expectedKeys.has(k)) || expectedKeys.has(castKey(stripLowvis(c?.id)));

/**
 * presenceIssues(timeline, scenes, { set, expectedPresent }?) -> { fix: [...], notes: [...] } for non-extra visible
 * characters framed in a scene shot unexpectedly (blocking `fix` when `expectedPresent` supplies an explicit list for
 * that shot; visit-level heuristic `notes` otherwise; extras, broll, inserts and establishing shots are always exempt).
 */
export function presenceIssues(timeline, scenes = [], { set = null, expectedPresent = null } = {}) {
	const fix = [], notes = [], shots = timeline?.shots ?? [], targetSet = set ? String(set).replace(/^set-/, "") : null;
	const visits = groupVisits(shots);
	const sceneCache = new Map();
	for (const visit of visits) {
		if (targetSet && visit.set !== targetSet && visit.set !== set) continue;
		const scene = sceneOf(scenes, timeline, visit.set);
		if (!scene) continue;
		const extras = extraKeysForSet(timeline, visit.set);
		const chars = (scene.stage?.characters ?? []).filter((c) => !c.hidden && !isExtraCharacter(c, extras));
		if (!chars.length) continue;
		const rowsById = new Map((scene.shotDocument?.shots ?? []).map((r) => [r.id, r]));
		if (!sceneCache.has(scene)) sceneCache.set(scene, occludersOf(scene));
		const occluders = sceneCache.get(scene), measured = new Map(), failed = new Set();
		const resolver = expectedPresent ?? expectedPresentFor(timeline, visit.set);
		const expectedByShot = visit.shots.map((s) => (!isCharacterShot(s) || isFocusShot(s) ? null : expectedKeysForShot(resolver, s, visit)));
		const statsFor = (shot, row) => {
			if (failed.has(shot.id)) return null;
			if (!measured.has(shot.id)) {
				try { measured.set(shot.id, measureShot(scene, row, chars, occluders)); }
				catch (error) { failed.add(shot.id); notes.push(`${shot.id} : présence non mesurée (${String(error?.message ?? error).slice(0, 80)})`); return null; }
			}
			return measured.get(shot.id);
		};
		const laterOf = (c) => shots.slice(visit.endIdx + 1).find((s) => s.set === visit.set && mentionedInShot(c, s, rowsById.get(s.id)));
		for (const c of chars) {
			const mentioned = visit.shots.map((s) => mentionedInShot(c, s, rowsById.get(s.id)));
			const leaves = visit.shots.map((s, i) => {
				if (!isCharacterShot(s) || !EXIT_VERB.test(String(s.action ?? ""))) return false;
				if (s.subject) return matchesName(c, s.subject);
				return mentioned[i] && chars.filter((o) => mentionedInShot(o, s, rowsById.get(s.id))).length === 1;
			});
			const firstIdx = mentioned.indexOf(true), later = firstIdx < 0 ? laterOf(c) : null;
			let leftShot = null;
			for (let i = 0; i < visit.shots.length; i++) {
				const s = visit.shots[i], row = rowsById.get(s.id);
				const exempt = !isCharacterShot(s) || isFocusShot(s);
				const expected = expectedByShot[i];
				if (!exempt && row) {
					if (expected) {
						if (!isExpected(c, expected)) {
							const stat = statsFor(s, row)?.get(c.id);
							if (stat && stat.framed >= MIN_FRAMED && stat.clear >= MIN_CLEAR) fix.push(fixText(nameOf(c), s.id, stat.framed));
						}
					} else {
						let reason = null, refShot = null;
						if (firstIdx >= 0 && i < firstIdx) { reason = "before"; refShot = visit.shots[firstIdx]; }
						else if (firstIdx < 0) { reason = later ? "before" : "unannounced"; refShot = later; }
						else if (leftShot && !mentioned[i]) { reason = "after"; refShot = leftShot; }
						if (reason) {
							const stat = statsFor(s, row)?.get(c.id);
							if (stat && stat.framed >= MIN_FRAMED && stat.clear >= MIN_CLEAR) notes.push(noteText(nameOf(c), s.id, stat.framed, reason, refShot?.id));
						}
					}
				}
				if (leaves[i]) leftShot = s;
				else if (mentioned[i]) leftShot = null;
			}
		}
	}
	const state = stateIssues(timeline, scenes, { set }); // an object of a changed state seen before its cause, a changes name the set lacks (state-advice.mjs)
	return { fix: [...fix, ...state.fix], notes: [...notes, ...state.notes] };
}
