// The MCP side of the episode journal (bin/video-studio/journal.mjs): server.mjs wraps every registered tool with
// mcpJournal.wrap, so each call lands in its episode's journal with its arguments (masked, cut), duration, success or error
// and a summary of its answer; and the two journal tools, video_note (the agent writes down a decision) and video_journal
// (the report, out/journal.md).
//
// Which episode a call belongs to: its `slug` argument when it has one (the video_* tools). A tool without one (the live
// Studio tools: place an object, frame a shot…) goes to the last episode a slug call of this connection named, marked
// inferred: true. The open project's own mark (workspace.videoEpisode) is not read: the editor's live label carries the
// project name only, and exporting the project (up to 180 MB) on every call to read it is not worth it. No episode known:
// nothing is written. One MCP connection is one process (stdio, or one stdio child per HTTP session), so the state below
// is the connection's.
import { z } from "zod";
import { journalFile, logEvent, summarizeResult, timed } from "../bin/video-studio/journal.mjs";
import { writeJournalReport } from "../bin/video-studio/journal-report.mjs";
import { JOB_SETTLED } from "../bin/video-studio/jobs.mjs";

/** video_note's call is its note event: no tool line on top of it. */
const NOT_TIMED = new Set(["video_note"]);

/** Tools whose work may run as a background job (bin/video-studio/jobs.mjs): their line is written when the job ends. */
const BACKGROUND = new Set(["video_render_clips", "video_master"]);

/**
 * timed() for a tool that may answer before its work ends: when the answer carries JOB_SETTLED (the job's final answer,
 * to come), the tool line is written once that settles, timed from the launching call's start, with the job's result;
 * otherwise (wait: true, a joined job, an error) it is written now, as timed() would.
 */
async function timedJob({ name, args, now, ...where }, start, run) {
	const line = (fields) => logEvent({ ...where, now, kind: "tool", name, args, ms: Math.max(0, +now() - start), ...fields });
	const done = (result) => { const { ok, error, ...summary } = summarizeResult(result); line({ ok, error, result: summary }); };
	const failed = (error) => line({ ok: false, error: `${error?.code ? `${error.code}: ` : ""}${error?.message ?? String(error)}` });
	let result;
	try { result = await run(); } catch (error) { failed(error); throw error; }
	const settled = result?.[JOB_SETTLED];
	if (settled && typeof settled.then === "function") settled.then(done, failed);
	else done(result);
	return result;
}

const slugFromResult = (result) => {
	try {
		const raw = Array.isArray(result?.content) ? result.content.find((p) => p?.type === "text")?.text : null;
		const parsed = typeof raw === "string" ? JSON.parse(raw) : (result && typeof result === "object" ? result : null);
		return typeof parsed?.slug === "string" && parsed.slug ? parsed.slug : null;
	} catch { return null; }
};

/** A journal for one MCP or live-controller connection: client/actor, last named episode, opened episodes. */
export function createJournalHook({ now = Date.now, surface = "mcp", actor = null } = {}) {
	let client = null, last = null;
	const opened = new Set();
	const session = (target, at) => {
		const key = `${target.rootDir ?? ""}\u0000${target.slug}`;
		if (opened.has(key)) return;
		const label = client ? [client.name, client.version].filter(Boolean).join(" ") : (actor ?? undefined);
		if (logEvent({ rootDir: target.rootDir, slug: target.slug, surface, actor: hook.actor, kind: "session", client: label, now: () => at })) opened.add(key);
	};
	const hook = {
		now,
		get actor() { return typeof client?.name === "string" ? client.name : actor; },
		/** InitializeRequest's clientInfo ({ name, version }). */
		setClient(info) { client = info && typeof info === "object" ? { name: String(info.name ?? ""), version: String(info.version ?? "") } : null; },
		/** The handler, journaled: same arguments, same answer, same thrown error. */
		wrap(name, handler) {
			return async (...params) => {
				const args = params[0];
				const rootDir = typeof args?.rootDir === "string" ? args.rootDir : undefined;
				const named = typeof args?.slug === "string" && args.slug ? { slug: args.slug, rootDir } : null;
				const target = named ?? (last ? { ...last, inferred: true } : null);
				const start = +hook.now();
				if (!target) {
					const result = await handler(...params);
					const foundSlug = slugFromResult(result);
					if (foundSlug) {
						const inferred = { slug: foundSlug, rootDir };
						if (journalFile(inferred)) {
							last = inferred;
							session(inferred, start);
							if (!NOT_TIMED.has(name)) {
								const { ok, error, ...summary } = summarizeResult(result);
								logEvent({ ...inferred, surface, actor: hook.actor, now: hook.now, kind: "tool", name, args, ms: Math.max(0, +hook.now() - start), ok, error, result: summary });
							}
						}
					}
					return result;
				}
				session(target, start);
				try {
					if (NOT_TIMED.has(name)) return await handler(...params);
					if (BACKGROUND.has(name)) return await timedJob({ ...target, surface, actor: hook.actor, name, args, now: hook.now }, start, () => handler(...params));
					return await timed({ ...target, surface, actor: hook.actor, name, args, now: hook.now }, () => handler(...params));
				} finally {
					if (named && journalFile(named)) last = named;
					session(target, start);
				}
			};
		},
	};
	return hook;
}

/** The server's journal; video_note reads its actor and clock. */
export const mcpJournal = createJournalHook();

export const VIDEO_JOURNAL_TOOL_ANNOTATIONS = Object.freeze({
	video_note: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
	video_journal: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
});

const json = (text, body) => text(JSON.stringify(body, null, 2));

export function videoJournalTools({ tool, text }) {
	return [
		tool(
			"video_note",
			{
				title: "Note a decision in the episode journal",
				description:
					"Écrit une décision dans le journal de l'épisode (episodes/<slug>/log/journal.jsonl) : ce que tu as choisi, pourquoi, sur quel plan ou décor. " +
					"À appeler à chaque choix important : décor retenu, plan abandonné ou simplifié, défaut laissé, contournement d'une erreur.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					decision: z.string().min(1).max(4000).describe("Ce que tu as choisi ou fait"),
					why: z.string().max(4000).optional().describe("Pourquoi"),
					about: z.string().max(200).optional().describe("Sur quoi : un plan, un décor, un personnage, une étape"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, decision, why, about, rootDir }) => {
				const written = logEvent({ rootDir, slug, surface: "mcp", actor: mcpJournal.actor, kind: "note", decision, why, about, now: mcpJournal.now });
				return written
					? json(text, { ok: true, slug, noted: written.at })
					: json(text, { ok: false, slug, reason: "not_written", note: `Note non écrite : l'épisode « ${slug} » n'existe pas ou son dossier log/ n'est pas inscriptible.` });
			},
		),
		tool(
			"video_journal",
			{
				title: "Episode journal report",
				description:
					"Écrit episodes/<slug>/out/journal.md à partir du journal de l'épisode (alimenté par toutes les voies : MCP, contrôleur live, Studio, CLI) : résumé des temps (par surface, acteur, outil, étape), où l'agent a eu du mal " +
					"(étapes reprises, outils en échec, boucles, appels longs, temps morts), décisions, chronologie. Rend les totaux et la section « où l'agent a eu du mal ». À appeler en fin d'épisode.",
				inputSchema: { slug: z.string().min(1).max(64), rootDir: z.string().optional() },
			},
			async ({ slug, rootDir }) => {
				try {
					const report = writeJournalReport({ rootDir, slug });
					return json(text, { ok: true, slug, journalFile: report.file, events: report.events, summary: report.summary, struggles: report.struggles });
				} catch (error) {
					return { content: [{ type: "text", text: `video_journal failed${error.code ? ` (${error.code})` : ""}: ${error.message}` }], isError: true };
				}
			},
		),
	];
}
