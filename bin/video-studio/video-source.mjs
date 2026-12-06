// Before a video director starts on a :8005 videoId: is that video there? A wrong id (a title pasted instead of the id)
// used to run the preparation turn against a 404 and end the director with nothing made. Only a clear "not found" stops
// the start; :8005 down or slow lets it go on (the preparation step reports it then).
import { loadVideoEnv } from "./nouveau-voice.mjs";

/** assertVideoFound(videoId) -> resolves, or throws a French message when :8005 answers 404 for it. */
export async function assertVideoFound(videoId, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
	if (!videoId || env.COZYCLAY_VIDEO_SOURCE_CHECK === "off") return;
	const { nouveauUrl } = loadVideoEnv(env);
	let res;
	try { res = await fetchImpl(`${nouveauUrl}/api/videos/${encodeURIComponent(videoId)}`, { signal: AbortSignal.timeout(5_000) }); }
	catch { return; }
	if (res.status === 404) {
		throw new Error(`La vidéo « ${videoId} » n'existe pas sur :8005 (404). Vérifie l'ID : c'est l'identifiant de la vidéo, pas son titre.`);
	}
}
