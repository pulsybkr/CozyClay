// Node client for the deployed Modal app (`cozyclay`) via the thin Python bridge (`modal_bridge.py`).
// Never calls `modal run`, never auto-deploys, and never falls back silently to local CPU.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeSlugTmpDir } from "./episode-io.mjs";
import { computeModalVersion, MODAL_APP_NAME, MODAL_DEPLOY_CMD, MODAL_FUNCTION_TARGETS } from "./modal-version.mjs";
import { createAbortError, killChildTree, trackChildProcess } from "./process-guard.mjs";

const BRIDGE_SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), "modal_bridge.py");
const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function resolveModalBin(env = process.env) {
	return env.COZYCLAY_MODAL_BIN || [join(homedir(), ".local", "bin", "modal")].find(existsSync) || "modal";
}

/** Locate the Python interpreter that has `modal` installed (honouring the `modal` CLI shebang inside venvs). */
function resolveModalPython(env = process.env) {
	if (env.COZYCLAY_MODAL_PYTHON?.trim()) return env.COZYCLAY_MODAL_PYTHON.trim();
	const cli = resolveModalBin(env);
	if (cli && existsSync(cli)) {
		try {
			const first = readFileSync(cli, "utf8").split(/\r?\n/, 1)[0] || "";
			if (first.startsWith("#!")) {
				const interp = first.slice(2).trim().split(/\s+/)[0];
				if (interp && !interp.endsWith("/env") && existsSync(interp)) return interp;
			}
		} catch { /* fall through */ }
	}
	if (process.platform !== "win32" && existsSync("/usr/bin/python3")) return "/usr/bin/python3";
	return "python3";
}

function parsePositiveNumber(raw, name) {
	if (raw === undefined || raw === null || String(raw).trim() === "") return null;
	const n = Number(raw);
	if (!Number.isFinite(n) || n <= 0) throw new Error(`Invalid ${name}="${raw}": expected a positive number.`);
	return n;
}

/**
 * Runtime resource sizing via `with_options` (no redeploy):
 * - GPU functions (`render_share`, `stills`): `COZYCLAY_MODAL_GPU`, `COZYCLAY_MODAL_CPU`, `COZYCLAY_MODAL_MEMORY` (MiB)
 * - CPU-only functions (`animate`, `master`): `COZYCLAY_MODAL_CPU`, `COZYCLAY_MODAL_MEMORY` (GPU always omitted)
 */
export function modalResourceOptions(fnName, env = process.env) {
	const target = MODAL_FUNCTION_TARGETS[fnName];
	if (!target) throw new Error(`Unknown Modal function "${fnName}".`);
	const resources = {};
	if (target.hardware === "gpu") {
		const gpu = String(env.COZYCLAY_MODAL_GPU || "").trim();
		if (gpu) resources.gpu = gpu;
	}
	const cpu = parsePositiveNumber(env.COZYCLAY_MODAL_CPU, "COZYCLAY_MODAL_CPU");
	if (cpu !== null) resources.cpu = cpu;
	const memory = parsePositiveNumber(env.COZYCLAY_MODAL_MEMORY, "COZYCLAY_MODAL_MEMORY");
	if (memory !== null) resources.memory = Math.round(memory);
	return resources;
}

export function modalEnv(env = process.env) {
	const next = { ...env };
	if (!next.COZYCLAY_DIST_DIR) {
		const candidates = [join(MODULE_ROOT, "dist"), next.COZYCLAY_PKG_ROOT ? join(next.COZYCLAY_PKG_ROOT, "dist") : null].filter(Boolean);
		const found = candidates.find((dir) => existsSync(join(dir, "app", "index.html")));
		if (found) next.COZYCLAY_DIST_DIR = found;
	}
	return next;
}

export function diagnosticDetail(out, err) {
	const errTail = String(err || "").trim().slice(-900);
	const outLines = String(out || "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("RESULT ") && !l.startsWith("SHARE "));
	const outTail = outLines.slice(-8).join(" | ").slice(-900);
	if (errTail && outTail && !errTail.includes(outTail)) return `${errTail} | stdout: ${outTail}`.slice(-1200);
	return (errTail || outTail || "no output").slice(-1200);
}

/** Build a clear Modal Error (never triggers auto-redeploy or silent local fallback). */
function createModalError(res, context = "Modal") {
	if (res?.code === "MODAL_VERSION_STALE" || res?.code === "MODAL_NOT_DEPLOYED") {
		const msg = res.error || `Version Modal périmée pour ${MODAL_APP_NAME} : lance \`${MODAL_DEPLOY_CMD}\`. Aucun redéploiement automatique ni repli local.`;
		return Object.assign(new Error(msg), { code: res.code, remote: res });
	}
	const detail = res?.error || "erreur inconnue";
	return Object.assign(new Error(`${context} sur Modal a échoué (aucun repli local silencieux ; COZYCLAY_RENDER=local pour rester en local) : ${detail}`), {
		code: res?.code || "MODAL_CALL_FAILED",
		remote: res,
	});
}

export function spawnModalBridge(args, env = process.env, { signal = null } = {}) {
	return new Promise((resolvePromise) => {
		if (signal?.aborted) {
			resolvePromise({ code: -1, out: "", err: createAbortError(signal, "Modal call aborted").message, aborted: true });
			return;
		}
		const detachedGroup = process.platform !== "win32";
		const child = spawn(resolveModalPython(env), [BRIDGE_SCRIPT, ...args], {
			env: modalEnv(env), detached: detachedGroup, stdio: ["ignore", "pipe", "pipe"],
		});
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
			const reason = createAbortError(signal, "Modal call aborted").message;
			void killChildTree(child, { detachedGroup, graceMs: 1500 }).finally(() => finish({ code: -1, out, err: err ? `${err}\n${reason}` : reason, aborted: true }));
		};
		if (signal) signal.addEventListener("abort", onAbort, { once: true });
		child.stdout.on("data", (chunk) => { out += chunk; });
		child.stderr.on("data", (chunk) => { err = (err + chunk).slice(-4000); });
		child.on("error", (error) => finish({ code: -1, out, err: String(error.message), aborted }));
		child.on("close", (code) => finish({ code, out, err, aborted }));
	});
}

export async function callModalBridge(action, spec, { slug = null, env = process.env, signal = null, run = spawnModalBridge } = {}) {
	const dir = makeSlugTmpDir(slug || "_modal", "bridge-");
	try {
		const specFile = join(dir, "spec.json");
		writeFileSync(specFile, JSON.stringify(spec), "utf8");
		const { code, out, err, aborted } = await run(["--action", action, "--spec", specFile], env, { signal });
		const lines = String(out || "").split("\n");
		const result = lines.filter((l) => l.startsWith("RESULT ")).map((l) => JSON.parse(l.slice(7))).pop();
		const shares = lines.filter((l) => l.startsWith("SHARE ")).map((l) => JSON.parse(l.slice(6)));
		if (aborted) return { ok: false, aborted: true, shares, error: `modal aborted: ${diagnosticDetail(out, err)}` };
		if (!result) return { ok: false, code: "MODAL_CALL_FAILED", shares, error: `modal bridge exited ${code}: ${diagnosticDetail(out, err)}` };
		return { ...result, shares };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export async function renderStillsOnModal({ slug, projectFile, tasks, occlusion = false, env = process.env, signal = null, run = spawnModalBridge, version = null } = {}) {
	const expectedVersion = version ?? computeModalVersion({ env }).version;
	const resources = modalResourceOptions("stills", env);
	const res = await callModalBridge("stills", {
		slug,
		project: projectFile,
		expectedVersion,
		resources,
		payload: {
			kind: "stills",
			occlusion: Boolean(occlusion),
			tasks: tasks.map((t) => ({
				id: t.shot.id,
				sceneId: t.scene.id,
				frame: t.frame,
				output: t.output,
				shotRow: { cameraKeys: t.shotRow?.cameraKeys ?? [], ...(t.shotRow?.camera ? { camera: t.shotRow.camera } : {}) },
			})),
		},
		files: Object.fromEntries(tasks.map((t) => [t.shot.id, t.outPath])),
	}, { slug, env, signal, run });
	if (res.aborted) throw createAbortError(signal, res.error || "Modal stills aborted");
	if (!res.ok) throw createModalError(res, "video_stills");
	return res;
}

export async function renderMotionGridOnModal({ slug, projectFile, targets, captureOut, files, env = process.env, signal = null, run = spawnModalBridge, version = null } = {}) {
	const expectedVersion = version ?? computeModalVersion({ env }).version;
	const resources = modalResourceOptions("stills", env);
	const res = await callModalBridge("stills", {
		slug,
		project: projectFile,
		expectedVersion,
		resources,
		payload: { kind: "motion_grid", captureOut, targets },
		files,
	}, { slug, env, signal, run });
	if (res.aborted) throw createAbortError(signal, res.error || "Modal motion_grid aborted");
	if (!res.ok) throw createModalError(res, "video_motion_grid");
	return res;
}

export async function compileShotOnModal({ slug, outDir, job, env = process.env, signal = null, run = spawnModalBridge, version = null } = {}) {
	const expectedVersion = version ?? computeModalVersion({ env }).version;
	const resources = modalResourceOptions("animate", env);
	const res = await callModalBridge("animate", { slug, outDir, expectedVersion, resources, job }, { slug, env, signal, run });
	if (res.aborted) throw createAbortError(signal, res.error || "Modal animate aborted");
	if (!res.ok) throw createModalError(res, "video_animate_shot");
	return res;
}
