// A refused or rejected shot motion kept whole next to the shot's run (motions/<shot>/refused-<time>.json): the journal
// summarises the spec and the scene past a few levels, so this is what lets a refusal be built again as it was (the
// caller's spec and scene, and what was compiled after the staging, the kept holds and rides). The last KEEP stay.
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeJsonAtomic } from "./episode-io.mjs";

const KEEP = 5;

/** Writes the record in runDir and returns its path (null when it could not be written: a refusal never fails on it). */
export function keepRefused(runDir, record) {
	try {
		const file = join(runDir, `refused-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
		writeJsonAtomic(file, { schema: "cozyclay.refused-motion.v1", at: new Date().toISOString(), ...record });
		const old = readdirSync(runDir).filter(f => /^refused-.*\.json$/.test(f)).sort();
		for (const f of old.slice(0, Math.max(0, old.length - KEEP))) rmSync(join(runDir, f), { force: true });
		return file;
	} catch {
		return null;
	}
}
