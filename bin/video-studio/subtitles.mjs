// Word-synced ASS subtitle generator for CozyClay 3D Video Studio (active-word highlight, 9:16 & 16:9 safe zones).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { aspectDimensions, ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { subtitleColourOf } from "./dialogue.mjs";

function formatAssTime(sec) {
	const s = Math.max(0, Number(sec) || 0);
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const rem = s % 60;
	const whole = Math.floor(rem);
	const cs = Math.min(99, Math.round((rem - whole) * 100));
	return `${h}:${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAss(text) {
	return String(text ?? "").replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}");
}

/** Group words into readable short chunks breaking on punctuation or max words/chars. */
export function groupSubtitleChunks(words, { maxWords = 3, maxChars = 22 } = {}) {
	const chunks = [];
	let cur = [];
	let curLen = 0;

	const flush = () => {
		if (cur.length) { chunks.push(cur); cur = []; curLen = 0; }
	};

	for (const w of Array.isArray(words) ? words : []) {
		const token = `${w.w}${w.p ?? ""}`;
		const nextLen = curLen + (cur.length ? 1 : 0) + token.length;
		const pauseGap = cur.length ? (Number(w.s) - Number(cur[cur.length - 1].e)) : 0;
		const otherVoice = cur.length && (w.speaker !== cur[0].speaker || w.kind !== cur[0].kind); // never two characters in one subtitle
		if (cur.length && (otherVoice || cur.length >= maxWords || nextLen > maxChars || pauseGap > 0.45)) {
			flush();
		}
		cur.push(w);
		curLen += (cur.length > 1 ? 1 : 0) + token.length;
		if (/[.!?;:…]$/.test(w.p ?? "")) flush();
	}
	flush();
	return chunks;
}

export function buildEpisodeSubtitles({ slug, rootDir, maxWords = null, font = "DejaVu Sans" } = {}) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.wordsFile)) {
		throw new Error(`words.json missing for "${paths.slug}". Run voice first.`);
	}
	const words = JSON.parse(readFileSync(paths.wordsFile, "utf8"));
	const aspect = episode.aspect || "9:16";
	const { width, height } = aspectDimensions(aspect);
	const isPortrait = aspect === "9:16";

	const fontSize = isPortrait ? 66 : 56;
	const marginV = isPortrait ? 340 : 88;
	const marginH = isPortrait ? 72 : 120;
	const chunks = groupSubtitleChunks(words, {
		maxWords: maxWords != null && Number.isInteger(Number(maxWords)) && Number(maxWords) > 0 ? Number(maxWords) : (isPortrait ? 3 : 6),
		maxChars: isPortrait ? 22 : 40,
	});

	const header = [
		"[Script Info]",
		`Title: ${episode.title || paths.slug}`,
		"ScriptType: v4.00+",
		`PlayResX: ${width}`,
		`PlayResY: ${height}`,
		"WrapStyle: 2",
		"ScaledBorderAndShadow: yes",
		"",
		"[V4+ Styles]",
		"Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
		`Style: Default,${font},${fontSize},&H00FFFFFF,&H0000D7FF,&H00121212,&H90000000,-1,0,0,0,100,100,0,0,1,6,3,2,${marginH},${marginH},${marginV},1`,
		"",
		"[Events]",
		"Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
	];

	const events = [];
	for (const chunk of chunks) {
		for (let activeIdx = 0; activeIdx < chunk.length; activeIdx += 1) {
			const w = chunk[activeIdx];
			const start = formatAssTime(w.s);
			const nextStart = activeIdx + 1 < chunk.length ? chunk[activeIdx + 1].s : w.e;
			const end = formatAssTime(Math.max(w.s + 0.05, nextStart));
			const base = subtitleColourOf(chunk[0], episode.dialogue, { colors: episode.subtitles?.colors });
			const line = `${base === "&H00FFFFFF&" ? "" : `{\\c${base}}`}${chunk.map((tok, idx) => {
				const text = escapeAss(`${tok.w}${tok.p ?? ""}`);
				return idx === activeIdx
					? `{\\c&H0000D7FF&\\fscx108\\fscy108}${text}{\\c${base}\\fscx100\\fscy100}`
					: text;
			}).join(" ")}`;
			events.push(`Dialogue: 0,${start},${end},Default,,0,0,0,,${line}`);
		}
	}

	writeFileSync(paths.subtitlesFile, `${[...header, ...events].join("\n")}\n`, "utf8");
	return {
		ok: true,
		slug: paths.slug,
		subtitlesFile: paths.subtitlesFile,
		aspect,
		chunkCount: chunks.length,
		eventCount: events.length,
		wordCount: words.length,
	};
}
