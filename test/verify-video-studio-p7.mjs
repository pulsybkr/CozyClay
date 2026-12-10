#!/usr/bin/env node
// Cloud GPU clips (bin/video-studio/render-remote.mjs): shares of shots per GPU, the Modal job and what comes back.
// No Modal call: the runner is a fake that answers as modal_bridge.py does (--action render_share --spec <file>).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planShares, remoteRender, renderOnModal } from "../bin/video-studio/render-remote.mjs";
import { sampleFraming } from "../bin/video-studio/clip-frames.mjs";

const task = (id, sceneId, frameCount) => ({ id, sceneId, frameCount, startF: 0, shotRow: { cameraKeys: [{ frame: 0, framing: { pos: { x: 0, y: 1, z: 2 }, yaw: 0, pitch: 0, fovDeg: 40 } }], startFrame: 0 }, outMp4: "" });

// 1. a scene's shots stay together up to the frame budget; a shot is never split; scenes never share a GPU
{
	const tasks = [task("S1", "a", 100), task("S2", "b", 50), task("S3", "a", 100), task("S4", "a", 100), task("S5", "b", 400)];
	const shares = planShares(tasks, 240).map((share) => share.map((t) => t.id));
	assert.deepEqual(shares, [["S1", "S3"], ["S4"], ["S2"], ["S5"]]);
	assert.deepEqual(planShares([], 240), []);
}

// 2. the switch
assert.equal(remoteRender({ COZYCLAY_RENDER: "modal" }), true);
assert.equal(remoteRender({ COZYCLAY_RENDER: "MODAL" }), true);
assert.equal(remoteRender({}), true, "Modal is the default");
assert.equal(remoteRender({ COZYCLAY_RENDER: "local" }), false);

// 3. the job sent to Modal, and the result read back (one share fails: its shots come back as failed)
const dir = mkdtempSync(join(tmpdir(), "cozyclay-p7-"));
try {
	const tasks = [task("S1", "a", 30), task("S2", "b", 30)].map((t) => ({ ...t, outMp4: join(dir, `${t.id}.mp4`) }));
	let seen = null;
	const run = async (args, env) => {
		seen = { args, env, job: JSON.parse(readFileSync(args[args.indexOf("--spec") + 1], "utf8")) };
		writeFileSync(seen.job.files.S1, "clip");
		return { code: 0, err: "", out: [
			"SHARE " + JSON.stringify({ ok: true, shots: ["S1"], webgl: "ANGLE (NVIDIA, Tesla T4)", frames: 30, renderS: 3 }),
			"SHARE " + JSON.stringify({ ok: false, shots: ["S2"], error: "no hardware WebGL in this container" }),
			"RESULT " + JSON.stringify({ ok: false, done: ["S1"], failed: ["S2"] }),
		].join("\n") };
	};
	const res = await renderOnModal({ projectFile: "/p.cclayproject", tasks, fps: 24, captureOut: { width: 540, height: 960 }, slug: "ep-p7", version: "v-test", env: { COZYCLAY_MODAL_GPU: "L4" }, run });
	assert.deepEqual(seen.args.slice(0, 2), ["--action", "render_share"]);
	assert.equal(seen.job.slug, "ep-p7");
	assert.equal(seen.job.expectedVersion, "v-test");
	assert.equal(seen.job.project, "/p.cclayproject");
	assert.deepEqual(seen.job.resources, { gpu: "L4" });
	assert.equal(seen.job.shares.length, 2, "two scenes, two GPUs");
	assert.deepEqual(seen.job.shares[0], { fps: 24, captureOut: { width: 540, height: 960 }, tasks: [{ id: "S1", sceneId: "a", shotRow: { cameraKeys: tasks[0].shotRow.cameraKeys }, startF: 0, frameCount: 30 }] });
	assert.deepEqual(seen.job.files, { S1: tasks[0].outMp4, S2: tasks[1].outMp4 });
	assert.deepEqual(res.done, ["S1"]);
	assert.deepEqual(res.failed, ["S2"]);
	assert.equal(res.shares[0].webgl, "ANGLE (NVIDIA, Tesla T4)");
	assert.equal(readFileSync(tasks[0].outMp4, "utf8"), "clip");

	// modal missing or crashed: every shot comes back failed, for the local render
	const down = await renderOnModal({ projectFile: "/p", tasks, fps: 24, version: "v-test", env: {}, run: async () => ({ code: -1, out: "", err: "spawn modal ENOENT" }) });
	assert.equal(down.ok, false);
	assert.deepEqual(down.failed, ["S1", "S2"]);
	assert.match(down.error, /ENOENT/);
} finally {
	rmSync(dir, { recursive: true, force: true });
}

// 4. the shared camera sampling (local and cloud renders draw the same framing)
{
	const row = { cameraKeys: [{ frame: 0, framing: { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, fovDeg: 30 } }, { frame: 10, framing: { pos: { x: 10, y: 0, z: 0 }, yaw: 1, pitch: 0, fovDeg: 50 } }] };
	const mid = sampleFraming(row, 5);
	assert.equal(mid.pos.x, 5);
	assert.equal(mid.fovDeg, 40);
	assert.equal(sampleFraming(row, 99).fovDeg, 50);
	assert.equal(sampleFraming({}, 3).fovDeg, 42);
}

console.log("PASS video studio p7: cloud GPU shares, Modal job and result, shared camera sampling");
