// Voice-vs-SFX/music masking audit (0.4s windows, default 3 dB clearance margin).
import { stemFingerprints } from "./mix-fingerprint.mjs";
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { requirePython } from "./preflight.mjs";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { resolveCue } from "./plan.mjs";
import { gestureSoundAdvice } from "./sound-advice.mjs";

const DEFAULT_GAIN = { event: 0.18, ambience: 0.06, music: 0.06 };
const comma = (n) => String(n).replace(".", ",");
const clipDur = (raw) => (Array.isArray(raw) ? Number(raw[1]) || 1.5 : raw && typeof raw === "object" ? Number(raw.duration ?? raw.seconds) || 1.5 : 1.5);
const eventGain = (ev) => {
	if (Array.isArray(ev)) return Number.isFinite(Number(ev[2])) ? Number(ev[2]) : DEFAULT_GAIN.event;
	if (ev?.gain != null && Number.isFinite(Number(ev.gain))) return Number(ev.gain);
	if (ev?.gainDb != null && Number.isFinite(Number(ev.gainDb))) return Math.pow(10, Number(ev.gainDb) / 20);
	return DEFAULT_GAIN.event;
};
const eventAt = (ev) => (Array.isArray(ev) ? ev[0] : ev.at ?? (ev.atWord != null ? `w:${Number(ev.atWord)}` : ev.time != null ? `s:${Number(ev.time)}` : ev.atSec != null ? `s:${Number(ev.atSec)}` : ev.frame != null ? `f:${Number(ev.frame)}` : 0));
const suggestedGainFor = (gain, excessDb) => {
	if (!Number.isFinite(gain) || gain <= 0) return null;
	const factor = Math.min(0.7, Math.pow(10, -Math.max(1.5, excessDb + 1.0) / 20));
	return Number(Math.max(0.01, gain * factor).toFixed(3));
};

/**
 * Build actionable fix lines, structured suggestions, and a concise summary for a failing mixcheck (`flags.length > 0`).
 * Maps each flagged spoken window back to overlapping `episode.sound` entries (events, set ambiences, music).
 */
export function describeMixFailures({ flags = [], marginDb = 3.0, sound = {}, timeline = {}, words = [] } = {}) {
	if (!flags.length) return null;
	const fps = Number(timeline?.fps || 24);
	const shotStarts = {}, shotToSet = {};
	for (const seg of timeline?.segments ?? []) {
		if (!Object.hasOwn(shotStarts, seg.shot)) shotStarts[seg.shot] = seg.startFrame;
		if (seg.shot && seg.set && !shotToSet[seg.shot]) shotToSet[seg.shot] = seg.set;
	}
	for (const sh of timeline?.shots ?? []) if (sh.id && sh.set && !shotToSet[sh.id]) shotToSet[sh.id] = sh.set;
	const safeCue = (cue) => { try { return resolveCue(cue, words, { fps, prevFrame: 0, lead: 0, shotStarts }); } catch { return null; } };
	const clips = sound?.clips && typeof sound.clips === "object" ? sound.clips : {};
	const events = (Array.isArray(sound?.events) ? sound.events : []).map((ev, index) => {
		const clip = String(Array.isArray(ev) ? ev[1] : ev?.clip ?? "");
		const at = eventAt(ev), startF = safeCue(at);
		const until = Array.isArray(ev) ? ev[4] : ev?.until;
		const endF = until != null ? safeCue(until) : null;
		const startSec = startF != null ? startF / fps : null;
		const endSec = startSec == null ? null : (endF != null && endF > startF ? endF / fps : startSec + clipDur(clips[clip]));
		return { index, clip, at, gain: eventGain(ev), startSec, endSec };
	});
	const ambiences = sound?.ambiences && typeof sound.ambiences === "object" ? sound.ambiences : {};
	const buckets = new Map();
	const addHit = (key, meta, flag, excessDb) => {
		const row = buckets.get(key) ?? buckets.set(key, { ...meta, shots: new Set(), times: [], maxExcessDb: -Infinity }).get(key);
		if (flag.shot) row.shots.add(flag.shot);
		if (row.times.length < 4) row.times.push(flag.timeSec);
		if (excessDb > row.maxExcessDb) row.maxExcessDb = excessDb;
	};
	for (const f of flags) {
		const excessDb = Number(((Number(f.deltaDb) || 0) + Number(marginDb || 3)).toFixed(1));
		if (f.stem === "music") {
			const m = sound?.music && typeof sound.music === "object" ? sound.music : null;
			const gain = m && Number.isFinite(Number(m.gain)) ? Number(m.gain) : (m?.clip ? DEFAULT_GAIN.music : null);
			addHit("music", { stem: "music", target: "sound.music", clip: m?.clip ?? null, at: null, currentGain: gain }, f, excessDb);
			continue;
		}
		const hits = events.filter((e) => e.startSec != null && e.startSec <= f.timeSec + 0.45 && e.endSec >= f.timeSec - 0.1);
		for (const e of hits) addHit(`ev:${e.index}`, { stem: "sfx", target: `sound.events[${e.index}]`, clip: e.clip, at: e.at, currentGain: e.gain }, f, excessDb);
		if (!hits.length) {
			const setId = shotToSet[f.shot], amb = setId ? ambiences[setId] : null;
			const ambClip = typeof amb === "string" ? amb : amb?.clip ?? null;
			if (ambClip) {
				const ambGain = typeof amb === "object" && Number.isFinite(Number(amb.gain)) ? Number(amb.gain) : DEFAULT_GAIN.ambience;
				addHit(`amb:${setId}`, { stem: "sfx", target: `sound.ambiences.${setId}`, clip: ambClip, at: null, currentGain: ambGain }, f, excessDb);
			} else {
				addHit(`sfx:${f.shot}`, { stem: "sfx", target: `sfx (${f.shot})`, clip: null, at: null, currentGain: null }, f, excessDb);
			}
		}
	}
	const suggestions = [...buckets.values()].map((b) => ({
		stem: b.stem,
		target: b.target,
		...(b.clip ? { clip: b.clip } : {}),
		...(b.at != null ? { at: b.at } : {}),
		...(b.currentGain != null ? { currentGain: b.currentGain, suggestedGain: suggestedGainFor(b.currentGain, b.maxExcessDb) } : {}),
		shots: [...b.shots],
		times: b.times,
		maxExcessDb: Number(b.maxExcessDb.toFixed(1)),
	}));
	const fix = suggestions.map((s) => {
		const where = `${s.shots.join("/") || "?"} (${s.times.map((t) => `${comma(t)} s`).join(", ")} ; +${comma(s.maxExcessDb)} dB au-dessus de la marge ${comma(marginDb)} dB)`;
		const what = `${s.target}${s.clip ? ` « ${s.clip} »` : ""}${s.at != null ? ` (at=${JSON.stringify(s.at)})` : ""}`;
		const action = s.suggestedGain != null ? `baisse ${what} gain ${s.currentGain} → ${s.suggestedGain}` : `baisse le gain de ${what} d'un tiers à la moitié`;
		return `${s.stem} sur ${where} : ${action}`;
	});
	const head = `${flags.length} passage${flags.length > 1 ? "s couvrent" : " couvre"} la voix (marge ${comma(marginDb)} dB)`;
	const message = `${head} — ${fix.slice(0, 3).join(" ; ")}${fix.length > 3 ? ` (+${fix.length - 3} autre(s))` : ""}`;
	const next = "Baisse uniquement les gains indiqués dans fix via video_sfx (sans dry), puis relance video_mixcheck jusqu'à ok: true avant video_master.";
	return { reason: "mix_masking", message, fix, suggestions, next };
}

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
	const { episode, paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	if (!existsSync(paths.voiceWav)) throw new Error(`Voice WAV missing for "${paths.slug}" (${paths.voiceWav}).`);

	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const words = existsSync(paths.wordsFile) ? JSON.parse(readFileSync(paths.wordsFile, "utf8")) : [];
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
	const resolvedMargin = Number(marginDb) || 3.0;
	const stdout = execFileSync("python3", ["-c", MIXCHECK_PY], {
		input: JSON.stringify({
			marginDb: resolvedMargin,
			fps: Number(timeline.fps || 24),
			segments: (timeline.segments ?? []).map((s) => ({ shot: s.shot, startFrame: s.startFrame, endFrame: s.endFrame })),
			stems,
		}),
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
		timeout: execTimeoutMs(60_000),
	});
	const parsed = JSON.parse(stdout.trim());
	const guidance = parsed.ok === false ? describeMixFailures({ flags: parsed.flags, marginDb: resolvedMargin, sound: episode?.sound ?? {}, timeline, words }) : null;
	const fingerprints = stemFingerprints({ voice: paths.voiceWav, sfx: paths.sfxWav, music: musicWav });
	const warnings = gestureSoundAdvice({ timeline, words, sound: episode?.sound ?? {} }); // advice only, never flips ok
	const report = { slug: paths.slug, ...parsed, ...(guidance ?? {}), ...(warnings.length ? { warnings } : {}), stemFingerprints: fingerprints };
	const reportFile = join(paths.outDir, "mixcheck.json");
	writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, "utf8");
	return { ...report, reportFile };
}
