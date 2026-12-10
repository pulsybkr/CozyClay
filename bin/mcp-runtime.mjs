import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
	copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
	renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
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
const revIdFor = (manifest) => `${manifest.depsHash.slice(0, 12)}-${manifest.payloadHash.slice(0, 12)}`;
const revisionsDir = (base) => join(base, "revisions");
const depsStoreDir = (base, depsHash) => join(base, "deps", depsHash.slice(0, 12));
const currentLinkPath = (base) => join(base, "current");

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
	return { version: PACKAGE_VERSION, depsHash: depsHash.digest("hex"), payloadHash: payloadHash.digest("hex"), hasDist: sourceHasDist };
}

function readRuntimeManifest(runtime) {
	try { return JSON.parse(readFileSync(join(runtime, MANIFEST_FILE), "utf8")); } catch { return null; }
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

function probeDepsTree(dir) {
	const anchor = join(dir, "package.json");
	if (!existsSync(anchor) || !existsSync(join(dir, "node_modules"))) return false;
	try {
		const req = createRequire(anchor);
		for (const dep of REQUIRED_DEPS) req.resolve(dep);
		return true;
	} catch { return false; }
}

function findReusableNodeModules(base, manifest) {
	const shared = depsStoreDir(base, manifest.depsHash);
	if (probeDepsTree(shared)) return join(shared, "node_modules");
	const revRoot = revisionsDir(base);
	if (existsSync(revRoot)) {
		for (const entry of readdirSync(revRoot, { withFileTypes: true })) {
			if (!entry.isDirectory() || !entry.name.startsWith(`${manifest.depsHash.slice(0, 12)}-`)) continue;
			const cand = join(revRoot, entry.name);
			if (probeDepsTree(cand)) return join(cand, "node_modules");
		}
	}
	// Legacy flat cache seeded before versioned revisions: adopt its node_modules without mutating it in place.
	const legacy = readRuntimeManifest(base);
	if ((!legacy || legacy.depsHash === manifest.depsHash) && probeDepsTree(base)) return join(base, "node_modules");
	return null;
}

function attachNodeModules(staging, sourceNodeModules) {
	const dst = join(staging, "node_modules");
	try {
		symlinkSync(sourceNodeModules, dst, process.platform === "win32" ? "junction" : "dir");
	} catch {
		cpSync(sourceNodeModules, dst, { recursive: true, verbatimSymlinks: true });
	}
}

function stagePayload(staging, manifest) {
	copyFileSync(join(MCP_RUNTIME_SOURCE, "package.json"), join(staging, "package.json"));
	copyFileSync(join(MCP_RUNTIME_SOURCE, "package-lock.json"), join(staging, "package-lock.json"));
	cpSync(join(PKG_ROOT, "mcp"), join(staging, "mcp"), { recursive: true, filter: (p) => basename(p) !== "node_modules" });
	// bin/: the live endpoint file, and the video studio and asset library the MCP tools run (mcp/video-studio*.mjs)
	cpSync(join(PKG_ROOT, "bin"), join(staging, "bin"), { recursive: true });
	cpSync(join(PKG_ROOT, "src"), join(staging, "src"), { recursive: true });
	if (manifest.hasDist) cpSync(join(PKG_ROOT, "dist"), join(staging, "dist"), { recursive: true });
	writeFileSync(join(staging, MANIFEST_FILE), `${JSON.stringify(manifest, null, "\t")}\n`, "utf8");
}

function switchCurrentLink(base, revDir) {
	const link = currentLinkPath(base);
	const tmp = join(base, `.current-${process.pid}-${randomBytes(6).toString("hex")}`);
	try {
		symlinkSync(revDir, tmp, process.platform === "win32" ? "junction" : "dir");
		renameSync(tmp, link);
	} catch {
		rmSync(tmp, { recursive: true, force: true });
	}
}

function publishRevision(base, staging, revDir, manifest) {
	probeMcpRuntime(staging, { requireDist: manifest.hasDist });
	try {
		renameSync(staging, revDir);
	} catch {
		// Another process won the race for this exact immutable revision.
		rmSync(staging, { recursive: true, force: true });
		probeMcpRuntime(revDir, { requireDist: manifest.hasDist });
	}
	switchCurrentLink(base, revDir);
	return revDir;
}

function installDepsTree(base, manifest) {
	return new Promise((done) => {
		const target = depsStoreDir(base, manifest.depsHash);
		if (probeDepsTree(target)) { done({ code: 0, nodeModules: join(target, "node_modules") }); return; }
		const parent = join(base, "deps");
		mkdirSync(parent, { recursive: true });
		const staging = mkdtempSync(join(parent, ".install-"));
		copyFileSync(join(MCP_RUNTIME_SOURCE, "package.json"), join(staging, "package.json"));
		copyFileSync(join(MCP_RUNTIME_SOURCE, "package-lock.json"), join(staging, "package-lock.json"));
		const npm = process.platform === "win32" ? "npm.cmd" : "npm";
		const child = spawn(npm, ["ci", "--no-audit", "--no-fund"], {
			cwd: staging, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32",
		});
		child.stdout.pipe(process.stderr);
		child.stderr.pipe(process.stderr);
		child.on("error", (error) => { rmSync(staging, { recursive: true, force: true }); done({ code: 1, error }); });
		child.on("exit", (code) => {
			if (code !== 0) { rmSync(staging, { recursive: true, force: true }); done({ code: code ?? 1 }); return; }
			try {
				if (!probeDepsTree(staging)) throw new Error("required dependencies missing after npm ci");
				try { renameSync(staging, target); } catch { rmSync(staging, { recursive: true, force: true }); }
				if (!probeDepsTree(target)) throw new Error("published deps tree is incomplete");
				done({ code: 0, nodeModules: join(target, "node_modules") });
			} catch (error) {
				rmSync(staging, { recursive: true, force: true });
				done({ code: 1, error });
			}
		});
	});
}

/** The staged immutable runtime root for this build, installing into a fresh versioned folder
 * and switching `current` atomically — never mutating an in-use runtime in place. */
export async function ensureMcpRuntime() {
	if (!existsSync(join(PKG_ROOT, "mcp", "server.mjs")) || !existsSync(join(MCP_RUNTIME_SOURCE, "package-lock.json"))) {
		throw Object.assign(new Error("this build does not include the MCP server runtime."), { code: "MISSING_RUNTIME" });
	}
	if (existsSync(join(MCP_RUNTIME, ".git"))) {
		probeMcpRuntime(MCP_RUNTIME, { requireDist: false });
		return MCP_RUNTIME;
	}
	const manifest = sourceManifest();
	const revRoot = revisionsDir(MCP_RUNTIME);
	const revDir = join(revRoot, revIdFor(manifest));
	try {
		const existing = readRuntimeManifest(revDir);
		if (existing?.payloadHash === manifest.payloadHash && existing?.depsHash === manifest.depsHash) {
			probeMcpRuntime(revDir, { requireDist: manifest.hasDist });
			switchCurrentLink(MCP_RUNTIME, revDir);
			return revDir;
		}
	} catch { /* stage a clean revision below */ }

	let nodeModules = findReusableNodeModules(MCP_RUNTIME, manifest);
	if (!nodeModules) {
		console.error("cozyclay: installing MCP server dependencies (one-time per CozyClay version)...");
		const result = await installDepsTree(MCP_RUNTIME, manifest);
		if (result.code !== 0) {
			throw Object.assign(
				new Error(`npm ci failed${result.error ? `: ${result.error.message}` : ` (exit ${result.code})`}. Check your network connection and retry.`),
				{ code: "INSTALL_FAILED", lines: [`the published package was not changed; remove ${JSON.stringify(MCP_RUNTIME)} before retrying a damaged cache.`] },
			);
		}
		nodeModules = result.nodeModules;
	}
	mkdirSync(revRoot, { recursive: true });
	const staging = mkdtempSync(join(revRoot, ".stage-"));
	try {
		stagePayload(staging, manifest);
		attachNodeModules(staging, nodeModules);
		return publishRevision(MCP_RUNTIME, staging, revDir, manifest);
	} catch (error) {
		rmSync(staging, { recursive: true, force: true });
		throw Object.assign(new Error(`MCP runtime is incomplete: ${error.message}`), { code: "INCOMPLETE_RUNTIME" });
	}
}

/** Resolve which runtime tree `cclay mcp` executes: direct source checkout when available, else the staged cache. */
export async function resolveMcpRuntimeRoot({ env = process.env } = {}) {
	if (!env.COZYCLAY_MCP_RUNTIME_DIR && existsSync(join(PKG_ROOT, ".git"))) {
		try {
			probeMcpRuntime(PKG_ROOT, { requireDist: false });
			return { runtime: PKG_ROOT, mode: "checkout", distDir: hasBuiltDist(PKG_ROOT) ? join(PKG_ROOT, "dist") : null };
		} catch { /* Source checkout missing local deps: fall back to staged cache runtime. */ }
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
