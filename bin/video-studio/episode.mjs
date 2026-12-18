// Episode contract and storage helpers for CozyClay 3D Video Studio (episodes/<slug>/).
import { resolveTempo } from "./voice-tempo.mjs";
import { dialogueOf, dialogueScript } from "./dialogue.mjs";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { writeJsonAtomic } from "./episode-io.mjs";
import { normalizeLength } from "./length.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ASPECT_SIZES = Object.freeze({
	"9:16": Object.freeze({ width: 1080, height: 1920 }),
	"16:9": Object.freeze({ width: 1920, height: 1080 }),
});

export const DEFAULT_FPS = 24;
export const DEFAULT_LEAD_FRAMES = 2;
export const DEFAULT_TAIL_SEC = 1.5; // s held after the last word: 0.8 s read as a cut on the last syllable (vidIQ, 7 videos of 36, 18/12)

const isInside = (target, base) => {
	if (!target || !base) return false;
	const rel = relative(resolve(base), resolve(target));
	return rel === "" || (!rel.startsWith("..") && !rel.startsWith(sep));
};

function mcpCacheRoots(env = process.env) {
	const home = env.HOME || homedir();
	const cacheBase = env.XDG_CACHE_HOME || env.LOCALAPPDATA || join(home, ".cache");
	return [
		join(cacheBase, "cozyclay", "mcp-runtime"),
		...(env.COZYCLAY_MCP_RUNTIME_DIR ? [env.COZYCLAY_MCP_RUNTIME_DIR] : []),
	];
}

function isMcpRuntimeCachePath(dir, env = process.env) {
	return mcpCacheRoots(env).some((root) => isInside(dir, root));
}

function isCacheOrPackageRoot(dir, env = process.env) {
	if (isMcpRuntimeCachePath(dir, env)) return true;
	const norm = resolve(dir).split(sep);
	return norm.includes("node_modules") || (norm.includes(".npm") && norm.includes("_npx"));
}

export function resolveDefaultRootDir({ env = process.env, cwd = process.cwd(), moduleRoot = REPO_ROOT } = {}) {
	if (env.COZYCLAY_PROJECT_ROOT?.trim() && !isCacheOrPackageRoot(env.COZYCLAY_PROJECT_ROOT.trim(), env)) {
		return resolve(env.COZYCLAY_PROJECT_ROOT.trim());
	}
	if (!isCacheOrPackageRoot(moduleRoot, env) && existsSync(join(moduleRoot, ".git"))) {
		return resolve(moduleRoot);
	}
	const resolvedCwd = resolve(cwd);
	if (!isCacheOrPackageRoot(resolvedCwd, env) && resolvedCwd !== dirname(resolvedCwd)) {
		return resolvedCwd;
	}
	const home = env.HOME || homedir();
	const dataBase = env.XDG_DATA_HOME || join(home, ".local", "share");
	return join(dataBase, "cozyclay");
}

export function defaultEpisodesRoot(rootDir, { env = process.env, cwd = process.cwd() } = {}) {
	if (rootDir === undefined || rootDir === null || rootDir === "") {
		if (env.COZYCLAY_EPISODES_ROOT?.trim()) return resolve(env.COZYCLAY_EPISODES_ROOT.trim());
		return join(resolveDefaultRootDir({ env, cwd }), "episodes");
	}
	return join(resolve(rootDir), "episodes");
}

export function validateSlug(slug) {
	const clean = typeof slug === "string" ? slug.trim().toLowerCase() : "";
	if (!SLUG_RE.test(clean)) {
		throw new Error(`Invalid episode slug "${slug}" (use 1-64 lowercase letters, digits, - or _).`);
	}
	return clean;
}

export function normalizeAspect(aspect = "9:16") {
	const clean = String(aspect ?? "9:16").trim();
	if (!Object.hasOwn(ASPECT_SIZES, clean)) {
		throw new Error(`Unsupported aspect "${aspect}" (expected "9:16" or "16:9").`);
	}
	return clean;
}

export function aspectDimensions(aspect = "9:16") {
	return ASPECT_SIZES[normalizeAspect(aspect)];
}

/** The final clips' sizes over the format's own (1080 on the short side): 2k = 1440, 4k = 2160. */
export const RESOLUTIONS = Object.freeze({ "1080p": 1, "2k": 4 / 3, "4k": 2 });

/** The final clips' resolution: the one asked, else COZYCLAY_FINAL_RESOLUTION, else 1080p. */
export function finalResolution(asked = null, env = process.env) {
	const value = String(asked || env.COZYCLAY_FINAL_RESOLUTION || "1080p").trim().toLowerCase();
	if (!Object.hasOwn(RESOLUTIONS, value)) throw new Error(`Unsupported resolution "${asked ?? value}" (expected ${Object.keys(RESOLUTIONS).join(", ")}).`);
	return value;
}

export function episodePaths(slug, { rootDir } = {}) {
	const safe = validateSlug(slug);
	const dir = join(defaultEpisodesRoot(rootDir), safe);
	const outDir = join(dir, "out");
	return {
		slug: safe,
		dir,
		episodeFile: join(dir, "episode.json"),
		wordsFile: join(dir, "words.json"),
		timelineFile: join(dir, "timeline.json"),
		projectFile: join(dir, "project.cclayproject"),
		audioDir: join(dir, "audio"),
		voiceWav: join(dir, "audio", "voice.wav"),
		voiceRawMp3: join(dir, "audio", "voice_raw.mp3"),
		voiceMetaFile: join(dir, "audio", "voice_meta.json"),
		sfxWav: join(dir, "audio", "sfx.wav"),
		outDir,
		stillsDir: join(outDir, "stills"),
		clipsDir: join(outDir, "clips"),
		gridsDir: join(outDir, "grids"),
		shotlistFile: join(outDir, "shotlist.md"),
		storyboardFile: join(outDir, "storyboard.jpg"),
		subtitlesFile: join(outDir, "subtitles.ass"),
		finalMp4: join(outDir, `${safe}-final.mp4`),
		reportFile: join(outDir, "report.json"),
	};
}

export function ensureEpisodeDirs(paths) {
	for (const d of [paths.dir, paths.audioDir, paths.outDir, paths.stillsDir, paths.clipsDir, paths.gridsDir]) {
		mkdirSync(d, { recursive: true });
	}
}

function normalizeScriptBeats(script) {
	if (typeof script === "string") {
		return script.split(/\n+/).map((line) => line.trim()).filter(Boolean);
	}
	if (Array.isArray(script)) {
		return script
			.map((entry) => (typeof entry === "string" ? entry : entry?.text ?? entry?.line ?? ""))
			.map((line) => String(line).trim())
			.filter(Boolean);
	}
	return [];
}

/** Strip ElevenLabs v4 inline audio tags like [whispers] or [excited] from spoken text for alignment. */
export function stripAudioTags(text) {
	// [excited] audio tags and <emphasis>, <stress>, <break time="1s"/> markup guide the voice; none is a spoken word
	return String(text ?? "").replace(/\[[^\]\n]{1,40}\]/g, " ").replace(/<\/?[a-z][a-z-]*(?:\s[^<>\n]{0,80})?\/?>/gi, "").replace(/\s+/g, " ").trim();
}

/** Tokenize script text into [{ w, p }] (word core + trailing punctuation), preserving original spelling. */
export function tokenizeScriptWords(script) {
	const spoken = stripAudioTags(normalizeScriptBeats(script).join(" "));
	if (!spoken) return [];
	const tokens = [];
	for (const raw of spoken.split(/\s+/)) {
		if (/^[.,!?;:…»"'”)\]]+$/.test(raw)) {
			if (tokens.length) tokens[tokens.length - 1].p = `${tokens[tokens.length - 1].p ?? ""}${raw}`;
			continue;
		}
		const clean = raw.replace(/^[«»"'“”([]+/, "");
		const match = /^(.+?)([.,!?;:…»"'”)\]]*)$/.exec(clean);
		const core = (match ? match[1] : clean).trim();
		const punct = match ? match[2] : "";
		if (!core) continue;
		tokens.push({ w: core, ...(punct ? { p: punct } : {}) });
	}
	return tokens;
}

export function scriptNarrationText(script) {
	return normalizeScriptBeats(script).join("\n");
}

export function createEpisode({
	rootDir,
	slug,
	title = "",
	topic = "",
	lang = "fr",
	aspect = "9:16",
	fps = DEFAULT_FPS,
	videoId = null,
	defaultSet = "main",
	voice = null,
	script = [], dialogue = null, // a dialogue.v1 script (dialogue.mjs): episode.dialogue, and the script is its lines (one text each)
	science = [],
	format = null,
	targetSec = null,
	overwrite = false,
} = {}) {
	const paths = episodePaths(slug, { rootDir });
	if (isMcpRuntimeCachePath(paths.dir)) {
		throw Object.assign(
			new Error(`Refusing to create episode "${paths.slug}" inside the ephemeral MCP runtime cache (${paths.dir}). Pass a project rootDir or set COZYCLAY_PROJECT_ROOT / COZYCLAY_EPISODES_ROOT.`),
			{ code: "UNSAFE_EPISODE_ROOT", slug: paths.slug, dir: paths.dir },
		);
	}
	// An existing episode is never emptied by accident: only overwrite: true starts it again from nothing.
	if (existsSync(paths.episodeFile) && overwrite !== true) {
		throw Object.assign(new Error(`L'épisode « ${paths.slug} » existe déjà (${paths.episodeFile}) : rien n'a été écrit. Pour le continuer, passe à video_plan { slug: "${paths.slug}" } (ou à l'étape suivante). Pour repartir de zéro, rappelle video_create_episode avec overwrite: true : episode.json sera remis à vide (plan, plans et découpage effacés).`), { code: "EPISODE_EXISTS", slug: paths.slug });
	}
	ensureEpisodeDirs(paths);
	const normAspect = normalizeAspect(aspect);
	const cleanLang = String(lang || "fr").trim().toLowerCase().slice(0, 2) === "en" ? "en" : "fr";
	const cleanFps = Number.isInteger(Number(fps)) && Number(fps) >= 12 && Number(fps) <= 60 ? Number(fps) : DEFAULT_FPS;
	const episode = {
		schema: "cozyclay.episode.v1",
		slug: paths.slug,
		title: title || topic || paths.slug,
		topic: topic || title || "",
		lang: cleanLang,
		...normalizeLength({ format, targetSec }), // "short" (default) or "long" + targetSec: length.mjs
		aspect: normAspect,
		fps: cleanFps,
		lead: DEFAULT_LEAD_FRAMES,
		tail: DEFAULT_TAIL_SEC,
		defaultSet: String(defaultSet || "main").trim() || "main",
		...(videoId ? { source: { videoId: String(videoId).trim() } } : {}),
		voice: {
			provider: "elevenlabs",
			modelId: "eleven_v4",
			voiceId: voice?.voiceId || "hugo",
			speed: voice?.speed != null && Number.isFinite(Number(voice.speed)) ? Number(voice.speed) : 1, ...resolveTempo({ tempo: voice?.tempo, targetWpm: voice?.targetWpm }), // no speed by default
		},
		script: normalizeScriptBeats(dialogueOf(dialogue) ? dialogueScript(dialogueOf(dialogue)) : script), ...(dialogueOf(dialogue) ? { dialogue: dialogueOf(dialogue) } : {}),
		science: Array.isArray(science) ? science : [],
		sets: {}, acts: [],
		shots: [],
		edit: [],
		fx: [],
		sound: { events: [], ambiences: {} },
	};
	writeJsonAtomic(paths.episodeFile, episode);
	return { episode, paths };
}

export function readEpisode(slug, { rootDir } = {}) {
	const paths = episodePaths(slug, { rootDir });
	if (!existsSync(paths.episodeFile)) throw new Error(`Episode "${paths.slug}" does not exist (${paths.episodeFile}).`);
	return { episode: JSON.parse(readFileSync(paths.episodeFile, "utf8")), paths };
}

export function writeEpisode(slug, episode, { rootDir } = {}) {
	const paths = episodePaths(slug, { rootDir });
	ensureEpisodeDirs(paths);
	writeJsonAtomic(paths.episodeFile, episode);
	return { episode, paths };
}

export function listEpisodes({ rootDir } = {}) {
	const root = defaultEpisodesRoot(rootDir);
	if (!existsSync(root)) return [];
	return readdirSync(root, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "episode.json")))
		.map((entry) => {
			const file = join(root, entry.name, "episode.json");
			try {
				const ep = JSON.parse(readFileSync(file, "utf8"));
				return {
					slug: entry.name,
					title: ep.title || entry.name,
					lang: ep.lang || "fr",
					aspect: ep.aspect || "9:16",
					videoId: ep.source?.videoId ?? null,
					hasVoice: existsSync(join(root, entry.name, "audio", "voice.wav")),
					hasTimeline: existsSync(join(root, entry.name, "timeline.json")),
				};
			} catch {
				return { slug: entry.name, title: entry.name, corrupt: true };
			}
		});
}
