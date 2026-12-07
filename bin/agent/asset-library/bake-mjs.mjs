// Polyfork parametric .mjs -> binary .glb baker (untrusted code runs in a child process) + params/variant reader.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isGlbMagic } from "../../../src/mesh-sniff.js";
import { ASSET_MAX_SOURCE_BYTES } from "../../../src/scene-assets.js";
import { polyforkDownloadHeaders } from "./polyfork.mjs";

const POLYFORK_BASE = "https://polyfork.dev";
const DEFAULT_TIMEOUT_MS = 15_000;
const BAKE_TIMEOUT_MS = 20_000;
const BAKE_HEAP_MB = 1024;
// Base64 of the largest accepted GLB plus the JSON envelope.
const BAKE_MAX_OUTPUT_BYTES = Math.ceil(ASSET_MAX_SOURCE_BYTES / 3) * 4 + 64 * 1024;
// Resolved from this file so it still works when the MCP runtime copies bin/ elsewhere.
const BAKE_WORKER_URL = new URL("./bake-worker.mjs", import.meta.url);

function canonicalize(value) {
	if (Array.isArray(value)) return value.map(canonicalize);
	if (value && typeof value === "object") {
		return Object.fromEntries(
			Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]),
		);
	}
	return value;
}

export function canonicalParamsHash(params) {
	const stable = JSON.stringify(canonicalize(params ?? {}));
	return createHash("sha256").update(stable).digest("hex").slice(0, 12);
}

export function hasNonEmptyParams(params) {
	return Boolean(params && typeof params === "object" && !Array.isArray(params) && Object.keys(params).length > 0);
}

function summarizeKnob(name, spec) {
	if (!spec || typeof spec !== "object") return { name, type: "unknown" };
	const out = { name, type: spec.type ?? "unknown" };
	if (typeof spec.label === "string") out.label = spec.label;
	if (spec.default !== undefined) out.default = spec.default;
	if (Array.isArray(spec.options)) out.options = spec.options;
	if (Number.isFinite(Number(spec.min))) out.min = Number(spec.min);
	if (Number.isFinite(Number(spec.max))) out.max = Number(spec.max);
	if (Number.isFinite(Number(spec.step))) out.step = Number(spec.step);
	if (typeof spec.describe === "string" && spec.describe.trim()) {
		out.describe = spec.describe.replace(/\s+/g, " ").trim().slice(0, 180);
	}
	return out;
}

export async function fetchPolyforkParams({ id, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	if (typeof id !== "string" || !id.trim()) throw new Error("Polyfork asset id is required.");
	const trimmed = id.trim();
	const url = `${POLYFORK_BASE}/cdn/${encodeURIComponent(trimmed)}-params.json`;
	const response = await fetchImpl(url, {
		headers: { accept: "application/json", ...polyforkDownloadHeaders(apiKey) },
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (response.status === 404) return { id: trimmed, hasParams: false, knobs: [] };
	if (!response.ok) throw new Error(`Polyfork params HTTP ${response.status} for "${trimmed}".`);
	const data = await response.json();
	const rawParams = data?.params && typeof data.params === "object" ? data.params : {};
	const knobs = Object.entries(rawParams).map(([name, spec]) => summarizeKnob(name, spec));
	return { id: trimmed, hasParams: knobs.length > 0, knobs };
}

export async function resolvePolyforkVariant({ id, want, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	if (typeof id !== "string" || !id.trim()) throw new Error("Polyfork asset id is required.");
	if (typeof want !== "string" || !want.trim()) throw new Error("A variant description (`want`) is required.");
	const trimmed = id.trim();
	const url = `${POLYFORK_BASE}/api/assets/${encodeURIComponent(trimmed)}/variant?want=${encodeURIComponent(want.trim())}`;
	const response = await fetchImpl(url, {
		headers: { accept: "application/json", ...polyforkDownloadHeaders(apiKey) },
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (!response.ok) throw new Error(`Polyfork variant HTTP ${response.status} for "${trimmed}".`);
	const data = await response.json();
	return {
		id: trimmed,
		want: want.trim(),
		params: data?.params && typeof data.params === "object" && !Array.isArray(data.params) ? data.params : {},
		matched: Array.isArray(data?.matched) ? data.matched : [],
		confidence: typeof data?.confidence === "string" ? data.confidence : null,
	};
}

function sanitizeSizeM(value) {
	if (!value || typeof value !== "object") return null;
	const out = {};
	for (const axis of ["x", "y", "z"]) {
		const n = Number(value[axis]);
		if (!Number.isFinite(n)) return null;
		out[axis] = n;
	}
	return out;
}

// Worker stderr is written by untrusted code: keep it short, single-line and printable.
const cleanWorkerMessage = (text) => text.replace(/[^\x20-\x7e]+/g, " ").trim().slice(0, 500);

function bakeWorkerArgs(workerPath) {
	const args = [`--max-old-space-size=${BAKE_HEAP_MB}`];
	if (process.allowedNodeEnvironmentFlags.has("--permission")) {
		// Read-only access to the worker and the three package; no writes, child processes, workers or addons.
		// On Node versions with --allow-net (25+), network access is denied too.
		const threeRoot = fileURLToPath(new URL("..", import.meta.resolve("three")));
		args.push("--permission", `--allow-fs-read=${workerPath}`, `--allow-fs-read=${join(threeRoot, "*")}`);
	}
	return [...args, workerPath];
}

function runBakeWorker(request, { cwd, timeoutMs }) {
	return new Promise((resolve, reject) => {
		const workerPath = fileURLToPath(BAKE_WORKER_URL);
		const child = spawn(process.execPath, bakeWorkerArgs(workerPath), { cwd, env: {}, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
		const out = [];
		let outBytes = 0;
		let errText = "";
		let failure = null;
		const kill = (error) => {
			failure ??= error;
			child.kill("SIGKILL");
		};
		const timer = setTimeout(() => kill(new Error(`Polyfork bake for "${request.id}" timed out after ${timeoutMs} ms.`)), timeoutMs);
		child.stdout.on("data", (chunk) => {
			outBytes += chunk.byteLength;
			if (outBytes > BAKE_MAX_OUTPUT_BYTES) kill(new Error(`Polyfork bake output for "${request.id}" exceeds ${BAKE_MAX_OUTPUT_BYTES} bytes.`));
			else out.push(chunk);
		});
		child.stderr.on("data", (chunk) => {
			if (errText.length < 4096) errText += chunk.toString("utf8");
		});
		child.stdin.on("error", () => { /* the worker may exit before reading its input; close reports why */ });
		child.on("error", (error) => {
			clearTimeout(timer);
			reject(error);
		});
		child.on("close", (code, signal) => {
			clearTimeout(timer);
			if (failure) return reject(failure);
			if (code !== 0) {
				const reason = cleanWorkerMessage(errText) || `worker exited with ${signal ?? code}`;
				return reject(new Error(`Polyfork bake failed for "${request.id}": ${reason}`));
			}
			resolve(Buffer.concat(out).toString("utf8"));
		});
		child.stdin.end(JSON.stringify(request));
	});
}

/**
 * Bake a Polyfork parametric .mjs module (downloaded, untrusted code) into a binary GLB buffer.
 * The module runs in a separate Node process (bake-worker.mjs) with an empty environment, an empty temporary cwd,
 * the permission model when available, a heap cap, and one deadline covering definition, createAsset() and export.
 */
export async function bakePolyforkMjsToGlb({ id, mjsSource, params = {}, timeoutMs = BAKE_TIMEOUT_MS } = {}) {
	if (typeof mjsSource !== "string" || !mjsSource.trim()) throw new Error("Empty Polyfork .mjs source.");
	const cwd = await mkdtemp(join(tmpdir(), "cozyclay-bake-"));
	let raw;
	try {
		raw = await runBakeWorker({ id: String(id ?? ""), mjsSource, params: params ?? {} }, { cwd, timeoutMs });
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
	let result;
	try { result = JSON.parse(raw); } catch { throw new Error(`Polyfork bake for "${id}" returned malformed output.`); }
	const bytes = typeof result?.glb === "string" ? Buffer.from(result.glb, "base64") : Buffer.alloc(0);
	if (!bytes.byteLength || !isGlbMagic(bytes)) {
		throw new Error(`GLTFExporter produced invalid GLB bytes for "${id}".`);
	}
	return { bytes, sizeM: sanitizeSizeM(result.sizeM) };
}
