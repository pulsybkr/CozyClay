import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const PKG_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PACKAGE_VERSION = JSON.parse(readFileSync(join(PKG_ROOT, "package.json"), "utf8")).version;
const MCP_RUNTIME_SOURCE = join(PKG_ROOT, "mcp", "runtime");
const MANIFEST_FILE = ".runtime-manifest.json";
const REQUIRED_DEPS = [
	"@modelcontextprotocol/sdk/server/mcp.js",
	"jpeg-js",
	"three",
	"three-mesh-bvh",
	"three-bvh-csg",
	"ws",
	"zod",
];

function defaultCacheRuntimeDir(env = process.env) {
	return env.COZYCLAY_MCP_RUNTIME_DIR || join(
		env.XDG_CACHE_HOME || env.LOCALAPPDATA || join(homedir(), ".cache"),
		"cozyclay",
		"mcp-runtime",
		PACKAGE_VERSION,
	);
}

const MCP_RUNTIME = defaultCacheRuntimeDir();
const hasBuiltDist = (root) => existsSync(join(root, "dist", "app", "index.html"));

function hashDirMeta(hash, baseDir, prefix) {
	if (!existsSync(baseDir)) return;
	const stack = [[baseDir, prefix]];
	while (stack.length) {
		const [dir, rel] = stack.pop();
		const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
		for (const entry of entries) {
			if (entry.name === "node_modules" || entry.name === ".git") continue;
			const full = join(dir, entry.name);
			const nextRel = `${rel}/${entry.name}`;
			if (entry.isDirectory()) stack.push([full, nextRel]);
			else if (entry.isFile()) {
				const st = statSync(full);
				hash.update(`${nextRel}:${st.size}:${Math.trunc(st.mtimeMs)}\n`);
			}
		}
	}
}

function sourceManifest() {
	const depsHash = createHash("sha256");
	for (const file of ["package.json", "package-lock.json"]) {
		const full = join(MCP_RUNTIME_SOURCE, file);
		if (existsSync(full)) depsHash.update(readFileSync(full));
	}
	const payloadHash = createHash("sha256");
	for (const dir of ["mcp", "bin", "src"]) hashDirMeta(payloadHash, join(PKG_ROOT, dir), dir);
	const sourceHasDist = hasBuiltDist(PKG_ROOT);
	if (sourceHasDist) {
		hashDirMeta(payloadHash, join(PKG_ROOT, "dist"), "dist");
		payloadHash.update(readFileSync(join(PKG_ROOT, "dist", "app", "index.html")));
	}
	return {
		version: PACKAGE_VERSION,
		depsHash: depsHash.digest("hex"),
		payloadHash: payloadHash.digest("hex"),
		hasDist: sourceHasDist,
	};
}

function readRuntimeManifest(runtime) {
	try {
		return JSON.parse(readFileSync(join(runtime, MANIFEST_FILE), "utf8"));
	} catch {
		return null;
	}
}

function probeMcpRuntime(runtime = MCP_RUNTIME, { requireDist = false } = {}) {
	const server = join(runtime, "mcp", "server.mjs");
	if (!existsSync(server)) throw new Error("MCP server is missing");
	if (requireDist && !hasBuiltDist(runtime)) throw new Error("MCP runtime is missing built dist/app/index.html");
	const anchor = existsSync(join(runtime, "mcp", "package.json")) ? join(runtime, "mcp", "package.json") : join(runtime, "package.json");
	const runtimeRequire = createRequire(anchor);
	for (const dependency of REQUIRED_DEPS) runtimeRequire.resolve(dependency);
	return server;
}

function copyPayload(target, manifest) {
	const dirs = ["mcp", "bin", "src", ...(manifest.hasDist ? ["dist"] : [])];
	for (const name of dirs) {
		const src = join(PKG_ROOT, name);
		if (!existsSync(src)) continue;
		const dst = join(target, name);
		const tmp = join(target, `.${name}.sync-${process.pid}-${Date.now()}`);
		const old = join(target, `.${name}.old-${process.pid}-${Date.now()}`);
		try {
			cpSync(src, tmp, { recursive: true, filter: (p) => basename(p) !== "node_modules" });
			if (existsSync(dst)) renameSync(dst, old);
			renameSync(tmp, dst);
		} catch (error) {
			if (!existsSync(dst) && existsSync(old)) {
				try { renameSync(old, dst); } catch { /* best effort */ }
			}
			rmSync(tmp, { recursive: true, force: true });
			throw error;
		} finally {
			rmSync(old, { recursive: true, force: true });
		}
	}
	const manifestTmp = join(target, `.${MANIFEST_FILE}.${process.pid}.tmp`);
	writeFileSync(manifestTmp, `${JSON.stringify(manifest, null, "\t")}\n`, "utf8");
	renameSync(manifestTmp, join(target, MANIFEST_FILE));
}

function publishStaging(staging, target, manifest) {
	probeMcpRuntime(staging, { requireDist: manifest.hasDist });
	const backup = join(dirname(target), `${basename(target)}.old-${process.pid}-${Date.now()}`);
	try {
		if (existsSync(target)) renameSync(target, backup);
		renameSync(staging, target);
	} catch {
		if (!existsSync(target) && existsSync(backup)) {
			try { renameSync(backup, target); } catch { /* another winner won */ }
		}
		probeMcpRuntime(target, { requireDist: manifest.hasDist });
		rmSync(staging, { recursive: true, force: true });
	} finally {
		rmSync(backup, { recursive: true, force: true });
	}
}

function installMcpRuntime(manifest) {
	return new Promise((done) => {
		const parent = dirname(MCP_RUNTIME);
		mkdirSync(parent, { recursive: true });
		const staging = mkdtempSync(join(parent, `${basename(MCP_RUNTIME)}.install-`));
		copyFileSync(join(MCP_RUNTIME_SOURCE, "package.json"), join(staging, "package.json"));
		copyFileSync(join(MCP_RUNTIME_SOURCE, "package-lock.json"), join(staging, "package-lock.json"));
		cpSync(join(PKG_ROOT, "mcp"), join(staging, "mcp"), { recursive: true, filter: (p) => basename(p) !== "node_modules" });
		// bin/: the live endpoint file, and the video studio and asset library the MCP tools run (mcp/video-studio*.mjs)
		cpSync(join(PKG_ROOT, "bin"), join(staging, "bin"), { recursive: true });
		cpSync(join(PKG_ROOT, "src"), join(staging, "src"), { recursive: true });
		if (manifest.hasDist) cpSync(join(PKG_ROOT, "dist"), join(staging, "dist"), { recursive: true });
		writeFileSync(join(staging, MANIFEST_FILE), `${JSON.stringify(manifest, null, "\t")}\n`, "utf8");

		const npm = process.platform === "win32" ? "npm.cmd" : "npm";
		const child = spawn(npm, ["ci", "--no-audit", "--no-fund"], {
			cwd: staging,
			stdio: ["ignore", "pipe", "pipe"],
			shell: process.platform === "win32",
		});
		child.stdout.pipe(process.stderr);
		child.stderr.pipe(process.stderr);
		child.on("error", (error) => {
			rmSync(staging, { recursive: true, force: true });
			done({ code: 1, error });
		});
		child.on("exit", (code) => {
			if (code !== 0) {
				rmSync(staging, { recursive: true, force: true });
				done({ code: code ?? 1 });
				return;
			}
			try {
				publishStaging(staging, MCP_RUNTIME, manifest);
				done({ code: 0 });
			} catch (error) {
				rmSync(staging, { recursive: true, force: true });
				done({ code: 1, error });
			}
		});
	});
}

/** The staged runtime root, installing or refreshing it on use. Every failure is an
 * Error whose `code` names the stage (`MISSING_RUNTIME`, `INSTALL_FAILED`,
 * `INCOMPLETE_RUNTIME`) and whose `lines` are the launcher's diagnostics; the
 * Studio hub loader reports them and keeps serving, `cclay mcp` exits. */
export async function ensureMcpRuntime() {
	if (!existsSync(join(PKG_ROOT, "mcp", "server.mjs")) || !existsSync(join(MCP_RUNTIME_SOURCE, "package-lock.json"))) {
		throw Object.assign(new Error("this build does not include the MCP server runtime."), { code: "MISSING_RUNTIME" });
	}
	// If COZYCLAY_MCP_RUNTIME_DIR explicitly points to a git checkout (e.g. test/verify-live-cli.mjs), never mutate it.
	if (existsSync(join(MCP_RUNTIME, ".git"))) {
		probeMcpRuntime(MCP_RUNTIME, { requireDist: false });
		return MCP_RUNTIME;
	}
	const manifest = sourceManifest();
	const current = readRuntimeManifest(MCP_RUNTIME);
	const depsMatch = current ? current.depsHash === manifest.depsHash : true;
	if (depsMatch) {
		try {
			probeMcpRuntime(MCP_RUNTIME, { requireDist: false });
			if (current && current.payloadHash === manifest.payloadHash && (!manifest.hasDist || hasBuiltDist(MCP_RUNTIME))) {
				return MCP_RUNTIME;
			}
			copyPayload(MCP_RUNTIME, manifest);
			probeMcpRuntime(MCP_RUNTIME, { requireDist: manifest.hasDist });
			return MCP_RUNTIME;
		} catch {
			// Fall through to full install below.
		}
	}
	console.error("cozyclay: installing MCP server dependencies (one-time per CozyClay version)...");
	const result = await installMcpRuntime(manifest);
	if (result.code !== 0) {
		throw Object.assign(
			new Error(`npm ci failed${result.error ? `: ${result.error.message}` : ` (exit ${result.code})`}. Check your network connection and retry.`),
			{ code: "INSTALL_FAILED", lines: [`the published package was not changed; remove ${JSON.stringify(MCP_RUNTIME)} before retrying a damaged cache.`] },
		);
	}
	try {
		probeMcpRuntime(MCP_RUNTIME, { requireDist: manifest.hasDist });
	} catch (error) {
		throw Object.assign(new Error(`MCP runtime is incomplete after npm ci: ${error.message}`), { code: "INCOMPLETE_RUNTIME" });
	}
	return MCP_RUNTIME;
}

/** Resolve which runtime tree `cclay mcp` executes: direct source checkout when available, else the staged cache. */
export async function resolveMcpRuntimeRoot({ env = process.env } = {}) {
	if (!env.COZYCLAY_MCP_RUNTIME_DIR && existsSync(join(PKG_ROOT, ".git"))) {
		try {
			probeMcpRuntime(PKG_ROOT, { requireDist: false });
			return { runtime: PKG_ROOT, mode: "checkout", distDir: hasBuiltDist(PKG_ROOT) ? join(PKG_ROOT, "dist") : null };
		} catch {
			// Source checkout missing local deps: fall back to staged cache runtime.
		}
	}
	const runtime = await ensureMcpRuntime();
	const distDir = hasBuiltDist(runtime) ? join(runtime, "dist") : (hasBuiltDist(PKG_ROOT) ? join(PKG_ROOT, "dist") : null);
	return { runtime, mode: "cache", distDir };
}

export async function runMcp(rest) {
	let resolved;
	try {
		resolved = await resolveMcpRuntimeRoot();
	} catch (error) {
		console.error(`cozyclay: ${error.message}`);
		for (const line of error.lines ?? []) console.error(`cozyclay: ${line}`);
		process.exit(1);
	}
	const env = {
		...process.env,
		COZYCLAY_PKG_ROOT: process.env.COZYCLAY_PKG_ROOT || PKG_ROOT,
		...(resolved.distDir && !process.env.COZYCLAY_DIST_DIR ? { COZYCLAY_DIST_DIR: resolved.distDir } : {}),
	};
	const child = spawn(process.execPath, [join(resolved.runtime, "mcp", "server.mjs"), ...rest], { stdio: "inherit", env });
	for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => { try { child.kill(sig); } catch { /* ignore */ } });
	child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 0)));
}
