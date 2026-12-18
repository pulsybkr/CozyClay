// SFX library cache, ElevenLabs Sound Generation client, per-set ambience beds, and numpy/ffmpeg mixer.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { withEpisodeLock, writeJsonAtomic } from "./episode-io.mjs";
import { loadVideoEnv } from "./nouveau-voice.mjs";
import { resolveCue } from "./plan.mjs";
import { gestureSoundAdvice } from "./sound-advice.mjs";
import { mixEpisodeStems } from "./sfx-mix.mjs";

const SAMPLE_RATE = 44_100;
const ELEVEN_SFX_URL = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128";
// Gains when the episode gives none (clips are peak-normalised): the hand-made episodes' ranges, hits 0.1-0.25,
// beds 0.03-0.1, music 0.05-0.08. The mixer also ducks them under the voice.
const DEFAULT_GAIN = { event: 0.18, ambience: 0.06, music: 0.06 };

export function defaultSfxCacheDir(env = process.env) {
	return env?.COZYCLAY_SFX_CACHE || join(homedir(), ".cache", "cozyclay", "sfx");
}

function searchSfxDirs(env = process.env, rootDir = null) {
	const dirs = [defaultSfxCacheDir(env)];
	if (env?.COZYCLAY_SFX_DIR) {
		for (const d of String(env.COZYCLAY_SFX_DIR).split(":")) if (d.trim()) dirs.push(d.trim());
	}
	if (rootDir) dirs.push(join(rootDir, "episodes", "_library", "sfx"));
	return [...new Set(dirs)];
}

/** List available local SFX clips across cache and configured library directories. */
export function listSfxLibrary({ query = "", env = process.env, rootDir = null } = {}) {
	const needle = String(query || "").trim().toLowerCase();
	const items = [];
	const seen = new Set();
	for (const dir of searchSfxDirs(env, rootDir)) {
		if (!existsSync(dir)) continue;
		for (const f of readdirSync(dir)) {
			if (!/\.(mp3|wav|ogg|m4a)$/i.test(f)) continue;
			const stem = f.replace(/\.(mp3|wav|ogg|m4a)$/i, "");
			const name = stem.replace(/-[0-9a-f]{8}$/i, "");
			if (needle && !name.toLowerCase().includes(needle) && !stem.toLowerCase().includes(needle)) continue;
			if (seen.has(f)) continue;
			seen.add(f);
			items.push({ name, file: f, path: join(dir, f), dir });
		}
	}
	items.sort((a, b) => a.name.localeCompare(b.name));
	return items;
}

function clipHashName(name, prompt, durationSec) {
	const clean = String(name).replace(/[^a-zA-Z0-9_-]+/g, "_");
	const h = createHash("sha256").update(JSON.stringify({ name: clean, prompt, durationSec: Number(durationSec) })).digest("hex").slice(0, 8);
	return `${clean}-${h}.mp3`;
}

function findExistingClip(name, prompt, durationSec, env, rootDir) {
	const exact = clipHashName(name, prompt, durationSec);
	const dirs = searchSfxDirs(env, rootDir);
	for (const dir of dirs) {
		const p = join(dir, exact);
		if (existsSync(p)) return p;
	}
	// If no prompt was given (reusing a library clip by name), match prefix `<name>-*.mp3` or `<name>.mp3|wav`.
	if (!prompt) {
		const clean = String(name).replace(/[^a-zA-Z0-9_-]+/g, "_").toLowerCase();
		for (const dir of dirs) {
			if (!existsSync(dir)) continue;
			const hit = readdirSync(dir).find((f) => {
				const low = f.toLowerCase();
				return (low.startsWith(`${clean}-`) || low.startsWith(`${clean}.`)) && /\.(mp3|wav|ogg|m4a)$/i.test(low);
			});
			if (hit) return join(dir, hit);
		}
	}
	return null;
}

function normalizeClipSpec(name, raw) {
	if (Array.isArray(raw)) return { name, prompt: String(raw[0] || ""), duration: Math.max(0.5, Math.min(22, Number(raw[1]) || 1.5)), influence: 0.45 };
	if (raw && typeof raw === "object") {
		return {
			name,
			prompt: String(raw.prompt ?? raw.text ?? ""),
			duration: Math.max(0.5, Math.min(22, Number(raw.duration ?? raw.seconds) || 1.5)),
			influence: Number.isFinite(Number(raw.influence)) ? Number(raw.influence) : 0.45,
		};
	}
	return { name, prompt: "", duration: 1.5, influence: 0.45 };
}

function normalizeEvent(ev) {
	if (Array.isArray(ev)) return { at: ev[0], clip: String(ev[1]), gain: Number(ev[2] ?? DEFAULT_GAIN.event), align: String(ev[3] ?? "onset"), until: ev[4] ?? null };
	const at = ev.at ?? (ev.atWord != null ? `w:${Number(ev.atWord)}` : ev.time != null ? `s:${Number(ev.time)}` : ev.atSec != null ? `s:${Number(ev.atSec)}` : ev.frame != null ? `f:${Number(ev.frame)}` : 0);
	const gain = ev.gain != null && Number.isFinite(Number(ev.gain))
		? Number(ev.gain)
		: (ev.gainDb != null && Number.isFinite(Number(ev.gainDb)) ? Math.pow(10, Number(ev.gainDb) / 20) : DEFAULT_GAIN.event);
	return { at, clip: String(ev.clip), gain, align: String(ev.align ?? "onset"), until: ev.until ?? null };
}

/** One ambience bed per run of consecutive segments in the same set: it keeps playing through the run's cuts. */
function ambienceRuns(segments, rawAmb) {
	const runs = [];
	for (const seg of segments) {
		const spec = rawAmb[seg.set];
		const clip = typeof spec === "string" ? spec : spec?.clip;
		if (!clip) continue;
		const last = runs.at(-1);
		if (last && last.set === seg.set && seg.startFrame <= last.endFrame + 1) { last.endFrame = Math.max(last.endFrame, seg.endFrame); continue; }
		const gain = typeof spec === "object" && Number.isFinite(Number(spec.gain)) ? Number(spec.gain) : DEFAULT_GAIN.ambience;
		runs.push({ set: seg.set, clip, gain, startFrame: seg.startFrame, endFrame: seg.endFrame });
	}
	return runs;
}

export async function buildEpisodeSfx({
	slug,
	rootDir,
	dry = false,
	mock = false,
	env = process.env,
	fetchImpl = globalThis.fetch,
} = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);

	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const words = existsSync(paths.wordsFile) ? JSON.parse(readFileSync(paths.wordsFile, "utf8")) : [];
	const sound = episode.sound ?? {};
	const fps = Number(timeline.fps || 24);
	const shotStarts = {};
	for (const seg of timeline.segments ?? []) if (!Object.hasOwn(shotStarts, seg.shot)) shotStarts[seg.shot] = seg.startFrame;
	const cueFrame = (c) => resolveCue(c, words, { fps, prevFrame: 0, lead: 0, shotStarts });

	const clipSpecs = new Map();
	for (const [name, raw] of Object.entries(sound.clips ?? {})) clipSpecs.set(name, normalizeClipSpec(name, raw));
	const events = (Array.isArray(sound.events) ? sound.events : []).map(normalizeEvent);
	for (const ev of events) if (!clipSpecs.has(ev.clip)) clipSpecs.set(ev.clip, normalizeClipSpec(ev.clip, {}));

	const rawAmb = sound.ambiences && typeof sound.ambiences === "object" ? sound.ambiences : {};
	for (const val of Object.values(rawAmb)) {
		const clipName = typeof val === "string" ? val : val?.clip;
		if (clipName && !clipSpecs.has(clipName)) clipSpecs.set(clipName, normalizeClipSpec(clipName, {}));
	}
	if (sound.music?.clip && !clipSpecs.has(sound.music.clip)) {
		clipSpecs.set(sound.music.clip, normalizeClipSpec(sound.music.clip, {}));
	}

	const cacheDir = defaultSfxCacheDir(env);
	const resolved = {};
	const missing = [];
	for (const [name, spec] of clipSpecs.entries()) {
		const found = findExistingClip(name, spec.prompt, spec.duration, env, rootDir);
		if (found) {
			resolved[name] = { path: found, cached: true, duration: spec.duration };
		} else {
			const target = join(cacheDir, clipHashName(name, spec.prompt, spec.duration));
			resolved[name] = { path: target, cached: false, duration: spec.duration, spec };
			missing.push(spec);
		}
	}

	const warnings = gestureSoundAdvice({ timeline, words, sound }); // advice only: a gesture with no sound event in its shot
	if (dry) {
		return {
			ok: true, dry: true, slug: paths.slug, totalClips: clipSpecs.size,
			cachedCount: clipSpecs.size - missing.length,
			toGenerate: missing.map((m) => ({ name: m.name, duration: m.duration, prompt: m.prompt })),
			totalGenerateSec: Number(missing.reduce((a, b) => a + b.duration, 0).toFixed(2)),
			...(warnings.length ? { warnings } : {}),
		};
	}

	const generated = [];
	if (missing.length && !mock) {
		const { elevenlabsApiKey } = loadVideoEnv(env);
		if (!elevenlabsApiKey) throw new Error(`Missing ELEVENLABS_API_KEY in .env to generate ${missing.length} SFX clip(s): ${missing.map((m) => m.name).join(", ")}`);
		mkdirSync(cacheDir, { recursive: true });
		for (const spec of missing) {
			if (!spec.prompt) throw new Error(`SFX clip "${spec.name}" is not in the local library and has no prompt to generate.`);
			const res = await fetchImpl(ELEVEN_SFX_URL, {
				method: "POST",
				headers: { "xi-api-key": elevenlabsApiKey, "content-type": "application/json", accept: "audio/mpeg" },
				body: JSON.stringify({ text: spec.prompt, duration_seconds: spec.duration, prompt_influence: spec.influence }),
				signal: AbortSignal.timeout(90_000),
			});
			if (!res.ok) throw new Error(`ElevenLabs SFX "${spec.name}" HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
			const bytes = Buffer.from(await res.arrayBuffer());
			writeFileSync(resolved[spec.name].path, bytes);
			generated.push({ name: spec.name, duration: spec.duration, bytes: bytes.byteLength, path: resolved[spec.name].path });
		}
		const costFile = join(paths.audioDir, "sfx_cost.json");
		const history = existsSync(costFile) ? JSON.parse(readFileSync(costFile, "utf8")) : [];
		history.push({ at: new Date().toISOString(), clips: generated.map((g) => ({ name: g.name, duration: g.duration })), totalSec: Number(generated.reduce((a, b) => a + b.duration, 0).toFixed(2)) });
		writeFileSync(costFile, `${JSON.stringify(history, null, 2)}\n`, "utf8");
	}

	const clipFiles = Object.fromEntries(Object.entries(resolved).map(([name, info]) => [name, (!info.cached && mock) ? { mock: true, duration: info.duration } : { path: info.path, duration: info.duration }]));
	const resolvedEvents = events.map((ev) => ({ clip: ev.clip, gain: ev.gain, align: ev.align, frame: cueFrame(ev.at), ...(ev.until ? { untilFrame: cueFrame(ev.until) } : {}) }));
	const ambiences = ambienceRuns(timeline.segments ?? [], rawAmb);
	const musicCfg = sound.music?.clip ? {
		clip: sound.music.clip, gain: Number.isFinite(Number(sound.music.gain)) ? Number(sound.music.gain) : DEFAULT_GAIN.music,
		startFrame: sound.music.from ? cueFrame(sound.music.from) : 0, endFrame: sound.music.until ? cueFrame(sound.music.until) : timeline.totalFrames,
	} : null;

	const musicOut = join(paths.audioDir, "music.wav");
	const voice = existsSync(paths.voiceWav) ? { path: paths.voiceWav, vol: Number.isFinite(Number(timeline.audio?.voiceVol)) ? Number(timeline.audio.voiceVol) : 1.0 } : null;
	const mix = mixEpisodeStems({ sr: SAMPLE_RATE, fps, durationSec: timeline.durationSec, clipFiles, events: resolvedEvents, ambiences, music: musicCfg, voice, sfxOut: paths.sfxWav, musicOut });

	await withEpisodeLock(paths, () => {
		const latest = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
		latest.audio = {
			...(latest.audio ?? {}), sfxPath: paths.sfxWav,
			sfxVol: Number.isFinite(Number(sound.sfxVol)) ? Number(sound.sfxVol) : 1.0,
			...(mix.musicWritten ? { musicPath: musicOut, musicVol: Number.isFinite(Number(sound.musicVol)) ? Number(sound.musicVol) : 1.0 } : {}),
		};
		writeJsonAtomic(paths.timelineFile, latest);
	});
	return { ok: true, slug: paths.slug, sfxWav: paths.sfxWav, ...(mix.musicWritten ? { musicWav: musicOut } : {}), eventCount: resolvedEvents.length, ambienceSegments: ambiences.length, generatedCount: generated.length, cachedCount: clipSpecs.size - missing.length, ...(warnings.length ? { warnings } : {}), ...mix };
}
