// How bright the final video is, shot by shot: one frame in the middle of each segment of the MP4 the master wrote, all
// read in one ffmpeg pass and measured as the Studio's pictures are (exposure.mjs: the mean luma of a small gray picture).
// video_check_shots sees the pictures before the master; this sees what the grades, the lift and the finish made of
// them. It never fails the master: a measure that cannot be taken is written as such in the report.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { DARK_LUMA } from "./exposure.mjs";
import { finalColor } from "./color-fade.mjs";
import { isGraphicSegment } from "./overlay-composite.mjs";

const SIDE = 48; // each frame is reduced to SIDE x SIDE, as exposure.mjs does
/** Grades that are dark on purpose: a shot under one is still named, as perhaps wanted. */
const DARK_LOOKS = new Set(["night", "noir"]);
const comma = (n) => String(n).replace(".", ",");

/** The middle frame of each segment of the edit (a graphics card has no 3D picture: skipped): [{ id, shot, frame, sec }]. */
export function middleFrames(timeline) {
	const fps = Number(timeline?.fps) || 24;
	return (timeline?.segments ?? []).filter((seg) => !isGraphicSegment(seg)).map((seg) => {
		const frame = Math.floor((seg.startFrame + seg.endFrame - 1) / 2);
		return { id: seg.id, shot: seg.shot, frame, sec: Number((frame / fps).toFixed(2)) };
	});
}

/** The mean luma (0-255) of the given frames of a video, decoded in one pass: (file, frames) -> number[]. */
export function framesLuma(file, frames) {
	const order = [...frames].sort((a, b) => a - b), size = SIDE * SIDE;
	const gray = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `select='${order.map((f) => `eq(n,${f})`).join("+")}',scale=${SIDE}:${SIDE}:flags=area,format=gray`, "-fps_mode", "passthrough", "-f", "rawvideo", "-"], { maxBuffer: Math.max(1 << 20, order.length * size * 2), stdio: ["ignore", "pipe", "pipe"], timeout: execTimeoutMs(120_000) });
	if (gray.length !== order.length * size) throw new Error(`${Math.floor(gray.length / size)} images lues sur ${order.length} demandées`);
	const byFrame = new Map(order.map((f, i) => {
		let sum = 0;
		for (let k = i * size; k < (i + 1) * size; k += 1) sum += gray[k];
		return [f, sum / size];
	}));
	return frames.map((f) => byFrame.get(f));
}

/** The sentence for the shots the final video shows dark, or null. */
export function lumaWarning(light) {
	if (!light?.measured || !light.dark.length) return null;
	const named = light.dark.map((s) => `${s.shot} à ${comma(s.sec)} s (${s.luma}/255${s.grades.length ? `, étalonnage ${s.grades.map((g) => `${g.look} ${comma(g.strength)}`).join(" + ")}` : ""}${s.deliberate ? ", sombre par choix : peut-être voulu" : ""})`);
	const chosen = light.dark.some((s) => s.deliberate) ? " Un plan sous night ou noir est sombre par choix : s'il l'est comme tu le voulais, laisse-le." : "";
	const many = light.dark.length > 1;
	return `Attention : dans la vidéo finale, ${many ? `${light.dark.length} plans sont trop sombres` : "un plan est trop sombre"} (luminosité moyenne sous ${DARK_LUMA}/255) : ${named.join(", ")}. Si ${many ? "leurs images du Studio étaient claires (video_check_shots ne les signalait pas)" : "ses images du Studio étaient claires (video_check_shots ne le signalait pas)"}, la cause est un effet du master : un étalonnage (night, dread, noir…) ; baisse sa force ou retire-le dans video_plan grades, puis refais video_master. Sinon, éclaire le décor (stage.lighting.exposure 1,2 à 1,4, ambient remonté à 0,9 à 1,4 s'il est plus bas, sans jamais le baisser), refais video_render_clips puis video_master.${chosen}`;
}

/**
 * What the master writes of the final video's light: { finalLuma, lumaWarning? }. finalLuma: { measured: true, threshold,
 * shots: [{ id, shot, sec, luma }], dark: [{ ..., grades, deliberate }] } or { measured: false, note: "non mesuré : <why>" }.
 * measure(file, frames) -> number[] (default: framesLuma).
 */
export function finalLight(file, timeline, { measure = framesLuma, measureColor = null } = {}) {
	let finalLuma;
	try {
		const marks = middleFrames(timeline), lumas = marks.length ? measure(file, marks.map((m) => m.frame)) : [];
		const shots = marks.map((m, i) => ({ id: m.id, shot: m.shot, sec: m.sec, luma: Math.round(lumas[i]) }));
		if (shots.some((s) => !Number.isFinite(s.luma))) throw new Error("mesure incomplète");
		const dark = shots.filter((s) => s.luma < DARK_LUMA).map((s) => {
			const frame = marks.find((m) => m.id === s.id).frame;
			const grades = (timeline.grades ?? []).filter((g) => frame >= g.startFrame && frame < g.endFrame).map((g) => ({ look: g.look, strength: g.strength ?? 1 }));
			return { ...s, grades, deliberate: grades.some((g) => DARK_LOOKS.has(g.look)) };
		});
		finalLuma = { measured: true, threshold: DARK_LUMA, shots, dark };
	} catch (error) {
		finalLuma = { measured: false, note: `non mesuré : ${String(error?.message ?? error).split("\n")[0].slice(0, 300)}` };
	}
	const warning = lumaWarning(finalLuma);
	const color = measure === framesLuma || measureColor
		? finalColor(file, timeline, measureColor ? { measure: measureColor } : {})
		: {};
	return { finalLuma, ...(warning ? { lumaWarning: warning } : {}), ...color };
}
