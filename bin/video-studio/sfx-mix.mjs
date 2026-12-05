// Python numpy + ffmpeg audio stem mixer for CozyClay 3D Video Studio (sfx.wav + optional music.wav).
import { execFileSync } from "node:child_process";

const MIX_PY = `
import json, math, subprocess, sys, wave
import numpy as np

cfg = json.loads(sys.stdin.read())
SR, FPS = cfg["sr"], cfg["fps"]
N = max(1, int(round(cfg["durationSec"] * SR)))

def decode(path):
    p = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"], capture_output=True, check=True)
    x = np.frombuffer(p.stdout, dtype=np.float32).copy()
    pk = float(np.abs(x).max()) if len(x) else 0.0
    return (x / pk) if pk > 1e-6 else x

def synth_mock(name, dur):
    n = max(1, int(round(dur * SR)))
    t = np.linspace(0, dur, n, endpoint=False, dtype=np.float32)
    freq = 180.0 + (sum(ord(c) for c in name) % 7) * 95.0
    env = np.exp(-t * (2.5 if not name.startswith("amb_") else 0.1))
    return (0.35 * np.sin(2 * math.pi * freq * t) * env).astype(np.float32)

def find_anchor(x, mode):
    if len(x) < 16: return 0
    win = max(1, int(0.01 * SR))
    sm = np.convolve(np.abs(x), np.ones(win, dtype=np.float32) / win, mode="same")
    mx = float(sm.max())
    if mx <= 1e-6: return 0
    return int(np.argmax(sm)) if mode == "peak" else int(np.argmax(sm > 0.2 * mx))

def place(buf, start_frame, x, gain, align="onset", until_frame=None):
    i = int(round(start_frame / FPS * SR)) - find_anchor(x, align)
    seg = x
    if i < 0: seg, i = seg[-i:], 0
    if until_frame is not None:
        max_len = max(0, int(round(until_frame / FPS * SR)) - i)
        seg = seg[:max_len].copy()
        fade = min(len(seg), int(0.08 * SR))
        if fade > 0: seg[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)
    end = min(len(buf), i + len(seg))
    if end > i: buf[i:end] += seg[:end - i] * float(gain)

def write_wav(path, samples):
    pcm = (np.clip(samples, -1.0, 1.0) * 32767.0).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(pcm.tobytes())

clips = {n: (synth_mock(n, info["duration"]) if info.get("mock") else decode(info["path"])) for n, info in cfg["clipFiles"].items()}
sfx = np.zeros(N, dtype=np.float32)
for ev in cfg["events"]:
    x = clips.get(ev["clip"])
    if x is not None and len(x): place(sfx, ev["frame"], x, ev["gain"], ev["align"], ev.get("untilFrame"))

xfade = int(0.15 * SR)
for amb in cfg["ambiences"]:
    x = clips.get(amb["clip"])
    if x is None or not len(x): continue
    i0, i1 = max(0, int(round(amb["startFrame"] / FPS * SR))), min(N, int(round(amb["endFrame"] / FPS * SR)))
    span = i1 - i0
    if span <= 0: continue
    bed = np.tile(x, int(math.ceil(span / len(x))))[:span].copy()
    f = min(xfade, span // 2)
    if f > 0:
        bed[:f] *= np.linspace(0.0, 1.0, f, dtype=np.float32)
        bed[-f:] *= np.linspace(1.0, 0.0, f, dtype=np.float32)
    sfx[i0:i1] += bed * float(amb["gain"])

write_wav(cfg["sfxOut"], sfx)
res = {"sfxPeak": round(float(np.abs(sfx).max()), 4), "musicWritten": False}

if cfg.get("music"):
    m = cfg["music"]
    x = clips.get(m["clip"])
    if x is not None and len(x):
        mus = np.zeros(N, dtype=np.float32)
        i0, i1 = max(0, int(round(m["startFrame"] / FPS * SR))), min(N, int(round(m["endFrame"] / FPS * SR)))
        span = i1 - i0
        if span > 0:
            bed = np.tile(x, int(math.ceil(span / len(x))))[:span].copy()
            f = min(int(0.25 * SR), span // 2)
            if f > 0:
                bed[:f] *= np.linspace(0.0, 1.0, f, dtype=np.float32)
                bed[-f:] *= np.linspace(1.0, 0.0, f, dtype=np.float32)
            mus[i0:i1] += bed * float(m["gain"])
        write_wav(cfg["musicOut"], mus)
        res["musicWritten"] = True
        res["musicPeak"] = round(float(np.abs(mus).max()), 4)

print(json.dumps(res))
`;

export function mixEpisodeStems(payload) {
	const stdout = execFileSync("python3", ["-c", MIX_PY], {
		input: JSON.stringify(payload),
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
	});
	return JSON.parse(stdout.trim());
}
