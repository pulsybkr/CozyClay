#!/usr/bin/env node
// Video Studio episode journal (bin/video-studio/journal.mjs, journal-report.mjs, mcp/journal-hook.mjs): one JSON line per
// event in episodes/<slug>/log/journal.jsonl, in success and in failure (the original error thrown again, untouched);
// secrets masked at any depth, strings cut, binaries sized, one line bounded, the file rotated at its cap; a write that cannot
// happen never changes the call and never makes a phantom episode; MCP calls attached by slug, then by inferred episode;
// video_note and video_journal through the real MCP handlers; the report's totals, loops, failing tools, most corrected
// step, idle gaps, render ratio, and a journal of MCP calls alone. Temp folder, frozen clock, no server, no Studio.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

// A secret-named environment variable: its value must never reach the journal (read when the module loads).
const ENV_VALUE = "p20-env-raw-value-7781";
process.env.P20_FAKE_API_KEY = ENV_VALUE;
const { createEpisode } = await import("../bin/video-studio/episode.mjs");
const { journalFile, logEvent, readJournal, redact, summarizeResult, timed } = await import("../bin/video-studio/journal.mjs");
const { formatDuration, journalReport, writeJournalReport } = await import("../bin/video-studio/journal-report.mjs");
const { createJournalHook, mcpJournal } = await import("../mcp/journal-hook.mjs");
const { createToolHandlers } = await import("../mcp/tool-handlers.mjs");

const rootDir = mkdtempSync(join(tmpdir(), "cozyclay-p20-"));
const T0 = Date.parse("2026-12-08T09:00:00.000Z");
let t = T0;
const clock = () => t;
const tick = (ms) => { t += ms; };
const text = (body) => ({ content: [{ type: "text", text: typeof body === "string" ? body : JSON.stringify(body) }] });
const episode = (slug) => createEpisode({ rootDir, slug, title: slug, script: ["Léo entre.", "Il sort."] });
const lines = (slug) => readFileSync(journalFile({ rootDir, slug }), "utf8").trim().split("\n");

try {
	episode("ep");
	const where = { rootDir, slug: "ep", surface: "mcp", actor: "codex", now: clock };

	// 1. One line per call, in success and in failure; the original error comes back untouched.
	const answer = await timed({ ...where, name: "video_check_shots", args: { slug: "ep", set: "salon" } }, async () => {
		tick(1500);
		return text({ ok: true, issues: ["P1 : sujet coupé", "P2 : trop sombre"], notes: ["mur nu"], next: "Relance video_stills.", judged: true });
	});
	assert.equal(JSON.parse(answer.content[0].text).issues.length, 2, "the answer is returned as the tool gave it");
	const boom = Object.assign(new Error("Studio absent"), { code: "NO_EDITOR" });
	await assert.rejects(timed({ ...where, name: "frame_shot", args: { shotId: "P1" } }, async () => { tick(200); throw boom; }), (error) => error === boom, "the very same error is thrown again");
	await timed({ ...where, name: "video_plan", args: {} }, async () => ({ content: [{ type: "text", text: "video_plan failed (BAD_CUE): mot 99 inconnu" }], isError: true }));
	let journal = readJournal({ rootDir, slug: "ep" });
	assert.equal(journal.length, 3, "one line per call");
	const [okLine, thrown, errored] = journal;
	assert.deepEqual([okLine.at, okLine.surface, okLine.actor, okLine.kind, okLine.name, okLine.ms, okLine.ok], ["2026-12-08T09:00:01.500Z", "mcp", "codex", "tool", "video_check_shots", 1500, true]);
	assert.deepEqual(okLine.result, { issues: { count: 2, first: ["P1 : sujet coupé", "P2 : trop sombre"] }, notes: { count: 1, first: ["mur nu"] }, next: "Relance video_stills.", judged: true });
	assert.deepEqual([thrown.ok, thrown.ms, thrown.error], [false, 200, "NO_EDITOR: Studio absent"]);
	assert.deepEqual([errored.ok, errored.error], [false, "video_plan failed (BAD_CUE): mot 99 inconnu"]);
	assert.deepEqual(summarizeResult({ ok: false, reason: "no_timeline", issues: ["pas de timeline"] }), { ok: false, error: "no_timeline", issues: { count: 1, first: ["pas de timeline"] } }, "a plain object answer (Studio agent tools)");
	assert.deepEqual(summarizeResult({ content: [{ type: "text", text: "Project: Untitled" }, { type: "image", data: "AAAA", mimeType: "image/png" }] }), { ok: true, chars: 17, images: 1 });

	// 2. Masking: secret-named keys at any depth (arrays included), key-like strings anywhere, secret env values, the home folder.
	const raws = ["AAA-raw-key-1", "zzzRAWtoken12345678", "hunter2-raw", "raw-x-api-9", "sk-RAWsecret1234567890", "ABCDEFGH12345678raw", "tok-raw-abc", "c0ffee".repeat(6), "aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI", ENV_VALUE, "cookie-raw-1"];
	await timed({ ...where, name: "studio_run", args: {
		apiKey: raws[0],
		nested: { deep: [{ Authorization: `Bearer ${raws[1]}` }, { password: raws[2] }, { far: [{ secret: raws[2] }] }] },
		headers: { "X-Api-Key": raws[3], Cookie: raws[10] },
		prompt: `use ${raws[4]} then Bearer ${raws[5]} and ${raws[7]} or ${raws[8]}; env ${raws[9]}`,
		confirmationToken: raws[6],
		file: `${homedir()}/Films/projet.cclayproject`,
		id: "550e8400-e29b-41d4-a716-446655440000", path: "episodes/mon-episode-tres-long-de-demo/out/clips",
	} }, async () => text({ ok: true }));
	const masked = journalFile({ rootDir, slug: "ep" });
	const raw = readFileSync(masked, "utf8");
	for (const secret of raws) assert.ok(!raw.includes(secret), `the raw value ${secret} is nowhere in the journal`);
	assert.ok(!raw.includes(homedir()), "no home folder in clear");
	const masking = readJournal({ rootDir, slug: "ep" }).at(-1).args;
	assert.equal(masking.apiKey, "***");
	assert.equal(masking.nested.deep[0].Authorization, "***");
	assert.equal(masking.nested.deep[1].password, "***");
	assert.deepEqual(masking.headers, { "X-Api-Key": "***", Cookie: "***" });
	assert.equal(masking.file, "~/Films/projet.cclayproject");
	assert.equal(masking.prompt, "use *** then *** and *** or ***; env ***");
	assert.equal(masking.id, "550e8400-e29b-41d4-a716-446655440000", "a UUID is not a key");
	assert.equal(masking.path, "episodes/mon-episode-tres-long-de-demo/out/clips", "a path or a slug is not a key");
	assert.deepEqual(redact({ cameraKeys: [1, 2], keyframe: 3 }), { cameraKeys: [1, 2], keyframe: 3 }, "words that only contain 'key' are kept");

	// 3. Size: strings cut, binaries and base64 sized, deep values summarised, every line bounded.
	const long = "mot ".repeat(250);
	await timed({ ...where, name: "video_plan", args: { script: long, buffer: Buffer.alloc(5000, 1), b64: Buffer.alloc(3000, 7).toString("base64"), png: `data:image/png;base64,${"iVBORw0K".repeat(100)}`, deep: { a: { b: { c: { d: { e: 1 } } } } }, many: Array.from({ length: 50 }, (_, i) => i) } }, async () => text({ ok: true }));
	const sized = readJournal({ rootDir, slug: "ep" }).at(-1).args;
	assert.ok(sized.script.length < 360 && sized.script.endsWith("[coupé, 1000 caractères]"), "a parameter is cut near 300 characters, with a mark");
	assert.equal(sized.buffer, "[binaire 5000 octets]");
	assert.equal(sized.b64, "[base64 ≈ 3000 octets]");
	assert.equal(sized.png, "[image/png ≈ 600 octets]");
	assert.equal(sized.deep.a.b.c, "[objet de 1 clés]");
	assert.deepEqual([sized.many.length, sized.many.at(-1)], [21, "… 30 de plus"]);
	const note = logEvent({ ...where, kind: "note", decision: "abc ".repeat(1250), why: "court" });
	assert.ok(note.decision.length < 2100 && note.decision.includes("[coupé, 5000 caractères]"), "a note's text is cut near 2,000 characters");
	const wide = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`champ${i}`, `valeur ${i} `.repeat(40)]));
	await timed({ ...where, name: "apply_batch", args: wide }, async () => text({ ok: true, issues: Array.from({ length: 40 }, () => "défaut ".repeat(60)) }));
	const huge = logEvent({ ...where, kind: "message", role: "instruction", text: "z ".repeat(40_000), extra: wide });
	assert.ok(huge && Buffer.byteLength(JSON.stringify(huge)) <= 8192);
	for (const line of lines("ep")) assert.ok(Buffer.byteLength(line) <= 8192, `every line is at most 8 KB (${Buffer.byteLength(line)})`);
	assert.equal(logEvent({ ...where, kind: "unknown" }), null, "an unknown kind is not written");

	// 4. Rotation at the cap (lowered here to 2,000 bytes).
	episode("rot");
	for (let i = 0; i < 30; i += 1) logEvent({ ...where, slug: "rot", kind: "note", decision: `décision ${i}`, maxBytes: 2000 });
	const rotFile = journalFile({ rootDir, slug: "rot" });
	assert.ok(existsSync(rotFile.replace(/\.jsonl$/, ".1.jsonl")), "the full file rotates to journal.1.jsonl");
	assert.ok(statSync(rotFile).size <= 2000, "the current file stays under its cap");
	const rotated = readJournal({ rootDir, slug: "rot" });
	assert.equal(rotated.at(-1).decision, "décision 29", "reading takes the rotated file then the current one");
	assert.ok(rotated.length > 10 && rotated.every((e, i) => i === 0 || Number(e.decision.split(" ")[1]) === Number(rotated[i - 1].decision.split(" ")[1]) + 1), "in order");

	// 5. Never blocking: a read-only folder, an unknown episode, a bad slug leave the call as it was, and no folder is made.
	episode("ro");
	const roDir = join(rootDir, "episodes", "ro");
	chmodSync(roDir, 0o500);
	try {
		const kept = await timed({ ...where, slug: "ro", name: "video_stills", args: {} }, async () => text({ ok: true, made: 3 }));
		assert.equal(JSON.parse(kept.content[0].text).made, 3, "read-only episode folder: the answer is unchanged");
		assert.ok(!existsSync(join(roDir, "log")), "nothing written");
	} finally { chmodSync(roDir, 0o700); }
	mkdirSync(join(roDir, "log"));
	chmodSync(join(roDir, "log"), 0o500);
	try {
		await assert.rejects(timed({ ...where, slug: "ro", name: "video_master", args: {} }, async () => { throw boom; }), (error) => error === boom);
		assert.ok(!existsSync(join(roDir, "log", "journal.jsonl")));
	} finally { chmodSync(join(roDir, "log"), 0o700); }
	for (const slug of ["fantome", "../evil", ""]) {
		const kept = await timed({ ...where, slug, name: "video_plan", args: {} }, async () => "rendu");
		assert.equal(kept, "rendu", `slug "${slug}": the answer is unchanged`);
	}
	assert.ok(!existsSync(join(rootDir, "episodes", "fantome")), "no phantom episode is made by a mistyped slug");
	assert.equal(journalFile({ rootDir, slug: "fantome" }), null);

	// 6. MCP hook: attached by slug, then by inferred episode; a session line per episode; nothing without an episode.
	episode("hook");
	const hook = createJournalHook({ now: clock });
	const live = hook.wrap("place_object", async () => { tick(300); return text("placed"); });
	assert.equal((await live({ kind: "cube" })).content[0].text, "placed", "no episode known yet: the call runs");
	assert.equal(journalFile({ rootDir, slug: "hook" }) && existsSync(journalFile({ rootDir, slug: "hook" })), false, "and nothing is written");
	hook.setClient({ name: "codex", version: "1.2" });
	const plan = hook.wrap("video_plan", async () => { tick(2000); return text({ ok: true, durationSec: 30 }); });
	await plan({ slug: "hook", rootDir, merge: true });
	await hook.wrap("video_plan", async () => text({ ok: true }))({ slug: "fantome", rootDir });
	await live({ kind: "lamp" });
	await assert.rejects(hook.wrap("frame_shot", async () => { throw boom; })({ shotId: "P2" }), (error) => error === boom);
	const hooked = readJournal({ rootDir, slug: "hook" });
	assert.deepEqual(hooked.map((e) => [e.kind, e.name ?? e.client, e.actor, e.inferred ?? false]), [
		["session", "codex 1.2", "codex", false], ["tool", "video_plan", "codex", false], ["tool", "place_object", "codex", true], ["tool", "frame_shot", "codex", true],
	], "slug call, then calls without slug attached to that episode and marked inferred; a mistyped slug changes nothing");
	assert.deepEqual([hooked[1].ms, hooked[1].args.merge, hooked[1].result.durationSec, hooked[3].ok], [2000, true, 30, false]);
	assert.ok(!existsSync(join(rootDir, "episodes", "fantome")));
	episode("hook-b");
	await plan({ slug: "hook-b", rootDir });
	await live({ kind: "chair" });
	assert.deepEqual(readJournal({ rootDir, slug: "hook-b" }).map((e) => [e.kind, e.inferred ?? false]), [["session", false], ["tool", false], ["tool", true]], "each episode gets its own session line, and becomes the inferred one");
	assert.equal(readJournal({ rootDir, slug: "hook" }).length, 4, "the previous episode gets nothing more");

	// 7. video_note and video_journal through the real MCP handlers (the hook as server.mjs registers them).
	const tools = new Map(createToolHandlers({}).map((entry) => [entry.name, entry]));
	for (const name of ["video_note", "video_journal"]) assert.ok(tools.get(name)?.annotations, `${name} is registered with its annotations`);
	mcpJournal.now = clock;
	mcpJournal.setClient({ name: "claude-code", version: "2.0" });
	const noteTool = mcpJournal.wrap("video_note", tools.get("video_note").handler);
	const noted = JSON.parse((await noteTool({ slug: "hook", rootDir, decision: "Décor du salon gardé sans fenêtre", why: "la fenêtre cachait le visage", about: "set salon" })).content[0].text);
	assert.equal(noted.ok, true);
	const afterNote = readJournal({ rootDir, slug: "hook" }).slice(4);
	assert.deepEqual(afterNote.map((e) => [e.kind, e.actor]), [["session", "claude-code"], ["note", "claude-code"]], "video_note: its note line, no tool line on top");
	assert.deepEqual([afterNote[1].decision, afterNote[1].why, afterNote[1].about], ["Décor du salon gardé sans fenêtre", "la fenêtre cachait le visage", "set salon"]);
	const lost = JSON.parse((await tools.get("video_note").handler({ slug: "fantome", rootDir, decision: "x" })).content[0].text);
	assert.deepEqual([lost.ok, lost.reason, existsSync(join(rootDir, "episodes", "fantome"))], [false, "not_written", false]);
	const report = JSON.parse((await mcpJournal.wrap("video_journal", tools.get("video_journal").handler)({ slug: "hook", rootDir })).content[0].text);
	assert.equal(report.ok, true);
	assert.equal(report.journalFile, join(rootDir, "episodes", "hook", "out", "journal.md"));
	assert.ok(existsSync(report.journalFile) && /## Où l'agent a eu du mal/.test(readFileSync(report.journalFile, "utf8")));
	assert.match(report.summary, /appel\(s\) d'outils, 1 en échec/);
	assert.match(report.struggles, /frame_shot : 1 échec\(s\) sur 1/);
	assert.equal((await tools.get("video_journal").handler({ slug: "fantome", rootDir })).isError, true);
	assert.ok(!existsSync(join(rootDir, "episodes", "fantome")));

	// 8. The report on a made-up journal: exact totals, loop, failing tool, most corrected step, idle gap, render ratio.
	const at = (sec) => new Date(T0 + sec * 1000).toISOString();
	const ev = (sec, fields) => ({ at: at(sec), surface: "mcp", actor: "codex", ...fields });
	const tool = (sec, name, ms, ok = true, more = {}) => ev(sec, { kind: "tool", name, ms, ok, args: { slug: "ep" }, ...more });
	const made = [
		ev(0, { kind: "session", client: "codex 1.2" }),
		tool(2, "video_plan", 2000, true, { result: { durationSec: 30 } }),
		tool(5, "video_check_shots", 1000, false, { error: "no_timeline" }),
		tool(7, "video_check_shots", 1000, false, { error: "no_timeline" }),
		tool(9, "video_check_shots", 1000, false, { error: "no_timeline" }),
		tool(20, "video_stills", 10_000),
		ev(25, { kind: "note", decision: "Plan P4 simplifié", why: "collision", about: "P4" }),
		tool(25 + 12 * 60 + 90, "video_render_clips", 90_000),
		ev(900, { surface: "director", actor: "réalisateur", kind: "step", id: "decor", fix: 0, ms: 60_000, issues: ["mur vide"], noted: [] }),
		ev(880, { surface: "studio", actor: "sonnet", kind: "tool", name: "arrange_objects", ms: 20_000, ok: true, args: {} }),
		ev(960, { surface: "director", actor: "réalisateur", kind: "step", id: "decor", fix: 1, ms: 50_000, issues: ["mur vide"], noted: [] }),
		ev(1020, { surface: "director", actor: "réalisateur", kind: "step", id: "decor", fix: 2, ms: 40_000, issues: [], noted: ["mur vide"] }),
		ev(1021, { surface: "studio", actor: "sonnet", kind: "message", role: "answer", step: "decor", text: "Fenêtre retirée" }),
		ev(1100, { surface: "director", actor: "réalisateur", kind: "step", id: "cameras", fix: 0, ms: 70_000, issues: [], noted: [] }),
	];
	const full = journalReport(made, { slug: "ep", timeZone: "UTC" });
	const md = full.markdown;
	assert.match(md, /- Du 08\/12\/2026 09:00:00 au 08\/12\/2026 09:18:20 : 18 min 20 s écoulées\./);
	assert.match(md, /- 7 appel\(s\) d'outils, 3 en échec, 2 min 5 s passées dans les outils\./);
	assert.match(md, /- 4 tour\(s\) du réalisateur, 3 min 40 s au total\./);
	assert.match(md, /\| video_render_clips \| 1 \| 0 \| 1 min 30 s \| 1 min 30 s \|/);
	assert.match(md, /\| decor \| 3 \| 2 min 30 s \| 13 % \| 87 % \|/, "the studio tool inside the decor turn counts as tool time");
	assert.match(md, /Rendu des clips : 1 min 30 s pour 30 s de vidéo, soit 3 s par seconde de vidéo\./);
	assert.match(full.struggles, /- video_check_shots : 3 fois de suite avec les mêmes paramètres/);
	assert.match(full.struggles, /- video_check_shots : 3 échecs de suite/);
	assert.match(full.struggles, /### Outils en échec\n\n- video_check_shots : 3 échec\(s\) sur 3, le plus souvent « no_timeline »/);
	assert.match(full.struggles, /### Étapes les plus corrigées\n\n- decor : 3 tour\(s\), 2 correction\(s\) ; parti en note : mur vide\./);
	assert.match(full.struggles, /- 12 min sans activité entre 09:00:25 \(après note\) et 09:12:25 \(avant video_render_clips\)\./);
	assert.match(full.struggles, /### Tours les plus longs\n\n- 09:17:10 étape cameras, tour 0 : 1 min 10 s\./);
	assert.match(md, /## Décisions\n\n- 08\/12\/2026 09:00:25 · mcp · codex · Plan P4 simplifié — pourquoi : collision \(sur : P4\)\n- 08\/12\/2026 09:17:01 · studio · sonnet · réponse \(étape decor\) : Fenêtre retirée/);
	assert.match(md, /### Séance 1 — 08\/12\/2026 09:00:00 \(mcp · codex\)/);
	// MCP calls alone, no failure: each rubric says so in one line.
	const mcpOnly = journalReport(made.slice(0, 2).concat(tool(60, "video_stills", 4000), tool(120, "video_storyboard", 900)), { slug: "ep", timeZone: "UTC" });
	for (const none of ["- Aucune étape reprise.", "- Aucun outil en échec.", "- Aucune boucle.", "- Aucun tour du réalisateur dans ce journal.", "- Aucun temps mort.", "- Aucune décision écrite"]) assert.ok(mcpOnly.markdown.includes(none), `MCP only: ${none}`);
	assert.ok(!mcpOnly.markdown.includes("Par étape du réalisateur") && !mcpOnly.markdown.includes("Rendu des clips"));
	assert.match(journalReport([]).markdown, /Le journal est vide/);
	assert.deepEqual([850, 4200, 192_000, 3_900_000].map(formatDuration), ["850 ms", "4,2 s", "3 min 12 s", "1 h 05 min"]);
	const written = writeJournalReport({ rootDir, slug: "ep", timeZone: "UTC" });
	assert.equal(readFileSync(written.file, "utf8"), written.markdown);

	console.log("PASS verify-video-studio-p20 (episode journal: lines, masking, size, rotation, never blocking, MCP hook, video_note, video_journal, report)");
} finally {
	rmSync(rootDir, { recursive: true, force: true });
}
