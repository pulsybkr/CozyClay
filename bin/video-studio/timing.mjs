// Where an episode's time went, from its journal (log/journal.jsonl): wall time, time inside tools, the long pauses
// between calls, the slowest tools and the failures grouped by tool. Written as out/timing.md and out/timing.json at
// the end of video_master; also runnable by hand: node bin/video-studio/timing.mjs <slug>.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { episodePaths } from "./episode.mjs";
import { readJournal } from "./journal.mjs";

const LONG_GAP_MS = 5 * 60_000; // a pause of 5 min or more between two events is listed
const FINISH_TOOLS = new Set(["video_render_clips", "video_subtitles", "video_master", "video_journal", "video_note", "video_export_mp4"]);

const minutes = (ms) => Math.round(ms / 6000) / 10;

/** The readable reason of a journal error: the first "text"/"message"/"error" string of a JSON receipt, else the text itself on one line. */
function errorReason(error) {
	const raw = String(error ?? "");
	const found = (v) => {
		if (!v || typeof v !== "object") return null;
		for (const k of ["text", "message", "error", "reason"]) if (typeof v[k] === "string" && v[k]) return v[k];
		for (const child of Object.values(v)) { const t = found(Array.isArray(child) ? child[0] : child); if (t) return t; }
		return null;
	};
	try { return (found(JSON.parse(raw)) ?? raw).replace(/\s+/g, " ").trim(); } catch { /* a receipt cut short in the journal */ }
	const text = raw.match(/"text"\s*:\s*"([^"]{8,})/)?.[1];
	if (text) return text;
	const keys = ["shotId", "status", "kind", "who", "prop", "mm", "frame"].map((k) => [k, raw.match(new RegExp(`"${k}"\\s*:\\s*"?([^",}\\]]+)`))?.[1]]).filter(([, v]) => v);
	return keys.length ? keys.map(([k, v]) => `${k} ${v}`).join(", ") : raw.replace(/\s+/g, " ").trim();
}

/** The timing summary of a list of journal events (pure). */
export function episodeTiming(events) {
	const timed = events.map((e) => ({ ...e, t: Date.parse(e.at) })).filter((e) => Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
	if (!timed.length) return null;
	const tools = timed.filter((e) => e.kind === "tool");
	const spanMs = timed.at(-1).t - timed[0].t;
	const toolMs = tools.reduce((s, e) => s + (Number(e.ms) || 0), 0);
	const byTool = {};
	for (const e of tools) {
		const row = (byTool[e.name] ??= { calls: 0, ms: 0, failures: 0, errors: [] });
		row.calls++; row.ms += Number(e.ms) || 0;
		if (e.ok === false) {
			row.failures++;
			const text = errorReason(e.error).slice(0, 200);
			if (text && row.errors.length < 3 && !row.errors.includes(text)) row.errors.push(text);
		}
	}
	const gaps = [];
	for (let i = 1; i < timed.length; i++) {
		const prev = timed[i - 1], end = prev.t + (prev.kind === "tool" ? Number(prev.ms) || 0 : 0), gap = timed[i].t - Math.max(prev.t, end);
		if (gap >= LONG_GAP_MS) gaps.push({ after: prev.name ?? prev.kind, before: timed[i].name ?? timed[i].kind, at: prev.at, minutes: minutes(gap) });
	}
	const hasBuild = timed.some((e) => (e.kind === "tool" && !FINISH_TOOLS.has(e.name)) || e.kind === "step" || e.kind === "save");
	const incomplete = !hasBuild;
	const warning = incomplete
		? (tools.length === 0
			? "Journal sans construction : aucun appel d'outil enregistré (seulement des phases ou notes ; l'épisode a probablement été construit par une autre voie ou avant l'activation du journal)."
			: "Journal sans construction : seuls des appels de rendu/master sont présents (la construction de l'épisode manque au journal).")
		: null;
	return {
		startedAt: timed[0].at, endedAt: timed.at(-1).at,
		totalMinutes: minutes(spanMs), toolMinutes: minutes(toolMs), toolShare: spanMs ? Math.round((100 * toolMs) / spanMs) : 0,
		calls: tools.length, failures: tools.filter((e) => e.ok === false).length,
		incomplete,
		...(warning ? { warning } : {}),
		surfaces: [...new Set(timed.map((e) => [e.surface, e.actor].filter(Boolean).join("/")).filter(Boolean))],
		tools: Object.entries(byTool).sort((a, b) => b[1].ms - a[1].ms).map(([name, r]) => ({ name, calls: r.calls, minutes: minutes(r.ms), failures: r.failures, errors: r.errors })),
		longPauses: gaps.sort((a, b) => b.minutes - a.minutes).slice(0, 8),
	};
}

/** The summary as French markdown. */
export function timingMarkdown(slug, s) {
	const lines = [`# Minutage — ${slug}`, ""];
	if (s.incomplete) {
		lines.push(`> **Attention** — ${s.warning ?? "Journal sans construction."}`, "");
	}
	lines.push(`- Du ${s.startedAt} au ${s.endedAt} : **${s.totalMinutes} min** au total, dont **${s.toolMinutes} min dans les outils (${s.toolShare} %)** ; le reste est le temps entre les appels (réflexion de l'agent, attentes).`);
	if (s.incomplete && s.calls === 0) {
		lines.push(`- Journal sans construction (phases/notes uniquement, sans appel d'outil enregistré). Voies : ${s.surfaces.join(", ") || "—"}.`);
	} else {
		lines.push(`- ${s.calls} appels d'outils, **${s.failures} en échec**. Voies : ${s.surfaces.join(", ") || "—"}.`, "",
			"| Outil | Appels | Minutes | Échecs |", "|---|---:|---:|---:|",
			...s.tools.map((t) => `| ${t.name} | ${t.calls} | ${t.minutes} | ${t.failures || ""} |`));
	}
	const failed = s.tools.filter((t) => t.failures);
	if (failed.length) lines.push("", "## Échecs", ...failed.flatMap((t) => [`- **${t.name}** (${t.failures}) :`, ...t.errors.map((e) => `  - ${e}`)]));
	if (s.longPauses.length) lines.push("", "## Longues pauses (≥ 5 min)", ...s.longPauses.map((g) => `- ${g.minutes} min après ${g.after} (${g.at}), avant ${g.before}`));
	return `${lines.join("\n")}\n`;
}

/** Writes out/timing.json and out/timing.md for the episode; returns the short summary, or null without a journal. */
export function writeEpisodeTiming({ slug, rootDir } = {}) {
	const summary = episodeTiming(readJournal({ rootDir, slug }));
	if (!summary) return null;
	const paths = episodePaths(slug, { rootDir });
	mkdirSync(paths.outDir, { recursive: true });
	const json = join(paths.outDir, "timing.json"), md = join(paths.outDir, "timing.md");
	writeFileSync(json, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
	writeFileSync(md, timingMarkdown(paths.slug, summary), "utf8");
	return { file: md, totalMinutes: summary.totalMinutes, toolMinutes: summary.toolMinutes, failures: summary.failures, incomplete: summary.incomplete, ...(summary.warning ? { warning: summary.warning } : {}) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	const slug = process.argv[2];
	if (!slug) { console.error("usage: node bin/video-studio/timing.mjs <slug>"); process.exit(1); }
	const out = writeEpisodeTiming({ slug });
	console.log(out ? `${out.file} : ${out.totalMinutes} min, ${out.toolMinutes} min d'outils, ${out.failures} échecs${out.incomplete ? ` (${out.warning})` : ""}` : "pas de journal pour cet épisode");
}
