#!/usr/bin/env node
// Manual deployment and live autoscaler management for the deployed Modal app (`cozyclay`).
//   node tools/modal-deploy.mjs                                        deploy `cozyclay`, print version & duration
//   node tools/modal-deploy.mjs --check                                compare local vs deployed version (no deploy)
//   node tools/modal-deploy.mjs --scale <fn> --max N --window S        live update_autoscaler without redeploying
// Never called automatically by MCP tools. A redeploy resets autoscaler settings to the defaults in modal_app.py.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	computeModalVersion,
	MODAL_APP_NAME,
	MODAL_DEFAULTS,
	MODAL_DEPLOY_CMD,
	MODAL_FUNCTION_TARGETS,
} from "../bin/video-studio/modal-version.mjs";
import { callModalBridge, modalEnv, resolveModalBin } from "../bin/video-studio/modal-client.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MODAL_APP_FILE = join(REPO_ROOT, "bin", "video-studio", "modal_app.py");

function defaultRunDeploy(env) {
	const bin = resolveModalBin(env);
	const res = spawnSync(bin, ["deploy", MODAL_APP_FILE], { cwd: REPO_ROOT, env: modalEnv(env), encoding: "utf8" });
	return { code: res.status ?? 1, out: res.stdout || "", err: res.stderr || (res.error ? String(res.error.message) : "") };
}

function parseArgs(argv) {
	const opts = { mode: "deploy", fn: null, max: null, window: null, min: null, json: false };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--check") opts.mode = "check";
		else if (arg === "--scale") { opts.mode = "scale"; opts.fn = argv[++i] ?? ""; }
		else if (arg === "--max") opts.max = Number(argv[++i]);
		else if (arg === "--window") opts.window = Number(argv[++i]);
		else if (arg === "--min") opts.min = Number(argv[++i]);
		else if (arg === "--json") opts.json = true;
		else if (arg === "-h" || arg === "--help") opts.mode = "help";
		else throw new Error(`Option inconnue: ${arg}`);
	}
	return opts;
}

export async function runModalDeployCli(argv = process.argv.slice(2), {
	env = process.env,
	root = REPO_ROOT,
	computeVersion = () => computeModalVersion({ root, env }),
	runDeploy = defaultRunDeploy,
	callBridge = (action, spec) => callModalBridge(action, spec, { env }),
	log = (line) => console.log(line),
	errLog = (line) => console.error(line),
} = {}) {
	const opts = parseArgs(argv);
	if (opts.mode === "help") {
		log(`Usage:\n  ${MODAL_DEPLOY_CMD}\n  ${MODAL_DEPLOY_CMD} --check\n  ${MODAL_DEPLOY_CMD} --scale <stills|render_share|animate|master> --max <N> --window <S>`);
		return { code: 0, mode: "help" };
	}

	if (opts.mode === "check") {
		const local = computeVersion();
		const res = await callBridge("check", { localVersion: local.version });
		const payload = {
			ok: Boolean(res.ok && res.upToDate),
			app: MODAL_APP_NAME,
			deployed: Boolean(res.deployed),
			upToDate: Boolean(res.upToDate),
			localVersion: local.version,
			localShort: local.short,
			deployedVersion: res.deployedVersion || "",
			deployedShort: String(res.deployedVersion || "").slice(0, 16),
			deployedAt: res.deployedAt || null,
			...(res.error ? { error: res.error } : {}),
		};
		if (opts.json) log(JSON.stringify(payload, null, 2));
		else if (payload.upToDate) log(`Modal \`${MODAL_APP_NAME}\` à jour : version ${payload.localShort} (déployée ${payload.deployedAt || "ok"}).`);
		else log(`Version Modal périmée pour \`${MODAL_APP_NAME}\` (locale ${payload.localShort}, déployée ${payload.deployedShort || "aucune"}) — lance \`${MODAL_DEPLOY_CMD}\`.`);
		return { code: payload.upToDate ? 0 : 2, ...payload };
	}

	if (opts.mode === "scale") {
		const validFns = Object.keys(MODAL_FUNCTION_TARGETS);
		if (!validFns.includes(opts.fn)) {
			throw new Error(`--scale attend une fonction parmi ${validFns.join(", ")} (reçu: "${opts.fn}").`);
		}
		if (opts.max !== null && (!Number.isInteger(opts.max) || opts.max < 0)) throw new Error(`--max doit être un entier >= 0 (reçu: ${opts.max}).`);
		if (opts.window !== null && (!Number.isInteger(opts.window) || opts.window < 1)) throw new Error(`--window doit être un entier >= 1 seconde (reçu: ${opts.window}).`);
		if (opts.min !== null && (!Number.isInteger(opts.min) || opts.min < 0)) throw new Error(`--min doit être un entier >= 0 (reçu: ${opts.min}).`);
		if (opts.max === null && opts.window === null && opts.min === null) throw new Error("--scale requiert au moins --max N ou --window S.");
		const res = await callBridge("scale", { fn: opts.fn, maxContainers: opts.max, scaledownWindow: opts.window, minContainers: opts.min });
		if (!res.ok) {
			errLog(`Échec --scale ${opts.fn}: ${res.error || "erreur inconnue"}`);
			return { code: 1, ...res };
		}
		const msg = `Autoscaler \`${MODAL_APP_NAME}.${opts.fn}\` mis à jour à chaud (max=${opts.max ?? "inchangé"}, window=${opts.window ?? "inchangé"}s). Attention : un redéploiement (\`${MODAL_DEPLOY_CMD}\`) remet les valeurs du code.`;
		if (opts.json) log(JSON.stringify({ ...res, resetOnRedeploy: true }, null, 2));
		else log(msg);
		return { code: 0, ...res, resetOnRedeploy: true };
	}

	// Default mode: manual deploy
	const local = computeVersion();
	if (!local.hasDist) {
		throw new Error("Studio dist/app/index.html absent : lance `npm run build` avant `node tools/modal-deploy.mjs`.");
	}
	const started = Date.now();
	const deployed = runDeploy({ ...env, COZYCLAY_MODAL_VERSION: local.version, COZYCLAY_DIST_DIR: local.distDir });
	const durationS = Number(((Date.now() - started) / 1000).toFixed(2));
	if (deployed.code !== 0) {
		errLog(`Déploiement Modal échoué (${durationS}s): ${(deployed.err || deployed.out).slice(-1200)}`);
		return { code: deployed.code || 1, ok: false, version: local.version, durationS, error: deployed.err || deployed.out };
	}
	const recorded = await callBridge("record-deploy", { version: local.version });
	if (!recorded.ok) {
		errLog(`Déployé mais enregistrement de la version dans cozyclay-meta échoué : ${recorded.error}`);
		return { code: 1, ok: false, version: local.version, durationS, error: recorded.error };
	}
	const result = {
		ok: true, app: MODAL_APP_NAME, version: local.version, short: local.short, fileCount: local.fileCount,
		durationS, defaults: MODAL_DEFAULTS,
		note: "Un redéploiement remet les plafonds et la fenêtre chaude aux valeurs du code (window=300s, min=0, stills=3, render_share=3, animate=4, master=2).",
	};
	if (opts.json) log(JSON.stringify(result, null, 2));
	else log(`Déployé \`${MODAL_APP_NAME}\` version ${local.short} (${local.fileCount} fichiers) en ${durationS}s. ${result.note}`);
	return { code: 0, ...result };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	runModalDeployCli().then((res) => { process.exitCode = res.code; }).catch((error) => {
		console.error(`modal-deploy: ${error.message}`);
		process.exitCode = 1;
	});
}
