// Content-based version fingerprint for the deployed Modal app (`cozyclay`).
// Hashes only the files actually shipped in the Modal image (dist/, bin/video-studio/,
// bin/agent/video-journal.mjs, src/lowvis/ + runtime src modules, fonts) — never git commits or docs/.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export const MODAL_APP_NAME = "cozyclay";
export const MODAL_DEPLOY_CMD = "node tools/modal-deploy.mjs";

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

const RUNTIME_SRC_FILES = [
	"src/project.js", "src/shot.js", "src/scenes.js", "src/scene-objects.js", "src/scene-assets.js",
	"src/camera-move.js", "src/character-import.js", "src/character-skin.js", "src/vrm-face.js",
	"src/object-colors.js", "src/object-look.js", "src/stage-lighting.js", "src/material-presets.js",
	"src/cutout-normals.js", "src/imported-rig-root.js",
];

/**
 * Deterministic SHA-256 version over the exact files sent into the Modal image.
 * Returns `{ version, short, fileCount, distDir, hasDist }`.
 */
export function computeModalVersion({ root = REPO_ROOT, env = process.env, distDir = undefined } = {}) {
	const resolvedDist = distDir === undefined ? resolveModalDistDir({ root, env }) : distDir;
	const files = [];
	if (resolvedDist && existsSync(resolvedDist)) walkFiles(resolvedDist, "dist", files);
	walkFiles(join(root, "bin", "video-studio"), "bin/video-studio", files);
	const journalPath = join(root, "bin", "agent", "video-journal.mjs");
	if (existsSync(journalPath)) files.push({ mountPath: "bin/agent/video-journal.mjs", fullPath: journalPath });
	walkFiles(join(root, "src", "lowvis"), "src/lowvis", files);
	walkFiles(join(root, "src", "motion-v4"), "src/motion-v4", files);
	walkFiles(join(root, "src", "motion3", "rigs"), "src/motion3/rigs", files);
	for (const rel of RUNTIME_SRC_FILES) {
		const full = join(root, rel);
		if (existsSync(full) && statSync(full).isFile()) files.push({ mountPath: rel, fullPath: full });
	}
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
