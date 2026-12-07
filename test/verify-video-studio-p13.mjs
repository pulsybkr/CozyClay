#!/usr/bin/env node
// Workstation preflight: a missing python3 / numpy / Pillow or an ffmpeg without libass gives a clear French message,
// checked against stub executables placed alone on an injected PATH (nothing on this machine is touched).
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkVideoTools, requireFfmpegFilters, requirePython } from "../bin/video-studio/preflight.mjs";

// a directory of executable stubs, alone on the injected PATH
const makeBin = (stubs) => {
	const dir = mkdtempSync(join(tmpdir(), "vs-preflight-"));
	for (const [name, body] of Object.entries(stubs)) {
		writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
		chmodSync(join(dir, name), 0o755);
	}
	return { dir, env: { PATH: dir } };
};
const FILTERS = (names) => `printf 'Filters:\\n${names.map((n) => ` T.. ${n} A->A x\\n`).join("")}'`;
const dirs = [];
const bin = (stubs) => { const made = makeBin(stubs); dirs.push(made.dir); return made; };

// 1. python3 that cannot import numpy: the message names the module, the step and the pip command
const noNumpy = bin({ python3: 'case "$2" in *numpy*) exit 1;; esac; exit 0' });
assert.throws(() => requirePython(["numpy"], { step: "mixcheck", env: noNumpy.env }), (error) => {
	assert.match(error.message, /numpy/);
	assert.match(error.message, /mixcheck/);
	assert.match(error.message, /python3 -m pip install numpy/);
	return true;
});
// Pillow is imported as PIL
const noPil = bin({ python3: 'case "$2" in *PIL*) exit 1;; esac; exit 0' });
assert.throws(() => requirePython(["Pillow"], { step: "storyboard", env: noPil.env }), /python3 -m pip install Pillow/);

// 2. python3 that works: no throw, and the second call does not spawn again (memoised)
const counter = join(mkdtempSync(join(tmpdir(), "vs-count-")), "calls");
dirs.push(join(counter, ".."));
const ok = bin({ python3: `echo x >> "${counter}"; exit 0` });
requirePython(["numpy"], { step: "SFX mix", env: ok.env });
const first = readFileSync(counter, "utf8").split("\n").filter(Boolean).length;
requirePython(["numpy"], { step: "SFX mix", env: ok.env });
assert.equal(readFileSync(counter, "utf8").split("\n").filter(Boolean).length, first);
// the memory is per environment: another PATH is probed again
assert.throws(() => requirePython(["numpy"], { step: "SFX mix", env: noNumpy.env }), /numpy/);

// 3. no python3 at all
const empty = bin({});
assert.throws(() => requirePython(["numpy"], { step: "mixcheck", env: empty.env }), /python3 introuvable/);

// 4. ffmpeg filters: without ass it throws, with ass it does not
const noAss = bin({ ffmpeg: FILTERS(["scale", "loudnorm"]) });
assert.throws(() => requireFfmpegFilters(["ass"], { step: "master", env: noAss.env }), /libass/);
const withAss = bin({ ffmpeg: FILTERS(["scale", "ass"]) });
requireFfmpegFilters(["ass"], { step: "master", env: withAss.env });
assert.throws(() => requireFfmpegFilters(["ass"], { step: "master", env: empty.env }), /ffmpeg introuvable/);

// 5. diagnostic: lists what is missing without throwing
const diag = checkVideoTools({ env: empty.env });
assert.equal(diag.ok, false);
assert.deepEqual(diag.missing.map((m) => m.need), ["numpy", "Pillow", "ffmpeg"]);
assert.ok(diag.missing.every((m) => m.tool && m.why && m.fix));
const good = bin({ python3: "exit 0", ffmpeg: FILTERS(["ass"]) });
assert.deepEqual(checkVideoTools({ env: good.env }), { ok: true, missing: [] });

for (const dir of dirs) if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
console.log("PASS verify-video-studio-p13: python3, numpy, Pillow and ffmpeg libass checks give clear messages");
