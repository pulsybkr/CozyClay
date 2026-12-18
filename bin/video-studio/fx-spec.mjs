// The editing-effects vocabulary of an episode: what episode.fx / transitions / grades / finish / shot.effects may say, how
// each is validated and compiled into timeline.json (frames, seconds, clamped numbers). The filters come from master-fx.mjs.
import { EFFECT_PRESETS } from "../../src/effects/effect-record.js";
import { GRADE_LOOKS } from "./fx-grades.mjs";
import { checkLayerOverlaps, isLayerLook, LAYER_LOOKS, layerRows } from "./fx-layers.mjs";

/** type: [default length in frames or "seg" (to the end of the shot), default strength, min, max]. Strengths: shake/handheld/glitch in pixels
 * of a 1080-wide frame, zoom_punch/push_in/crash_zoom in percent of zoom, flash/vhs/impact in 0..1, slowmo/speed_ramp the lowest speed. */
export const FX_TYPES = Object.freeze({
	flash: [2, 0.72, 0.1, 1],
	shake: [6, 14, 4, 36],
	zoom_punch: [6, 8, 2, 40],
	freeze: [6, null, 0, 0],
	impact: [4, 0.9, 0.3, 1],
	glitch: [4, 14, 2, 60],
	vhs: ["seg", 0.6, 0.1, 1],
	handheld: ["seg", 6, 1, 24],
	push_in: ["seg", 8, 1, 60],
	crash_zoom: [6, 35, 5, 120],
	slowmo: [12, 0.35, 0.1, 0.9],
	speed_ramp: [18, 0.3, 0.1, 0.9],
});
const FX_ALIASES = { punch: "zoom_punch", zoom: "zoom_punch", push: "push_in", pushin: "push_in", crash: "crash_zoom", slow: "slowmo", slow_motion: "slowmo", ramp: "speed_ramp", rgb: "glitch", rgb_split: "glitch", tape: "vhs", micro_shake: "handheld", impact_frame: "impact", hold: "freeze" };

/** transition kind: [frames out of the shot before the cut, frames into the shot after it]. */
const TRANSITION_KINDS = Object.freeze({
	hard_cut: [0, 0], whip: [3, 3], dip_black: [4, 4], dip_white: [3, 4], flash: [0, 5], smash_zoom: [5, 4], glitch: [3, 3], vhs: [5, 5],
});
const TRANSITION_ALIASES = { cut: "hard_cut", hard: "hard_cut", swish: "whip", whip_pan: "whip", dip: "dip_black", fade: "dip_black", black: "dip_black", white: "dip_white", flash_cut: "flash", smash: "smash_zoom", crash_zoom: "smash_zoom", rgb_split: "glitch", tape: "vhs" };
const WHIP_DIRS = ["left", "right", "up", "down"];

const norm = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const COLOR = /^(white|black|#[0-9a-f]{6})$/i;
const names = (obj) => Object.keys(obj).join(", ");

export function canonicalFxType(raw) {
	const key = norm(raw || "flash");
	const type = FX_ALIASES[key] ?? key;
	if (!Object.hasOwn(FX_TYPES, type)) throw new Error(`Unknown fx type "${raw}" (expected ${names(FX_TYPES)}, or particles).`);
	return type;
}

export function canonicalTransition(raw) {
	const key = norm(raw);
	const kind = TRANSITION_ALIASES[key] ?? key;
	if (!Object.hasOwn(TRANSITION_KINDS, kind)) throw new Error(`Unknown transition "${raw}" (expected ${names(TRANSITION_KINDS)}).`);
	return kind;
}

export const FINISH_DEFAULT = Object.freeze({ grain: 0.5, grade: 1 });
/**
 * The film finish, a fine grain and subtle base grade: on by default, `finish: false` for none (the pictures as drawn,
 * no base grade and no exposure lift either), `{ grain, grade }` (0..1, or `false` -> 0) to tune, `lift: false` to keep
 * dark shots dark. The master darkens no edge: the `vignette` an older plan still gives is ignored (no error).
 */
export function compileFinish(raw) {
	if (raw === false || raw === null || norm(raw) === "off") return null;
	const given = raw && typeof raw === "object" ? raw : {};
	const level = (v, d) => (v === false ? 0 : v === true ? d : Number.isFinite(Number(v)) && v !== null && v !== "" ? clamp(Number(v), 0, 1) : d);
	return {
		grain: level(given.grain, FINISH_DEFAULT.grain),
		grade: level(given.grade, FINISH_DEFAULT.grade),
		...(given.lift === false ? { lift: false } : {}),
	};
}

const segmentAt = (segments, frame) => segments.find((seg) => frame >= seg.startFrame && frame < seg.endFrame) ?? segments.at(-1);

function compileOneFx(item, idx, ctx) {
	const type = canonicalFx(item);
	const [defFrames, defStrength, lo, hi] = FX_TYPES[type];
	const frame = ctx.resolve(item.at);
	const seg = segmentAt(ctx.segments, frame);
	let durationFrames = Number.isFinite(Number(item.durationFrames)) ? Number(item.durationFrames) : null;
	if (durationFrames === null && item.to !== undefined && item.to !== null) durationFrames = ctx.resolve(item.to) - frame;
	if (durationFrames === null) durationFrames = defFrames === "seg" ? Math.max(1, seg.endFrame - frame) : defFrames;
	if (!(durationFrames >= 1)) throw new Error(`fx "${type}" at "${item.at}" has no length (durationFrames ${durationFrames}).`);
	if (item.color !== undefined && !COLOR.test(String(item.color))) throw new Error(`fx color "${item.color}" must be white, black or #rrggbb.`);
	const rate = type === "slowmo" || type === "speed_ramp" ? clamp(Number(item.rate ?? item.strength ?? defStrength), lo, hi) : null;
	const strength = defStrength === null || rate !== null ? null : (Number.isFinite(Number(item.strength)) ? clamp(Number(item.strength), lo, hi) : defStrength);
	return {
		id: `fx${String(idx + 1).padStart(2, "0")}`, type, cue: String(item.at ?? "start"), frame, sec: Number((frame / ctx.fps).toFixed(3)),
		durationFrames: Math.round(durationFrames),
		...(strength !== null ? { strength } : {}), ...(rate !== null ? { rate } : {}), ...(item.color ? { color: String(item.color) } : {}),
	};
}
const canonicalFx = (item) => canonicalFxType(item.type ?? item.kind);

function checkSpeedOverlaps(fx, fps) {
	const speeds = fx.filter((f) => f.type === "slowmo" || f.type === "speed_ramp").sort((a, b) => a.frame - b.frame);
	for (let i = 1; i < speeds.length; i += 1) {
		if (speeds[i].frame < speeds[i - 1].frame + speeds[i - 1].durationFrames) throw new Error(`fx ${speeds[i - 1].id} and ${speeds[i].id} both change the speed over the same frames (${(speeds[i].frame / fps).toFixed(2)} s): keep them apart.`);
	}
}

function compileTransitions(episode, resolved, ctx) {
	const raw = (Array.isArray(episode.transitions) ? episode.transitions : []).map((t) => (typeof t === "string" ? { kind: t } : t));
	for (const r of resolved.slice(1)) {
		const t = r.entry?.transition;
		if (t) raw.push({ ...(typeof t === "string" ? { kind: t } : t), at: `f:${r.startFrame}` });
	}
	const out = [];
	for (const t of raw) {
		const kind = canonicalTransition(t.kind ?? t.type);
		const frame = ctx.resolve(t.at);
		const next = ctx.segments.findIndex((seg) => Math.abs(seg.startFrame - frame) <= 2 && seg.index > 0);
		if (next < 1) throw new Error(`Transition "${kind}" at "${t.at}" is not on a cut: put it on the start of a shot (e.g. "S3") or a word that starts one.`);
		const a = ctx.segments[next - 1], b = ctx.segments[next], [defOut, defIn] = TRANSITION_KINDS[kind];
		const dir = t.dir === undefined ? "left" : norm(t.dir);
		if (!WHIP_DIRS.includes(dir)) throw new Error(`Transition dir "${t.dir}" must be ${WHIP_DIRS.join(", ")}.`);
		if (t.color !== undefined && !COLOR.test(String(t.color))) throw new Error(`Transition color "${t.color}" must be white, black or #rrggbb.`);
		const given = Number.isFinite(Number(t.frames)) ? Math.round(Number(t.frames)) : null;
		const out0 = given === null ? defOut : (defOut ? given : 0), in0 = given === null ? defIn : (defIn ? given : 0);
		out.push({
			id: `tr${String(out.length + 1).padStart(2, "0")}`, kind, cue: String(t.at), frame: b.startFrame, sec: b.startSec, from: a.id, to: b.id,
			framesOut: Math.min(out0, Math.floor(a.durationFrames / 2)), framesIn: Math.min(in0, Math.floor(b.durationFrames / 2)), dir,
			...(t.color ? { color: String(t.color) } : {}),
		});
	}
	return out.filter((t) => t.kind !== "hard_cut" && (t.framesOut > 0 || t.framesIn > 0)).sort((x, y) => x.frame - y.frame);
}

function actRange(episode, id, total, ctx) {
	const acts = Array.isArray(episode.acts) ? episode.acts : [];
	const i = acts.findIndex((a) => String(a?.id) === String(id));
	if (i < 0) return null;
	const start = (a) => (Number.isFinite(Number(a.startFrame)) ? Number(a.startFrame) : ctx.resolve(a.at ?? a.fromShot ?? a.from ?? "start"));
	const end = Number.isFinite(Number(acts[i].endFrame)) ? Number(acts[i].endFrame) : (i + 1 < acts.length ? start(acts[i + 1]) : total);
	return [start(acts[i]), end];
}

// A grade is a colour look (fx-grades.mjs) or a layer over the picture (fx-layers.mjs: viewfinder, live, cctv, phone_frame).
function compileGrades(episode, ctx, total) {
	const out = [];
	for (const g of Array.isArray(episode.grades) ? episode.grades : []) {
		const look = norm(g.look ?? g.type);
		if (!Object.hasOwn(GRADE_LOOKS, look) && !isLayerLook(look)) throw new Error(`Unknown grade look "${g.look}" (expected ${names(GRADE_LOOKS)}; layers over the picture: ${LAYER_LOOKS.join(", ")}).`);
		const strength = Number.isFinite(Number(g.strength)) ? clamp(Number(g.strength), 0, 1) : 1;
		let ranges;
		if (Array.isArray(g.shots) && g.shots.length) ranges = ctx.segments.filter((s) => g.shots.includes(s.shot)).map((s) => [s.startFrame, s.endFrame]);
		else if (g.act !== undefined) ranges = [actRange(episode, g.act, total, ctx)];
		else ranges = [[ctx.resolve(g.from ?? "start"), g.to === undefined ? total : ctx.resolve(g.to)]];
		if (ranges.some((r) => !r)) throw new Error(`Grade "${look}": act "${g.act}" is not in episode.acts.`);
		if (!ranges.length) throw new Error(`Grade "${look}": none of the shots ${JSON.stringify(g.shots)} is in the edit.`);
		for (const [a, b] of ranges) if (b <= a) throw new Error(`Grade "${look}" ends (frame ${b}) before it starts (frame ${a}).`);
		const rows = isLayerLook(look) ? layerRows(g, look, ranges.map(([a, b]) => [a, Math.min(b, total)]), { segments: ctx.segments, fps: ctx.fps, lang: episode.lang || "fr" }) : ranges;
		for (const [a, b, layer] of rows) {
			out.push({ id: `gr${String(out.length + 1).padStart(2, "0")}`, look, startFrame: a, endFrame: Math.min(b, total), strength, ...(g.act !== undefined ? { act: String(g.act) } : {}), ...(layer ? { layer } : {}) });
		}
	}
	checkLayerOverlaps(out);
	return out;
}

/** Particle cues from shot.effects and from fx entries of type "particles": { preset, shot, frame (in the timeline), startFrame (in the shot's clip) ... }. */
function compileParticles(episode, shotMap, ctx) {
	const rows = [];
	const add = (raw, shotId) => {
		const preset = norm(raw.preset ?? raw.effect ?? raw.kind);
		if (!Object.hasOwn(EFFECT_PRESETS, preset) || preset === "trail") throw new Error(`Unknown particle preset "${raw.preset}" (expected ${Object.keys(EFFECT_PRESETS).filter((p) => p !== "trail").join(", ")}).`);
		const seg = shotId ? ctx.segments.find((s) => s.shot === shotId) : null;
		if (shotId && !seg) throw new Error(`Particles "${preset}": shot "${shotId}" is not in the edit.`);
		const numeric = typeof raw.at === "number" || /^\d+$/.test(String(raw.at ?? ""));
		const frame = raw.at === undefined || raw.at === null ? seg.startFrame : numeric ? seg.startFrame + Number(raw.at) : ctx.resolve(raw.at);
		const own = seg && frame >= seg.startFrame && frame < seg.endFrame ? seg : segmentAt(ctx.segments, frame);
		if (shotId && own.shot !== shotId) throw new Error(`Particles "${preset}" at "${raw.at}" falls outside shot ${shotId}.`);
		const pos = Array.isArray(raw.pos) && raw.pos.length === 3 && raw.pos.every((n) => Number.isFinite(Number(n))) ? raw.pos.map(Number) : null;
		rows.push({
			id: `pt${String(rows.length + 1).padStart(2, "0")}`, shot: own.shot, preset, frame, startFrame: frame - own.startFrame + Math.round(own.fromSec * ctx.fps),
			durationFrames: Math.max(1, Math.round(Number(raw.durationFrames) || (preset === "burst" ? 4 : 24))),
			...(raw.target ? { target: String(raw.target) } : {}), ...(pos ? { pos } : {}), ...(raw.color && COLOR.test(String(raw.color)) ? { color: String(raw.color) } : {}), ...(raw.note ? { note: String(raw.note) } : {}),
		});
	};
	for (const [id, def] of shotMap) for (const e of Array.isArray(def.effects) ? def.effects : []) add(e, id);
	for (const item of Array.isArray(episode.fx) ? episode.fx : []) if (/^particles?$/.test(norm(item.type ?? item.kind))) add(item, item.shot ?? null);
	return rows;
}

/** Everything the post stage reads, from the episode and the compiled segments. */
export function compileFxPlan({ episode, segments, resolved, shotMap, fps, resolveFrame, totalFrames }) {
	const ctx = { segments, fps, resolve: resolveFrame };
	const fx = (Array.isArray(episode.fx) ? episode.fx : []).filter((item) => !/^particles?$/.test(norm(item.type ?? item.kind))).map((item, idx) => compileOneFx(item, idx, ctx));
	checkSpeedOverlaps(fx, fps);
	const transitions = compileTransitions(episode, resolved, ctx);
	const grades = compileGrades(episode, ctx, totalFrames);
	const particles = compileParticles(episode, shotMap, ctx);
	const warnings = [];
	const cuts = Math.max(1, segments.length - 1);
	if (transitions.length > Math.max(2, cuts * 0.4)) warnings.push(`${transitions.length} transitions on ${cuts} cuts: keep them for a change of place or time and a hit; most cuts stay hard.`);
	return { fx, transitions, grades, finish: compileFinish(episode.finish), particles, warnings };
}

/** The shotlist's lines for the fx, transitions, grades and particles of a compiled timeline. */
export function fxShotlistLines(timeline) {
	const lines = [];
	if (timeline.fx?.length) lines.push("", "## Post-FX Cues", "", ...timeline.fx.map((fx) => `- \`f:${fx.frame}\` (${fx.sec.toFixed(2)}s) **${fx.type}**${fx.durationFrames ? ` (${fx.durationFrames}f)` : ""} <- \`${fx.cue}\``));
	if (timeline.transitions?.length) lines.push("", "## Transitions", "", ...timeline.transitions.map((t) => `- ${t.from} -> ${t.to} (${t.sec.toFixed(2)}s) **${t.kind}** (${t.framesOut}f out, ${t.framesIn}f in)`));
	if (timeline.grades?.length) lines.push("", "## Grades", "", ...timeline.grades.map((g) => `- frames ${g.startFrame}-${g.endFrame} **${g.look}** (${g.strength})`));
	if (timeline.particles?.length) lines.push("", "## Particles", "", ...timeline.particles.map((p) => `- ${p.shot} +${p.startFrame}f **${p.preset}** (${p.durationFrames}f)${p.target ? ` on ${p.target}` : ""}`));
	return lines;
}
