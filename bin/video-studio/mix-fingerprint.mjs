// Fingerprint of the stems a mixcheck measured: size + short sha256 of the content, so « à jour / périmé » does not depend
// on file dates (a copy to the Modal container changes them).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";

function stemFingerprint(file) {
	return { bytes: statSync(file).size, hash: createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16) };
}

/** { voice, sfx, music } fingerprints of the stems that exist. */
export function stemFingerprints({ voice, sfx, music }) {
	const out = {};
	for (const [name, file] of [["voice", voice], ["sfx", sfx], ["music", music]]) if (file && existsSync(file)) out[name] = stemFingerprint(file);
	return out;
}

/** true when the recorded fingerprints equal the current stems'. */
export function fingerprintsMatch(recorded, current) {
	const a = Object.keys(recorded).sort(), b = Object.keys(current).sort();
	return a.length === b.length && a.every((k, i) => k === b[i] && recorded[k]?.bytes === current[k].bytes && recorded[k]?.hash === current[k].hash);
}
