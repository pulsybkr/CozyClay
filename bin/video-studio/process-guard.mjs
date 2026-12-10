// Subprocess lifecycle tracking and process-group cleanup for headless Chrome and Modal workers.
// Ensures cancelled/timed-out MCP tool calls or exiting Node processes never leak orphan browser/worker trees.
import { rmSync } from "node:fs";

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
