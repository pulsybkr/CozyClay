// How bright a shot's picture is, measured (no judge): the mean luma of the capture. A dark 3D render stays dark through
// the master (its grades and finish only take light away), so video_check_shots flags it on every shot it checks (and on
// the widest ones in its decor check) while the set can still be lit.
import { execFileSync } from "node:child_process";

/** Mean luma (0-255) under which a shot reads as a dark video; a night or concert mood still sits above it. */
export const DARK_LUMA = 80;

/** The mean luma (0-255) of a PNG picture. */
export function meanLuma(png) {
	const gray = execFileSync("ffmpeg", ["-v", "error", "-f", "png_pipe", "-i", "-", "-vf", "scale=48:48:flags=area,format=gray", "-f", "rawvideo", "-"], { input: png, maxBuffer: 1 << 20 });
	let sum = 0;
	for (const v of gray) sum += v;
	return gray.length ? sum / gray.length : 0;
}

/** The sentences for the shots whose picture is too dark: [{ id, png }] -> string[]. */
export function exposureIssues(frames, { measure = meanLuma } = {}) {
	const issues = [];
	for (const { id, png } of frames) {
		const luma = Math.round(measure(png));
		if (luma >= DARK_LUMA) continue;
		issues.push(`${id} est trop sombre (luminosité moyenne ${luma}/255, au moins ${DARK_LUMA} ; vise 100 à 130) : relève stage.lighting.exposure (1,2 à 1,4) et ambient (0,7 à 0,9), éclaircis les murs et le sol s'ils sont sombres, et éclaire le sujet de face ou de trois quarts (une lumière douce de face, point-light à 2-3 m, range 0 ; toute lampe : range 0 ou au moins 1,5 fois sa distance à sa cible) ; garde le contraste avec les couleurs, pas avec le noir`);
	}
	return issues;
}
