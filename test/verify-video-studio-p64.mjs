#!/usr/bin/env node
// Step 5 (p64): explicit timeout on every execFileSync in Video Studio (including all 9 in master.mjs),
// orphan headless Chrome cleanup (dead parent PID -> kill process group + delete profile; live parent untouched),
// and AbortSignal wiring for video_motion_grid.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execTimeoutMs, killChildTree, sweepOrphanChromeProcesses, writeChromeOwnerMarker } from "../bin/video-studio/process-guard.mjs";

const REPO = resolve(fileURLToPath(new URL("..", import.meta.url)));
const root = mkdtempSync(join(tmpdir(), "cozyclay-p64-"));

const isAlive = (pid) => {
	try { process.kill(pid, 0); return true; } catch { return false; }
};

async function waitDead(pid, timeoutMs = 4000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (!isAlive(pid)) return true;
		await new Promise((r) => setTimeout(r, 30));
	}
	return !isAlive(pid);
}

/** Extract each `execFileSync(...)` call body by balanced parentheses and verify it includes `timeout:`. */
function findUntimedExecFileSync(filePath) {
	const src = readFileSync(filePath, "utf8");
	const hits = [];
	let idx = 0;
	while ((idx = src.indexOf("execFileSync(", idx)) !== -1) {
		let depth = 0, i = idx + "execFileSync".length, inStr = null, esc = false;
		for (; i < src.length; i += 1) {
			const ch = src[i];
			if (inStr) {
				if (esc) { esc = false; continue; }
				if (ch === "\\") { esc = true; continue; }
				if (ch === inStr) inStr = null;
				continue;
			}
			if (ch === "\"" || ch === "'" || ch === "`") { inStr = ch; continue; }
			if (ch === "(") depth += 1;
			else if (ch === ")") { depth -= 1; if (depth === 0) break; }
		}
		const callText = src.slice(idx, i + 1);
		const line = src.slice(0, idx).split("\n").length;
		if (!/\btimeout\s*:/.test(callText)) hits.push({ file: filePath, line, snippet: callText.slice(0, 120) });
		idx = i + 1;
	}
	return hits;
}

let liveChild = null, orphanChild = null;
try {
	// 1. Every execFileSync in bin/video-studio/*.mjs and mcp/video-studio-*.mjs has an explicit timeout
	const vsDir = join(REPO, "bin", "video-studio");
	const mcpDir = join(REPO, "mcp");
	const targets = [
		...readdirSync(vsDir).filter((f) => f.endsWith(".mjs")).map((f) => join(vsDir, f)),
		...readdirSync(mcpDir).filter((f) => f.startsWith("video-studio") && f.endsWith(".mjs")).map((f) => join(mcpDir, f)),
	];
	const missing = targets.flatMap(findUntimedExecFileSync);
	assert.deepEqual(missing, [], `found execFileSync calls without timeout: ${JSON.stringify(missing, null, 2)}`);

	// Specifically verify all 9 execFileSync calls of the master (master.mjs and its sound, master-audio.mjs) are accounted for and timed
	const masterSrc = ["master.mjs", "master-audio.mjs"].map((f) => readFileSync(join(vsDir, f), "utf8")).join("\n");
	const masterCount = [...masterSrc.matchAll(/\bexecFileSync\(/g)].length;
	assert.equal(masterCount, 9, `expected 9 execFileSync calls in master.mjs and master-audio.mjs, found ${masterCount}`);
	for (const f of ["master.mjs", "master-audio.mjs"]) assert.deepEqual(findUntimedExecFileSync(join(vsDir, f)), []);

	// 2. execTimeoutMs default & env override
	assert.equal(execTimeoutMs(30_000, {}), 30_000);
	assert.equal(execTimeoutMs(30_000, { COZYCLAY_EXEC_TIMEOUT_MS: "5500" }), 5500);
	assert.equal(execTimeoutMs(30_000, { COZYCLAY_EXEC_TIMEOUT_MS: "bad" }), 30_000);

	// 3. Orphan Chrome sweeper kills processes with dead parentPid and preserves live parents
	const baseTmp = join(root, "tmp");
	const orphanDir = join(baseTmp, "cozyclay", "ep-dead", "chrome-orphan1");
	const liveDir = join(baseTmp, "cozyclay", "ep-live", "chrome-live1");
	mkdirSync(orphanDir, { recursive: true });
	mkdirSync(liveDir, { recursive: true });

	const detached = process.platform !== "win32";
	orphanChild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached, stdio: "ignore" });
	liveChild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached, stdio: "ignore" });
	assert.ok(orphanChild.pid && isAlive(orphanChild.pid), "orphan dummy process started");
	assert.ok(liveChild.pid && isAlive(liveChild.pid), "live dummy process started");

	writeChromeOwnerMarker(orphanDir, orphanChild, { detachedGroup: detached, parentPid: 999_999_999 });
	writeChromeOwnerMarker(liveDir, liveChild, { detachedGroup: detached, parentPid: process.pid });

	const report = sweepOrphanChromeProcesses({ baseTmp });
	assert.equal(report.killed, 1, `expected 1 orphan killed, got ${JSON.stringify(report)}`);
	assert.equal(report.swept.length, 1);
	assert.equal(report.swept[0].pid, orphanChild.pid);
	assert.equal(await waitDead(orphanChild.pid, 4000), true, "orphan child must be terminated");
	assert.equal(existsSync(orphanDir), false, "orphan profile directory must be deleted");
	assert.equal(isAlive(liveChild.pid), true, "live Chrome belonging to active parent must NOT be killed");
	assert.equal(existsSync(liveDir), true, "live Chrome profile directory must remain");

	// 4. Wiring checks: startup sweep, owner marker on Chrome launch, AbortSignal on video_motion_grid
	assert.match(readFileSync(join(mcpDir, "server.mjs"), "utf8"), /sweepOrphanChromeProcesses\(\)/);
	assert.match(readFileSync(join(vsDir, "headless-studio.mjs"), "utf8"), /writeChromeOwnerMarker\(/);
	assert.match(readFileSync(join(vsDir, "overlay-render.mjs"), "utf8"), /writeChromeOwnerMarker\(/);
	assert.match(readFileSync(join(mcpDir, "video-studio-motion.mjs"), "utf8"), /renderMotionGrid\(\{[^}]*signal:\s*extra\?\.signal/);

	console.log(`PASS verify-video-studio-p64 (${targets.length} files scanned, ${masterCount} master.mjs execFileSync timed, 0 untimed, orphan Chrome swept & live preserved)`);
} finally {
	if (orphanChild) await killChildTree(orphanChild, { detachedGroup: process.platform !== "win32", graceMs: 1000 });
	if (liveChild) await killChildTree(liveChild, { detachedGroup: process.platform !== "win32", graceMs: 1000 });
	rmSync(root, { recursive: true, force: true });
}
