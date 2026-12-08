// HTTP routes of the video director (bin/video-studio/director.mjs) for the page that sends its steps as agent turns
// (src/workflow/video-director-client.js):
//   POST /agent/video/director/start { videoId?, idea?, slug?, aspect?, voice?, mp4?, lanes?, targetSec?, format?, resolution? } -> 201 { ok, slug, director }
//        (a videoId :8005 answers 404 for is refused at once: 500 { error })
//   GET  /agent/video/episodes/<slug>/director        -> { ok, director } (null when none)
//   POST /agent/video/episodes/<slug>/director/next { retry?, reply?, tab?, force? } -> { ok, done, step?, notes?, busy?, wait?, failed? }
//        (call it when the last step's turn ended; tab: the asking tab's id, the lane's owner)
//   POST /agent/video/episodes/<slug>/director/help { retry?, reply?, tab } -> the same, for the second tab's lane (director-help.mjs)
//   POST /agent/video/episodes/<slug>/director/cast   -> { ok, changed, skinned, unmatched }: the cast's figures and faces onto
//        the saved project (cast-skins.mjs), after the page saved its live project there (a step marked cast)
//   POST /agent/video/episodes/<slug>/director/stop   -> { ok, director }
//   GET  /agent/video/settings  -> { ok, settings: { chef?, worker?, motion? } }; PUT the same shape (settings.mjs)
import { nextDirectorStep, readDirector, startDirector, stopDirector } from "../video-studio/director.mjs";
import { helpDirectorStep } from "../video-studio/director-help.mjs";
import { validateSlug } from "../video-studio/episode.mjs";
import { assertVideoFound } from "../video-studio/video-source.mjs";
import { applyMotionSettings, readVideoSettings, writeVideoSettings } from "../video-studio/settings.mjs";
import { applyCastSkins } from "../video-studio/cast-skins.mjs";
import { seedFocusCameras } from "../video-studio/focus.mjs";
import { noteDirectorTurn } from "./video-journal.mjs";

// The motion writer's choice made in an earlier run holds from the sidecar's start (settings.mjs).
applyMotionSettings();

/**
 * A step after the setup's whose characters lack their cast figure or their plan's faces in the saved project
 * (cast-skins.mjs, a dry run): step.cast asks the page to save its live project, call director/cast, then open the
 * project again when that changed it. The same mark carries the B-roll cameras (focus.mjs): before a set's shoot step (not its
 * correction) its cutaway and insert shots are aimed on their focus, in the set as the build left it.
 */
function dressed(out, slug, rootDir) {
	noteDirectorTurn({ slug, rootDir, step: out?.step }); // the turn that carries this step works on this episode (video-journal.mjs)
	if (!out?.step || out.step.kind === "setup") return out;
	try {
		const focus = out.step.kind === "shoot" && !out.step.fix && seedFocusCameras({ slug, rootDir, dry: true }).changed;
		if (focus || applyCastSkins({ slug, rootDir, dry: true }).changed) out.step = { ...out.step, cast: true };
	} catch (error) {
		console.warn(`[video] the cast of ${slug} could not be read: ${error.message}`);
	}
	return out;
}

const ROUTE = /^\/agent\/video\/episodes\/([^/]+)\/director(?:\/(next|help|stop|cast))?$/;

export async function handleDirectorRoute(req, res, path, { rootDir, json, readBody }) {
	if (path === "/agent/video/settings") {
		if (req.method === "GET") json(res, 200, { ok: true, settings: readVideoSettings() });
		else if (req.method === "PUT") json(res, 200, { ok: true, settings: writeVideoSettings(JSON.parse((await readBody()) || "{}")) });
		else json(res, 405, { error: "Method not allowed." });
		return true;
	}
	if (path === "/agent/video/director/start" && req.method === "POST") {
		const body = JSON.parse((await readBody()) || "{}");
		await assertVideoFound(typeof body.videoId === "string" ? body.videoId.trim() : null);
		const director = startDirector({ rootDir, videoId: body.videoId, idea: body.idea, slug: body.slug, aspect: body.aspect, voice: body.voice, mp4: body.mp4, lanes: body.lanes, targetSec: body.targetSec, format: body.format, resolution: body.resolution });
		json(res, 201, { ok: true, slug: director.slug, director });
		return true;
	}
	const m = ROUTE.exec(path);
	if (!m) return false;
	const slug = validateSlug(decodeURIComponent(m[1]));
	if (!m[2] && req.method === "GET") json(res, 200, { ok: true, director: readDirector({ slug, rootDir }) });
	else if ((m[2] === "next" || m[2] === "help") && req.method === "POST") {
		const body = JSON.parse((await readBody()) || "{}");
		const args = { slug, rootDir, retry: body.retry === true, reply: typeof body.reply === "string" ? body.reply.slice(-6000) : null, tab: typeof body.tab === "string" ? body.tab.slice(0, 64) : null };
		json(res, 200, { ok: true, ...dressed(m[2] === "help" ? helpDirectorStep(args) : nextDirectorStep({ ...args, force: body.force === true }), slug, rootDir) });
	}
	else if (m[2] === "cast" && req.method === "POST") {
		const skins = applyCastSkins({ slug, rootDir }), cameras = seedFocusCameras({ slug, rootDir }).seeded;
		json(res, 200, { ok: true, ...skins, changed: skins.changed || cameras.length > 0, cameras });
	}
	else if (m[2] === "stop" && req.method === "POST") json(res, 200, { ok: true, director: stopDirector({ slug, rootDir }) });
	else json(res, 405, { error: "Method not allowed." });
	return true;
}
