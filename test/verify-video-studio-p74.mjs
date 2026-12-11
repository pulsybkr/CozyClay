#!/usr/bin/env node
// p74: the mix check survives the trip to the Modal master. out/mixcheck.json is uploaded, and « à jour / périmé » is
// judged on the stems' content fingerprints, not on file dates (a copy changes dates). No network, temp dir only.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { episodePaths } from "../bin/video-studio/episode.mjs";
import { mixStatus } from "../bin/video-studio/master.mjs";
import { stemFingerprints } from "../bin/video-studio/mix-fingerprint.mjs";
import { collectMasterInputs } from "../bin/video-studio/modal-master.mjs";

const root = mkdtempSync(join(tmpdir(), "cozyclay-p74-"));
const write = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
const stage = (rootDir, report) => {
	const paths = episodePaths("ep", { rootDir });
	write(paths.voiceWav, "voice-bytes"); write(paths.sfxWav, "sfx-bytes"); write(join(paths.audioDir, "music.wav"), "music-bytes");
	write(join(paths.outDir, "mixcheck.json"), JSON.stringify({ ok: true, flags: [], ...report(paths) }));
	return paths;
};
try {
	const a = join(root, "a"), b = join(root, "b");
	const paths = stage(a, (p) => ({ stemFingerprints: stemFingerprints({ voice: p.voiceWav, sfx: p.sfxWav, music: join(p.audioDir, "music.wav") }) }));
	assert.equal(mixStatus(paths).state, "ok");

	// 1. The Modal upload carries mixcheck.json; copy it with new dates (container): still ok, never "missing".
	const { files } = collectMasterInputs(paths);
	assert.ok(files["out/mixcheck.json"], "mixcheck.json is uploaded to Modal");
	const future = new Date(Date.now() + 3_600_000);
	const remote = episodePaths("ep", { rootDir: b });
	for (const [rel, src] of Object.entries(files)) {
		const dst = join(remote.dir, rel); mkdirSync(dirname(dst), { recursive: true }); copyFileSync(src, dst);
	}
	for (const f of [remote.voiceWav, remote.sfxWav, join(remote.audioDir, "music.wav")]) utimesSync(f, future, future);
	assert.equal(mixStatus(remote).state, "ok", "same content, newer dates: still ok");

	// 2. A stem remixed after the check is stale, with or without date change.
	writeFileSync(remote.sfxWav, "sfx-remixed");
	assert.equal(mixStatus(remote).state, "stale");
	writeFileSync(paths.sfxWav, "sfx-remixed");
	assert.equal(mixStatus(paths).state, "stale");

	// 3. Old report without fingerprints: dates decide (stem newer than the report = stale).
	const old = stage(join(root, "c"), () => ({}));
	assert.equal(mixStatus(old).state, "ok");
	const later = new Date(Date.now() + 7_200_000);
	utimesSync(old.sfxWav, later, later);
	assert.equal(mixStatus(old).state, "stale");

	// 4. Failed check keeps its alert.
	const bad = stage(join(root, "d"), (p) => ({ ok: false, flags: [{ stem: "sfx", shot: "S3", timeSec: 2.4 }], stemFingerprints: stemFingerprints({ voice: p.voiceWav, sfx: p.sfxWav, music: join(p.audioDir, "music.wav") }) }));
	const st = mixStatus(bad);
	assert.equal(st.state, "failed"); assert.match(st.where, /sfx : S3 à 2,4 s/);
	console.log("ok: verify-video-studio-p74");
} finally { rmSync(root, { recursive: true, force: true }); }
