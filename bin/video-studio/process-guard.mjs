// Subprocess lifecycle tracking and process-group cleanup for headless Chrome and Modal workers.
// Ensures cancelled/timed-out MCP tool calls or exiting Node processes never leak orphan browser/worker trees.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME_OWNER_FILE = ".chrome-owner.json";
const CHROME_DIR_RE = /^(?:chrome-|overlay-chrome-|cozyclay-video-chrome-|cozyclay-overlay-chrome-)/;

const tracked = new Set();
let hooksInstalled = false;

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function signalTree(child, sig, detachedGroup) {
	if (!child || child.exitCode !== null || !child.pid) return;
	if (detachedGroup && process.platform !== "win32") {
		try { process.kill(-child.pid, sig); return; } catch { /* fall through to direct kill */ }
	}
	try { child.kill(sig); } catch { /* already exited */ }
}

function removeDirs(dirs) {
	for (const dir of dirs ?? []) {
		if (!dir) continue;
		try { rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); } catch { /* best effort */ }
	}
}

export function createAbortError(signal, fallback = "Operation aborted") {
	const reason = signal?.reason;
	const message = reason instanceof Error ? reason.message : (typeof reason === "string" && reason ? reason : fallback);
	return Object.assign(new Error(message), { name: "AbortError", code: "ABORT_ERR" });
}

/** Synchronously kill a child (and its detached process group on POSIX) and clean up temp dirs. */
function killChildTreeSync(child, { detachedGroup = false, cleanupDirs = [] } = {}) {
	signalTree(child, "SIGTERM", detachedGroup);
	signalTree(child, "SIGKILL", detachedGroup);
	removeDirs(cleanupDirs);
}

/** Gracefully stop a child (and its detached process group on POSIX), escalating to SIGKILL after graceMs. */
export async function killChildTree(child, { detachedGroup = false, graceMs = 2000, cleanupDirs = [] } = {}) {
	if (child && child.exitCode === null) {
		signalTree(child, "SIGTERM", detachedGroup);
		await Promise.race([
			new Promise((r) => child.once("exit", r)),
			pause(graceMs).then(() => { signalTree(child, "SIGKILL", detachedGroup); }),
		]);
	}
	removeDirs(cleanupDirs);
}

function installExitHook() {
	if (hooksInstalled) return;
	hooksInstalled = true;
	process.once("exit", cleanupTrackedChildrenSync);
}

/** Synchronously terminate all currently tracked subprocesses (for process exit / signal handlers). */
export function cleanupTrackedChildrenSync() {
	for (const entry of [...tracked]) {
		tracked.delete(entry);
		killChildTreeSync(entry.child, entry);
	}
}

/** Asynchronously terminate all currently tracked subprocesses and remove their temp directories. */
export async function cleanupTrackedChildren() {
	const entries = [...tracked];
	tracked.clear();
	await Promise.all(entries.map((entry) => killChildTree(entry.child, entry)));
}

/** Timeout in ms for synchronous external commands (ffmpeg, ffprobe, python3), overridable via COZYCLAY_EXEC_TIMEOUT_MS. */
export function execTimeoutMs(defaultMs, env = process.env) {
	const raw = Number(env?.COZYCLAY_EXEC_TIMEOUT_MS);
	return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : defaultMs;
}

function isPidAlive(pid) {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try { process.kill(pid, 0); return true; } catch (error) { return error?.code === "EPERM"; }
}

/** Record Chrome child PID + owning parent PID inside the Chrome profile dir so crashes/kill -9 can be swept. */
export function writeChromeOwnerMarker(profileDir, child, { detachedGroup = false, parentPid = process.pid } = {}) {
	if (!profileDir || !child?.pid) return;
	try {
		writeFileSync(join(profileDir, CHROME_OWNER_FILE), JSON.stringify({ pid: child.pid, parentPid, detachedGroup, startedAt: Date.now() }), "utf8");
	} catch { /* best effort */ }
}

function killPidOrGroup(pid, detachedGroup, sig) {
	if (detachedGroup && process.platform !== "win32") {
		try { process.kill(-pid, sig); return; } catch { /* fall through */ }
	}
	try { process.kill(pid, sig); } catch { /* already dead */ }
}

/** Kill and remove orphaned headless Chrome trees whose parent MCP/Node process is dead. */
export function sweepOrphanChromeProcesses({ baseTmp = tmpdir() } = {}) {
	const candidates = [];
	const cozyRoot = join(baseTmp, "cozyclay");
	if (existsSync(cozyRoot)) {
		for (const slugEntry of readdirSync(cozyRoot, { withFileTypes: true })) {
			if (!slugEntry.isDirectory()) continue;
			const slugDir = join(cozyRoot, slugEntry.name);
			try {
				for (const item of readdirSync(slugDir, { withFileTypes: true })) {
					if (item.isDirectory() && CHROME_DIR_RE.test(item.name)) candidates.push(join(slugDir, item.name));
				}
			} catch { /* ignore */ }
		}
	}
	try {
		for (const item of readdirSync(baseTmp, { withFileTypes: true })) {
			if (item.isDirectory() && /^cozyclay-(?:video|overlay)-chrome-/.test(item.name)) candidates.push(join(baseTmp, item.name));
		}
	} catch { /* ignore */ }

	const swept = [];
	let killed = 0;
	for (const profileDir of candidates) {
		const markerPath = join(profileDir, CHROME_OWNER_FILE);
		if (!existsSync(markerPath)) continue;
		let meta;
		try { meta = JSON.parse(readFileSync(markerPath, "utf8")); } catch { continue; }
		if (!Number.isInteger(meta?.parentPid) || isPidAlive(meta.parentPid)) continue;
		let wasAlive = false;
		if (Number.isInteger(meta.pid) && isPidAlive(meta.pid)) {
			wasAlive = true;
			killPidOrGroup(meta.pid, Boolean(meta.detachedGroup), "SIGTERM");
			killPidOrGroup(meta.pid, Boolean(meta.detachedGroup), "SIGKILL");
			killed += 1;
		}
		removeDirs([profileDir]);
		swept.push({ pid: meta.pid, parentPid: meta.parentPid, profileDir, killed: wasAlive });
	}
	return { swept, killed };
}

/** Track a spawned child process so exit/cleanup kills its whole process group. Returns an untrack callback. */
export function trackChildProcess(child, { detachedGroup = false, cleanupDirs = [] } = {}) {
	installExitHook();
	const entry = { child, detachedGroup, cleanupDirs };
	tracked.add(entry);
	const untrack = () => { tracked.delete(entry); };
	child?.once?.("exit", untrack);
	return untrack;
}

/** Connect to a Chrome DevTools Protocol WebSocket with per-call timeout and fail-fast rejection on close/error. */
export function connectCdp(wsUrl, { callTimeoutMs = 120_000, closeMessage = "Headless Chrome CDP connection closed unexpectedly" } = {}) {
	return new Promise((resolvePromise, reject) => {
		const ws = new WebSocket(wsUrl);
		let nextId = 0, closed = false;
		const pending = new Map();
		const failAll = (reason) => {
			if (closed) return;
			closed = true;
			const err = reason instanceof Error ? reason : new Error(String(reason || closeMessage));
			for (const entry of pending.values()) { clearTimeout(entry.timer); entry.rej(err); }
			pending.clear();
		};
		ws.onopen = () => resolvePromise({
			call(method, params = {}, timeoutMs = callTimeoutMs) {
				if (closed) return Promise.reject(new Error(`CDP connection closed before ${method}`));
				return new Promise((res, rej) => {
					const id = ++nextId;
					const timer = setTimeout(() => { pending.delete(id); rej(new Error(`CDP ${method} timed out after ${timeoutMs}ms`)); }, timeoutMs);
					pending.set(id, { res, rej, timer });
					try { ws.send(JSON.stringify({ id, method, params })); } catch (err) { clearTimeout(timer); pending.delete(id); rej(err); }
				});
			},
			close(reason) { failAll(reason); try { ws.close(); } catch { /* ignore */ } },
		});
		ws.onerror = (event) => { const err = event?.error || new Error("CDP WebSocket error"); failAll(err); reject(err); };
		ws.onclose = () => failAll(new Error(closeMessage));
		ws.onmessage = (event) => {
			const msg = JSON.parse(event.data);
			const entry = pending.get(msg.id);
			if (!entry) return;
			pending.delete(msg.id);
			clearTimeout(entry.timer);
			if (msg.error) entry.rej(new Error(JSON.stringify(msg.error)));
			else entry.res(msg.result);
		};
	});
}
