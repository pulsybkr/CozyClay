// An episode's clips on cloud GPUs (modal_render.py): render-clips.mjs sends its shots there (COZYCLAY_RENDER=local keeps them on this machine,
// COZYCLAY_RENDER=modal-strict fails explicitly instead of falling back to local CPU). The shots go out in shares, one GPU each: a scene's
// shots stay together (its figures load once per GPU) up to about COZYCLAY_MODAL_FRAMES frames a share, a long scene split between GPUs.
import { spawn } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeSlugTmpDir } from "./episode-io.mjs";
import { createAbortError, killChildTree, trackChildProcess } from "./process-guard.mjs";

const WORKER = resolve(dirname(fileURLToPath(import.meta.url)), "modal_render.py");
const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Effective render mode: "local" | "modal-strict" | "modal" (default). */
export function remoteRenderMode(env = process.env) {
	const value = String(env.COZYCLAY_RENDER || "modal").trim().toLowerCase();
	if (value === "local") return "local";
	if (value === "modal-strict" || value === "strict") return "modal-strict";
	return "modal";
}

/** True when this render goes to Modal: the default; COZYCLAY_RENDER=local draws the clips on this machine. */
export const remoteRender = (env = process.env) => remoteRenderMode(env) !== "local";

/** Shares of `tasks` ({ id, sceneId, frameCount }, in render order): a scene's tasks together, at most ~maxFrames each. */
export function planShares(tasks, maxFrames = 240) {
	const byScene = new Map();
	for (const task of tasks) (byScene.get(task.sceneId) ?? byScene.set(task.sceneId, []).get(task.sceneId)).push(task);
	const shares = [];
	for (const sceneTasks of byScene.values()) {
		let share = [], frames = 0;
		for (const task of sceneTasks) {
			if (share.length && frames + task.frameCount > maxFrames) { shares.push(share); share = []; frames = 0; }
			share.push(task);
			frames += task.frameCount;
		}
		if (share.length) shares.push(share);
	}
	return shares;
}

const modalBin = (env) => env.COZYCLAY_MODAL_BIN || [join(homedir(), ".local", "bin", "modal")].find(existsSync) || "modal";

function modalEnv(env) {
	const next = { ...env };
	if (!next.COZYCLAY_DIST_DIR) {
		const candidates = [join(MODULE_ROOT, "dist"), next.COZYCLAY_PKG_ROOT ? join(next.COZYCLAY_PKG_ROOT, "dist") : null].filter(Boolean);
		const found = candidates.find((dir) => existsSync(join(dir, "app", "index.html")));
		if (found) next.COZYCLAY_DIST_DIR = found;
	}
	return next;
}

function runModal(args, env, { signal = null } = {}) {
	return new Promise((resolvePromise) => {
		if (signal?.aborted) {
			resolvePromise({ code: -1, out: "", err: createAbortError(signal, "Modal render aborted").message, aborted: true });
			return;
		}
		const detachedGroup = process.platform !== "win32";
		const child = spawn(modalBin(env), ["run", WORKER, ...args], { env: modalEnv(env), detached: detachedGroup, stdio: ["ignore", "pipe", "pipe"] });
		const untrack = trackChildProcess(child, { detachedGroup });
		let out = "", err = "", settled = false, aborted = false;
		const finish = (payload) => {
			if (settled) return;
			settled = true;
			if (signal) signal.removeEventListener("abort", onAbort);
			untrack();
			resolvePromise(payload);
		};
		const onAbort = () => {
			aborted = true;
			const reason = createAbortError(signal, "Modal render aborted").message;
			void killChildTree(child, { detachedGroup, graceMs: 1500 }).finally(() => finish({ code: -1, out, err: err ? `${err}\n${reason}` : reason, aborted: true }));
		};
		if (signal) signal.addEventListener("abort", onAbort, { once: true });
		child.stdout.on("data", (chunk) => { out += chunk; });
		child.stderr.on("data", (chunk) => { err = (err + chunk).slice(-4000); });
		child.on("error", (error) => finish({ code: -1, out, err: String(error.message), aborted }));
		child.on("close", (code) => finish({ code, out, err, aborted }));
	});
}

function diagnosticDetail(out, err) {
	const errTail = String(err || "").trim().slice(-900);
	const outLines = String(out || "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("RESULT ") && !l.startsWith("SHARE "));
	const outTail = outLines.slice(-8).join(" | ").slice(-900);
	if (errTail && outTail && !errTail.includes(outTail)) return `${errTail} | stdout: ${outTail}`.slice(-1200);
	return (errTail || outTail || "no output").slice(-1200);
}

/**
 * renderOnModal({ projectFile, tasks: [{ id, sceneId, shotRow, startF, frameCount, outMp4 }], fps, captureOut, signal })
 * -> { ok, done: [ids], failed: [ids], shares: [lines], error?, aborted? }. run: the modal runner (a test gives its own).
 */
export async function renderOnModal({ slug = null, projectFile, tasks, fps, captureOut = null, occlusion = false, env = process.env, signal = null, run = runModal }) {
	const shares = planShares(tasks, Number(env.COZYCLAY_MODAL_FRAMES) || 240);
	const dir = makeSlugTmpDir(slug, "modal-");
	try {
		const job = join(dir, "job.json");
		writeFileSync(job, JSON.stringify({
			project: projectFile,
			gpu: env.COZYCLAY_MODAL_GPU || "T4",
			shares: shares.map((share) => ({ fps, captureOut, ...(occlusion ? { occlusion: true } : {}), tasks: share.map(({ id, sceneId, shotRow, startF, frameCount }) => ({ id, sceneId, shotRow: { cameraKeys: shotRow?.cameraKeys ?? [], ...(shotRow?.camera ? { camera: shotRow.camera } : {}) }, startF, frameCount })) })),
			files: Object.fromEntries(tasks.map((task) => [task.id, task.outMp4])),
		}));
		const { code, out, err, aborted } = await run(["--mode", "clips", "--job", job], env, { signal });
		const lines = String(out || "").split("\n");
		const result = lines.filter((line) => line.startsWith("RESULT ")).map((line) => JSON.parse(line.slice(7))).pop();
		const shareLines = lines.filter((line) => line.startsWith("SHARE ")).map((line) => JSON.parse(line.slice(6)));
		if (aborted) return { ok: false, aborted: true, done: [], failed: tasks.map((task) => task.id), shares: shareLines, error: `modal aborted: ${diagnosticDetail(out, err)}` };
		if (!result) return { ok: false, done: [], failed: tasks.map((task) => task.id), shares: shareLines, error: `modal exited ${code}: ${diagnosticDetail(out, err)}` };
		const shareErrors = shareLines.filter((s) => s && s.ok === false && s.error).map((s) => `${(s.shots ?? []).join("+")}: ${s.error}`);
		const error = result.error || (result.ok === false && shareErrors.length ? shareErrors.join("; ").slice(0, 1200) : undefined);
		return { ...result, shares: shareLines, ...(error ? { error } : {}) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
