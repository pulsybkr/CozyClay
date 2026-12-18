// CozyClay 3D Video Studio MCP tools — Phase 5 (per-shot 3D clip rendering, ASS subtitles, -14 LUFS mastering).
import { z } from "zod";
import { renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { buildEpisodeSubtitles } from "../bin/video-studio/subtitles.mjs";
import { masterEpisodeAuto } from "../bin/video-studio/modal-master.mjs";
import { renderGate } from "../bin/video-studio/render-gate.mjs";
import { mcpJournal } from "./journal-hook.mjs";
import { JOB_NEXT, JOB_SETTLED, jobStatusWaiting, startJob } from "../bin/video-studio/jobs.mjs";

export const VIDEO_RENDER_TOOL_ANNOTATIONS = Object.freeze({
	video_render_clips: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	video_subtitles: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_master: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_job_status: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
});

const errResult = (name, error) => ({ content: [{ type: "text", text: `${name} failed${error?.code ? ` (${error.code})` : ""}: ${error.message}` }], isError: true });

function progressBridge(extra) {
	const token = extra?._meta?.progressToken;
	const send = extra?.sendNotification;
	if (token === undefined || typeof send !== "function") return { onProgress: null, stop: () => {} };
	let last = { progress: 0, total: 1, message: "Rendu en cours" };
	const emit = (update) => {
		last = { ...last, ...update };
		void Promise.resolve(send({ method: "notifications/progress", params: { progressToken: token, progress: last.progress, total: last.total, message: last.message } })).catch(() => {});
	};
	const timer = setInterval(() => emit({}), 15_000);
	timer.unref?.();
	return { onProgress: emit, stop: () => clearInterval(timer) };
}

const json = (text, body) => text(JSON.stringify(body, null, 2));

const WAIT = z.boolean().optional().describe("false (default): the work runs in the background and the call answers at once with a job to follow with video_job_status; true: wait for the end in this call (an MCP client may cut a call after ~3 min)");

/**
 * Starts the tool's work as the episode's background job (bin/video-studio/jobs.mjs) and answers at once. The work gets the
 * job's own signal, never the request's: a client that cuts or cancels the call leaves the render running. The answer
 * carries, under JOB_SETTLED, the promise of the answer a synchronous call would have given (journal-hook.mjs logs it).
 */
function launchJob({ kind, slug, rootDir, text, run }) {
	try {
		const started = startJob({ kind, slug, rootDir, run });
		if (started.conflict) {
			return json(text, { ok: false, slug, reason: "job_running", job: started.job, note: `Un autre travail (${started.job.kind}) tourne déjà sur cet épisode : attends sa fin avec video_job_status { slug } avant de lancer ${kind}.` });
		}
		const reply = json(text, { ok: true, slug, job: started.job, ...(started.joined ? { joined: true } : {}), next: JOB_NEXT });
		if (started.settled) reply[JOB_SETTLED] = started.settled.then((end) => (end.ok ? json(text, end.result) : errResult(kind, end.error))).catch((error) => errResult(kind, error));
		return reply;
	} catch (error) { return errResult(kind, error); }
}

/** render, master: the work behind video_render_clips and video_master (a test gives its own). */
export function videoRenderTools({ tool, text, render = renderEpisodeClips, master = masterEpisodeAuto }) {
	return [
		tool(
			"video_render_clips",
			{
				title: "Render per-shot 3D Toon MP4 clips with content-hash cache",
				description:
					"Render every unique shot in timeline.json from episodes/<slug>/project.cclayproject into out/clips/<shotId>.mp4 using headless CozyClay 3D Toon (or mock: true offline). Skips unchanged shots via manifest hash caching. " +
					"Render all the shots in ONE call (Modal spreads them over several GPUs in parallel), never in small batches of shots. " +
					"Refuses at once (ok:false, code CHECKS_OPEN, no job) while a set with scene shots was never checked, the last video_check_shots of a set still has fixes, or scene shots have no motion installed: fix, run video_check_shots again until no fix is left, or pass skipChecks: true with a reason when a fix is kept on purpose. " +
					"By default it runs in the background and answers at once with a job: then call video_job_status { slug, waitS: 120 } (the server waits for the end, or 120 s, before answering) until done (job.result is this tool's full answer) or failed (job.error).",
				inputSchema: {
					slug: z.string().min(1).max(64),
					skipChecks: z.boolean().optional().describe("true: render although checks are open or shots unanimated (needs reason, written in the episode journal). Not `force`, which re-renders every clip without the cache"),
					reason: z.string().max(1000).optional().describe("With skipChecks: why the open fix or unanimated shot is kept (a deliberate back view...)"),
					shots: z.array(z.string()).optional().describe("Optional subset of shot IDs to render"),
					scale: z.number().min(0.25).max(1).optional().describe("Resolution scale vs full aspect (default 1.0)"),
					force: z.boolean().optional(),
					mock: z.boolean().optional(),
					occlusion: z.boolean().optional().describe("Opt-in contact occlusion (toonVideo look, default false)"), line: z.enum(["color", "classic"]).optional().describe("Line style: color (default: ink a dark shade of each surface, three light steps) or classic (black ink, two steps); else episode.line"),
					renderMode: z.enum(["modal", "modal-strict", "local"]).optional().describe("modal (default: deployed Modal app cozyclay, fails clearly on error without silent local fallback), modal-strict (same), or local"),
					studioUrl: z.string().url().optional(),
					rootDir: z.string().optional(),
					wait: WAIT,
				},
			},
			async ({ slug, skipChecks, reason, shots, scale, force, mock, occlusion, line, renderMode, studioUrl, rootDir, wait }, extra) => {
				const refused = renderGate({ slug, rootDir, skipChecks: skipChecks === true, reason, surface: "mcp", actor: mcpJournal.actor, now: mcpJournal.now });
				if (refused) return json(text, refused);
				const work = ({ signal, onProgress }) => render({ slug, rootDir, shots: shots ?? null, scale: scale ?? 1.0, force: force === true, mock: mock === true, occlusion: occlusion ?? null, line: line ?? null, renderMode: renderMode ?? null, studioUrl: studioUrl ?? null, signal, onProgress });
				if (wait !== true) return launchJob({ kind: "video_render_clips", slug, rootDir, text, run: work });
				const bridge = progressBridge(extra);
				try {
					const res = await work({ signal: extra?.signal ?? null, onProgress: bridge.onProgress });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_render_clips", error); }
				finally { bridge.stop(); }
			},
		),

		tool(
			"video_subtitles",
			{
				title: "Generate word-synced ASS subtitles",
				description:
					"Build episodes/<slug>/out/subtitles.ass from words.json with active-word yellow highlight and 9:16/16:9 safe-zone layout.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					maxWords: z.number().int().min(1).max(10).optional().describe("Max words per caption chunk (default 3 on 9:16, 6 on 16:9)"),
					font: z.string().optional(),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, maxWords, font, rootDir }) => {
				try {
					const res = buildEpisodeSubtitles({ slug, rootDir, maxWords: maxWords ?? null, font: font || "DejaVu Sans" });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_subtitles", error); }
			},
		),

		tool(
			"video_master",
			{
				title: "Assemble episode edit, post-FX, subtitles, and -14 LUFS audio master",
				description:
					"Concatenate rendered per-shot clips according to timeline.json with reverse/look/flash/shake/freeze/zoom_punch FX, burn ASS word-synced captions, mix voice/SFX/music stems with two-pass EBU R128 -14 LUFS loudness normalization, and output out/<slug>-final.mp4 + out/report.json. " +
					"By default it runs in the background and answers at once with a job: then call video_job_status { slug, waitS: 120 } (the server waits for the end, or 120 s, before answering) until done (job.result is this tool's full answer) or failed (job.error).",
				inputSchema: {
					slug: z.string().min(1).max(64),
					subtitles: z.boolean().optional().describe("true (default) burns out/subtitles.ass into the final MP4"),
					targetLufs: z.number().min(-24).max(-9).optional().describe("Target integrated loudness in LUFS (default -14)"),
					truePeak: z.number().min(-3).max(-0.5).optional().describe("True peak ceiling in dBTP (default -1.5)"),
					rootDir: z.string().optional(),
					wait: WAIT,
				},
			},
			async ({ slug, subtitles, targetLufs, truePeak, rootDir, wait }, extra) => {
				const work = ({ signal, onProgress }) => {
					onProgress?.({ progress: 0, total: 1, message: "Montage en cours" });
					return master({ slug, rootDir, subtitles: subtitles !== false, targetLufs: targetLufs ?? -14, truePeak: truePeak ?? -1.5, signal });
				};
				if (wait !== true) return launchJob({ kind: "video_master", slug, rootDir, text, run: work });
				try {
					const res = await work({ signal: extra?.signal ?? null, onProgress: null });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_master", error); }
			},
		),

		tool(
			"video_job_status",
			{
				title: "Follow a background render or master job",
				description:
					"Read the state of the episode's background job started by video_render_clips or video_master: status running / done / failed, progress (shots rendered, current phase), elapsed seconds, " +
					"then job.result (the tool's full answer, the same as a direct call) once done, or job.error once failed. While status is running pass waitS (up to 120): the server then waits for the job to end before answering, so one call replaces many; without waitS follow retryAfterS. etaS (when known) is the estimated time left. Do not start the tool again meanwhile.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					jobId: z.string().max(80).optional().describe("A job id from the launching answer (default: the running job, else the newest)"),
					waitS: z.number().int().min(0).max(120).optional().describe("Seconds the server may wait for the job to end before answering (default 0 = answer at once, max 120); answers sooner when the job is done or failed"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, jobId, waitS, rootDir }, extra) => {
				try {
					return json(text, await jobStatusWaiting({ slug, rootDir, jobId: jobId ?? null, waitS: waitS ?? 0, signal: extra?.signal ?? null }));
				} catch (error) { return errResult("video_job_status", error); }
			},
		),
	];
}
