// Zero-dependency .env reader for external 3D asset library settings.
// Shell environment variables always win over .env files.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function stripQuotes(raw) {
	const value = raw.trim();
	if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
		return value.slice(1, -1);
	}
	return value;
}

export function parseDotEnv(text) {
	const values = {};
	for (const rawLine of String(text ?? "").split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith("#")) continue;
		const cleaned = line.startsWith("export ") ? line.slice(7).trim() : line;
		const eq = cleaned.indexOf("=");
		if (eq <= 0) continue;
		const key = cleaned.slice(0, eq).trim();
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
		const rest = cleaned.slice(eq + 1).trim();
		const value = rest.startsWith('"') || rest.startsWith("'")
			? stripQuotes(rest)
			: rest.replace(/\s+#.*$/, "").trim();
		values[key] = value;
	}
	return values;
}

function defaultEnvFiles({ cwd = process.cwd(), env = process.env } = {}) {
	const configDir = env.COZYCLAY_CONFIG_DIR
		|| join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "cozyclay");
	const candidates = [
		join(cwd, ".env.local"),
		join(cwd, ".env"),
		join(PKG_ROOT, ".env.local"),
		join(PKG_ROOT, ".env"),
		join(configDir, ".env"),
	];
	return [...new Set(candidates.map((file) => resolve(file)))];
}

function defaultCacheDir(env = process.env) {
	if (env.COZYCLAY_ASSET_CACHE_DIR?.trim()) return resolve(env.COZYCLAY_ASSET_CACHE_DIR.trim());
	const base = env.XDG_CACHE_HOME || env.LOCALAPPDATA || join(homedir(), ".cache");
	return join(base, "cozyclay", "asset-library");
}

function readValue(key, env, fileValues) {
	const direct = env?.[key];
	if (typeof direct === "string" && direct.trim()) return direct.trim();
	const fromFile = fileValues[key];
	return typeof fromFile === "string" && fromFile.trim() ? fromFile.trim() : null;
}

export function loadAssetLibraryEnv({ env = process.env, cwd = process.cwd(), files = null } = {}) {
	const fileValues = {};
	const searchFiles = files ?? defaultEnvFiles({ cwd, env });
	for (const file of searchFiles) {
		if (!file || !existsSync(file)) continue;
		try {
			const parsed = parseDotEnv(readFileSync(file, "utf8"));
			for (const [key, value] of Object.entries(parsed)) {
				if (!(key in fileValues) && value) fileValues[key] = value;
			}
		} catch {
			// Ignore unreadable .env file and keep checking the remaining sources.
		}
	}
	const polyforkApiKey = readValue("POLYFORK_API_KEY", env, fileValues);
	const polypizzaApiKey = readValue("POLYPIZZA_API_KEY", env, fileValues)
		?? readValue("POLYPIZZA_AUTH_TOKEN", env, fileValues);
	const cacheOverride = readValue("COZYCLAY_ASSET_CACHE_DIR", env, fileValues);
	return {
		polyforkApiKey,
		polypizzaApiKey,
		cacheDir: cacheOverride ? resolve(cacheOverride) : defaultCacheDir(env),
	};
}
