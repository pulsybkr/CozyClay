// The episode journal read back as a report (out/journal.md), in French: summary of the time spent, where the agent
// struggled, the decisions, then the timeline. journalReport is pure (events in, Markdown out); writeJournalReport reads
// the episode's journal and writes the file. Works on a journal of MCP calls alone as on one with Studio and director events.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { episodePaths } from "./episode.mjs";
import { readJournal } from "./journal.mjs";

const GAP_MS = 5 * 60_000;
const SESSION_GAP_MS = 30 * 60_000;
const LOOP_RUN = 3;

/** "850 ms", "4,2 s", "3 min 12 s", "1 h 05 min". */
export function formatDuration(ms) {
	const n = Math.max(0, Math.round(Number(ms) || 0));
	if (n < 1000) return `${n} ms`;
	if (n < 60_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "").replace(".", ",")} s`;
	const sec = Math.round(n / 1000);
	if (sec < 3600) return sec % 60 ? `${Math.floor(sec / 60)} min ${sec % 60} s` : `${sec / 60} min`;
	return `${Math.floor(sec / 3600)} h ${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")} min`;
}

const endOf = (e) => Date.parse(e.at);
const startOf = (e) => endOf(e) - (Number.isFinite(e.ms) ? e.ms : 0);
const pct = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)} %` : "—");
const short = (s, n = 90) => {
	const t = String(s ?? "").replace(/\s+/g, " ").trim();
	return t.length > n ? `${t.slice(0, n)}…` : t;
};
const cell = (s) => String(s ?? "").replace(/\|/g, "\\|");
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => " --- ").join("|")}|`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)];
const sumMs = (list) => list.reduce((n, e) => n + (Number.isFinite(e.ms) ? e.ms : 0), 0);
const groupBy = (list, keyOf) => {
	const map = new Map();
	for (const item of list) {
		const key = keyOf(item);
		if (!map.has(key)) map.set(key, []);
		map.get(key).push(item);
	}
	return map;
};
const mostFrequent = (values) => [...groupBy(values, (v) => v)].sort((a, b) => b[1].length - a[1].length)[0]?.[0];

/** What one event did, in a few words. */
function whatOf(e) {
	const r = e.result ?? {};
	switch (e.kind) {
		case "tool": {
			if (e.ok === false) return [e.name, `échec : ${short(e.error, 70)}`];
			const counts = ["issues", "fix", "notes", "warnings"].filter((k) => r[k]?.count).map((k) => `${k} ${r[k].count}`);
			const extras = [r.engine && r.engine !== "modal" && r.engine !== "cached" && r.engine !== "mock" ? r.engine : null, ...counts].filter(Boolean);
			return [e.name, extras.length ? `ok, ${extras.join(", ")}` : "ok"];
		}
		case "phase": return [`${e.tool ?? "?"} · ${e.name}${e.clip ? ` (${e.clip})` : ""}`, "phase"];
		case "step": return [`étape ${e.id}`, `tour ${e.fix ?? 0} : ${e.issues?.length ?? 0} défaut(s), ${e.noted?.length ?? 0} en note`];
		case "message": return [e.role === "answer" ? "réponse" : "consigne", short(e.text, 70)];
		case "note": return ["note", short(e.decision, 70)];
		case "save": return ["sauvegarde", short(Object.keys(e.changes ?? {}).join(", "), 70) || "—"];
		case "session": return ["début de séance", [e.client, e.model].filter(Boolean).join(", ") || "—"];
		default: return [e.kind, ""];
	}
}

/** Runs of LOOP_RUN+ consecutive calls of one tool with the same arguments, or LOOP_RUN+ consecutive failures of one tool. */
function loopsOf(tools) {
	const found = [];
	const scan = (same, label) => {
		for (let i = 0; i < tools.length;) {
			let j = i + 1;
			while (j < tools.length && same(tools[i], tools[j])) j += 1;
			if (j - i >= LOOP_RUN) found.push({ name: tools[i].name, count: j - i, from: tools[i], to: tools[j - 1], label });
			i = j;
		}
	};
	scan((a, b) => a.name === b.name && JSON.stringify(a.args ?? null) === JSON.stringify(b.args ?? null), "fois de suite avec les mêmes paramètres");
	scan((a, b) => a.name === b.name && a.ok === false && b.ok === false, "échecs de suite");
	return found;
}

/**
 * The report on an episode's events (oldest first, as readJournal gives them).
 * @returns {{ markdown: string, summary: string, struggles: string }}
 */
export function journalReport(events, { slug = "", timeZone } = {}) {
	const timeFmt = new Intl.DateTimeFormat("fr-FR", { timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
	const dayFmt = new Intl.DateTimeFormat("fr-FR", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
	const hhmm = (ms) => timeFmt.format(new Date(ms));
	const stamp = (ms) => `${dayFmt.format(new Date(ms))} ${hhmm(ms)}`;
	const all = events.filter((e) => e && Number.isFinite(Date.parse(e.at))).sort((a, b) => startOf(a) - startOf(b));
	const tools = all.filter((e) => e.kind === "tool");
	const steps = all.filter((e) => e.kind === "step");
	const who = (e) => `${e.surface}${e.actor ? ` · ${e.actor}` : ""}`;
	const lines = [`# Journal de l'épisode ${slug}`.trim(), ""];
	if (!all.length) {
		const empty = "Le journal est vide : aucun appel n'a encore été enregistré pour cet épisode.";
		return { markdown: `${lines.join("\n")}${empty}\n`, summary: empty, struggles: "" };
	}

	// 1. Summary
	const first = startOf(all[0]), last = Math.max(...all.map(endOf));
	const failures = tools.filter((e) => e.ok === false).length;
	const summary = [
		`- Du ${stamp(first)} au ${stamp(last)} : ${formatDuration(last - first)} écoulées.`,
		`- ${tools.length} appel(s) d'outils, ${failures} en échec, ${formatDuration(sumMs(tools))} passées dans les outils.`,
		...(steps.length ? [`- ${steps.length} tour(s) du réalisateur, ${formatDuration(sumMs(steps))} au total.`] : []),
	];
	lines.push("## Résumé", "", ...summary, "");
	lines.push("### Par surface", "", ...table(["Surface", "Appels", "Temps en outils", "Tours", "Temps des tours"],
		[...groupBy(all, (e) => e.surface)].map(([surface, list]) => {
			const t = list.filter((e) => e.kind === "tool"), s = list.filter((e) => e.kind === "step");
			return [surface, t.length, formatDuration(sumMs(t)), s.length, formatDuration(sumMs(s))];
		})), "");
	lines.push("### Par acteur", "", ...table(["Acteur", "Surface", "Appels", "Temps en outils"],
		[...groupBy(tools, who)].map(([, list]) => [list[0].actor ?? "inconnu", list[0].surface, list.length, formatDuration(sumMs(list))])), "");
	const byTool = [...groupBy(tools, (e) => e.name)].map(([name, list]) => ({ name, list, total: sumMs(list), longest: Math.max(...list.map((e) => e.ms ?? 0)), failed: list.filter((e) => e.ok === false) }));
	lines.push("### Par outil", "", ...table(["Outil", "Appels", "Échecs", "Total", "Plus long"],
		byTool.sort((a, b) => b.total - a.total).map((t) => [t.name, t.list.length, t.failed.length, formatDuration(t.total), formatDuration(t.longest)])), "");
	const byStep = [...groupBy(steps, (e) => e.id)].map(([id, list]) => {
		const total = sumMs(list);
		const inTools = sumMs(tools.filter((t) => t.surface !== "mcp" && list.some((s) => startOf(t) >= startOf(s) && endOf(t) <= endOf(s))));
		return { id, list, total, inTools, fixes: Math.max(...list.map((e) => e.fix ?? 0)), noted: [...new Set(list.flatMap((e) => e.noted ?? []))] };
	});
	if (byStep.length) {
		lines.push("### Par étape du réalisateur", "", ...table(["Étape", "Tours", "Total", "Part des outils", "Part de l'agent"],
			byStep.map((s) => [s.id, s.list.length, formatDuration(s.total), pct(s.inTools, s.total), pct(s.total - s.inTools, s.total)])), "");
	}
	// The long tools' phases (render-clips.mjs, master.mjs): time per phase, the longest clip. A GPU share's figures ("GPU : …")
	// ran inside the Modal run and in parallel: shown, never added to a total.
	const phases = all.filter((e) => e.kind === "phase"), counted = phases.filter((e) => !String(e.name).startsWith("GPU : "));
	if (phases.length) {
		lines.push("### Phases des outils longs", "", ...table(["Outil", "Phase", "Fois", "Total", "Plus longue"],
			[...groupBy(phases, (e) => `${e.tool}\u0000${e.name}`)].map(([, list]) => [list[0].tool, list[0].name, list.length, formatDuration(sumMs(list)), formatDuration(Math.max(...list.map((e) => e.ms ?? 0)))])), "");
		// one clip of one render: its phases follow each other (a clip rendered again later is another run)
		const runs = [];
		for (const e of counted.filter((p) => p.tool === "video_render_clips" && p.clip)) if (runs.at(-1)?.clip === e.clip) runs.at(-1).parts.push(e); else runs.push({ clip: e.clip, parts: [e] });
		const clip = runs.map((run) => ({ ...run, total: sumMs(run.parts) })).sort((a, b) => b.total - a.total)[0];
		const share = phases.filter((e) => e.name === "GPU : part entière, démarrage compris").sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0))[0];
		if (clip) lines.push(`Clip le plus long : ${clip.clip}, ${formatDuration(clip.total)} (${clip.parts.map((e) => `${e.name} ${formatDuration(e.ms)}`).join(", ")}).`, "");
		if (share) lines.push(`Part GPU la plus longue : ${share.clip}, ${formatDuration(share.ms)}.`, "");
	}
	const render = [...tools, ...counted].filter((e) => (e.kind === "tool" && e.name === "video_render_clips" && e.ok !== false) || (e.kind === "phase" && e.tool === "video_render_clips"));
	const renderMs = sumMs(render.some((e) => e.kind === "tool") ? render.filter((e) => e.kind === "tool") : render);
	const videoSec = [...tools].reverse().find((e) => e.name === "video_plan" && Number.isFinite(e.result?.durationSec))?.result.durationSec;
	if (renderMs && videoSec) lines.push(`Rendu des clips : ${formatDuration(renderMs)} pour ${formatDuration(videoSec * 1000)} de vidéo, soit ${formatDuration(renderMs / videoSec)} par seconde de vidéo.`, "");

	// 2. Where the agent struggled
	const hard = [];
	const rubric = (title, items, none) => hard.push(`### ${title}`, "", ...(items.length ? items : [none]), "");
	rubric("Étapes les plus corrigées", byStep.filter((s) => s.list.length > 1 || s.noted.length).sort((a, b) => b.list.length - a.list.length).slice(0, 5)
		.map((s) => `- ${s.id} : ${s.list.length} tour(s), ${s.fixes} correction(s)${s.noted.length ? ` ; parti en note : ${s.noted.slice(0, 3).map((n) => short(n, 80)).join(" ; ")}` : ""}.`), "- Aucune étape reprise.");
	rubric("Outils en échec", byTool.filter((t) => t.failed.length).sort((a, b) => b.failed.length - a.failed.length).slice(0, 5)
		.map((t) => `- ${t.name} : ${t.failed.length} échec(s) sur ${t.list.length}, le plus souvent « ${short(mostFrequent(t.failed.map((e) => e.error)), 140)} ».`), "- Aucun outil en échec.");
	rubric("Boucles", loopsOf(tools).map((l) => `- ${l.name} : ${l.count} ${l.label} (${hhmm(startOf(l.from))} → ${hhmm(endOf(l.to))}).`), "- Aucune boucle.");
	rubric("Appels les plus longs", [...tools].sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0)).slice(0, 5).map((e) => `- ${hhmm(startOf(e))} ${e.name} : ${formatDuration(e.ms)}${e.ok === false ? " (échec)" : ""}.`), "- Aucun appel.");
	rubric("Tours les plus longs", [...steps].sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0)).slice(0, 5).map((e) => `- ${hhmm(startOf(e))} étape ${e.id}, tour ${e.fix ?? 0} : ${formatDuration(e.ms)}.`), "- Aucun tour du réalisateur dans ce journal.");
	const gaps = [];
	for (let i = 1, end = endOf(all[0]), prev = all[0]; i < all.length; i += 1) {
		const gap = startOf(all[i]) - end;
		if (gap > GAP_MS) gaps.push(`- ${formatDuration(gap)} sans activité entre ${hhmm(end)} (après ${whatOf(prev)[0]}) et ${hhmm(startOf(all[i]))} (avant ${whatOf(all[i])[0]}).`);
		if (endOf(all[i]) >= end) [end, prev] = [endOf(all[i]), all[i]];
	}
	rubric("Temps morts de plus de 5 minutes", gaps, "- Aucun temps mort.");
	lines.push("## Où l'agent a eu du mal", "", ...hard);

	// 3. Decisions
	const decisions = all.filter((e) => e.kind === "note" || (e.kind === "message" && e.role === "answer")).map((e) => (e.kind === "note"
		? `- ${stamp(endOf(e))} · ${who(e)} · ${e.decision}${e.why ? ` — pourquoi : ${e.why}` : ""}${e.about ? ` (sur : ${e.about})` : ""}`
		: `- ${stamp(endOf(e))} · ${who(e)} · réponse${e.step ? ` (étape ${e.step})` : ""} : ${e.text}`));
	lines.push("## Décisions", "", ...(decisions.length ? decisions : ["- Aucune décision écrite (ni video_note, ni réponse de fin de tour)."]), "");

	// 4. Timeline, by session: a session event or a pause of 30 minutes opens a new one
	lines.push("## Chronologie", "");
	let session = 0;
	for (let i = 0; i < all.length; i += 1) {
		const e = all[i];
		if (i === 0 || e.kind === "session" || startOf(e) - endOf(all[i - 1]) > SESSION_GAP_MS) {
			session += 1;
			lines.push(`${session > 1 ? "\n" : ""}### Séance ${session} — ${stamp(startOf(e))}${e.kind === "session" ? ` (${who(e)})` : ""}`, "");
		}
		const [what, result] = whatOf(e);
		const ms = Number.isFinite(e.ms) ? ` · ${formatDuration(e.ms)}` : "";
		lines.push(`- ${hhmm(startOf(e))} · ${who(e)} · ${what}${ms} · ${result}${e.inferred ? " · (épisode déduit)" : ""}`);
	}
	const struggles = hard.join("\n").trim();
	return { markdown: `${lines.join("\n")}\n`, summary: summary.join("\n"), struggles };
}

/** Write episodes/<slug>/out/journal.md from the episode's journal; returns the report and the file's path. */
export function writeJournalReport({ rootDir, slug, timeZone } = {}) {
	const paths = episodePaths(slug, { rootDir });
	if (!existsSync(paths.episodeFile)) throw Object.assign(new Error(`L'épisode « ${paths.slug} » n'existe pas : aucun journal à lire.`), { code: "EPISODE_NOT_FOUND" });
	const events = readJournal({ rootDir, slug: paths.slug });
	const report = journalReport(events, { slug: paths.slug, timeZone });
	mkdirSync(paths.outDir, { recursive: true });
	const file = join(paths.outDir, "journal.md");
	writeFileSync(file, report.markdown);
	return { ...report, file, events: events.length };
}
