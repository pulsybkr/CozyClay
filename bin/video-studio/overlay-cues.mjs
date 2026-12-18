// Overlay cues: the episode's `overlays` (on-screen elements placed like edit cues) resolved into frames. An entry is
// { type, at, until?, dur?, props?, position?, ...flat props }. `at` and `until` are the edit cues ("w:12", "mot#2",
// "s:4.2", "f:96", "S3+4", "+24" after the start); `dur` is seconds. Pure graphics shots (a "schematic" or "title" shot
// has no 3D clip) get their dark base from the master and their content from the overlays that cue to them.
import { stripAudioTags } from "./episode.mjs";
import { countReadableWords, minReadDurationSec, READ_WORDS_PER_SEC, safeSlice } from "./overlay-brands.mjs";
export { overlayDirectionWarnings } from "./overlay-advice.mjs";
import { POSITION_NAMES } from "./overlay-svg.mjs";
import { resolveCue } from "./plan.mjs";

const OVERLAY_TYPES = Object.freeze(["title", "chip", "dial", "gauge", "tag", "float", "marquee", "toast", "rings", "schematic", "screen", "paper"]);
/** Shot kinds drawn entirely by this layer (no 3D clip). */
const GRAPHIC_KINDS = Object.freeze(["schematic", "title", "screen", "page"]);
export const isGraphicKind = (kind) => GRAPHIC_KINDS.includes(kind);

const RESERVED = new Set(["type", "at", "atWord", "time", "atSec", "frame", "until", "dur", "props", "position", "anchor", "id", "on"]);
const DEFAULT_SEC = Object.freeze({ title: 3.2, chip: 2.5, dial: 4, gauge: 3.5, tag: 2.5, float: 1, marquee: 2.5, toast: 1.6, rings: 0.8, schematic: 5, screen: 3.5, paper: 3.5 });
const MAX_ITEMS = 60;
const TEXTLESS_VIEWS = new Set(["off", "static"]); // a switched-off or snowy tv shows no text on purpose

function entryCue(entry) {
	if (entry.at !== undefined && entry.at !== null && entry.at !== "") return entry.at;
	if (entry.atWord !== undefined && entry.atWord !== null) return `w:${Number(entry.atWord)}`;
	if (entry.time !== undefined && entry.time !== null) return `s:${Number(entry.time)}`;
	if (entry.atSec !== undefined && entry.atSec !== null) return `s:${Number(entry.atSec)}`;
	if (entry.frame !== undefined && entry.frame !== null) return `f:${Number(entry.frame)}`;
	return "start";
}

// Only a string that holds a tag is touched: stripAudioTags also trims, and a dial's suffix " jours" needs its leading space.
const AUDIO_TAG_RE = /\[[^\]\n]{1,40}\]|<\/?(?:emphasis|stress|break|prosody|speak)\b/i;
const noTags = (v) => (AUDIO_TAG_RE.test(v) ? stripAudioTags(v) : v);

function cleanProps(entry, type) {
	const limit = type === "screen" || type === "paper" ? 600 : 240;
	const flat = Object.fromEntries(Object.entries(entry).filter(([key]) => !RESERVED.has(key)));
	const props = { ...flat, ...(entry.props && typeof entry.props === "object" ? entry.props : {}) };
	for (const [key, value] of Object.entries(props)) {
		if (typeof value === "string") props[key] = safeSlice(noTags(value), limit); // [excited] voice tags are never on screen
	}
	if (Array.isArray(props.lines)) props.lines = props.lines.slice(0, MAX_ITEMS).map((l) => safeSlice(typeof l === "string" ? noTags(l) : l, limit));
	if (Array.isArray(props.items)) {
		props.items = props.items.slice(0, MAX_ITEMS).filter((item) => item && typeof item === "object").map((item) => {
			const clean = { ...item };
			for (const [k, v] of Object.entries(clean)) if (typeof v === "string") clean[k] = safeSlice(noTags(v), limit);
			return clean;
		});
	}
	return props;
}

/** `on`: the object of the set a screen overlay is shown on (screen-on.mjs finds it), not laid flat over the picture. */
function onTarget(entry, type, idx) {
	if (entry.on === undefined || entry.on === null) return null;
	if (type !== "screen") throw new Error(`overlays[${idx}] (${type}): "on" belongs to a screen overlay only.`);
	if (typeof entry.on !== "string" || !entry.on.trim() || entry.on.trim().length > 60) throw new Error(`overlays[${idx}] (screen): "on" must be the name or the id of an object of the set (up to 60 characters), got ${JSON.stringify(entry.on)}.`);
	return entry.on.trim();
}

/** Resolve the episode's overlay entries against the words, the shot starts and the compiled segments. */
export function resolveOverlays(raw, words, { fps, shotStarts = {}, totalFrames, segments = [], lang = "fr" }) {
	const out = [];
	(Array.isArray(raw) ? raw : []).forEach((entry, idx) => {
		if (!entry || typeof entry !== "object") throw new Error(`overlays[${idx}] must be an object.`);
		const type = String(entry.type ?? "");
		if (!OVERLAY_TYPES.includes(type)) throw new Error(`overlays[${idx}]: unknown type "${type}" (expected ${OVERLAY_TYPES.join(", ")}).`);
		const position = entry.position ?? entry.anchor ?? null;
		if (typeof position === "string" && !POSITION_NAMES.includes(position)) throw new Error(`overlays[${idx}]: unknown position "${position}" (expected ${POSITION_NAMES.join(", ")} or { x, y } fractions).`);
		const props = cleanProps(entry, type), on = onTarget(entry, type, idx);
		if ((type === "screen" || type === "paper") && countReadableWords(props) === 0 && !(type === "screen" && TEXTLESS_VIEWS.has(String(props.view)))) throw new Error(`overlays[${idx}] (${type}): no readable text, the ${type} would be empty. Fill at least one of title, text, body, subject, caption, lines[] or items[].text (the words shown on the ${type === "screen" ? "screen" : "paper"}, in the video's language).`);
		if ((type === "screen" || type === "paper") && !props.lang) props.lang = lang || "fr";
		const cue = entryCue(entry);
		const startFrame = resolveCue(cue, words, { fps, prevFrame: 0, lead: 0, shotStarts });
		const graphic = segments.find((seg) => isGraphicKind(seg.kind) && startFrame >= seg.startFrame && startFrame < seg.endFrame);
		if (on && graphic) throw new Error(`overlays[${idx}] (screen): "on" shows the screen on an object of the 3D set, but frame ${startFrame} is in ${graphic.shot} (a ${graphic.kind} shot with no 3D clip): cue it to a 3D shot.`);
		if (graphic && (type === "screen" || type === "paper") && props.full === undefined) props.full = true;
		let endFrame;
		if (entry.until !== undefined && entry.until !== null && entry.until !== "") endFrame = resolveCue(entry.until, words, { fps, prevFrame: startFrame, lead: 0, shotStarts });
		else if (Number.isFinite(Number(entry.dur)) && Number(entry.dur) > 0) endFrame = startFrame + Math.round(Number(entry.dur) * fps);
		else if (graphic && (type === "schematic" || type === "title" || type === "screen" || type === "paper")) endFrame = graphic.endFrame;
		else if (type === "screen" || type === "paper") endFrame = startFrame + Math.round(minReadDurationSec(props) * fps);
		else endFrame = startFrame + Math.round(DEFAULT_SEC[type] * fps);
		if (endFrame <= startFrame) throw new Error(`overlays[${idx}] (${type}): "until" (frame ${endFrame}) is not after its start (frame ${startFrame}).`);
		endFrame = Math.min(endFrame, Math.max(startFrame + 1, totalFrames));
		if (type === "screen" || type === "paper") {
			const minSec = minReadDurationSec(props);
			const minFrames = Math.round(minSec * fps);
			const durFrames = endFrame - startFrame;
			if (durFrames < minFrames) {
				const actualSec = (durFrames / fps).toFixed(2);
				const wordCount = countReadableWords(props);
				throw new Error(`overlays[${idx}] (${type}): duration ${actualSec}s (${durFrames} frames) is too short to read ${wordCount} words — give at least ${minSec.toFixed(2)}s (${minFrames} frames at ${READ_WORDS_PER_SEC} words/s).`);
			}
		}
		out.push({
			id: `ov${String(idx + 1).padStart(2, "0")}`, type, cue: String(cue), startFrame, endFrame, durationFrames: endFrame - startFrame,
			startSec: Number((startFrame / fps).toFixed(3)), endSec: Number((endFrame / fps).toFixed(3)),
			position, props, ...(on ? { on } : {}),
		});
	});
	return out;
}

/** Contiguous frame ranges [start, end) where something is on screen, gaps up to `joinGap` frames bridged. */
export function activeRuns(overlays, { joinGap = 6 } = {}) {
	const runs = [];
	for (const ov of [...overlays].sort((a, b) => a.startFrame - b.startFrame)) {
		const last = runs[runs.length - 1];
		if (last && ov.startFrame <= last.end + joinGap) last.end = Math.max(last.end, ov.endFrame);
		else runs.push({ start: ov.startFrame, end: ov.endFrame });
	}
	return runs;
}
