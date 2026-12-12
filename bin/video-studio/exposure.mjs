// How bright a shot's picture is, measured (no judge): the mean luma of the capture. A dark 3D render stays dark through
// the master (its grades and finish only take light away), so video_check_shots flags it on every shot it checks (and on
// the widest ones in its decor check) while the set can still be lit. A picture burnt out to white is flagged the same way.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";

/** Mean luma (0-255) under which a shot reads as a dark video; a night or concert mood still sits above it. */
export const DARK_LUMA = 80;
/** Mean luma (0-255) from which a shot is burnt out: a clear, readable picture sits at 130-190 (director-light.mjs asks for clear ones), so only a near-white one passes this. */
const BURNT_LUMA = 205;

/** The mean luma (0-255) of a PNG picture. */
export function meanLuma(png) {
	const gray = execFileSync("ffmpeg", ["-v", "error", "-f", "png_pipe", "-i", "-", "-vf", "scale=48:48:flags=area,format=gray", "-f", "rawvideo", "-"], { input: png, maxBuffer: 1 << 20, timeout: execTimeoutMs(30_000) });
	let sum = 0;
	for (const v of gray) sum += v;
	return gray.length ? sum / gray.length : 0;
}

/** The sentences for the shots whose picture is too dark or burnt out: [{ id, png }] -> string[]. */
export function exposureIssues(frames, { measure = meanLuma } = {}) {
	const issues = [];
	for (const { id, png } of frames) {
		const luma = Math.round(measure(png));
		if (luma >= BURNT_LUMA) {
			issues.push(`${id} est trop clair, brûlé (luminosité moyenne ${luma}/255, au plus ${BURNT_LUMA} ; vise 100 à 190) : baisse d'abord l'intensité des lampes les plus fortes (light.intensity), puis règle stage.lighting.exposure vers 1,2 à 1,3 et garde ambient neutre (0,4 à 0,5) ; garde l'image claire, colorée et lisible, sans blanc écrasé`);
			continue;
		}
		if (luma >= DARK_LUMA) continue;
		issues.push(`${id} est trop sombre (luminosité moyenne ${luma}/255, au moins ${DARK_LUMA} ; vise 110 à 160) : règle stage.lighting.exposure vers 1,3 (1,2 à 1,4) et remonte ambient à 0,9 à 1,4 si elle est plus basse (jamais l'abaisser sur une image sombre : elle éclaire en proportion), avec hemiSky blanc chaud (#fff6ea) et hemiGround clair (#d9ccb8), des murs et un sol plus clairs, et ajoute ou relève une clé spot-light (shadow: true, intensité 80 à 120, angle 45 à 50°, aim sur le sol où jouent les personnages ; point-light toujours shadow: false, intensité 1,5 à 2 ; toute lampe : range 0 ou au moins 1,5 fois sa distance à sa cible) sur une palette à teintes franches (saturation 0,25 à 0,50, valeur 0,60 à 0,88) ; garde le contraste avec les couleurs et la clé, pas avec le noir`);
	}
	return issues;
}
