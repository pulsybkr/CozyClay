// Background jobs of the MCP server's long Video Studio tools (video_render_clips, video_master). An MCP client may cut a
// call after a fixed time (Antigravity: about 180 s, "context deadline exceeded"); a render or a master on Modal can take
// longer. So the tool starts the work here and answers at once with the job; video_job_status reads it back.
// - The work never takes the request's cancel signal: it runs on the job's own AbortController, aborted only when this
//   process exits (the MCP server stops).
// - Its state is a file, episodes/<slug>/out/jobs/<id>.json, written atomically at each change (start, progress, end),
//   so another process (another MCP session on the same episode) reads it too. A job left "running" by a process that is
//   gone reads as failed.
// - One job at a time per episode: the same tool called again while its job runs gets that job back (joined); the other
//   long tool gets a conflict, so a master never cuts clips that are still being rendered.
// - JOB_SETTLED: the launch answer carries the promise of the job's final answer under this symbol (never serialized);
//   mcp/journal-hook.mjs logs the tool's journal line when it settles, with the job's real duration and result.
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { episodePaths } from "./episode.mjs";
import { writeJsonAtomic } from "./episode-io.mjs";

export const JOB_SETTLED = Symbol.for("cozyclay.videoJobSettled");

/** Job files kept per episode (the oldest finished ones go first). */
const KEEP = 20;
const controllers = new Set();
let exitHooked = false;

const jobsDir = (paths) => join(paths.outDir, "jobs");
const jobFile = (paths, id) => join(jobsDir(paths), `${id}.json`);

const isAlive = (pid) => {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	if (pid === process.pid) return true;
	try { process.kill(pid, 0); return true; } catch (error) { return error?.code === "EPERM"; }
};

const failText = (kind, error) => `${kind} failed${error?.code ? ` (${error.code})` : ""}: ${error?.message ?? String(error)}`;

/** A job as the tools show it: its file, plus the time spent so far (or in all) and an orphan read as failed. */
function shown(job, now) {
	const lost = job.status === "running" && !isAlive(job.pid);
	const view = lost
		? { ...job, status: "failed", error: `${job.kind} failed (JOB_LOST): le serveur MCP qui faisait ce travail s'est arrêté avant la fin. Relance l'outil : les plans déjà rendus reviennent du cache.` }
		: { ...job };
	const end = view.endedAt ? Date.parse(view.endedAt) : now;
	view.elapsedS = Math.max(0, Math.round((end - Date.parse(view.startedAt)) / 1000));
	delete view.pid;
	return view;
}

/** The episode's jobs, newest first (unreadable files skipped). */
function readJobs({ slug, rootDir, now = Date.now() } = {}) {
	const paths = episodePaths(slug, { rootDir });
	const dir = jobsDir(paths);
	if (!existsSync(dir)) return [];
	const jobs = [];
	for (const name of readdirSync(dir)) {
		if (!name.endsWith(".json")) continue;
		try {
			const job = JSON.parse(readFileSync(join(dir, name), "utf8"));
			if (job && typeof job.id === "string" && typeof job.startedAt === "string") jobs.push(job);
		} catch { /* a file being replaced or broken: skipped */ }
	}
	return jobs.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map((job) => shown(job, now));
}

function prune(paths) {
	try {
		const all = readJobs({ slug: paths.slug, rootDir: paths.rootDir });
		for (const job of all.slice(KEEP)) if (job.status !== "running") rmSync(jobFile(paths, job.id), { force: true });
	} catch { /* best effort */ }
}

function hookExit() {
	if (exitHooked) return;
	exitHooked = true;
	process.once("exit", () => { for (const controller of controllers) controller.abort(new Error("MCP server stopped")); });
}

/**
 * Start `run({ signal, onProgress })` as the episode's job of `kind` (the tool's name), unless one already runs.
 * Returns { job, joined, conflict, settled }: settled resolves (never rejects) to { ok: true, result } or
 * { ok: false, error } when the job ends; it is null when no job was started.
 */
export function startJob({ kind, slug, rootDir, run, now = Date.now }) {
	const paths = { ...episodePaths(slug, { rootDir }), rootDir };
	if (!existsSync(paths.episodeFile)) throw Object.assign(new Error(`Episode "${paths.slug}" not found.`), { code: "EPISODE_NOT_FOUND" });
	const job = { id: `${kind.replace(/^video_/, "")}-${new Date(+now()).toISOString().replace(/[-:.]/g, "").slice(0, 15)}-${randomBytes(3).toString("hex")}`, kind, slug: paths.slug, status: "running", startedAt: new Date(+now()).toISOString(), pid: process.pid, progress: null };
	// read then write with nothing awaited between: atomic within this process (the episode lock is not taken: a sync
	// lock would spin the event loop while an async holder in this same process waits for it)
	const busy = readJobs({ slug, rootDir, now: +now() }).find((other) => other.status === "running");
	if (busy) return { job: busy, joined: busy.kind === kind, conflict: busy.kind !== kind, settled: null };
	writeJsonAtomic(jobFile(paths, job.id), job);
	prune(paths);
	hookExit();
	const controller = new AbortController();
	controllers.add(controller);
	const update = (fields) => {
		Object.assign(job, fields);
		try { writeJsonAtomic(jobFile(paths, job.id), job); } catch { /* the state file is a view of the work, never a reason for it to fail */ }
	};
	const onProgress = (p) => update({ progress: { done: Number(p?.progress) || 0, total: Number(p?.total) || 1, message: String(p?.message ?? ""), at: new Date(+now()).toISOString() } });
	const ended = () => ({ endedAt: new Date(+now()).toISOString() });
	const settled = Promise.resolve()
		.then(() => run({ signal: controller.signal, onProgress }))
		.then(
			(result) => { update({ status: "done", ...ended(), result }); return { ok: true, result }; },
			(error) => { update({ status: "failed", ...ended(), error: failText(kind, error), ...(error?.code ? { code: String(error.code) } : {}) }); return { ok: false, error }; },
		)
		.finally(() => controllers.delete(controller));
	return { job: shown(job, +now()), joined: false, conflict: false, settled };
}

const NEXT = {
	running: "Travail en cours : rappelle video_job_status { slug, waitS: 120 } (le serveur attend la fin ou 120 s, un seul appel suffit souvent), ou sans waitS dans 30 s environ. Ne relance pas l'outil et ne découpe pas le travail en lots.",
	done: "Terminé : job.result est la réponse complète de l'outil (la même qu'un appel direct).",
	failed: "Échec : lis job.error, corrige la cause, puis relance l'outil (les plans déjà rendus reviennent du cache).",
};

/** Longest wait one video_job_status call may ask for (an MCP client may cut a call after ~180 s). */
const MAX_WAIT_S = 120;
const POLL_MS = 1000;

/** Seconds to leave before the next call without waitS: sooner at the start, rarer once the job is long. */
const retryAfter = (elapsedS) => (elapsedS < 60 ? 20 : elapsedS < 300 ? 30 : 45);

/** Time left, only when the job reports its progress (done of total) and some time has passed. */
function etaS(job) {
	const { done, total } = job.progress ?? {};
	if (!(done > 0) || !(total > done) || !(job.elapsedS > 0)) return null;
	return Math.max(1, Math.round((job.elapsedS / done) * (total - done)));
}

/** video_job_status's answer: the asked job (default: the running one, else the newest) with what to do next. */
function jobStatus({ slug, rootDir, jobId = null, now = Date.now() }) {
	const jobs = readJobs({ slug, rootDir, now });
	const job = jobId ? jobs.find((j) => j.id === jobId) : (jobs.find((j) => j.status === "running") ?? jobs[0]);
	if (!job) {
		return { ok: false, slug, reason: "no_job", note: jobId ? `Aucun travail « ${jobId} » pour l'épisode « ${slug} ».` : `Aucun travail en tâche de fond pour l'épisode « ${slug} ».` };
	}
	if (job.status !== "running") return { ok: true, slug, job, next: NEXT[job.status] ?? NEXT.running };
	const eta = etaS(job);
	return { ok: true, slug, job, retryAfterS: retryAfter(job.elapsedS), ...(eta ? { etaS: eta } : {}), next: NEXT.running };
}

/**
 * Same answer, after waiting up to `waitS` (0 to MAX_WAIT_S) for the job to end: the state file is read every second
 * (the event loop stays free for other requests). Answers at once when the job is not running; `signal` cuts the wait.
 */
export async function jobStatusWaiting({ waitS = 0, signal = null, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), ...args }) {
	const limit = Math.min(MAX_WAIT_S, Math.max(0, Number(waitS) || 0)) * 1000;
	const start = Date.now();
	let answer = jobStatus({ ...args, now: Date.now() });
	for (let left = limit; answer.job?.status === "running" && left > 0 && !signal?.aborted; left = limit - (Date.now() - start)) {
		await sleep(Math.min(POLL_MS, left)); // the last slice is the time left: a file read that took 1 ms no longer ends a 1 s wait at once
		answer = jobStatus({ ...args, now: Date.now() });
	}
	return limit > 0 && answer.ok ? { ...answer, waitedS: Math.round((Date.now() - start) / 1000) } : answer;
}

/** What a launching call tells the agent to do while the job runs. */
export const JOB_NEXT = "Le travail tourne en tâche de fond : appelle video_job_status { slug, waitS: 120 } (le serveur attend la fin, ou 120 s, avant de répondre) jusqu'à status done (job.result) ou failed (job.error). Ne relance pas l'outil et ne découpe pas en petits lots.";
