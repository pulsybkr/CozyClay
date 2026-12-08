// video_note and video_journal for the Studio agent, as the MCP server has them (mcp/journal-hook.mjs): the agent writes
// a decision into the episode journal (bin/video-studio/journal.mjs), surface "studio", actor the model that called it; and
// the journal's report, out/journal.md (journal-report.mjs). video_note's call is its note: no tool line on top of it
// (video-journal.mjs skips it).
import { logEvent } from "../video-studio/journal.mjs";
import { writeJournalReport } from "../video-studio/journal-report.mjs";
import { scopedActor, studioJournal } from "./video-journal.mjs";

export function createVideoJournalTools({ fn, rootDir }) {
	return [
		fn(
			"video_note",
			"Write a decision into the episode journal (episodes/<slug>/log/journal.jsonl): what you chose, why, on which shot or set. Call it at each important choice: a set kept, a shot dropped or simplified, a defect left, a way around an error.",
			{
				slug: { type: "string" },
				decision: { type: "string", description: "What you chose or did" },
				why: { type: "string", description: "Why" },
				about: { type: "string", description: "What it is about: a shot, a set, a character, a step" },
			},
			["slug", "decision"],
			async ({ slug, decision, why, about }) => {
				const written = logEvent({ rootDir, slug, surface: "studio", actor: scopedActor(), kind: "note", decision, why, about, now: studioJournal.now });
				return written
					? { ok: true, slug, noted: written.at }
					: { ok: false, slug, reason: "not_written", note: `Note non écrite : l'épisode « ${slug} » n'existe pas ou son dossier log/ n'est pas inscriptible.` };
			},
		),
		fn(
			"video_journal",
			"Write episodes/<slug>/out/journal.md from the episode journal: time spent (by surface, actor, tool, director step, long tool phase), where the agent struggled (steps taken again, failing tools, loops, long calls, idle gaps), decisions, timeline. Answers the totals and the struggles. Call it at the end of an episode made without the director (the director writes it itself when it ends).",
			{ slug: { type: "string" } },
			["slug"],
			async ({ slug }) => {
				const report = writeJournalReport({ rootDir, slug });
				return { ok: true, slug, journalFile: report.file, events: report.events, summary: report.summary, struggles: report.struggles };
			},
		),
	];
}
