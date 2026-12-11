#!/usr/bin/env node
// p75: the GPU Chrome daemon link never hands a late reply to the next call (audit 2026-12-11, défaut 2).
// Runs the real modal-gpu-daemon.mjs and the real gpu_daemon_link.py (no Modal): only the Chrome layer
// (headless-studio.mjs) and the frame/ffmpeg layer (clip-frames.mjs) are swapped for fakes by a Node resolve hook,
// so the daemon's protocol code is the one deployed. Sequence: request A abandoned mid-work (a BaseException raised
// into the call, like Modal's InputCancellation) and its temp dir removed, then request B -> B gets its own reply.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const BIN = join(REPO, "bin", "video-studio");
const root = mkdtempSync(join(tmpdir(), "cozyclay-p75-"));

try {
	// Static contract: modal_app.py talks to the daemon only through the shipped link module.
	const appPy = readFileSync(join(BIN, "modal_app.py"), "utf8");
	assert.match(appPy, /from gpu_daemon_link import DaemonLink/);
	assert.match(appPy, /sys\.path\.insert\(0, str\(ROOT \/ "bin" \/ "video-studio"\)\)/, "the link module is imported from the shipped dir");
	assert.match(appPy, /add_local_dir\(ROOT \/ "bin" \/ "video-studio"/, "bin/video-studio (with gpu_daemon_link.py) is in the image");
	assert.doesNotMatch(appPy, /stdout\.readline\(\)/, "no bare readline on the daemon's stdout");

	writeFileSync(join(root, "fake-studio.mjs"), `export async function openHeadlessStudio() {
	return { evaluate: async () => "NVIDIA Tesla T4 (fake)", openProject: async () => {}, switchScene: async () => {}, scrub: async () => {}, captureFraming: async () => Buffer.from("PNG"), close: async () => {} };
}\n`);
	writeFileSync(join(root, "fake-frames.mjs"), `import { writeFileSync } from "node:fs";
export async function shotFraming() { return {}; }
export async function renderClipTasks(_studio, tasks) {
	for (const task of tasks) {
		if (task.stray) process.stdout.write(JSON.stringify({ ok: false, error: "stray late reply", id: "another-request" }) + "\\n");
		await new Promise((r) => setTimeout(r, task.delayMs ?? 0));
		writeFileSync(task.outMp4, task.id);
	}
}\n`);
	const fakes = { "./headless-studio.mjs": pathToFileURL(join(root, "fake-studio.mjs")).href, "./clip-frames.mjs": pathToFileURL(join(root, "fake-frames.mjs")).href };
	writeFileSync(join(root, "loader.mjs"), `import { registerHooks } from "node:module";
const fakes = ${JSON.stringify(fakes)};
registerHooks({ resolve(spec, ctx, next) {
	if (fakes[spec] && String(ctx.parentURL).endsWith("/modal-gpu-daemon.mjs")) return { url: fakes[spec], shortCircuit: true };
	return next(spec, ctx);
} });\n`);
	writeFileSync(join(root, "project.cclayproject"), "{}");

	writeFileSync(join(root, "harness.py"), `
import json, os, shutil, signal, sys, tempfile
sys.path.insert(0, ${JSON.stringify(BIN)})
from gpu_daemon_link import DaemonLink

ROOT = ${JSON.stringify(root)}

class Cancelled(BaseException):
    pass  # stands in for modal.exception.InputCancellation, a BaseException raised into the running call

def cancel(*_):
    raise Cancelled()

signal.signal(signal.SIGALRM, cancel)
link = DaemonLink(["node", "--import", os.path.join(ROOT, "loader.mjs"), ${JSON.stringify(join(BIN, "modal-gpu-daemon.mjs"))}], dict(os.environ, TMPDIR=ROOT))
link.start()

def share(tasks):
    out_dir = tempfile.mkdtemp(dir=ROOT)
    return out_dir, {"cmd": "render_share", "slug": "p75", "projectHash": "h", "project": os.path.join(ROOT, "project.cclayproject"),
                     "fps": 24, "tasks": [{"sceneId": "set-a", **t} for t in tasks], "outDir": out_dir, "requireGpu": True}

out = {}
a_dir, a_req = share([{"id": "S3", "frameCount": 30, "delayMs": 1500}])
signal.setitimer(signal.ITIMER_REAL, 0.4)
try:
    link.request(a_req, 30)
    out["a"] = "answered"
except Cancelled:
    out["a"] = "cancelled"
shutil.rmtree(a_dir)  # what TemporaryDirectory does when the cancelled Modal method unwinds
out["daemonStoppedAfterCancel"] = link.proc is None

b_dir, b_req = share([{"id": "S2", "frameCount": 7, "delayMs": 100}])
out["b"] = link.request(b_req, 30)
out["bFiles"] = sorted(os.listdir(b_dir))
out["startsAfterB"] = link.starts

c_dir, c_req = share([{"id": "S11", "frameCount": 5, "delayMs": 50, "stray": True}])
out["c"] = link.request(c_req, 30)
out["skipped"] = link.skipped

t_dir, t_req = share([{"id": "S12", "frameCount": 4, "delayMs": 2000}])
out["t"] = link.request(t_req, 0.3)
d_dir, d_req = share([{"id": "S13", "frameCount": 3, "delayMs": 0}])
out["d"] = link.request(d_req, 30)
out["startsAfterD"] = link.starts
link.close()
out["closed"] = link.proc is None
print("RESULT " + json.dumps(out))
`);

	const run = spawnSync("python3", ["-I", "-B", join(root, "harness.py")], { encoding: "utf8", timeout: 60_000 });
	const line = (run.stdout || "").split("\n").find((l) => l.startsWith("RESULT "));
	assert.ok(line, `harness produced no result (code ${run.status}): ${(run.stderr || "").slice(-1500)}`);
	const out = JSON.parse(line.slice(7));

	assert.equal(out.a, "cancelled", "request A is abandoned mid-work");
	assert.equal(out.b.ok, true, `B must succeed, got ${JSON.stringify(out.b)}`);
	assert.equal(out.b.frames, 7, `B must receive its own reply (7 frames), never A's: ${JSON.stringify(out.b)}`);
	assert.deepEqual(out.bFiles, ["S2.mp4"]);
	assert.equal(out.daemonStoppedAfterCancel, true, "an abandoned request stops the daemon (no owner-less work)");
	assert.equal(out.startsAfterB, 2, "B ran on a fresh daemon");
	assert.equal(out.c.ok, true, `a foreign line is skipped: ${JSON.stringify(out.c)}`);
	assert.equal(out.c.frames, 5);
	assert.equal(out.skipped, 1, "the foreign reply is counted");
	assert.equal(out.t.ok, false);
	assert.equal(out.t.code, "GPU_DAEMON_TIMEOUT", `a request past its deadline fails clearly: ${JSON.stringify(out.t)}`);
	assert.equal(out.d.ok, true, `the call after a timeout gets its own reply: ${JSON.stringify(out.d)}`);
	assert.equal(out.d.frames, 3);
	assert.equal(out.startsAfterD, 3, "the timed-out daemon was replaced");
	assert.equal(out.closed, true);

	console.log("PASS verify-video-studio-p75 (daemon replies tagged by id, abandoned/timed-out call restarts the daemon, foreign reply skipped)");
} finally {
	rmSync(root, { recursive: true, force: true });
}
