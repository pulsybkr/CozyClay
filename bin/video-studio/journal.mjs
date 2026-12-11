// The episode journal: one JSON line per event in episodes/<slug>/log/journal.jsonl, appended, never rewritten, so an
// episode can be audited afterwards (what was done, the decisions, how long each part took, where an agent struggled).
// Every surface writes the same line shape:
//   { at, surface: "mcp" | "studio" | "director" | "cli", actor, kind, ...fields }
//   session { client?, model? } · tool { name, args, ms, ok, error?, result? } · phase { tool, name, ms, clip? }
//   step { id, fix, ms, issues, noted } · message { role: "instruction" | "answer", step?, text }
//   note { decision, why?, about? } · save { changes }
// `at` is when the line is written: for a timed event (tool, phase, step) its end, so it started at `at - ms`. A line may
// carry `inferred: true` when its episode was deduced rather than named.
// Before a line is written its values are masked (secret-named keys, key-like strings, secret environment values, the home
// folder) and bounded (strings cut, binaries and base64 replaced by their size, deep values summarised, one line at most
// LINE_BYTES); the file rotates to journal.1.jsonl past its cap. Writing never blocks the work it records.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { episodePaths } from "./episode.mjs";

const SURFACES = new Set(["mcp", "studio", "director", "cli"]);
const KINDS = new Set(["session", "tool", "phase", "step", "message", "note", "save"]);
const LINE_BYTES = 8 * 1024;
const FILE_BYTES = 20 * 1024 * 1024;
const LONG_FIELDS = new Set(["text", "decision", "why"]);
const WIDE = { chars: 300, depth: 4, items: 20, keys: 40 };
const TIGHT = { chars: 80, depth: 2, items: 5, keys: 12 };

const SECRET_WORDS = new Set(["key", "apikey", "token", "secret", "secrets", "authorization", "auth", "password", "passwd", "pwd", "passphrase", "cookie", "cookies", "credential", "credentials", "bearer", "signature", "privatekey"]);
const SECRET_NAME = /api_?key|access_?token|auth_?token|password|secret|credential|cookie|authorization/i;
/** True when a key's name says its value is a secret: one of its words (camelCase, snake_case, kebab-case) is a secret word. */
const isSecretKey = (name) => SECRET_NAME.test(name) || String(name).split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/).some((word) => SECRET_WORDS.has(word.toLowerCase()));

const KEY_LIKE = [
	/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
	/\bsk-[A-Za-z0-9_-]{8,}/g,
	/\b(?:ghp|gho|ghs|ghu|github_pat|glpat|xox[abprs])[-_][A-Za-z0-9_-]{8,}/g,
	/\bAKIA[0-9A-Z]{16}\b/g,
	/\bAIza[0-9A-Za-z_-]{30,}/g,
	/\b[0-9a-fA-F]{32,}\b/g,
];
// A run of 32+ key characters mixing lower case, upper case and digits reads as a key (base64, base64url); a lower-case slug,
// a path (a slash ends the run) or a UUID does not.
const MIXED_RUN = /[A-Za-z0-9+_=-]{32,}/g;
const maskMixed = (run) => (/[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run) ? "***" : run);
// The values of secret-named environment variables, masked wherever they appear; the environment itself is never written.
const ENV_SECRETS = Object.entries(process.env).filter(([name, value]) => isSecretKey(name) && typeof value === "string" && value.length >= 8).map(([, value]) => value);
const HOME = homedir();

const cut = (s, chars) => (s.length > chars ? `${s.slice(0, chars)}… [coupé, ${s.length} caractères]` : s);
const BLOB = /^[A-Za-z0-9+/=_\r\n-]+$/;
const DATA_URL = /^data:([\w/+.-]+);base64,/;

function cleanString(raw, chars) {
	const dataUrl = DATA_URL.exec(raw);
	if (dataUrl) return `[${dataUrl[1]} ≈ ${Math.round(((raw.length - dataUrl[0].length) * 3) / 4)} octets]`;
	if (raw.length >= 256 && BLOB.test(raw)) return `[base64 ≈ ${Math.round((raw.length * 3) / 4)} octets]`;
	let s = HOME && HOME.length > 1 ? raw.split(HOME).join("~") : raw;
	for (const value of ENV_SECRETS) s = s.split(value).join("***");
	for (const pattern of KEY_LIKE) s = s.replace(pattern, "***");
	return cut(s.replace(MIXED_RUN, maskMixed), chars);
}

/** A copy of `value` fit for the journal: secrets masked, strings cut, binaries sized, deep values summarised. */
export function redact(value, limits = WIDE, depth = 0, seen = new WeakSet()) {
	if (typeof value === "string") return cleanString(value, limits.chars);
	if (value === null || typeof value === "number" || typeof value === "boolean") return value;
	if (typeof value === "bigint") return String(value);
	if (typeof value !== "object") return undefined;
	if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return `[binaire ${value.byteLength} octets]`;
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
	if (value instanceof Error) return { message: cleanString(value.message, limits.chars), ...(value.code ? { code: String(value.code) } : {}) };
	if (seen.has(value)) return "[circulaire]";
	if (Array.isArray(value)) {
		if (depth >= limits.depth) return `[tableau de ${value.length} éléments]`;
		seen.add(value);
		const out = value.slice(0, limits.items).map((item) => redact(item, limits, depth + 1, seen) ?? null);
		if (value.length > limits.items) out.push(`… ${value.length - limits.items} de plus`);
		return out;
	}
	const entries = Object.entries(value);
	if (depth >= limits.depth) return `[objet de ${entries.length} clés]`;
	seen.add(value);
	const out = {};
	for (const [key, item] of entries.slice(0, limits.keys)) {
		const clean = isSecretKey(key) && item !== undefined && item !== null && item !== "" ? "***" : redact(item, limits, depth + 1, seen);
		if (clean !== undefined) out[key] = clean;
	}
	if (entries.length > limits.keys) out["…"] = `${entries.length - limits.keys} clés de plus`;
	return out;
}

/** The journal file of an existing episode, or null (invalid slug, or no episode.json: no phantom episode is ever made). */
export function journalFile({ rootDir, slug } = {}) {
	try {
		const paths = episodePaths(slug, { rootDir });
		return existsSync(paths.episodeFile) ? join(paths.dir, "log", "journal.jsonl") : null;
	} catch {
		return null;
	}
}

function lineOf(base, fields, limits) {
	const out = { ...base };
	for (const [key, value] of Object.entries(fields)) {
		if (value === undefined) continue;
		const chars = LONG_FIELDS.has(key) ? limits.chars * (2000 / 300) : key === "error" ? limits.chars * 2 : limits.chars;
		out[key] = isSecretKey(key) ? "***" : redact(value, { ...limits, chars: Math.round(chars) });
	}
	return JSON.stringify(out);
}

/** The line, bounded: as is, then with tighter limits, then only its short fields. */
function boundedLine(base, fields, maxLine) {
	const wide = lineOf(base, fields, WIDE);
	if (Buffer.byteLength(wide) <= maxLine) return wide;
	const tight = lineOf(base, fields, TIGHT);
	if (Buffer.byteLength(tight) <= maxLine) return tight;
	const short = Object.fromEntries(["name", "tool", "id", "role", "step", "ms", "ok", "fix", "error", "inferred"].filter((key) => fields[key] !== undefined).map((key) => [key, fields[key]]));
	return lineOf(base, { ...short, cut: true }, { ...TIGHT, chars: 60 });
}

/**
 * Append one event to the episode's journal. Returns the line written (parsed back), or null when nothing was written.
 * @param {{ rootDir?: string, slug: string, surface: "mcp"|"studio"|"director"|"cli", actor?: string|null, kind: string,
 *   now?: () => number, maxBytes?: number, maxLine?: number, [field: string]: unknown }} event
 */
export function logEvent({ rootDir, slug, surface, actor = null, kind, now = Date.now, maxBytes = FILE_BYTES, maxLine = LINE_BYTES, ...fields }) {
	// The one place an error is swallowed on purpose: the journal is a record of the work, never a reason for it to fail.
	// A missing or read-only folder, an unknown episode or a bad slug leaves the call it records exactly as it was.
	try {
		if (!SURFACES.has(surface) || !KINDS.has(kind)) return null;
		const file = journalFile({ rootDir, slug });
		if (!file) return null;
		const base = { at: new Date(+now()).toISOString(), surface, actor: actor == null ? null : cleanString(String(actor), 100), kind };
		const line = `${boundedLine(base, fields, maxLine)}\n`;
		mkdirSync(join(file, ".."), { recursive: true });
		if (existsSync(file) && statSync(file).size + Buffer.byteLength(line) > maxBytes) renameSync(file, file.replace(/\.jsonl$/, ".1.jsonl"));
		appendFileSync(file, line);
		return JSON.parse(line);
	} catch {
		return null;
	}
}

const firstText = (result) => (Array.isArray(result?.content) ? result.content.find((part) => part?.type === "text")?.text : undefined);
const listSummary = (list) => ({ count: list.length, first: list.slice(0, 3).map((item) => redact(item, { ...TIGHT, chars: 160, items: 3 })) });

/**
 * What a tool's answer says, for the audit: success, the error, and when present fix / issues / notes (count and the first
 * three), next, judged, warnings, durationSec. Takes an MCP answer ({ content: [{ type: "text", text: JSON }], isError })
 * or a plain object (the Studio agent's tools). Never throws.
 */
export function summarizeResult(result) {
	try {
		const body = firstText(result);
		let parsed = result && typeof result === "object" && !Array.isArray(result.content) ? result : null;
		if (typeof body === "string") {
			try { parsed = JSON.parse(body); } catch { parsed = null; }
		}
		const out = { ok: result?.isError !== true && parsed?.ok !== false };
		if (result?.isError === true) out.error = body ?? "erreur sans message";
		else if (parsed?.ok === false) out.error = [parsed.reason, parsed.error?.message ?? parsed.error, parsed.message, parsed.note].filter((v) => typeof v === "string").join(" · ") || "ok: false";
		if (parsed && typeof parsed === "object") {
			for (const key of ["fix", "issues", "notes", "warnings"]) if (Array.isArray(parsed[key])) out[key] = listSummary(parsed[key]);
			for (const key of ["next", "judged", "durationSec", "engine", "provider", "warm", "totalS", "compileS"]) if (parsed[key] !== undefined && typeof parsed[key] !== "object") out[key] = parsed[key];
			if (parsed.fallback?.used === true) out.fallback = `${parsed.fallback.from ?? "?"}->${parsed.fallback.to ?? "?"} (${parsed.fallback.count ?? "?"})`;
			const remoteError = typeof parsed.remote?.error === "string" ? parsed.remote.error : (typeof parsed.fallback?.reason === "string" ? parsed.fallback.reason : null);
			if (remoteError) out.remoteError = cleanString(remoteError, 600);
		} else if (typeof body === "string") out.chars = body.length;
		const images = Array.isArray(result?.content) ? result.content.filter((part) => part?.type === "image").length : 0;
		if (images) out.images = images;
		return out;
	} catch {
		return { ok: true };
	}
}

const errorText = (error) => `${error?.code ? `${error.code}: ` : ""}${error?.message ?? String(error)}`;

/**
 * Run `run`, then journal it as a `tool` event (name, args, ms, ok, error, result summary), whether it succeeds or throws.
 * Returns its result; a thrown error is thrown again, the same object. `where` takes logEvent's fields (rootDir, slug,
 * surface, actor, now, inferred…).
 */
export async function timed({ name, args, now = Date.now, ...where }, run) {
	const start = +now();
	try {
		const result = await run();
		const { ok, error, ...summary } = summarizeResult(result);
		logEvent({ ...where, now, kind: "tool", name, args, ms: +now() - start, ok, error, result: summary });
		return result;
	} catch (error) {
		logEvent({ ...where, now, kind: "tool", name, args, ms: +now() - start, ok: false, error: errorText(error) });
		throw error;
	}
}

/** The episode's events, oldest first (the rotated file, then the current one); unreadable lines are skipped. */
export function readJournal({ rootDir, slug } = {}) {
	const file = journalFile({ rootDir, slug });
	if (!file) return [];
	const events = [];
	for (const path of [file.replace(/\.jsonl$/, ".1.jsonl"), file]) {
		if (!existsSync(path)) continue;
		for (const line of readFileSync(path, "utf8").split("\n")) {
			if (!line.trim()) continue;
			try {
				const event = JSON.parse(line);
				if (event && typeof event === "object" && typeof event.kind === "string") events.push(event);
			} catch {}
		}
	}
	return events;
}
