// Content-based version fingerprint for the deployed Modal app (`cozyclay`).
// Hashes only the files actually shipped in the Modal image (dist/, bin/video-studio/,
// bin/agent/video-journal.mjs, src/lowvis/ + runtime src modules, fonts) — never git commits or docs/.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export const MODAL_APP_NAME = "cozyclay";
export const MODAL_DEPLOY_CMD = "node tools/modal-deploy.mjs";

/** A stale or missing deployment: only a human can redeploy, so the agent must stop rather than call again. */
export const isModalDeployIssue = (res) => res?.code === "MODAL_VERSION_STALE" || res?.code === "MODAL_NOT_DEPLOYED";

/** The message for a stale or missing deployment, telling the calling agent to stop and ask the human (speed-pari: 13 retries in 7 min). */
export function modalDeployMessage(res) {
	const base = res?.error || `Version Modal périmée pour ${MODAL_APP_NAME} : lance \`${MODAL_DEPLOY_CMD}\`.`;
	return `${base} NE RÉESSAIE PAS (do not retry) : chaque nouvel appel échouera pareil tant que l'humain n'a pas redéployé (aucun redéploiement automatique ni repli local). Arrête-toi et demande à l'utilisateur de lancer \`${MODAL_DEPLOY_CMD}\`, puis reprends cet appel quand il l'a fait.`;
}

export const MODAL_DEFAULTS = Object.freeze({
	scaledownWindow: 300,
	minContainers: 0,
	maxContainers: Object.freeze({
		stills: 3,
		render_share: 3,
		animate: 4,
		master: 2,
	}),
});

export const MODAL_FUNCTION_TARGETS = Object.freeze({
	render_share: Object.freeze({ kind: "cls", name: "RenderShare", hardware: "gpu", defaultGpu: "T4", maxContainers: 3 }),
	stills: Object.freeze({ kind: "cls", name: "Stills", hardware: "gpu", defaultGpu: "T4", maxContainers: 3 }),
	animate: Object.freeze({ kind: "function", name: "animate", hardware: "cpu", maxContainers: 4 }),
	master: Object.freeze({ kind: "function", name: "master", hardware: "cpu", maxContainers: 2 }),
});

/** Resolve built Studio `dist/` directory from env or repo root. */
function resolveModalDistDir({ root = REPO_ROOT, env = process.env } = {}) {
	const candidates = [
		env.COZYCLAY_DIST_DIR,
		join(root, "dist"),
		env.COZYCLAY_PKG_ROOT ? join(env.COZYCLAY_PKG_ROOT, "dist") : null,
	].filter(Boolean);
	for (const candidate of candidates) {
		const dir = resolve(candidate);
		if (existsSync(join(dir, "app", "index.html"))) return dir;
	}
	return null;
}

const SKIP_DIRS = new Set(["node_modules", ".git", "__pycache__", "demos", "engine-m3"]);
const SKIP_EXTS = new Set([".pyc", ".pyo", ".mp4"]);

function walkFiles(baseDir, mountPrefix, out) {
	if (!existsSync(baseDir)) return;
	const stack = [baseDir];
	while (stack.length) {
		const dir = stack.pop();
		const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
		for (const entry of entries) {
			if (SKIP_DIRS.has(entry.name)) continue;
			const full = join(dir, entry.name);
			if (entry.isDirectory()) stack.push(full);
			else if (entry.isFile()) {
				const dot = entry.name.lastIndexOf(".");
				if (dot !== -1 && SKIP_EXTS.has(entry.name.slice(dot).toLowerCase())) continue;
				const rel = relative(baseDir, full).replaceAll("\\", "/");
				out.push({ mountPath: `${mountPrefix}/${rel}`, fullPath: full });
			}
		}
	}
}

/**
 * Deterministic SHA-256 version over the exact files sent into the Modal image.
 * Returns `{ version, short, fileCount, distDir, hasDist }`.
 */
export function computeModalVersion({ root = REPO_ROOT, env = process.env, distDir = undefined } = {}) {
	const resolvedDist = distDir === undefined ? resolveModalDistDir({ root, env }) : distDir;
	const files = [];
	if (resolvedDist && existsSync(resolvedDist)) walkFiles(resolvedDist, "dist", files);
	walkFiles(join(root, "bin", "video-studio"), "bin/video-studio", files);
	for (const rel of ["bin/agent/video-journal.mjs", "bin/agent/motion-files.mjs", "bin/agent/asset-library/env.mjs"]) {
		const full = join(root, rel);
		if (existsSync(full)) files.push({ mountPath: rel, fullPath: full });
	}
	walkFiles(join(root, "src"), "src", files);
	const fontsDir = existsSync(join(root, "public", "fonts")) ? join(root, "public", "fonts") : (resolvedDist ? join(resolvedDist, "fonts") : null);
	if (fontsDir && existsSync(fontsDir)) walkFiles(fontsDir, "public/fonts", files);

	files.sort((a, b) => a.mountPath.localeCompare(b.mountPath));
	const hash = createHash("sha256");
	for (const item of files) {
		const bytes = readFileSync(item.fullPath);
		hash.update(item.mountPath);
		hash.update("\0");
		hash.update(String(bytes.length));
		hash.update("\0");
		hash.update(bytes);
		hash.update("\n");
	}
	const version = hash.digest("hex");
	return {
		version,
		short: version.slice(0, 16),
		fileCount: files.length,
		distDir: resolvedDist,
		hasDist: Boolean(resolvedDist && existsSync(join(resolvedDist, "app", "index.html"))),
	};
}
