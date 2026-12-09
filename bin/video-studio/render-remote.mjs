// An episode's clips on cloud GPUs (modal_render.py): render-clips.mjs sends its shots there (COZYCLAY_RENDER=local keeps them on this machine). The
// shots go out in shares, one GPU each: a scene's shots stay together (its figures load once per GPU) up to about
// COZYCLAY_MODAL_FRAMES frames a share, a long scene split between GPUs. The clips come back to their usual files;
// what Modal could not make is left to the local render.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WORKER = resolve(dirname(fileURLToPath(import.meta.url)), "modal_render.py");

/** True when this render goes to Modal: the default; COZYCLAY_RENDER=local draws the clips on this machine. */
export const remoteRender = (env = process.env) => String(env.COZYCLAY_RENDER || "modal").toLowerCase() !== "local";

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

function runModal(args, env) {
	return new Promise((resolvePromise) => {
		const child = spawn(modalBin(env), ["run", WORKER, ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
		let out = "", err = "";
		child.stdout.on("data", (chunk) => { out += chunk; });
		child.stderr.on("data", (chunk) => { err = (err + chunk).slice(-4000); });
		child.on("error", (error) => resolvePromise({ code: -1, out, err: String(error.message) }));
		child.on("close", (code) => resolvePromise({ code, out, err }));
	});
}

/**
 * renderOnModal({ projectFile, tasks: [{ id, sceneId, shotRow, startF, frameCount, outMp4 }], fps, captureOut })
 * -> { ok, done: [ids], failed: [ids], shares: [lines], error? }. run: the modal runner (a test gives its own).
 */
export async function renderOnModal({ projectFile, tasks, fps, captureOut = null, occlusion = false, env = process.env, run = runModal }) {
	const shares = planShares(tasks, Number(env.COZYCLAY_MODAL_FRAMES) || 240);
	const dir = mkdtempSync(join(tmpdir(), "cozyclay-modal-"));
	try {
		const job = join(dir, "job.json");
		writeFileSync(job, JSON.stringify({
			project: projectFile,
			gpu: env.COZYCLAY_MODAL_GPU || "T4",
			shares: shares.map((share) => ({ fps, captureOut, ...(occlusion ? { occlusion: true } : {}), tasks: share.map(({ id, sceneId, shotRow, startF, frameCount }) => ({ id, sceneId, shotRow: { cameraKeys: shotRow?.cameraKeys ?? [], ...(shotRow?.camera ? { camera: shotRow.camera } : {}) }, startF, frameCount })) })),
			files: Object.fromEntries(tasks.map((task) => [task.id, task.outMp4])),
		}));
		const { code, out, err } = await run(["--mode", "clips", "--job", job], env);
		const lines = out.split("\n");
		const result = lines.filter((line) => line.startsWith("RESULT ")).map((line) => JSON.parse(line.slice(7))).pop();
		const shareLines = lines.filter((line) => line.startsWith("SHARE ")).map((line) => JSON.parse(line.slice(6)));
		if (!result) return { ok: false, done: [], failed: tasks.map((task) => task.id), shares: shareLines, error: `modal exited ${code}: ${err.slice(-800)}` };
		return { ...result, shares: shareLines };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
