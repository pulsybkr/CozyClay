// Colour vividness check for wide and medium shots: measures CIELAB chroma C*, neutral-pixel share (C* < 10) and
// chroma-weighted dominant hue share (12 bins of 30°). Close-ups (MCU/CU/ECU) and intentionally muted looks (noir,
// dread, flashback) are exempt. Advisory only: notes in video_check_shots, warning in master report.json.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { normalizeSizeKey } from "./framing.mjs";
import { isGraphicSegment } from "./overlay-composite.mjs";

const SIDE = 96;
const NEUTRAL_C = 10;
const MIN_COLORED_SHARE = 0.05;

/** Shot sizes checked for faded colour (wide and medium only; MCU/CU/ECU are never flagged). */
export const FADE_SIZES = Object.freeze(["EWS", "WS", "MWS", "MS"]);
/** Grades and looks that mute colour on purpose: exempt from fade notes and warnings. */
export const FADE_EXEMPT_LOOKS = Object.freeze(["noir", "dread", "flashback"]);
/** Thresholds for a faded wide/medium shot (audit § C.5: C* < 22, neutral > 30 %, or dominant hue > 90 %). */
export const FADE_THRESHOLDS = Object.freeze({ minChroma: 22, maxNeutral: 0.30, maxDominantHue: 0.90 });

const EXEMPT_SET = new Set(FADE_EXEMPT_LOOKS);
const SRGB_LIN = Float64Array.from({ length: 256 }, (_, i) => {
	const c = i / 255;
	return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const labF = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
const comma = (n) => String(n).replace(".", ",");
const round = (n, d) => Number(Number(n).toFixed(d));

/** CIELAB chroma metrics on packed RGB24 bytes: { meanChroma, neutralShare, dominantHueShare, dominantHueDeg }. */
export function measureColorRgb(rgb) {
	const pixels = Math.floor((rgb?.length ?? 0) / 3);
	if (!pixels) return { meanChroma: 0, neutralShare: 0, dominantHueShare: 0, dominantHueDeg: 0 };
	let sumC = 0, neutral = 0, colored = 0, coloredC = 0;
	const bins = new Float64Array(12);
	for (let i = 0, end = pixels * 3; i < end; i += 3) {
		const r = SRGB_LIN[rgb[i]], g = SRGB_LIN[rgb[i + 1]], b = SRGB_LIN[rgb[i + 2]];
		const fx = labF((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
		const fy = labF(0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
		const fz = labF((0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883);
		const a = 500 * (fx - fy), bLab = 200 * (fy - fz), chroma = Math.hypot(a, bLab);
		sumC += chroma;
		if (chroma < NEUTRAL_C) {
			neutral += 1;
		} else {
			colored += 1;
			coloredC += chroma;
			let deg = (Math.atan2(bLab, a) * 180) / Math.PI;
			if (deg < 0) deg += 360;
			bins[Math.floor(deg / 30) % 12] += chroma;
		}
	}
	let maxIdx = 0, maxVal = 0;
	if (colored / pixels >= MIN_COLORED_SHARE && coloredC > 0) {
		for (let k = 0; k < 12; k += 1) if (bins[k] > maxVal) { maxVal = bins[k]; maxIdx = k; }
	}
	return {
		meanChroma: sumC / pixels,
		neutralShare: neutral / pixels,
		dominantHueShare: maxVal > 0 ? maxVal / coloredC : 0,
		dominantHueDeg: maxVal > 0 ? maxIdx * 30 + 15 : 0,
	};
}

/** Decode a PNG buffer via ffmpeg (96x96 RGB24) and measure its CIELAB colour metrics. */
export function measureColorPng(png) {
	const rgb = execFileSync("ffmpeg", [
		"-v", "error", "-f", "png_pipe", "-i", "-",
		"-vf", `scale=${SIDE}:${SIDE}:flags=area,format=rgb24`,
		"-f", "rawvideo", "-",
	], { input: png, maxBuffer: 1 << 20, timeout: execTimeoutMs(60_000) });
	return measureColorRgb(rgb);
}

/** Measure CIELAB colour metrics on the given video frame numbers in one ffmpeg pass. */
export function framesColor(file, frames) {
	if (!frames.length) return [];
	const order = [...new Set(frames)].sort((a, b) => a - b);
	const size = SIDE * SIDE * 3;
	const raw = execFileSync("ffmpeg", [
		"-v", "error", "-i", file,
		"-vf", `select='${order.map((f) => `eq(n,${f})`).join("+")}',scale=${SIDE}:${SIDE}:flags=area,format=rgb24`,
		"-fps_mode", "passthrough", "-f", "rawvideo", "-",
	], { maxBuffer: Math.max(1 << 20, order.length * size * 2), stdio: ["ignore", "pipe", "pipe"], timeout: execTimeoutMs(60_000) });
	if (raw.length !== order.length * size) throw new Error(`${Math.floor(raw.length / size)} images couleur lues sur ${order.length} demandées`);
	const byFrame = new Map(order.map((f, i) => [f, measureColorRgb(raw.subarray(i * size, (i + 1) * size))]));
	return frames.map((f) => byFrame.get(f));
}

/** True when any active look or grade is intentionally desaturated (noir, dread, flashback). */
export function isFadeExempt(looks) {
	if (!looks) return false;
	const list = typeof looks === "string" ? [looks] : [...looks];
	return list.some((item) => EXEMPT_SET.has(String(typeof item === "string" ? item : item?.look ?? "").trim().toLowerCase()));
}

function fadeReasons(m) {
	const out = [];
	if (m.meanChroma < FADE_THRESHOLDS.minChroma) out.push(`chroma moyen C* ${comma(m.meanChroma.toFixed(1))} (< ${FADE_THRESHOLDS.minChroma})`);
	if (m.neutralShare > FADE_THRESHOLDS.maxNeutral) out.push(`${Math.round(m.neutralShare * 100)} % de pixels neutres (> ${Math.round(FADE_THRESHOLDS.maxNeutral * 100)} %)`);
	if (m.dominantHueShare > FADE_THRESHOLDS.maxDominantHue) out.push(`${Math.round(m.dominantHueShare * 100)} % sur une seule teinte (> ${Math.round(FADE_THRESHOLDS.maxDominantHue * 100)} %)`);
	return out;
}

/** Advisory notes for faded wide/medium stills: [{ id, png, size?, looks? }] -> string[]. */
export function colorFadeIssues(frames, { measure = measureColorPng, looksOf = null } = {}) {
	const notes = [];
	for (const frame of frames) {
		if (frame.size != null && frame.size !== "" && !FADE_SIZES.includes(normalizeSizeKey(frame.size))) continue;
		const looks = frame.looks ?? looksOf?.(frame) ?? [];
		if (isFadeExempt(looks)) continue;
		const m = measure(frame.png);
		if (!m || !Number.isFinite(m.meanChroma)) continue;
		const reasons = fadeReasons(m);
		if (!reasons.length) continue;
		notes.push(`${frame.id} paraît fade (${reasons.join(", ")}) : enrichis la palette des grandes surfaces avec des teintes distinctes (saturation 0,25 à 0,50, valeur 0,60 à 0,88 entre murs, sol et meubles), garde une ambiante neutre (ambient au moins 0,4 à 0,5, sans baisser une plus haute, hemiSky #fff6ea, hemiGround #d9ccb8) et une clé spot-light à shadow: true côté fenêtre visant le sol`);
	}
	return notes;
}

function colorWarningText(report) {
	if (!report?.measured || !report.fade.length) return null;
	const named = report.fade.map((s) => `${s.shot} à ${comma(s.sec)} s (${s.reasons.join(", ")})`);
	const many = report.fade.length > 1;
	return `Attention : dans la vidéo finale, ${many ? `${report.fade.length} plans larges ou moyens paraissent fades` : "un plan large ou moyen paraît fade"} : ${named.join(" ; ")}. Enrichis la palette des grandes surfaces avec des teintes distinctes (saturation 0,25 à 0,50, valeur 0,60 à 0,88), garde une ambiante neutre (ambient au moins 0,4 à 0,5, sans baisser une plus haute, hemiSky #fff6ea, hemiGround #d9ccb8) et une clé spot-light (shadow: true), puis refais video_render_clips et video_master.`;
}

/** Middle frames of wide/medium non-graphic segments for final MP4 colour checks. */
function wideMiddleMarks(timeline) {
	const fps = Number(timeline?.fps) || 24;
	const shotSizes = new Map((timeline?.shots ?? []).map((s) => [s.id, s.size]));
	const marks = [];
	for (const seg of timeline?.segments ?? []) {
		if (isGraphicSegment(seg)) continue;
		const size = normalizeSizeKey(seg.size ?? shotSizes.get(seg.shot));
		if (!FADE_SIZES.includes(size)) continue;
		const frame = Math.floor((seg.startFrame + seg.endFrame - 1) / 2);
		const grades = (timeline.grades ?? []).filter((g) => frame >= g.startFrame && frame < g.endFrame).map((g) => g.look);
		const looks = [...(seg.look ? [seg.look] : []), ...grades];
		marks.push({ id: seg.id, shot: seg.shot, size, frame, sec: round(frame / fps, 2), looks });
	}
	return marks;
}

/** Final MP4 colour vividness report for wide/medium shots: { finalColor, colorWarning? }. Never throws. */
export function finalColor(file, timeline, { measure = framesColor } = {}) {
	let report;
	try {
		const marks = wideMiddleMarks(timeline);
		const stats = marks.length ? measure(file, marks.map((m) => m.frame)) : [];
		if (stats.length !== marks.length) throw new Error("mesure couleur incomplète");
		const shots = marks.map((m, i) => {
			const s = stats[i];
			if (!s || !Number.isFinite(s.meanChroma)) throw new Error("mesure couleur invalide");
			const deliberate = isFadeExempt(m.looks);
			return {
				id: m.id, shot: m.shot, size: m.size, sec: m.sec,
				meanChroma: round(s.meanChroma, 1),
				neutralShare: round(s.neutralShare, 3),
				dominantHueShare: round(s.dominantHueShare, 3),
				dominantHueDeg: Math.round(s.dominantHueDeg),
				...(deliberate ? { deliberate: true } : {}),
			};
		});
		const fade = shots.flatMap((s) => {
			if (s.deliberate) return [];
			const reasons = fadeReasons(s);
			return reasons.length ? [{ ...s, reasons }] : [];
		});
		report = { measured: true, thresholds: FADE_THRESHOLDS, shots, fade };
	} catch (error) {
		report = { measured: false, note: `non mesuré : ${String(error?.message ?? error).split("\n")[0].slice(0, 300)}` };
	}
	const colorWarning = colorWarningText(report);
	return { finalColor: report, ...(colorWarning ? { colorWarning } : {}) };
}
