// A refused or rejected shot motion kept whole next to the shot's run (motions/<shot>/refused-<time>.json): the journal
// summarises the spec and the scene past a few levels, so this is what lets a refusal be built again as it was (the
// caller's spec and scene, and what was compiled after the staging, the kept holds and rides). The last KEEP stay.
// Each carries the key of what was compiled (refusalKey): the same input sent again is answered from the kept refusal
// without compiling (the compile is deterministic: it would be refused the same way), with what to change.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeJsonAtomic } from "./episode-io.mjs";

const KEEP = 5;
const keptFiles = runDir => readdirSync(runDir).filter(f => /^refused-.*\.json$/.test(f)).sort();
/** JSON with the keys of every object in order: the same value written in another key order gives the same text. */
const canonical = v => (Array.isArray(v) ? `[${v.map(canonical).join(",")}]`
	: v && typeof v === "object" ? `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`
		: JSON.stringify(v) ?? "null");

/** The key of a compile's input (the compiled spec and scene, the drawn shapes, the bodies, the shot's action). */
export const refusalKey = input => createHash("sha256").update(canonical(input)).digest("hex");

/** Writes the record in runDir and returns its path (null when it could not be written: a refusal never fails on it). */
export function keepRefused(runDir, record) {
	try {
		const file = join(runDir, `refused-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
		writeJsonAtomic(file, { schema: "cozyclay.refused-motion.v1", at: new Date().toISOString(), ...record });
		const old = keptFiles(runDir);
		for (const f of old.slice(0, Math.max(0, old.length - KEEP))) rmSync(join(runDir, f), { force: true });
		return file;
	} catch {
		return null;
	}
}

/** The answer for an input the shot already had refused (the newest kept refusal with this key), or null. */
export function repeatedRefusal(runDir, key) {
	let files;
	try { files = keptFiles(runDir).reverse(); } catch { return null; }
	for (const f of files) {
		let rec;
		try { rec = JSON.parse(readFileSync(join(runDir, f), "utf8")); } catch { continue; }
		if (rec?.key !== key) continue;
		return { status: rec.status ?? "refused", installed: false, repeated: true, refusedFile: join(runDir, f), ...(Array.isArray(rec.refused) ? { refused: rec.refused } : {}), ...(rec.checksText ? { checksText: rec.checksText } : {}),
			text: `Same spec and scene as the refusal kept at ${rec.at} (${rec.status ?? "refused"}): nothing changed, so it was not compiled again; it would be refused the same way. Change what the refusal names before calling again (a body inside a prop: the at it gives out of the box, or sit {on}; a hand or a trunk bent: the stand point), or pass accept: true for a case you mean.\nThe refusal:\n${rec.text ?? ""}` };
	}
	return null;
}
