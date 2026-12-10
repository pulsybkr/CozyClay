// HTTP routes under /agent/video/* for the WebUI Video Studio panel (create, status, sync, load/save project, run step, export/download MP4).
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readProjectDocument } from "../../src/project.js";
import { createEpisode, ensureEpisodeDirs, episodePaths, listEpisodes, readEpisode, validateSlug } from "../video-studio/episode.mjs";
import { generateEpisodeVoice, importProposalFromNouveau } from "../video-studio/nouveau-voice.mjs";
import { planEpisode } from "../video-studio/plan.mjs";
import { syncEpisodeScene } from "../video-studio/sync-scene.mjs";
import { renderEpisodeStills } from "../video-studio/stills.mjs";
import { buildEpisodeStoryboard } from "../video-studio/board.mjs";
import { buildEpisodeSfx } from "../video-studio/sfx.mjs";
import { runEpisodeMixcheck } from "../video-studio/mixcheck.mjs";
import { renderEpisodeClips } from "../video-studio/render-clips.mjs";
import { buildEpisodeSubtitles } from "../video-studio/subtitles.mjs";
import { masterEpisodeAuto } from "../video-studio/modal-master.mjs";
import { episodeMarkOf, markProjectText, writeProjectSafely } from "./video-studio-live-bridge.mjs";
import { handleDirectorRoute } from "./video-director-routes.mjs";
import { journalSave, noteStudioEpisode } from "./video-journal.mjs";
import { guardProjectText } from "../video-studio/light-guard.mjs";
import { logEvent, timed } from "../video-studio/journal.mjs";

// The Studio's own runs (the Video panel): their tool calls and phases are the Studio's in the episode journal.
const STUDIO = { surface: "studio" };
const ROUTE_TOOLS = {
	voice: "video_voice", plan: "video_plan", sync: "video_sync_scene", stills: "video_stills",
	board: "video_storyboard", sfx: "video_sfx", mixcheck: "video_mixcheck", render: "video_render_clips",
	subtitles: "video_subtitles", master: "video_master", export_mp4: "video_export_mp4",
};
const json = (res, status, value) => {
	res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
	res.end(JSON.stringify(value));
};

const sseClients = new Set();

export function emitVideoStudioEvent(event) {
	const line = `data: ${JSON.stringify({ ts: Date.now(), ...event })}\n\n`;
	for (const res of sseClients) {
		try { res.write(line); } catch { sseClients.delete(res); }
	}
}

/** The request body as UTF-8 text: its bytes are gathered and counted as they come, then decoded once (a character split
 * between two chunks stays whole). Over limit bytes: an error, code PAYLOAD_TOO_LARGE. */
export async function readTextBody(req, limit = 64 * 1024 * 1024) {
	const chunks = [];
	let bytes = 0;
	for await (const chunk of req) {
		const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		bytes += part.length;
		if (bytes > limit) throw Object.assign(new Error("Payload too large."), { code: "PAYLOAD_TOO_LARGE" });
		chunks.push(part);
	}
	return Buffer.concat(chunks, bytes).toString("utf8");
}

function episodeDetail(slug, rootDir) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	const voiceMeta = existsSync(paths.voiceMetaFile) ? JSON.parse(readFileSync(paths.voiceMetaFile, "utf8")) : null;
	const timeline = existsSync(paths.timelineFile) ? JSON.parse(readFileSync(paths.timelineFile, "utf8")) : null;
	const report = existsSync(paths.reportFile) ? JSON.parse(readFileSync(paths.reportFile, "utf8")) : null;
	const mixFile = join(paths.outDir, "mixcheck.json");
	const mixcheck = existsSync(mixFile) ? JSON.parse(readFileSync(mixFile, "utf8")) : null;
	return {
		ok: true,
		slug: episode.slug,
		title: episode.title,
		lang: episode.lang,
		aspect: episode.aspect,
		fps: episode.fps,
		videoId: episode.source?.videoId ?? null,
		voice: voiceMeta,
		scriptBeats: episode.script?.length ?? 0,
		timeline: timeline ? { durationSec: timeline.durationSec, segments: timeline.segments.length, shots: timeline.shots.length, warnings: timeline.pace?.warnings ?? [] } : null,
		mixcheck: mixcheck ? { ok: mixcheck.ok, flagCount: mixcheck.flagCount, mixPeak: mixcheck.mixPeak, ...(mixcheck.message ? { message: mixcheck.message } : {}) } : null,
		report,
		files: {
			voice: existsSync(paths.voiceWav),
			words: existsSync(paths.wordsFile),
			timeline: existsSync(paths.timelineFile),
			project: existsSync(paths.projectFile),
			storyboard: existsSync(paths.storyboardFile),
			sfx: existsSync(paths.sfxWav),
			subtitles: existsSync(paths.subtitlesFile),
			finalMp4: existsSync(paths.finalMp4),
		},
	};
}

function streamFile(res, filePath, contentType, downloadName = null) {
	if (!existsSync(filePath)) { json(res, 404, { error: "File not found." }); return; }
	const stat = statSync(filePath);
	res.writeHead(200, {
		"content-type": contentType,
		"content-length": stat.size,
		"cache-control": "no-store",
		...(downloadName ? { "content-disposition": `attachment; filename="${downloadName}"` } : {}),
	});
	createReadStream(filePath).pipe(res);
}

export async function handleVideoStudioRoute(req, res, path, { rootDir } = {}) {
	if (!path.startsWith("/agent/video/")) return false;
	const url = new URL(req.url, "http://127.0.0.1");

	try {
		if ((path.includes("/director") || path === "/agent/video/settings") && await handleDirectorRoute(req, res, path, { rootDir, json, readBody: () => readTextBody(req, 512 * 1024) })) return true;
		if (path === "/agent/video/events" && req.method === "GET") {
			res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
			res.write(`data: ${JSON.stringify({ type: "ready", ts: Date.now() })}\n\n`);
			sseClients.add(res);
			const timer = setInterval(() => { try { res.write(": ping\n\n"); } catch { clearInterval(timer); sseClients.delete(res); } }, 20_000);
			req.once("close", () => { clearInterval(timer); sseClients.delete(res); });
			return true;
		}

		if (path === "/agent/video/episodes" && req.method === "GET") {
			const rows = listEpisodes({ rootDir }).map((ep) => {
				if (ep.corrupt) return ep;
				const p = episodePaths(ep.slug, { rootDir });
				return { ...ep, hasProject: existsSync(p.projectFile), hasStoryboard: existsSync(p.storyboardFile), hasSfx: existsSync(p.sfxWav), hasFinalMp4: existsSync(p.finalMp4) };
			});
			json(res, 200, { ok: true, episodes: rows });
			return true;
		}

		if (path === "/agent/video/episodes" && req.method === "POST") {
			const start = Date.now();
			const body = JSON.parse((await readTextBody(req, 512 * 1024)) || "{}");
			const videoId = body.videoId ? String(body.videoId).trim() : null;
			let title = String(body.title || "").trim();
			let lang = body.lang || "fr";
			let script = body.script ?? [];
			if (videoId && (!script || (Array.isArray(script) && !script.length))) {
				const imported = await importProposalFromNouveau({ videoId });
				title = title || imported.title;
				lang = body.lang || imported.lang;
				script = imported.script;
			}
			const rawSlug = body.slug || (videoId ? `ep-${videoId.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")}` : title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")) || `ep-${Date.now().toString(36)}`;
			let created;
			try {
				created = createEpisode({
					rootDir, slug: rawSlug.slice(0, 64), title, topic: title, lang,
					aspect: body.aspect || "9:16", videoId, voice: body.voice ? { voiceId: body.voice } : null, script, targetSec: body.targetSec, format: body.format, overwrite: body.overwrite === true,
				});
			} catch (error) {
				if (error?.code !== "EPISODE_EXISTS") throw error;
				json(res, 409, { ok: false, code: error.code, error: error.message });
				return true;
			}
			logEvent({ rootDir, slug: created.episode.slug, surface: "studio", actor: "webui", kind: "tool", name: "video_create_episode", args: { slug: created.episode.slug, videoId, aspect: created.episode.aspect, lang: created.episode.lang }, ms: Date.now() - start, ok: true, result: {} });
			json(res, 201, episodeDetail(created.episode.slug, rootDir));
			return true;
		}

		const m = /^\/agent\/video\/episodes\/([^/]+)(?:\/(project|run|file\/([^/]+)))?$/.exec(path);
		if (!m) { json(res, 404, { error: "Unknown video studio route." }); return true; }
		const slug = validateSlug(decodeURIComponent(m[1]));
		const sub = m[2] || "";
		const fileKind = m[3] || "";

		if (!sub && req.method === "GET") {
			json(res, 200, episodeDetail(slug, rootDir));
			return true;
		}

		if (sub === "project" && req.method === "GET") {
			const p = episodePaths(slug, { rootDir });
			if (!existsSync(p.projectFile)) { json(res, 404, { error: "No project.cclayproject yet. Sync the episode first." }); return true; }
			res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
			res.end(markProjectText(readFileSync(p.projectFile, "utf8"), slug));
			noteStudioEpisode({ slug, rootDir }); // the Studio opens this episode: its tool calls without a slug belong to it (video-journal.mjs)
			return true;
		}

		if (sub === "project" && req.method === "PUT") {
			const raw = await readTextBody(req, 256 * 1024 * 1024); // a project carries its cast's .vrm files
			const parsed = readProjectDocument(raw);
			if (!parsed.ok) { json(res, 400, { error: `Invalid .cclayproject (${parsed.reason}).` }); return true; }
			const held = episodeMarkOf(parsed.project);
			if (held && held !== slug) { json(res, 409, { ok: false, error: `Ce projet appartient à l'épisode « ${held} », pas à « ${slug} » : rien n'a été écrit.` }); return true; }
			const p = episodePaths(slug, { rootDir });
			ensureEpisodeDirs(p);
			const replaced = existsSync(p.projectFile);
			const guarded = guardProjectText(raw);
			writeProjectSafely(p.projectFile, guarded.text);
			json(res, 200, { ok: true, slug, projectFile: p.projectFile, bytes: Buffer.byteLength(guarded.text), ...(guarded.warnings.length ? { warnings: guarded.warnings } : {}) });
			// once answered: what changed against the file it replaced (kept as .bak by writeProjectSafely), in the episode journal
			noteStudioEpisode({ slug, rootDir });
			journalSave({ rootDir, slug, previous: replaced ? `${p.projectFile}.bak` : null, after: parsed.project });
			return true;
		}

		if (sub === "run" && req.method === "POST") {
			const body = JSON.parse((await readTextBody(req, 512 * 1024)) || "{}");
			const step = String(body.step || "");
			if (!Object.hasOwn(ROUTE_TOOLS, step)) { json(res, 400, { error: `Unknown step "${step}".` }); return true; }
			const result = await timed({ rootDir, slug, surface: "studio", actor: "webui", name: ROUTE_TOOLS[step], args: { slug, ...body } }, async () => {
				if (step === "voice") return generateEpisodeVoice({ slug, rootDir, voice: body.voice ?? null, tempo: body.tempo ?? null, force: body.force === true, mock: body.mock === true });
				if (step === "plan") return planEpisode({ slug, rootDir }).timeline;
				if (step === "sync") {
					const synced = syncEpisodeScene({ slug, rootDir, resetCameras: body.resetCameras === true });
					emitVideoStudioEvent({ type: "project.updated", slug, sceneId: synced.sets?.[0]?.sceneId ?? null, step: "sync" });
					return synced;
				}
				const occlusion = typeof body.occlusion === "boolean" ? body.occlusion : null;
				if (step === "stills") return renderEpisodeStills({ slug, rootDir, scale: body.scale ?? 0.5, force: body.force === true, mock: body.mock === true, occlusion });
				if (step === "board") return buildEpisodeStoryboard({ slug, rootDir, mode: body.mode === "shots" ? "shots" : "segments" });
				if (step === "sfx") return buildEpisodeSfx({ slug, rootDir, dry: body.dry === true, mock: body.mock === true });
				if (step === "mixcheck") return runEpisodeMixcheck({ slug, rootDir, marginDb: body.marginDb ?? 3.0 });
				if (step === "render") return renderEpisodeClips({ slug, rootDir, scale: body.scale ?? 1.0, resolution: body.resolution ?? null, force: body.force === true, mock: body.mock === true, occlusion, journal: STUDIO });
				if (step === "subtitles") return buildEpisodeSubtitles({ slug, rootDir });
				if (step === "master") return masterEpisodeAuto({ slug, rootDir, subtitles: body.subtitles !== false, journal: STUDIO });
				const clips = await renderEpisodeClips({ slug, rootDir, scale: body.scale ?? 1.0, resolution: body.resolution ?? null, force: body.force === true, mock: body.mock === true, occlusion, journal: STUDIO });
				const subs = existsSync(episodePaths(slug, { rootDir }).wordsFile) ? buildEpisodeSubtitles({ slug, rootDir }) : null;
				// mock clips never leave the machine: their master stays local too
				const masterEnv = body.mock === true ? { ...process.env, COZYCLAY_RENDER: "local" } : process.env;
				const mastered = await masterEpisodeAuto({ slug, rootDir, subtitles: body.subtitles !== false, journal: STUDIO, env: masterEnv });
				return { ok: true, clips: clips.clips.length, renderedClips: clips.rendered, subtitles: Boolean(subs), ...mastered };
			});
			json(res, 200, { ok: true, step, result, status: episodeDetail(slug, rootDir) });
			return true;
		}

		if (sub.startsWith("file/") && req.method === "GET") {
			const p = episodePaths(slug, { rootDir });
			const dl = url.searchParams.get("download") === "1";
			if (fileKind === "storyboard") streamFile(res, p.storyboardFile, "image/jpeg", dl ? `${slug}-storyboard.jpg` : null);
			else if (fileKind === "final") streamFile(res, p.finalMp4, "video/mp4", dl ? `${slug}-final.mp4` : null);
			else if (fileKind === "shotlist") streamFile(res, p.shotlistFile, "text/markdown; charset=utf-8");
			else if (fileKind === "report") streamFile(res, p.reportFile, "application/json; charset=utf-8");
			else json(res, 404, { error: `Unknown file kind "${fileKind}".` });
			return true;
		}

		json(res, 405, { error: "Method not allowed." });
		return true;
	} catch (error) {
		json(res, error?.code === "PAYLOAD_TOO_LARGE" ? 413 : 500, { ok: false, error: error?.message || String(error) });
		return true;
	}
}
