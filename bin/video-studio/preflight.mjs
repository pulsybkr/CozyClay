// Workstation preflight: python3 modules and ffmpeg filters the Video Studio shells out to, checked before the work starts.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";

const PY_MODULES = { numpy: { importName: "numpy", pip: "numpy" }, Pillow: { importName: "PIL", pip: "Pillow" } };
const memo = new Map();

const envKey = (env) => `${env?.PATH ?? ""}`;
const run = (cmd, args, env) => execFileSync(cmd, args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: execTimeoutMs(15_000, env) });
const pipCommand = (name) => `python3 -m pip install ${PY_MODULES[name]?.pip ?? name}`;

function checkPython(name, env) {
	const key = `py:${name}:${envKey(env)}`;
	if (!memo.has(key)) {
		let result = null;
		try {
			run("python3", ["-c", name ? `import ${PY_MODULES[name]?.importName ?? name}` : "pass"], env);
		} catch (error) {
			result = error.code === "ENOENT" ? "missing-python" : "missing-module";
		}
		memo.set(key, result);
	}
	return memo.get(key);
}

function ffmpegFilters(env) {
	const key = `ff:${envKey(env)}`;
	if (!memo.has(key)) {
		try {
			const names = run("ffmpeg", ["-hide_banner", "-filters"], env).split("\n").map((line) => line.trim().split(/\s+/)[1]);
			memo.set(key, { names: new Set(names) });
		} catch {
			memo.set(key, { names: null });
		}
	}
	return memo.get(key);
}

const filterNote = (filter) => filter === "ass"
	? "ffmpeg compilé sans libass (filtre « ass » absent) : sous-titres impossibles à incruster."
	: `filtre ffmpeg « ${filter} » absent.`;

export function requirePython(modules, { step = "cette étape", env = process.env } = {}) {
	// "" probes python3 alone, so a step with no module still gets the clear message
	for (const name of ["", ...modules]) {
		const state = checkPython(name, env);
		if (!state) continue;
		if (state === "missing-python") throw new Error(`python3 introuvable : l'étape « ${step} » en a besoin. Installe Python 3, puis ${pipCommand("numpy")} et ${pipCommand("Pillow")}.`);
		throw new Error(`Module Python « ${name} » manquant : l'étape « ${step} » en a besoin. Installe-le avec : ${pipCommand(name)}`);
	}
}

export function requireFfmpegFilters(filters, { step = "cette étape", env = process.env } = {}) {
	const { names } = ffmpegFilters(env);
	if (!names) throw new Error(`ffmpeg introuvable : l'étape « ${step} » en a besoin.`);
	for (const filter of filters) {
		if (!names.has(filter)) throw new Error(`${filterNote(filter)} L'étape « ${step} » en a besoin. Installe un ffmpeg compilé avec libass (vérifie avec : ffmpeg -filters | grep ass).`);
	}
}

export function checkVideoTools({ env = process.env } = {}) {
	const missing = [];
	for (const name of Object.keys(PY_MODULES)) {
		const state = checkPython(name, env);
		if (state) missing.push({ tool: "python3", need: name, why: state === "missing-python" ? "python3 introuvable" : `module Python « ${name} » manquant`, fix: pipCommand(name) });
	}
	const { names } = ffmpegFilters(env);
	if (!names) missing.push({ tool: "ffmpeg", need: "ffmpeg", why: "ffmpeg introuvable", fix: "installe ffmpeg et ffprobe" });
	else if (!names.has("ass")) missing.push({ tool: "ffmpeg", need: "ass", why: filterNote("ass"), fix: "installe un ffmpeg compilé avec libass" });
	return { ok: missing.length === 0, missing };
}
