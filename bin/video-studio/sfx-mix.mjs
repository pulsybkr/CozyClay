// Python numpy + ffmpeg audio stem mixer for CozyClay 3D Video Studio (sfx.wav + optional music.wav): looped beds with
// crossfaded seams, one bed per run of a set, ducking under the voice (payload.voice) and a look-ahead limiter.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { requirePython } from "./preflight.mjs";

const MIX_PY = `
import json, math, subprocess, sys, wave
import numpy as np

cfg = json.loads(sys.stdin.read())
SR, FPS = cfg["sr"], cfg["fps"]
N = max(1, int(round(cfg["durationSec"] * SR)))
LOOP_XFADE = 0.5     # s, crossfade at a loop seam (capped at a third of the clip)
SET_XFADE = 0.4      # s, crossfade between two sets' beds, centred on the cut
MUSIC_FADE = 0.25    # s, music fade in/out at its edges
CEIL = 10 ** (-1.0 / 20)   # limiter ceiling, -1 dBFS
LIM_AHEAD, LIM_HOLD = 0.005, 0.05   # s: attack/look-ahead half-width, hold before release
DUCK_BED_DB, DUCK_HIT_DB = -6.0, -6.0   # under the voice: ambiences and music, then hits (6 dB: video_mixcheck wants 3 dB of clearance, 3 dB left every default mix on the limit)
DUCK_ATT, DUCK_REL, DUCK_HOLD = 0.03, 0.25, 0.15   # s

def decode(path, norm=True):
    p = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"], capture_output=True, check=True)
    x = np.frombuffer(p.stdout, dtype=np.float32).copy()
    pk = float(np.abs(x).max()) if len(x) else 0.0
    return (x / pk) if norm and pk > 1e-6 else x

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

def ramps(n):
    t = np.linspace(0.0, 1.0, n, dtype=np.float32)
    return np.sqrt(t), np.sqrt(1.0 - t)   # equal-power fade in, fade out

def loop_bed(x, n, xfade):
    # Repeat x to n samples; each seam crossfades the clip's tail into its head, so there is no jump.
    L = len(x)
    if n <= L: return x[:n].copy()
    c = min(int(xfade * SR), L // 3)
    if c < 2: return np.tile(x, int(math.ceil(n / L)))[:n].copy()
    fin, fout = ramps(c)
    period = x[:L - c].copy()
    period[:c] = x[:c] * fin + x[L - c:] * fout
    reps = int(math.ceil(max(0, n - (L - c)) / len(period)))
    return np.concatenate([x[:L - c]] + [period] * reps)[:n].copy()

def fade_edges(bed, n_in, n_out):
    if n_in > 0: bed[:n_in] *= ramps(n_in)[0]
    if n_out > 0: bed[-n_out:] *= ramps(n_out)[1]

def sliding_min(g, before, after):
    # out[i] = min(g[i - before : i + after + 1]), O(n) (van Herk / Gil-Werman blocks).
    w = before + after + 1
    a = np.concatenate([np.ones(before, g.dtype), g, np.ones(after + w, g.dtype)])
    a = a[:len(a) - len(a) % w]
    B = a.reshape(-1, w)
    R = np.minimum.accumulate(B, axis=1).ravel()
    S = np.minimum.accumulate(B[:, ::-1], axis=1)[:, ::-1].ravel()
    n = len(g)
    return np.minimum(S[:n], R[w - 1:w - 1 + n])

def limit(x):
    # Look-ahead peak limiter: the gain each sample needs, held (min) over [-hold-ahead, +ahead], then averaged over
    # +-ahead. Every averaged window contains the sample, so |out| <= CEIL; the gain falls before a peak, never clips.
    need = np.minimum(1.0, CEIL / np.maximum(np.abs(x), 1e-9)).astype(np.float32)
    if need.min() >= 1.0: return x, 0.0
    a, h = max(1, int(LIM_AHEAD * SR)), int(LIM_HOLD * SR)
    held = sliding_min(need, h + a, a)
    cs = np.concatenate([[0.0], np.cumsum(np.pad(held, a, mode="edge"), dtype=np.float64)])
    g = ((cs[2 * a + 1:] - cs[:-2 * a - 1]) / (2 * a + 1)).astype(np.float32)[:len(x)]
    return x * g, round(float(20 * np.log10(max(float(g.min()), 1e-9))), 2)

def voice_gate(v):
    # 10 ms hops: voiced where the voice is within 15 dB of its usual spoken level, held DUCK_HOLD after, 20 ms early.
    hop = int(0.01 * SR)
    m = len(v) // hop
    if m < 2: return None
    lv = 10 * np.log10(np.mean(v[:m * hop].reshape(m, hop) ** 2, axis=1) + 1e-12)
    heard = lv[lv > -50.0]
    if not len(heard): return None
    on = lv > max(-50.0, float(np.percentile(heard, 70)) - 15.0)
    on = sliding_min((~on).astype(np.float32), int(DUCK_HOLD / 0.01), 2) < 0.5
    return on, hop

def duck_gain(gate, depth_db):
    on, hop = gate
    ka, kr = math.exp(-0.01 / DUCK_ATT), math.exp(-0.01 / DUCK_REL)
    out, g = np.zeros(len(on), np.float32), 0.0
    for i, o in enumerate(on):
        tgt = depth_db if o else 0.0
        k = ka if tgt < g else kr
        g = tgt + k * (g - tgt)
        out[i] = g
    curve = np.interp(np.arange(N), np.arange(len(on)) * hop + hop / 2, out).astype(np.float32)
    return np.power(10.0, curve / 20.0).astype(np.float32)

def write_wav(path, samples):
    pcm = (np.clip(samples, -1.0, 1.0) * 32767.0).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(pcm.tobytes())

clips = {n: (synth_mock(n, info["duration"]) if info.get("mock") else decode(info["path"])) for n, info in cfg["clipFiles"].items()}
hits = np.zeros(N, dtype=np.float32)
for ev in cfg["events"]:
    x = clips.get(ev["clip"])
    if x is not None and len(x): place(hits, ev["frame"], x, ev["gain"], ev["align"], ev.get("untilFrame"))

# One bed per run of consecutive segments in the same set (sfx.mjs merges them): it plays through the run's cuts and
# crossfades only where the set changes, SET_XFADE centred on that cut.
beds = np.zeros(N, dtype=np.float32)
half = int(SET_XFADE * SR) // 2
for amb in cfg["ambiences"]:
    x = clips.get(amb["clip"])
    if x is None or not len(x): continue
    i0, i1 = max(0, int(round(amb["startFrame"] / FPS * SR))), min(N, int(round(amb["endFrame"] / FPS * SR)))
    if i1 <= i0: continue
    a0, a1 = max(0, i0 - half), min(N, i1 + half)
    bed = loop_bed(x, a1 - a0, LOOP_XFADE)
    fade_edges(bed, min(2 * half, (a1 - a0) // 2), min(2 * half, (a1 - a0) // 2))
    beds[a0:a1] += bed * float(amb["gain"])

v = cfg.get("voice")
voice = np.zeros(N, dtype=np.float32)
if v:
    vx = decode(v["path"], norm=False)[:N] * float(v.get("vol", 1.0))
    voice[:len(vx)] = vx
gate = voice_gate(voice) if v else None
if gate is not None:
    hits *= duck_gain(gate, DUCK_HIT_DB)
    beds *= duck_gain(gate, DUCK_BED_DB)
sfx, sfx_gr = limit(hits + beds)
write_wav(cfg["sfxOut"], sfx)
res = {"sfxPeak": round(float(np.abs(sfx).max()), 4), "sfxLimitDb": sfx_gr, "musicWritten": False,
       "duckedSec": round(float(gate[0].sum()) * 0.01, 2) if gate is not None else 0.0}

if cfg.get("music"):
    m = cfg["music"]
    x = clips.get(m["clip"])
    if x is not None and len(x):
        mus = np.zeros(N, dtype=np.float32)
        i0, i1 = max(0, int(round(m["startFrame"] / FPS * SR))), min(N, int(round(m["endFrame"] / FPS * SR)))
        span = i1 - i0
        if span > 0:
            bed = loop_bed(x, span, LOOP_XFADE * 2)
            f = min(int(MUSIC_FADE * SR), span // 2)
            fade_edges(bed, f, f)
            mus[i0:i1] += bed * float(m["gain"])
        if gate is not None: mus *= duck_gain(gate, DUCK_BED_DB)
        mus, _ = limit(mus)
        write_wav(cfg["musicOut"], mus)
        res["musicWritten"] = True
        res["musicPeak"] = round(float(np.abs(mus).max()), 4)

print(json.dumps(res))
`;

export function mixEpisodeStems(payload) {
	requirePython(["numpy"], { step: "SFX mix" });
	const stdout = execFileSync("python3", ["-c", MIX_PY], {
		input: JSON.stringify(payload),
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
		timeout: execTimeoutMs(180_000),
	});
	return JSON.parse(stdout.trim());
}
