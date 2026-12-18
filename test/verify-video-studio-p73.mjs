#!/usr/bin/env node
// P73: video_render_clips and video_master run as background jobs on the MCP server (bin/video-studio/jobs.mjs), followed
// with video_job_status. An MCP client that cuts a call (Antigravity: ~180 s) or cancels it no longer kills the render.
// Fake render and fake master, no network, no Modal, no ffmpeg.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, episodePaths } from "../bin/video-studio/episode.mjs";
import { writeJsonAtomic } from "../bin/video-studio/episode-io.mjs";
import { readJournal } from "../bin/video-studio/journal.mjs";
import { createJournalHook } from "../mcp/journal-hook.mjs";
import { VIDEO_RENDER_TOOL_ANNOTATIONS, videoRenderTools } from "../mcp/video-studio-render.mjs";

const rootDir = mkdtempSync(join(tmpdir(), "cozyclay-p73-"));
const slug = "jobs-ep";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A render held open until the test lets it go; it stops (rejects) only if the signal it was given aborts.
const control = { open: null, fail: false, calls: 0 };
const fakeRender = ({ slug: s, signal, onProgress }) => {
	control.calls += 1;
	onProgress?.({ progress: 1, total: 3, message: "Clip S1 rendu via modal-T4 (1/2)" });
	return new Promise((resolve, reject) => {
		control.open = () => (control.fail
			? reject(Object.assign(new Error("Modal render failed: boom"), { code: "MODAL_RENDER_FAILED" }))
			: resolve({ ok: true, slug: s, engine: "modal", rendered: 2, cached: 0, clips: [{ shot: "S1" }, { shot: "S2" }] }));
		signal?.addEventListener("abort", () => reject(Object.assign(new Error("Clip render aborted"), { code: "ABORT_ERR" })), { once: true });
	});
};
const fakeMaster = async ({ slug: s }) => { await sleep(30); return { ok: true, slug: s, finalMp4: `/tmp/${s}-final.mp4` }; };

const hook = createJournalHook();
const tools = Object.fromEntries(
	videoRenderTools({ tool: (name, meta, handler) => [name, hook.wrap(name, handler)], text: (t) => ({ content: [{ type: "text", text: t }] }), render: fakeRender, master: fakeMaster }),
);
const call = async (name, args, extra) => JSON.parse((await tools[name]({ rootDir, slug, ...args }, extra)).content[0].text);
const status = (args = {}) => call("video_job_status", args);
async function until(check, ms = 2000) {
	for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) {
		const body = await status(check.args ?? {});
		if (check(body)) return body;
	}
	throw new Error("job state not reached in time");
}
const toolLines = (name) => readJournal({ rootDir, slug }).filter((e) => e.kind === "tool" && e.name === name);

try {
	createEpisode({ rootDir, slug, title: "Jobs", script: ["Léo pose sa tasse."] });
	assert.equal(VIDEO_RENDER_TOOL_ANNOTATIONS.video_job_status.readOnlyHint, true, "video_job_status is read-only");
	assert.equal((await status()).reason, "no_job", "no job yet");

	// 1. the call answers at once with a running job, even though the render is held open
	const request = new AbortController();
	const t0 = Date.now();
	const launched = await call("video_render_clips", {}, { signal: request.signal });
	assert.ok(Date.now() - t0 < 1000, `answered in ${Date.now() - t0} ms`);
	assert.equal(launched.ok, true);
	assert.equal(launched.job.status, "running");
	assert.equal(launched.job.kind, "video_render_clips");
	assert.equal(launched.job.slug, slug);
	assert.match(launched.job.startedAt, /^\d{4}-\d\d-\d\dT/);
	assert.match(launched.next, /video_job_status/);
	assert.ok(existsSync(join(episodePaths(slug, { rootDir }).outDir, "jobs", `${launched.job.id}.json`)), "state persisted in out/jobs/<id>.json");
	assert.equal(toolLines("video_render_clips").length, 0, "no journal line for the launching call alone");

	// 2. the client cancels its request (or cuts it at 180 s): the job keeps running
	request.abort(new Error("context deadline exceeded"));
	await sleep(30);
	const running = await status();
	assert.equal(running.job.status, "running", `the request's cancel must not stop the job: ${running.job.error ?? ""}`);
	assert.equal(running.job.id, launched.job.id);
	assert.deepEqual([running.job.progress.done, running.job.progress.total], [1, 3]);
	assert.match(running.job.progress.message, /S1/);
	assert.equal(typeof running.job.elapsedS, "number");
	assert.match(running.next, /30 s/);

	// 3. a second call while it runs gives the same job back; the master refuses until the render ends
	const again = await call("video_render_clips", {});
	assert.equal(again.job.id, launched.job.id, "same job");
	assert.equal(again.joined, true);
	assert.equal(control.calls, 1, "no second render started");
	const blocked = await call("video_master", {});
	assert.equal(blocked.ok, false);
	assert.equal(blocked.reason, "job_running");

	// 3b. waitS: the server waits for the end (or the delay) before answering, and says when to come back
	assert.equal(typeof running.retryAfterS, "number", "a running job carries retryAfterS");
	const w0 = Date.now();
	const waited = await status({ waitS: 1 });
	assert.ok(Date.now() - w0 >= 900, `waitS: 1 waited ${Date.now() - w0} ms`);
	assert.equal(waited.job.status, "running");
	assert.ok(waited.retryAfterS > 0 && waited.waitedS >= 1, "retryAfterS and waitedS after a wait");
	assert.ok(waited.etaS > 0, "etaS from the progress (1 of 3)");
	setTimeout(() => control.open(), 150);
	const w1 = Date.now();
	const ended = await status({ waitS: 10 });
	assert.equal(ended.job.status, "done", "waitS answers as soon as the job ends");
	assert.ok(Date.now() - w1 < 3000, `ended after ${Date.now() - w1} ms, not the 10 s`);
	assert.equal(ended.retryAfterS, undefined, "no retryAfterS once finished");

	// 4. running -> done, with the synchronous call's full answer; the journal line has the job's real duration
	const done = await until((b) => b.job?.status === "done");
	assert.equal(done.job.result.engine, "modal");
	assert.deepEqual(done.job.result.clips.map((c) => c.shot), ["S1", "S2"]);
	assert.ok(done.job.endedAt);
	await sleep(10);
	// the joined call's short line is written when it answers, the job's own line when the job ends
	const [joinedLine, renderLine] = toolLines("video_render_clips");
	assert.equal(renderLine.ok, true);
	assert.equal(renderLine.result.engine, "modal", "the job's result summary");
	assert.ok(renderLine.ms >= 140, `journal ms ${renderLine.ms} covers the whole job`);
	assert.ok(joinedLine.ms < 100, "the joined call is its own short line");

	// 5. an error gives failed with the clear message, in the status and in the journal
	control.fail = true;
	const second = await call("video_render_clips", {});
	assert.notEqual(second.job.id, launched.job.id, "a new job once the first one ended");
	control.open();
	const failed = await until((b) => b.job?.status === "failed");
	assert.equal(failed.job.id, second.job.id);
	assert.match(failed.job.error, /^video_render_clips failed \(MODAL_RENDER_FAILED\): Modal render failed: boom/);
	assert.match(failed.next, /job\.error/);
	await sleep(10);
	assert.equal(toolLines("video_render_clips").at(-1).ok, false);
	assert.match(toolLines("video_render_clips").at(-1).error, /boom/);
	assert.equal((await status({ jobId: launched.job.id })).job.status, "done", "an older job by its id");

	// 6. the master in the background, then wait: true stays synchronous (old behaviour, the request's signal)
	const mastering = await call("video_master", {});
	assert.equal(mastering.job.kind, "video_master");
	assert.equal((await until((b) => b.job?.status === "done")).job.result.finalMp4, `/tmp/${slug}-final.mp4`);
	control.fail = false;
	setTimeout(() => control.open(), 20);
	const sync = await call("video_render_clips", { wait: true });
	assert.equal(sync.engine, "modal", "wait: true answers with the render itself");
	assert.equal(sync.job, undefined);
	const syncAbort = new AbortController();
	const pending = tools.video_render_clips({ rootDir, slug, wait: true }, { signal: syncAbort.signal });
	syncAbort.abort();
	assert.match((await pending).content[0].text, /ABORT_ERR/, "wait: true still follows the request's cancel");

	// 7. a job left running by a process that is gone reads as failed and does not block a new one
	const orphan = { id: "render_clips-orphan", kind: "video_render_clips", slug, status: "running", startedAt: new Date(Date.now() + 1000).toISOString(), pid: 2 ** 22 + 12345, progress: null };
	writeJsonAtomic(join(episodePaths(slug, { rootDir }).outDir, "jobs", `${orphan.id}.json`), orphan);
	const lost = await status({ jobId: orphan.id });
	assert.equal(lost.job.status, "failed");
	assert.match(lost.job.error, /JOB_LOST/);
	assert.equal(lost.job.pid, undefined, "the pid stays internal");

	// 8. a missing episode fails at once, without a job
	const missing = await tools.video_render_clips({ rootDir, slug: "nope" }, {});
	assert.equal(missing.isError, true);
	assert.match(missing.content[0].text, /EPISODE_NOT_FOUND/);
	console.log("verify-video-studio-p73: ok");
} finally {
	rmSync(rootDir, { recursive: true, force: true });
}
