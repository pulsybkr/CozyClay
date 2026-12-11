// Episode clip rendering on the deployed Modal app (`cozyclay`, GPU class `RenderShare`).
// COZYCLAY_RENDER=local keeps rendering local; Modal errors and stale versions fail clearly
// without automatic redeploy or silent local fallback.
import { callModalBridge, diagnosticDetail, modalResourceOptions, spawnModalBridge } from "./modal-client.mjs";
import { computeModalVersion, isModalDeployIssue, modalDeployMessage } from "./modal-version.mjs";

/** Effective render mode: "local" | "modal-strict" | "modal" (default). */
export function remoteRenderMode(env = process.env) {
	const value = String(env.COZYCLAY_RENDER || "modal").trim().toLowerCase();
	if (value === "local") return "local";
	if (value === "modal-strict" || value === "strict") return "modal-strict";
	return "modal";
}

/** True when heavy video steps go to Modal: the default; COZYCLAY_RENDER=local keeps everything local. */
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

/**
 * renderOnModal({ slug, projectFile, tasks: [{ id, sceneId, shotRow, startF, frameCount, outMp4 }], fps, captureOut, signal })
 * -> { ok, done: [ids], failed: [ids], shares: [lines], code?, error?, aborted? }. `run` is injectable for tests.
 */
export async function renderOnModal({
	slug = null,
	projectFile,
	tasks,
	fps,
	captureOut = null,
	occlusion = false,
	line = "color",
	env = process.env,
	signal = null,
	run = spawnModalBridge,
	version = null,
}) {
	const shares = planShares(tasks, Number(env.COZYCLAY_MODAL_FRAMES) || 240);
	const expectedVersion = version ?? computeModalVersion({ env }).version;
	const resources = modalResourceOptions("render_share", env);
	const spec = {
		slug: slug || "_default",
		project: projectFile,
		expectedVersion,
		resources,
		shares: shares.map((share) => ({
			fps,
			captureOut,
			...(occlusion ? { occlusion: true } : {}),
			...(line === "classic" ? { line } : {}),
			tasks: share.map(({ id, sceneId, shotRow, startF, frameCount }) => ({
				id,
				sceneId,
				shotRow: { cameraKeys: shotRow?.cameraKeys ?? [], ...(shotRow?.camera ? { camera: shotRow.camera } : {}) },
				startF,
				frameCount,
			})),
		})),
		files: Object.fromEntries(tasks.map((task) => [task.id, task.outMp4])),
	};
	const res = await callModalBridge("render_share", spec, { slug, env, signal, run });
	const shareLines = res.shares ?? [];
	if (res.aborted) {
		return { ok: false, aborted: true, done: [], failed: tasks.map((task) => task.id), shares: shareLines, error: res.error };
	}
	if (isModalDeployIssue(res)) {
		return { ok: false, code: res.code, done: [], failed: tasks.map((task) => task.id), shares: shareLines, error: modalDeployMessage(res) };
	}
	const shareErrors = shareLines.filter((s) => s && s.ok === false && s.error).map((s) => `${(s.shots ?? []).join("+")}: ${s.error}`);
	const error = res.error || (res.ok === false && shareErrors.length ? shareErrors.join("; ").slice(0, 1200) : undefined);
	return {
		done: [],
		failed: res.ok ? [] : tasks.map((task) => task.id),
		...res,
		shares: shareLines,
		...(error ? { error: typeof error === "string" ? error : diagnosticDetail("", String(error)) } : {}),
	};
}
