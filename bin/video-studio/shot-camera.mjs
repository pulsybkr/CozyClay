// The camera of one planned scene shot, worked out on the whole shot (video_frame_shot, frame-shots.mjs). The plan's size,
// view and move are laid by computeShotFraming (framing.mjs), the camera video_sync_scene seeds, but round where the
// acting character really is during the shot (its take: shot-body.mjs) instead of where it stands on the stage, and from
// the side its body faces. The camera the Studio plays on those keys (shot-body.mjs cameraTrack, the one face-view.mjs
// measures) is then sampled over the shot, and only turned as far as the whole head, and the hands and the action's object
// when the size shows them, need to stay in the picture on every frame; its lens widened by SIZE_SLACK at most when the
// subject spans more than the picture. The size, the view and the move stay the planned ones, and the framing is not
// centred: what the planned camera already shows is kept where it is. Settings (size and view in the plan's words, a
// height, a sideways offset) replace the plan's for this camera. A wall or a piece of furniture on the line from the
// camera to the head is told (blocked, with the other side when it is clear), not posed. Pure: nothing is read or written.
import { composeShot } from "./shot-composition.mjs";
import { add, apply, scale, T } from "../../src/motion3/compiler/math.js";
import { FRAMING_PIVOT_Y, shotAspectRatio } from "../../src/shot.js";
import { computeShotFraming, lookAngles, normalizeSizeKey, normalizeViewKey } from "./framing.mjs";
import { wallBoxes } from "./focus.mjs";
import { isWallLike } from "./set-quality.mjs";
import { actingCharacter, bodyOf, cameraTrack, num, poseAt, shotCast } from "./shot-body.mjs";
import { actionObjects, furnitureOf, inObject, objectAt, sidesOf } from "./action-target.mjs";
import { ENTERS, LEAVES, unexpectedOut } from "./action-view.mjs";

// The most a lens is widened (the picture's height at the subject): framing.mjs's sizes stand about 1.35 times apart, so
// a size widened by this is still nearer itself than the next wider one.
export const SIZE_SLACK = 1.15;
const SAMPLES = 24; // frames sampled per shot, the first and the last included
const HEAD_LIMIT = 0.95, MARK_LIMIT = 0.95; // how far from the middle (-1..1 is the picture) the whole head and a hand or the object may come
const HEAD_RADIUS = 0.11; // metres round the head's middle, per unit of scale: the whole head is kept, not half of it
const HANDS = new Set(["EWS", "WS", "MWS", "MS"]); // the sizes that show the hands and what they act on
const REACH_M = 1.2; // an action's object this near the head (on the floor) is one the character acts on in the shot
const HEAD_UP = 1.62; // a standing figure's head middle over its feet, per unit of scale (a character without a take)
const DEG = Math.PI / 180;
// The other side of a view, in the plan's words (framing.mjs normalizeViewKey reads them back).
const OTHER_SIDE = {
	front: ["front three-quarter left", "front three-quarter right"], front34l: ["front three-quarter right"], front34r: ["front three-quarter left"],
	side: ["profile left"], sidel: ["profile right"], sider: ["profile left"],
	back: ["rear three-quarter left", "rear three-quarter right"], back34l: ["rear three-quarter right"], back34r: ["rear three-quarter left"],
};

/** The picture's coordinates of a world point for a camera ({ x, y }, -1..1 inside; s: the picture's half height in metres there), or null behind it (as action-view.mjs). */
export function onPicture(cam, point, aspect) {
	const yaw = num(cam.yaw), pitch = num(cam.pitch), roll = num(cam.rollDeg) * DEG;
	const f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
	const r0 = [Math.cos(yaw), 0, -Math.sin(yaw)], u0 = [Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)];
	const r = r0.map((v, k) => v * Math.cos(roll) + u0[k] * Math.sin(roll)), u = u0.map((v, k) => -r0[k] * Math.sin(roll) + v * Math.cos(roll));
	const v = [point[0] - cam.pos.x, point[1] - cam.pos.y, point[2] - cam.pos.z], dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
	const depth = dot(f), tanV = Math.tan((num(cam.fovDeg, 45) * DEG) / 2);
	return depth <= 0.05 ? null : { x: dot(r) / (depth * tanV * aspect), y: dot(u) / (depth * tanV), s: depth * tanV };
}

const forwardOf = (f) => [-Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), -Math.cos(f.yaw) * Math.cos(f.pitch)];
// a view word that names its side ("front34L", "sideR", "profile left")
const sided = (word) => /left|right/i.test(word) || /(?:34|side)[lr]$/i.test(word.replace(/[\s_-]+/g, ""));
const inside = (p) => Boolean(p) && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1;

/** The character a scene shot is about: the one its subject names, else the one its row names; null without one. */
function subjectOf(scene, shot, row) {
	return actingCharacter(scene, shot) ?? (scene.stage?.characters ?? []).find((c) => !c.hidden && c.id === row?.subjectIds?.[0]) ?? null;
}

const objectMark = (row, frame, cast) => { const at = objectAt(row, frame, cast); return [at.x, at.y + sidesOf(row)[1] / 2, at.z]; };

/** What the camera keeps at a frame: the head's middle, the marks (the hands when the size shows them), the body's facing (radians). */
export function marksAt(ctx, frame) {
	const { character: c, body } = ctx;
	if (!body) return { head: [num(c.x), num(c.y) + HEAD_UP * num(c.scale, 1), num(c.z)], marks: [], facing: num(c.rot) * DEG };
	const { sk, size } = body, { P, R } = poseAt(body, frame), h = sk.index.Head, hips = sk.index.Hips;
	const head = scale(add(P[h], apply(R[h], sk.landmarks?.headCentre ?? [0, 0, 0])), size);
	// the rig faces +Z at bind: the body's forward is that direction carried in the hips' own frame
	const forward = apply(R[hips], apply(T(sk.restWorldRot[hips]), [0, 0, 1]));
	const hands = ctx.hands ? ["LeftHand", "RightHand"].filter((n) => sk.index[n] !== undefined).map((n) => scale(P[sk.index[n]], size)) : [];
	return { head, marks: hands, facing: Math.atan2(forward[0], forward[2]) };
}

/** The head's middle of the body standing at bind (metres over the floor). */
function standingHead({ sk, size }) {
	const h = sk.index.Head;
	return add(sk.restWorldPos[h], apply(sk.restWorldRot[h], sk.landmarks?.headCentre ?? [0, 0, 0]))[1] * size;
}

/** The camera keys of computeShotFraming's { start, end, mid } over the shot's frames, as video_sync_scene lays them. */
function keysOf({ start, end, mid = [] }, startFrame, endFrame) {
	const len = endFrame - startFrame + 1, keys = [{ frame: startFrame, framing: start }];
	for (const m of mid) {
		const frame = startFrame + Math.round(m.t * (len - 1));
		if (frame > keys.at(-1).frame && frame < endFrame) keys.push({ frame, framing: m.framing });
	}
	if (keys.length > 1 || start !== end) keys.push({ frame: endFrame, framing: end });
	return keys;
}

const moved = (keys, fn) => keys.map((key) => ({ ...key, framing: fn(key.framing) }));
const round = (n, d = 3) => Number(n.toFixed(d));

/** The keys with the settings that move the camera: a height (each key keeps its rise over the first, re-aimed) and a sideways offset. */
function settle(keys, { height, offset }, ref) {
	let out = keys;
	if (Number.isFinite(height)) {
		const first = keys[0].framing.pos.y;
		out = moved(out, (f) => {
			const fwd = forwardOf(f), depth = fwd[0] * (ref[0] - f.pos.x) + fwd[1] * (ref[1] - f.pos.y) + fwd[2] * (ref[2] - f.pos.z);
			const aim = { x: f.pos.x + fwd[0] * depth, y: f.pos.y + fwd[1] * depth, z: f.pos.z + fwd[2] * depth }, pos = { ...f.pos, y: round(Math.max(0.3, height + f.pos.y - first)) };
			return { ...f, pos, ...lookAngles(pos, aim) };
		});
	}
	if (Number.isFinite(offset) && offset) {
		const yaw = out[0].framing.yaw, side = { x: Math.cos(yaw) * offset, z: -Math.sin(yaw) * offset };
		out = moved(out, (f) => ({ ...f, pos: { ...f.pos, x: round(f.pos.x + side.x), z: round(f.pos.z + side.z) } }));
	}
	return out;
}

/** The camera the Studio plays on `keys` for the shot's row, the subject named (frame -> framing or null). */
const playing = (ctx, keys) => cameraTrack(ctx.scene, { ...ctx.row, camera: { ...(ctx.row.camera ?? {}), mode: "keys" }, cameraKeys: keys, subjectIds: [ctx.character.id] }, ctx.cast);

/** Samples to anchor the camera on when the action says the subject enters or leaves (action-view.mjs ENTERS / LEAVES). */
function keepRange(samples, action) {
	const enters = ENTERS.test(String(action ?? "")), leaves = LEAVES.test(String(action ?? ""));
	const n = samples.length, mid = Math.floor(n / 4);
	const from = enters ? (leaves ? mid : Math.min(n - 1, Math.floor(n * 0.6))) : 0;
	const to = leaves ? (enters ? Math.max(from + 1, n - mid) : Math.max(from + 1, Math.ceil(n * 0.4))) : n;
	return { enters, leaves, kept: samples.slice(from, to) };
}

/** What a camera shows of the subject over `samples`: { head, all, flags } shares in the picture, and the picture boxes of the head and of the marks. */
function seen(cam, ctx, samples = ctx.samples) {
	let head = 0, all = 0;
	const flags = [], box = () => ({ min: { x: Infinity, y: Infinity }, max: { x: -Infinity, y: -Infinity } }), hb = box(), mb = box();
	// a point grown by `r` metres of the picture round it (the whole head)
	const grow = (b, p, r = 0) => { if (p) for (const k of ["x", "y"]) { const e = r / (p.s * (k === "x" ? ctx.aspect : 1)); b.min[k] = Math.min(b.min[k], p[k] - e); b.max[k] = Math.max(b.max[k], p[k] + e); } };
	for (const s of samples) {
		const c = cam(s.frame);
		if (!c?.pos) { flags.push(true); continue; }
		const h = onPicture(c, s.head, ctx.aspect), marks = s.marks.map((p) => onPicture(c, p, ctx.aspect));
		const ok = inside(h);
		flags.push(!ok);
		if (ok) { head++; if (marks.every(p => inside(p) && p.y >= -1 + 2 * ctx.subtitle)) all++; }
		grow(hb, h, HEAD_RADIUS * num(ctx.character.scale, 1)); marks.forEach((p) => grow(mb, p, ctx.directed ? 0.06 : 0));
	}
	// In normalized picture coordinates the reserved caption strip occupies
	// twice its share of the frame. Grow only the lower edge for fitting.
	for (const box of [hb, mb]) box.min.y -= 2 * ctx.subtitle;
	const n = samples.length;
	return { head: head / n, all: all / n, flags, hb: Number.isFinite(hb.min.x) ? hb : null, mb: Number.isFinite(mb.min.x) ? mb : null };
}

/** The smallest shift of the picture along k that brings the head, and the marks if they can come too, inside their limits. */
function shiftFor(hb, mb, k) {
	const lo = Math.max(hb.max[k] - HEAD_LIMIT, mb ? mb.max[k] - MARK_LIMIT : -Infinity), hi = Math.min(hb.min[k] + HEAD_LIMIT, mb ? mb.min[k] + MARK_LIMIT : Infinity);
	if (lo <= hi) return Math.max(lo, Math.min(hi, 0));
	const hlo = hb.max[k] - HEAD_LIMIT, hhi = hb.min[k] + HEAD_LIMIT;
	return hlo <= hhi ? Math.max(hlo, Math.min(hhi, 0)) : (hb.min[k] + hb.max[k]) / 2;
}

/** How many times wider than its room the head's (or the marks') box is: above 1, the camera must draw back. */
function overflow(hb, mb) {
	const span = (b, k) => b.max[k] - b.min[k];
	const head = Math.max(span(hb, "x"), span(hb, "y")) / (2 * HEAD_LIMIT), marks = mb ? Math.max(span(mb, "x"), span(mb, "y")) / (2 * MARK_LIMIT) : 0;
	return Math.max(head, Math.min(marks, SIZE_SLACK));
}

/** The keys turned (pan, tilt), and their lens widened within SIZE_SLACK, until the subject stays in the picture: { keys, widened, m }. */
function fit(keys, ctx) {
	const samples = ctx.fitSamples ?? ctx.samples;
	let current = keys, widened = 1, m = seen(playing(ctx, keys), ctx, samples);
	for (let i = 0; i < 6 && m.hb; i++) {
		const wider = Math.min(overflow(m.hb, m.mb), SIZE_SLACK / widened), sx = shiftFor(m.hb, m.mb, "x"), sy = shiftFor(m.hb, m.mb, "y");
		if (wider <= 1.01 && Math.abs(sx) < 0.01 && Math.abs(sy) < 0.01) break;
		// a wider lens where the camera stands, not a camera drawn back: the room behind it may have a wall
		current = moved(current, (f) => {
			const tanV = Math.tan((num(f.fovDeg, 45) * DEG) / 2), fovDeg = wider > 1.01 ? round((2 * Math.atan(tanV * wider)) / DEG, 2) : f.fovDeg;
			return { ...f, yaw: round(f.yaw - Math.atan(sx * tanV * ctx.aspect), 4), pitch: round(f.pitch + Math.atan(sy * tanV), 4), fovDeg };
		});
		if (wider > 1.01) widened *= wider;
		m = seen(playing(ctx, current), ctx, samples);
	}
	return { keys: current, widened, m };
}

/** Does the segment from `from` to `to` (world points) cross the object's box at `at`, short of `to`? */
export function crosses(row, at, from, to) {
	const [w, h, d] = sidesOf(row), a = inObject(from, at), b = inObject(to, at), lo = [-w / 2, 0, -d / 2], hi = [w / 2, h, d / 2];
	let t0 = 0, t1 = 0.97;
	for (let k = 0; k < 3; k++) {
		const step = b[k] - a[k];
		if (Math.abs(step) < 1e-9) { if (a[k] < lo[k] || a[k] > hi[k]) return false; continue; }
		const ta = (lo[k] - a[k]) / step, tb = (hi[k] - a[k]) / step;
		t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
		if (t0 > t1) return false;
	}
	return true;
}

/** The wall or piece of furniture between the camera and the head on most of five frames of the shot, or null. */
function blockerOf(keys, ctx) {
	const cam = playing(ctx, keys), rows = [...(ctx.scene.objects ?? []).filter(isWallLike), ...furnitureOf(ctx.scene)], hits = new Map();
	for (const t of [0, 0.25, 0.5, 0.75, 1]) {
		const pool = ctx.contact ?? ctx.samples, s = pool[Math.round(t * (pool.length - 1))], c = cam(s.frame);
		const row = c?.pos && rows.find((r) => !ctx.targets?.includes(r) && crosses(r, objectAt(r, s.frame, ctx.cast), [c.pos.x, c.pos.y, c.pos.z], s.head));
		if (row) hits.set(row, (hits.get(row) ?? 0) + 1);
	}
	const [row, count] = [...hits].sort((a, b) => b[1] - a[1])[0] ?? [];
	return count >= 3 ? row : null;
}

/**
 * The camera of a planned scene shot (shot: timeline.json; row: the scene's shot row) over its whole length, or { why }
 * when there is no character to frame. settings: { size, view, height, offset } (plan words, metres). Answers { keys,
 * character, size, view, widened (how much wider the lens is), before and after (seen), travel (metres the head goes), ref, facing (degrees) } or,
 * when a wall or a piece of furniture hides the head, { blocked: the row, other: a view of the other side that is clear (not worked out when quick) }.
 */
export function frameShotCamera(scene, { shot, row, settings = {}, quick = false, variant = null }) {
	const character = subjectOf(scene, shot, row);
	if (!character) return { why: "no visible character named by the shot's subject" };
	const size = settings.size ?? shot.size, sizeKey = normalizeSizeKey(size);
	let view = settings.view ?? shot.view ?? "front";
	const start = Math.round(num(row.startFrame)), end = Math.max(start, Math.round(num(row.endFrame, start)));
	const directed = shot.direction?.camera && !shot.direction.camera.locked && !Object.keys(settings).length;
	const subtitle = directed ? shot.direction.camera.subtitle ?? 0 : 0;
	const cast = shotCast(scene, end), body = bodyOf(character), hands = HANDS.has(sizeKey) || (directed && shot.direction.focus === "hands");
	const ctx = { scene, row, character, body, cast, hands, directed, subtitle, aspect: shotAspectRatio(scene.stage?.shotAspect) };
	const count = Math.min(SAMPLES, end - start + 1);
	ctx.samples = [...new Set(Array.from({ length: count }, (_, i) => Math.round(start + ((end - start) * i) / Math.max(1, count - 1))))].map((frame) => ({ frame, ...marksAt(ctx, frame) }));
	// the action's object is kept too, when the character comes within REACH_M of it (one far off is the staging's fault, not the camera's)
	const objects = ((hands || (directed && shot.direction.focus === "object")) && actionObjects(scene, shot, character, start, end)?.rows) || [];
	const actual = directed && ctx.samples.map(s => ({ ...s, marks: [] }));
	const composition = composeShot(ctx, shot, settings, marksAt, objects, objectMark);
	if (composition?.detail) { ctx.targets = objects; ctx.contact = composition.contact; }
	for (const object of composition ? [] : objects) {
		const at = ctx.samples.map((s) => objectMark(object, s.frame, cast));
		if (ctx.samples.some((s, i) => Math.hypot(at[i][0] - s.head[0], at[i][2] - s.head[2]) < REACH_M)) ctx.samples.forEach((s, i) => s.marks.push(at[i]));
	}
	const { enters, leaves, kept } = keepRange(composition?.contact ?? ctx.samples, shot.action);
	ctx.fitSamples = kept;
	// where the subject is during the shot: the middle of what is kept, the head's mean height, the way the body faces
	const points = kept.flatMap((s) => [s.head, ...s.marks]), mid = (k) => (Math.min(...points.map((p) => p[k])) + Math.max(...points.map((p) => p[k]))) / 2;
	const meanHead = kept.reduce((sum, s) => sum + s.head[1], 0) / kept.length;
	const facing = Math.atan2(...["sin", "cos"].map((fn) => kept.reduce((sum, s) => sum + Math[fn](s.facing), 0))) / DEG;
	const target = { x: mid(0), y: FRAMING_PIVOT_Y * num(character.scale, 1) + (body ? meanHead - standingHead(body) : 0), z: mid(2) }, ref = composition?.ref ?? [target.x, meanHead, target.z];
	// a view the plan leaves sideless ("profile", "three-quarter") keeps the side the shot's camera already films from (the axis stays)
	const was = cameraTrack(scene, row, cast), from = was(start)?.pos, rel = from && Math.atan2(from.x - target.x, from.z - target.z) / DEG - facing;
	if (!settings.view && from && normalizeViewKey(`${view} left`) !== normalizeViewKey(`${view} right`) && !sided(String(view ?? ""))) view = `${view} ${Math.sin(rel * DEG) < 0 ? "left" : "right"}`;
	const build = (v) => settle(keysOf(computeShotFraming({ size, view: v, move: shot.move, target, aspect: scene.stage?.shotAspect, facingDeg: facing, obstacles: wallBoxes(scene), frames: end - start + 1, seed: shot.id }), start, end), settings, ref);
	let fitted, blocked, best;
	if (variant !== null && !composition?.variants[variant]) return { why: "no alternate composition" };
	for (const option of variant === null ? composition?.variants ?? [null] : [composition.variants[variant]]) {
		fitted = fit(composition ? keysOf(composition.candidate(option), start, end) : build(view), ctx);
		blocked = blockerOf(fitted.keys, ctx);
		if (!blocked && (!best || fitted.m.all > best.m.all)) best = fitted;
		if (best?.m.all === 1) break;
	}
	if (best) fitted = best;
	else return { blocked, other: quick ? null : (OTHER_SIDE[normalizeViewKey(view)] ?? []).find((v) => !blockerOf(fit(build(v), ctx).keys, ctx)) ?? null, character, size: sizeKey, view: normalizeViewKey(view), ref };
	const travel = Math.max(...ctx.samples.map((s) => Math.hypot(s.head[0] - ctx.samples[0].head[0], s.head[2] - ctx.samples[0].head[2])));
	const afterAll = enters || leaves || ctx.contact ? seen(playing(ctx, fitted.keys), ctx, ctx.samples) : fitted.m;
	const badOut = enters || leaves ? unexpectedOut(afterAll.flags, shot.action).length : ctx.samples.length - Math.round(afterAll.head * ctx.samples.length);
	const effective = ctx.contact ? fitted.m : enters || leaves ? { head: 1 - badOut / ctx.samples.length, all: fitted.m.all } : fitted.m;
	return { ...(composition ? { composition: composition.focus, contact: ctx.contact?.map(s => s.frame), visibleHead: seen(playing(ctx, fitted.keys), ctx, actual).head, previousHead: seen(was, ctx, actual).head } : {}), keys: fitted.keys, character, size: sizeKey, view: normalizeViewKey(view), widened: fitted.widened, before: seen(was, ctx, kept), after: afterAll, keptAfter: effective, entryExit: enters || leaves ? { enters, leaves } : null, travel, ref, facing };
}
