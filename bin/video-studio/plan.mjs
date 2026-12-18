// Word-cued timeline compiler, pace/anti-monotony auditor, and shotlist generator.
import { existsSync, readFileSync } from "node:fs";
import { withEpisodeLockSync, writeJsonAtomic, writeTextAtomic } from "./episode-io.mjs";
import { compileFxPlan, fxShotlistLines } from "./fx-spec.mjs";
import { aspectDimensions, DEFAULT_FPS, DEFAULT_LEAD_FRAMES, DEFAULT_TAIL_SEC, ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { compileActs, renderActsMarkdown } from "./acts.mjs";
import { lengthProfile } from "./length.mjs";
import { longPaceWarnings } from "./pace-long.mjs";
import { resolveWordCue, wordsBetween } from "./plan-words.mjs";
import { kindFields } from "./shot-kind.mjs";
import { isGraphicKind, overlayDirectionWarnings, resolveOverlays } from "./overlay-cues.mjs";
import { planProps } from "./action-props.mjs";
import { planChanges, resolveChanges } from "./shot-changes.mjs";
import { resolveScreenOn } from "./screen-on.mjs";
import { planPresence } from "./presence.mjs";
import { directTimeline, directionMarkdown } from "./cinematic.mjs";
import { planStaging } from "./plan-staging.mjs";
import { planAdvice } from "./visual-advice.mjs"; // the dialogue hints and the visual warnings (dialogue.mjs, visual-advice.mjs)

/** Resolve a word/time/frame/shot cue string (or numeric seconds) into a frame index. */
export function resolveCue(cue, words = [], { fps = DEFAULT_FPS, prevFrame = 0, lead = 0, shotStarts = {}, afterFrame } = {}) {
	if (cue === null || cue === undefined || cue === "start" || cue === 0) return 0;
	if (typeof cue === "number") return Math.max(0, Math.round(cue * fps));
	const raw = String(cue).trim();
	if (!raw || raw.toLowerCase() === "start") return 0;

	if (/^s:/i.test(raw)) {
		const sec = Number(raw.slice(2));
		if (!Number.isFinite(sec)) throw new Error(`Invalid seconds cue "${cue}".`);
		return Math.max(0, Math.round(sec * fps));
	}
	if (/^f:/i.test(raw)) {
		const f = Number(raw.slice(2));
		if (!Number.isFinite(f)) throw new Error(`Invalid frame cue "${cue}".`);
		return Math.max(0, Math.round(f));
	}
	if (/^[+-]\d+$/.test(raw)) {
		return Math.max(0, prevFrame + Number(raw));
	}

	const shotMatch = /^([A-Za-z][A-Za-z0-9_-]*)([+-]\d+)?$/.exec(raw);
	if (shotMatch && Object.hasOwn(shotStarts, shotMatch[1])) {
		const delta = shotMatch[2] ? Number(shotMatch[2]) : 0;
		return Math.max(0, shotStarts[shotMatch[1]] + delta);
	}

	const idxMatch = /^w:(\d+)([+-]\d+)?$/i.exec(raw);
	if (idxMatch) {
		const idx = Number(idxMatch[1]);
		const delta = idxMatch[2] ? Number(idxMatch[2]) : 0;
		const hit = words[idx];
		if (!hit) throw new Error(`Word index cue "${cue}" out of range (0..${Math.max(0, words.length - 1)}).`);
		return Math.max(0, Math.round(hit.fs) - lead + delta);
	}

	const wordMatch = /^([^#+-]+?)(?:#(\d+))?([+-]\d+)?$/.exec(raw);
	if (wordMatch) {
		const explicitOcc = wordMatch[2] ? Number(wordMatch[2]) : null;
		const delta = wordMatch[3] ? Number(wordMatch[3]) : 0;
		const minAfter = afterFrame !== undefined ? afterFrame : (prevFrame > 0 ? prevFrame : null);
		return resolveWordCue({ cue, word: wordMatch[1], explicitOcc, delta, words, lead, afterFrame: minAfter });
	}

	throw new Error(`Unsupported cue syntax "${cue}".`);
}

function extractEntryCue(entry, fallback) {
	if (entry?.at !== undefined && entry?.at !== null && entry?.at !== "") return entry.at;
	if (entry?.atWord !== undefined && entry?.atWord !== null) return Number(entry.atWord) === 0 ? "start" : `w:${Number(entry.atWord)}`;
	if (entry?.time !== undefined && entry?.time !== null) return `s:${Number(entry.time)}`;
	if (entry?.atSec !== undefined && entry?.atSec !== null) return `s:${Number(entry.atSec)}`;
	if (entry?.frame !== undefined && entry?.frame !== null) return `f:${Number(entry.frame)}`;
	return fallback;
}

/** Audit pacing and anti-monotony rules on compiled timeline segments. */
export function auditPace(segments, { fps = DEFAULT_FPS, profile = null, acts = [] } = {}) {
	const count = segments.length;
	const totalFrames = count ? segments[count - 1].endFrame : 0;
	const totalDurationSec = Number((totalFrames / fps).toFixed(3));
	const avgShotSec = count ? Number((totalDurationSec / count).toFixed(2)) : 0;
	const cutsPerMin = totalDurationSec > 0 ? Number(((count / totalDurationSec) * 60).toFixed(1)) : 0;

	const openingSec = profile?.long ? profile.openingSec : 15;
	const openWindow = Math.min(openingSec, totalDurationSec);
	const openingCuts = segments.filter((seg) => seg.startSec < openingSec).length;
	const openingCutsPerMin = openWindow > 0 ? Number(((openingCuts / openWindow) * 60).toFixed(1)) : 0;

	const longShots = segments.filter((seg) => seg.durationSec > 4.0).map((seg) => ({
		segment: seg.id, shot: seg.shot, durationSec: seg.durationSec,
	}));
	const monotony = [];
	for (let i = 1; i < segments.length; i += 1) {
		const a = segments[i - 1];
		const b = segments[i];
		if (a.set === b.set && a.size && b.size && a.view && b.view && a.size === b.size && a.view === b.view) {
			monotony.push({ prev: a.id, next: b.id, set: a.set, size: a.size, view: a.view });
		}
	}

	if (profile?.long) {
		const { warnings, medianShotSec } = longPaceWarnings({ segments, profile, acts, totalDurationSec, openingCutsPerMin, monotony });
		return { totalDurationSec, segmentCount: count, avgShotSec, medianShotSec, cutsPerMin, openingCutsPerMin, longShots, monotony, warnings };
	}
	const warnings = [];
	if (totalDurationSec >= 10 && openingCutsPerMin < 24) {
		warnings.push(`Opening pace is slow (${openingCutsPerMin} cuts/min in first 15s; target >= 24 cuts/min).`);
	}
	for (const l of longShots) {
		warnings.push(`Long shot ${l.segment} (${l.shot}) is ${l.durationSec.toFixed(2)}s (> 4.0s).`);
	}
	for (const m of monotony) {
		warnings.push(`Consecutive identical framing ${m.prev} -> ${m.next} (${m.set}: ${m.size}/${m.view}).`);
	}

	return { totalDurationSec, segmentCount: count, avgShotSec, cutsPerMin, openingCutsPerMin, longShots, monotony, warnings };
}

function renderShotlistMarkdown(timeline) {
	const lines = [
		`# Shotlist — ${timeline.title} (\`${timeline.slug}\`)`, "",
		`- Format: \`${timeline.aspect}\` (${timeline.width}×${timeline.height} @ ${timeline.fps} fps) — **${timeline.durationSec.toFixed(2)}s** (${timeline.totalFrames} frames)`,
		`- Segments: **${timeline.segments.length}** | Unique 3D shots: **${timeline.shots.length}** | Avg: **${timeline.pace.avgShotSec}s** (${timeline.pace.cutsPerMin} cuts/min, opening ${timeline.pace.openingCutsPerMin} cuts/min)`, "",
		...renderActsMarkdown(timeline.acts),
		"| # | Shot | Set | Time | Dur | Framing | Cue | Spoken Words |",
		"|---|---|---|---|---|---|---|---|",
		...timeline.segments.map((seg) => {
			const framing = [seg.size, seg.view, seg.move, seg.reverse ? "REV" : null, seg.look].filter(Boolean).join(" · ") || "—";
			const spoken = seg.subtitleText.replace(/\|/g, "\\|") || "*(silent/tail)*";
			return `| ${seg.id} | ${seg.shot} | ${seg.set} | ${seg.startSec.toFixed(2)}–${seg.endSec.toFixed(2)}s | ${seg.durationSec.toFixed(2)}s | ${framing} | \`${seg.cue}\` | ${spoken} |`;
		}),
	];
	lines.push(...directionMarkdown(timeline), ...fxShotlistLines(timeline));
	if (timeline.pace.warnings.length) {
		lines.push("", "## Pace & Framing Warnings", "", ...timeline.pace.warnings.map((w) => `- ⚠ ${w}`));
	}
	return `${lines.join("\n")}\n`;
}

export function planEpisode({ slug, rootDir, cinematic } = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	return withEpisodeLockSync(paths, () => {
		const { episode } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	const fps = Number(episode.fps || DEFAULT_FPS);
	const defaultLead = Number.isFinite(Number(episode.lead)) ? Number(episode.lead) : DEFAULT_LEAD_FRAMES;
	const tailSec = Number.isFinite(Number(episode.tail)) ? Number(episode.tail) : DEFAULT_TAIL_SEC;
	const { width, height } = aspectDimensions(episode.aspect || "9:16");

	const words = existsSync(paths.wordsFile) ? JSON.parse(readFileSync(paths.wordsFile, "utf8")) : [];
	const voiceMeta = existsSync(paths.voiceMetaFile) ? JSON.parse(readFileSync(paths.voiceMetaFile, "utf8")) : null;
	const voiceDurationSec = Number(voiceMeta?.durationSec) || (words.length ? Number(words[words.length - 1].e) : 0);

	const shotMap = new Map();
	for (const s of Array.isArray(episode.shots) ? episode.shots : []) {
		if (s?.id) shotMap.set(String(s.id), s);
	}

	let rawEdit = Array.isArray(episode.edit) ? episode.edit : [];
	if (!rawEdit.length && shotMap.size > 0) {
		const ids = [...shotMap.keys()];
		const span = Math.max(ids.length * 2.0, voiceDurationSec || ids.length * 2.5);
		const step = span / ids.length;
		rawEdit = ids.map((id, idx) => ({ at: idx === 0 ? "start" : `s:${(idx * step).toFixed(2)}`, shot: id }));
	}
	if (!rawEdit.length) {
		throw new Error(`Episode "${paths.slug}" has no edit cues or shots to plan.`);
	}

	const resolved = [];
	const shotStarts = {};
	let prevFrame = 0;
	for (let i = 0; i < rawEdit.length; i += 1) {
		const entry = rawEdit[i];
		const shotId = String(entry?.shot ?? `S${i + 1}`);
		const entryLead = Number.isFinite(Number(entry?.lead)) ? Number(entry.lead) : (i === 0 ? 0 : defaultLead);
		const cueVal = extractEntryCue(entry, i === 0 ? "start" : "+48");
		const startFrame = resolveCue(cueVal, words, { fps, prevFrame, lead: entryLead, shotStarts, afterFrame: i > 0 ? prevFrame : null });
		if (i > 0 && startFrame <= prevFrame) {
			throw new Error(`Non-monotonic cue on edit[${i}] (${shotId}, at="${cueVal}"): frame ${startFrame} <= previous ${prevFrame}.`);
		}
		if (!Object.hasOwn(shotStarts, shotId)) shotStarts[shotId] = startFrame;
		prevFrame = startFrame;
		resolved.push({ entry, shotId, startFrame, cueLabel: String(cueVal) });
	}

	const lastStart = resolved[resolved.length - 1].startFrame;
	const audioEndFrames = Math.round((voiceDurationSec + tailSec) * fps);
	const totalFrames = Math.max(audioEndFrames, lastStart + Math.round(1.5 * fps));
	const durationSec = Number((totalFrames / fps).toFixed(3));

	const segments = resolved.map((item, idx) => {
		const endFrame = idx + 1 < resolved.length ? resolved[idx + 1].startFrame : totalFrames;
		const durationFrames = Math.max(1, endFrame - item.startFrame);
		const def = shotMap.get(item.shotId) ?? {};
		const startSec = Number((item.startFrame / fps).toFixed(3));
		const endSec = Number((endFrame / fps).toFixed(3));
		const segWords = wordsBetween(words, item.startFrame, endFrame);
		const fromSec = Number.isFinite(Number(item.entry.from)) ? Number(item.entry.from) : 0;
		const toSec = Number.isFinite(Number(item.entry.to)) ? Number(item.entry.to) : Number((fromSec + durationFrames / fps).toFixed(3));
		return {
			index: idx,
			id: `seg${String(idx + 1).padStart(2, "0")}`,
			shot: item.shotId,
			set: String(item.entry.set ?? def.set ?? episode.defaultSet ?? "main"),
			size: item.entry.size ?? def.size ?? null,
			view: item.entry.view ?? def.view ?? null,
			kind: item.entry.kind ?? def.kind ?? null, // "schematic" | "title": drawn by the overlay layer, no 3D clip
			move: item.entry.move ?? def.move ?? null,
			cue: item.cueLabel,
			startFrame: item.startFrame,
			endFrame,
			durationFrames,
			startSec,
			endSec,
			durationSec: Number((durationFrames / fps).toFixed(3)),
			reverse: item.entry.reverse === true,
			look: item.entry.look ?? null,
			fromSec,
			toSec,
			words: segWords.map((w) => w.i),
			subtitleText: segWords.map((w) => `${w.w}${w.p ?? ""}`).join(" "),
		};
	});

	const shotsById = new Map();
	for (const seg of segments) {
		if (isGraphicKind(seg.kind)) continue; // a pure-graphics shot has no 3D shot: the Studio, the stills and the clips skip it
		const def = shotMap.get(seg.shot) ?? {};
		const neededFrames = Math.max(seg.durationFrames, Math.ceil(seg.toSec * fps));
		const existing = shotsById.get(seg.shot);
		if (!existing) shotsById.set(seg.shot, {
			id: seg.shot, set: seg.set, size: seg.size, view: seg.view, move: seg.move,
			subject: def.subject ?? null, action: def.action ?? null,
			...(def.faces && typeof def.faces === "object" ? { faces: def.faces } : {}), // { <name>: "nervous > shy" }: the cast's expressions (cast-skins.mjs)
			...(def.says && typeof def.says === "object" && !Array.isArray(def.says) ? { says: def.says } : {}), // { <name>: "a quoted line" | [lines] }: who mouths which words of this shot (cast-skins.mjs)
			...planProps(def), // ["téléphone"]: the props the action takes or carries, which the built set must hold (action-props.mjs)
			...planPresence(def), // present / appears / gone per shot (presence.mjs)
			...planChanges(def), // [{ object, becomes, at? }]: a thing of the set that becomes another (shot-changes.mjs)
			...kindFields(def), // kind "broll" | "insert" + focus: shots with no character as their subject (shot-kind.mjs)
			neededFrames, neededSec: Number((neededFrames / fps).toFixed(3)), segmentIds: [seg.id],
		});
		else {
			existing.neededFrames = Math.max(existing.neededFrames, neededFrames);
			existing.neededSec = Number((existing.neededFrames / fps).toFixed(3));
			existing.segmentIds.push(seg.id);
		}
	}

	resolveChanges({ shots: [...shotsById.values()], segments, sets: episode.sets ?? {}, projectFile: paths.projectFile, resolveAt: (cue, seg) => resolveCue(cue, words, { fps, prevFrame: seg.startFrame, lead: 0, shotStarts, afterFrame: seg.startFrame - 1 }) });

	// editing effects, transitions, grades, the film finish and particle cues (fx-spec.mjs)
	const fxPlan = compileFxPlan({ episode, segments, resolved, shotMap, fps, totalFrames, resolveFrame: (cue) => resolveCue(cue, words, { fps, prevFrame: 0, lead: 0, shotStarts }) });
	for (const shot of shotsById.values()) {
		const effects = fxPlan.particles.filter((p) => p.shot === shot.id);
		if (effects.length) shot.effects = effects;
	}

	const overlays = resolveOverlays(episode.overlays, words, { fps, shotStarts, totalFrames, segments, lang: episode.lang || "fr" });
	resolveScreenOn({ overlays, segments, sets: episode.sets ?? {}, projectFile: paths.projectFile }); // overlays[].on: the object of the set (screen-on.mjs)
	const profile = lengthProfile(episode), acts = compileActs(episode.acts, segments, { fps });
	const timeline = {
		schema: "cozyclay.timeline.v1", slug: paths.slug, title: episode.title || paths.slug,
		lang: episode.lang || "fr", format: profile.format, targetSec: profile.targetSec, aspect: episode.aspect || "9:16", width, height, fps, totalFrames, durationSec,
		sets: episode.sets ?? {}, shots: [...shotsById.values()], segments, acts, fx: fxPlan.fx, transitions: fxPlan.transitions, grades: fxPlan.grades, finish: fxPlan.finish, particles: fxPlan.particles, overlays,
		audio: { voicePath: existsSync(paths.voiceWav) ? paths.voiceWav : null, voiceDurationSec: Number(voiceDurationSec.toFixed(3)), wordCount: words.length },
	};
	directTimeline(timeline, cinematic === undefined ? episode : { ...episode, cinematic }, words);
	(timeline.pace = auditPace(segments, { fps, profile, acts })).warnings.push(...fxPlan.warnings, ...overlayDirectionWarnings(overlays, episode.lang || "fr"), ...planAdvice(timeline, words, episode, paths));
	Object.assign(timeline, planStaging({ episode, segments, fx: fxPlan.fx, fps, paths }));

	if (cinematic !== undefined) writeJsonAtomic(paths.episodeFile, { ...episode, cinematic });
	writeJsonAtomic(paths.timelineFile, timeline);
	writeTextAtomic(paths.shotlistFile, renderShotlistMarkdown(timeline));
	return { timeline, paths };
	});
}
