// Episode-scoped storage primitives: slug tmp/cache folders, atomic JSON/text writes,
// and inter/intra-process per-episode file locks (async + sync, re-entrant per context).
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const LOCK_NAME = ".episode.lock";
const OWNER_FILE = "owner.json";
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_STALE_MS = 120_000;
const DEFAULT_POLL_MS = 20;

const asyncHeldLocks = new AsyncLocalStorage();
const syncHeldDepth = new Map();
const waitBuf = new Int32Array(new SharedArrayBuffer(4));

const safeSlugSegment = (slug) => {
	const clean = String(slug ?? "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
	return clean || "_shared";
};

/** Slug-scoped temporary root: `<tmp>/cozyclay/<slug>/` (created if missing). */
export function slugTmpRoot(slug, { baseTmp = tmpdir() } = {}) {
	const dir = join(baseTmp, "cozyclay", safeSlugSegment(slug));
	mkdirSync(dir, { recursive: true });
	return dir;
}

/** Unique scratch/profile directory inside `<tmp>/cozyclay/<slug>/`. */
export function makeSlugTmpDir(slug, prefix = "work-", { baseTmp = tmpdir() } = {}) {
	return mkdtempSync(join(slugTmpRoot(slug, { baseTmp }), prefix));
}

/** Write UTF-8 text atomically via sibling temp file + rename. */
export function writeTextAtomic(filePath, content, { encoding = "utf8", mode } = {}) {
	const target = resolve(filePath);
	mkdirSync(dirname(target), { recursive: true });
	const tmp = `${target}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`;
	try {
		writeFileSync(tmp, content, mode !== undefined ? { encoding, mode } : encoding);
		renameSync(tmp, target);
	} catch (error) {
		try { rmSync(tmp, { force: true }); } catch { /* best effort */ }
		throw error;
	}
}

/** Write JSON atomically via sibling temp file + rename. */
export function writeJsonAtomic(filePath, data, { indent = 2, mode } = {}) {
	const body = indent === null ? JSON.stringify(data) : JSON.stringify(data, null, indent);
	writeTextAtomic(filePath, `${body}\n`, { mode });
}

function resolveLockPath(slugOrDir, { rootDir } = {}) {
	if (typeof slugOrDir === "object" && slugOrDir?.dir) return join(resolve(slugOrDir.dir), LOCK_NAME);
	const raw = String(slugOrDir ?? "");
	if (raw.includes("/") || raw.includes("\\")) return join(resolve(raw), LOCK_NAME);
	const safe = raw.trim().toLowerCase();
	if (!SLUG_RE.test(safe)) throw new Error(`Invalid episode slug "${slugOrDir}"`);
	const base = rootDir ? join(resolve(rootDir), "episodes") : (process.env.COZYCLAY_EPISODES_ROOT?.trim() ? resolve(process.env.COZYCLAY_EPISODES_ROOT.trim()) : join(resolve(process.env.COZYCLAY_PROJECT_ROOT?.trim() || REPO_ROOT), "episodes"));
	return join(base, safe, LOCK_NAME);
}

function isProcessAlive(pid) {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error?.code === "EPERM";
	}
}

function clearIfStale(lockPath, staleMs) {
	try {
		const ownerPath = join(lockPath, OWNER_FILE);
		if (existsSync(ownerPath)) {
			const owner = JSON.parse(readFileSync(ownerPath, "utf8"));
			const expired = Number.isFinite(owner?.at) && Date.now() - owner.at > staleMs;
			const dead = Number.isInteger(owner?.pid) && !isProcessAlive(owner.pid);
			if (dead || expired) {
				rmSync(lockPath, { recursive: true, force: true });
				return true;
			}
			return false;
		}
		const age = Date.now() - statSync(lockPath).mtimeMs;
		if (age > Math.min(staleMs, 5000)) {
			rmSync(lockPath, { recursive: true, force: true });
			return true;
		}
	} catch { /* another process released or replaced it */ }
	return false;
}

function tryAcquire(lockPath, token) {
	mkdirSync(dirname(lockPath), { recursive: true });
	try {
		mkdirSync(lockPath);
	} catch (error) {
		if (error?.code === "EEXIST") return false;
		throw error;
	}
	try {
		writeFileSync(join(lockPath, OWNER_FILE), JSON.stringify({ pid: process.pid, at: Date.now(), token }), "utf8");
	} catch { /* directory lock still held */ }
	return true;
}

function releaseLock(lockPath, token) {
	try {
		const ownerPath = join(lockPath, OWNER_FILE);
		if (existsSync(ownerPath)) {
			const owner = JSON.parse(readFileSync(ownerPath, "utf8"));
			if (owner?.token && owner.token !== token) return;
		}
		rmSync(lockPath, { recursive: true, force: true });
	} catch { /* best effort */ }
}

const isHeldHere = (lockPath) => Boolean(asyncHeldLocks.getStore()?.has(lockPath) || (syncHeldDepth.get(lockPath) ?? 0) > 0);

/** Acquire the per-episode lock asynchronously; different episodes never block each other. */
export async function withEpisodeLock(slugOrDir, fn, { rootDir, timeoutMs = DEFAULT_TIMEOUT_MS, staleMs = DEFAULT_STALE_MS, pollMs = DEFAULT_POLL_MS } = {}) {
	const lockPath = resolveLockPath(slugOrDir, { rootDir });
	if (isHeldHere(lockPath)) return fn();
	const token = `${process.pid}-${randomBytes(6).toString("hex")}`;
	const deadline = Date.now() + timeoutMs;
	while (!tryAcquire(lockPath, token)) {
		clearIfStale(lockPath, staleMs);
		if (Date.now() >= deadline) {
			throw Object.assign(new Error(`Timed out waiting for episode lock (${lockPath}) after ${timeoutMs}ms.`), { code: "EPISODE_LOCK_TIMEOUT", lockPath });
		}
		await new Promise((r) => setTimeout(r, pollMs));
	}
	const nextHeld = new Set(asyncHeldLocks.getStore() ?? []);
	nextHeld.add(lockPath);
	try {
		return await asyncHeldLocks.run(nextHeld, fn);
	} finally {
		releaseLock(lockPath, token);
	}
}

/** Acquire the per-episode lock synchronously (re-entrant inside async or nested sync locks). */
export function withEpisodeLockSync(slugOrDir, fn, { rootDir, timeoutMs = DEFAULT_TIMEOUT_MS, staleMs = DEFAULT_STALE_MS, pollMs = DEFAULT_POLL_MS } = {}) {
	const lockPath = resolveLockPath(slugOrDir, { rootDir });
	if (isHeldHere(lockPath)) return fn();
	const token = `${process.pid}-${randomBytes(6).toString("hex")}`;
	const deadline = Date.now() + timeoutMs;
	while (!tryAcquire(lockPath, token)) {
		clearIfStale(lockPath, staleMs);
		if (Date.now() >= deadline) {
			throw Object.assign(new Error(`Timed out waiting for episode lock (${lockPath}) after ${timeoutMs}ms.`), { code: "EPISODE_LOCK_TIMEOUT", lockPath });
		}
		Atomics.wait(waitBuf, 0, 0, pollMs);
	}
	syncHeldDepth.set(lockPath, (syncHeldDepth.get(lockPath) ?? 0) + 1);
	try {
		return fn();
	} finally {
		const depth = (syncHeldDepth.get(lockPath) ?? 1) - 1;
		if (depth <= 0) syncHeldDepth.delete(lockPath);
		else syncHeldDepth.set(lockPath, depth);
		releaseLock(lockPath, token);
	}
}
