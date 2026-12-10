// Voice-vs-SFX/music masking audit (0.4s windows, default 3 dB clearance margin).
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { requirePython } from "./preflight.mjs";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";

const MIXCHECK_PY = `
import json, subprocess, sys
import numpy as np

cfg = json.loads(sys.stdin.read())
SR = 44100
margin = float(cfg["marginDb"])

def decode(path):
    p = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"], capture_output=True, check=True)
    return np.frombuffer(p.stdout, dtype=np.float32)

def db(x):
    return float(20.0 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9))

stems = {}
for k, info in cfg["stems"].items():
    stems[k] = decode(info["path"]) * float(info["vol"])

n = min(len(x) for x in stems.values()) if stems else 0
W = int(0.4 * SR)
if n < W or "voice" not in stems:
    print(json.dumps({"ok": True, "marginDb": margin, "spokenThresholdDb": None, "flags": [], "mixPeak": 0.0, "note": "Audio shorter than 0.4s or missing voice"}))
    sys.exit(0)

starts = list(range(0, n - W, W // 2))
v_levels = [db(stems["voice"][i:i + W]) for i in starts]
audible = [v for v in v_levels if v > -60.0]
speaking = (float(np.percentile(audible, 70)) - 8.0) if audible else -40.0

flags = []
segs = cfg["segments"]
fps = cfg["fps"]
for i, v in zip(starts, v_levels):
    if v < speaking:
        continue
    for k in ("sfx", "music"):
        if k not in stems:
            continue
        o = db(stems[k][i:i + W])
        if o > v - margin:
            fr = int(i / SR * fps)
            shot = next((s["shot"] for s in segs if s["startFrame"] <= fr < s["endFrame"]), "?")
            flags.append({"timeSec": round(i / SR, 2), "frame": fr, "shot": shot, "stem": k, "voiceDb": round(v, 1), "stemDb": round(o, 1), "deltaDb": round(o - v, 1)})

mix = np.zeros(n, dtype=np.float32)
for x in stems.values():
    mix += x[:n]

print(json.dumps({
    "ok": len(flags) == 0,
    "marginDb": margin,
    "spokenThresholdDb": round(speaking, 1),
    "audibleWindows": len(audible),
    "flagCount": len(flags),
    "flags": flags,
    "mixPeak": round(float(np.abs(mix).max()), 4),
}))
`;

export function runEpisodeMixcheck({ slug, marginDb = 3.0, rootDir } = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	if (!existsSync(paths.voiceWav)) throw new Error(`Voice WAV missing for "${paths.slug}" (${paths.voiceWav}).`);

	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const audio = timeline.audio ?? {};
	const stems = {
		voice: { path: paths.voiceWav, vol: Number.isFinite(Number(audio.voiceVol)) ? Number(audio.voiceVol) : 1.0 },
	};
	if (existsSync(paths.sfxWav)) {
		stems.sfx = { path: paths.sfxWav, vol: Number.isFinite(Number(audio.sfxVol)) ? Number(audio.sfxVol) : 1.0 };
	}
	const musicWav = join(paths.audioDir, "music.wav");
	if (existsSync(musicWav)) {
		stems.music = { path: musicWav, vol: Number.isFinite(Number(audio.musicVol)) ? Number(audio.musicVol) : 1.0 };
	}

	requirePython(["numpy"], { step: "mixcheck" });
	const stdout = execFileSync("python3", ["-c", MIXCHECK_PY], {
		input: JSON.stringify({
			marginDb: Number(marginDb) || 3.0,
			fps: Number(timeline.fps || 24),
			segments: (timeline.segments ?? []).map((s) => ({ shot: s.shot, startFrame: s.startFrame, endFrame: s.endFrame })),
			stems,
		}),
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
		timeout: execTimeoutMs(60_000),
	});
	const report = { slug: paths.slug, ...JSON.parse(stdout.trim()) };
	const reportFile = join(paths.outDir, "mixcheck.json");
	writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, "utf8");
	return { ...report, reportFile };
}
