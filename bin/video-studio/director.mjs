// The video director: turns one request (a :8005 videoId or an idea) into the sequence of focused Studio agent turns the
// user's reference sessions were made of: prepare (script, voice, plan, sync), then for each set build -> shoot
// (animate, frame, check the shots), then a storyboard review, then sound and export. Each set starts a fresh agent
// conversation (step.fresh): its messages carry all they need, and an empty context keeps every request fast. The page
// sends each step as a new agent turn when the last one ended (src/workflow/video-director-client.js). After a turn, the
// step's checks (director-gate.mjs) read what it left in the saved project: one or two correction turns (FIX_TURNS),
// then for a set's step one more on the chef's model when a cheaper worker's fell short, then on with what stayed unmet
// in notes. A preparation that left no plan ends the director as failed (status "failed", error), not done. Done, it
// writes out/director-report.md and answers a sentence (summary) for the user that names it.
// Lanes: the main lane is the tab that runs the director (owner); with input.lanes 2 a second Studio tab helps
// (director-help.mjs), taking sets from the end while the main lane goes from the start; the review waits for it.
// State lives in episodes/<slug>/director.json, so a reload or another session resumes where it stopped.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { episodePaths, finalResolution, normalizeAspect } from "./episode.mjs";
import { episodeFacts, gate, openFixes, readJson, setOrder, setView, writeDirectorReport } from "./director-gate.mjs";
import { readVideoSettings, stepAgent } from "./settings.mjs";
import { buildMessage, finishMessage, fixMessage, reviewMessage, setupMessage, shootMessage } from "./director-messages.mjs";
import { actsContext, ensureEpisodeLength, motionBlocksNote } from "./director-long.mjs";
import { normalizeLength } from "./length.mjs";
import { logEvent } from "./journal.mjs";
import { writeJournalReport } from "./journal-report.mjs";

// The correction turns a step gets before what stays unmet goes to notes (the one place they are set): the build makes
// a set that is not bare; the shoot frames the cameras and then dresses what they see; the finish mixes, checks the mix
// and exports. Other steps: one.
const FIX_TURNS = { build: 2, shoot: 2, finish: 2 };
const maxFixes = (step) => FIX_TURNS[step.kind] ?? 1;
// A tab that has not asked for its next step for this long has let its lane go (closed tab): another may take it.
export const LANE_LEASE_MS = 30 * 60_000;

const directorFile = (slug, rootDir) => join(episodePaths(slug, { rootDir }).dir, "director.json");
// The director's lines in the episode journal (journal.mjs): each turn's end (step) and each message sent (instruction).
// facts.paths names the episode's folder, episodes/<slug>, so the root it lives under.
const journal = (state, facts, fields) => logEvent({ rootDir: facts?.paths ? dirname(dirname(facts.paths.dir)) : undefined, slug: state.slug, surface: "director", actor: "réalisateur", ...fields });

export function readDirector({ slug, rootDir }) {
	return readJson(directorFile(slug, rootDir));
}

export function writeDirector(state, rootDir) {
	const file = directorFile(state.slug, rootDir);
	mkdirSync(join(file, ".."), { recursive: true });
	writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function slugify(text) {
	return String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
		.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").split("-").slice(0, 5).join("-").slice(0, 48);
}

/** A slug no episode or director uses yet: base, base-v2, base-v3... */
function freeSlug(base, rootDir) {
	const taken = (slug) => existsSync(episodePaths(slug, { rootDir }).episodeFile) || existsSync(directorFile(slug, rootDir));
	if (!taken(base)) return base;
	for (let n = 2; n < 100; n += 1) if (!taken(`${base}-v${n}`)) return `${base}-v${n}`;
	return `${base}-${Date.now().toString(36)}`;
}

/** startDirector({ videoId?, idea?, slug?, aspect, voice, mp4, lanes?, targetSec?, format?, resolution? }) -> the new director state (status running, one setup step). targetSec over 120 (or format "long") makes a long episode (length.mjs); resolution: the final clips' size (1080p, 2k, 4k). */
export function startDirector({ rootDir, videoId = null, idea = null, slug = null, aspect = "9:16", voice = "hugo", mp4 = true, lanes = 1, targetSec = null, format = null, resolution = null } = {}) {
	const cleanId = videoId ? String(videoId).trim() : null;
	const cleanIdea = idea ? String(idea).trim() : null;
	if (!cleanId && !cleanIdea) throw new Error("Donne un videoId (:8005) ou une idée de vidéo.");
	const base = slugify(slug) || slugify(cleanId) || slugify(cleanIdea) || `video-${Date.now().toString(36)}`;
	const state = {
		version: 1, slug: freeSlug(base, rootDir), status: "running", createdAt: new Date().toISOString(),
		input: { videoId: cleanId, idea: cleanIdea, ...normalizeLength({ format, targetSec }), aspect: normalizeAspect(aspect), voice: String(voice || "hugo"), mp4: mp4 !== false, lanes: Number(lanes) === 2 ? 2 : 1, resolution: finalResolution(resolution) },
		steps: [{ id: "setup", kind: "setup" }], index: 0, pending: null, notes: [], helped: [],
	};
	writeDirector(state, rootDir);
	return state;
}

export function stopDirector({ slug, rootDir }) {
	const state = readDirector({ slug, rootDir });
	if (!state) throw new Error(`Aucun réalisateur pour « ${slug} ».`);
	if (state.status === "running") { state.status = "stopped"; writeDirector(state, rootDir); }
	return state;
}

/** The chef's bible: the part of the preparation's answer from its « Bible » heading on (style, palette, each character's look). */
function bibleOf(reply) {
	const text = String(reply ?? "");
	const at = text.search(/bible\b/i);
	return at === -1 ? null : text.slice(at).replace(/^bible\W*/i, "").trim().slice(0, 2000) || null;
}

/** After the prepare step: one build and one shoot step per set, then the review, then sound and export. */
function expandSteps(state, facts) {
	const steps = [state.steps[0]];
	for (const setId of setOrder(facts.timeline)) for (const kind of ["build", "shoot"]) steps.push({ id: `${kind}:${setId}`, kind, set: setId });
	steps.push({ id: "review", kind: "review" });
	if (state.input.mp4) steps.push({ id: "finish", kind: "finish" });
	state.steps = steps;
}

export function stepMessage(state, step, facts) {
	const { slug } = state;
	if (step.kind === "setup") return setupMessage({ slug, ...state.input });
	if (step.kind === "review") return reviewMessage({ slug, sets: openFixes(facts), timeline: facts.timeline });
	if (step.kind === "finish") return finishMessage({ slug, long: state.input.format === "long", resolution: state.input.resolution, durationSec: facts.timeline?.durationSec });
	const order = setOrder(facts.timeline);
	const view = setView(facts, step.set);
	const common = { slug, set: view.set, k: order.indexOf(step.set) + 1, n: order.length, shots: view.shots, bible: state.bible ?? null };
	const acts = actsContext(facts.timeline, step.set, view.shots);
	if (step.kind === "build") return buildMessage({ ...common, actsNote: acts.text, otherNames: order.filter((id) => id !== step.set).map((id) => facts.timeline.sets?.[id]?.name || id) });
	return shootMessage({ ...common, frameCount: view.frameCount, actsNote: acts.text, motionNote: motionBlocksNote(acts.blocks, view.shots) });
}

const LABELS = { setup: "Préparation (script, voix, plan, scènes)", build: "construction", shoot: "animation et caméras", review: "Revue des plans", finish: "Son et export MP4" };
// A new conversation for each set and for the review: the step's message is all the agent needs.
const FRESH = new Set(["build", "review", "finish"]);

export function stepLabel(step, facts) {
	if (!step.set) return LABELS[step.kind];
	return `Décor « ${facts.timeline?.sets?.[step.set]?.name || step.set} » · ${LABELS[step.kind]}`;
}

// agent: the model the step's turn runs on (settings.mjs: the chef's or the set worker's), null: the Agent box's own.
// reload/sceneId: with two lanes, the main tab reopens the saved project before the review and the finish (the helper
// tab's sets are in the file, not in its document); the helper tab before its first set (director-help.mjs). A set's own
// steps never reopen: the tab already holds every scene, and its save writes only the open one (project-merge.mjs).
export function stepView(state, step, facts, extra) {
	const sceneId = step.set ? setView(facts, step.set).set.sceneId : step.kind === "review" ? setView(facts, setOrder(facts.timeline)[0]).set.sceneId : null;
	const fresh = extra?.fresh ?? FRESH.has(step.kind);
	if (extra?.message) journal(state, facts, { kind: "message", role: "instruction", step: step.id, text: extra.message });
	return { id: step.id, kind: step.kind, set: step.set ?? null, sceneId, label: stepLabel(step, facts), index: state.index + 1, total: state.steps.length, fix: false, fresh, reload: state.input.lanes === 2 && (step.kind === "review" || step.kind === "finish"), agent: stepAgent(step.kind, readVideoSettings()), ...extra };
}

// The set worker's correction fell short: once, the chef's model takes the same correction in the same conversation (a
// stronger model only where the cheaper one missed). Null when there is no distinct worker, or for the chef's own steps.
function chefTakeover(step) {
	if (step.kind !== "build" && step.kind !== "shoot") return null;
	const settings = readVideoSettings();
	if (!settings.worker || settings.worker.model === settings.chef?.model) return null;
	return { agent: stepAgent("review", settings) };
}

/**
 * The turn of a lane's pending step (cursor: { fixes, sentAt, chef }) has ended: { fix: stepView } for a correction turn,
 * else { issues } (empty: the step passed; else what stays unmet, the caller notes it and moves on).
 */
export function settle(state, cursor, step, facts, reply) {
	// A gesture the agent says it could not make (a sit, a grab) is kept for the user: no gate can see it in the file.
	const unrealized = /Non réalis[ée]e?s?\s*:\s*([^\n]+)/i.exec(String(reply ?? ""));
	if (unrealized) state.notes.push({ step: step.id, issues: [`non réalisé : ${unrealized[1].trim()}`] });
	const issues = gate(step, facts, cursor.sentAt);
	const chef = issues.length && cursor.fixes >= maxFixes(step) && !cursor.chef ? chefTakeover(step) : null;
	// the turn that just ended: its number (0, then one per correction), its time since sent, what the gate found, what goes to notes
	const settled = !issues.length || (cursor.fixes >= maxFixes(step) && !chef), sent = Date.parse(cursor.sentAt);
	const noted = [...(unrealized ? [`non réalisé : ${unrealized[1].trim()}`] : []), ...(settled && !(step.kind === "setup" && !facts.timeline) ? issues : [])];
	// the setup's message went out before its episode existed (its turn creates it): written now, dated when it was sent
	if (step.kind === "setup" && !cursor.fixes && Number.isFinite(sent)) journal(state, facts, { kind: "message", role: "instruction", step: step.id, text: stepMessage(state, step, facts), now: () => sent });
	journal(state, facts, { kind: "step", id: step.id, fix: cursor.fixes, ms: Number.isFinite(sent) ? Math.max(0, Date.now() - sent) : undefined, issues, noted });
	if (settled) return { issues };
	cursor.fixes += 1;
	if (chef) cursor.chef = true;
	cursor.sentAt = new Date().toISOString();
	const view = step.set ? setView(facts, step.set) : null;
	const message = fixMessage({ slug: state.slug, kind: step.kind, setName: view?.set.name, sceneId: view?.set.sceneId, issues });
	const label = `${stepLabel(step, facts)} · ${chef ? "reprise par le chef" : "correction"}`;
	return { fix: stepView(state, step, facts, { label, fix: true, fresh: false, message, ...(chef ? { agent: chef.agent } : {}) }) };
}

const leased = (lane, tab) => lane?.tab && tab && lane.tab !== tab && Date.now() - Date.parse(lane.at) < LANE_LEASE_MS;

/**
 * nextDirectorStep({ slug, retry?, reply?, tab?, force? }) -> { done: true, notes } | { done: true, failed: true, error }
 *   | { busy: true } (another tab runs this director) | { wait: true, label } (the review waits for the helping tab)
 *   | { done: false, step: { id, kind, label, index, total, fix, fresh, reload, sceneId, agent, message } }
 * Called when the previous step's agent turn has ended: it checks that step, answers a correction if it fell short,
 * else moves on. retry: the last turn was cut off (page reloaded, turn failed): the pending step's message again, unchecked.
 * reply: the agent's last answer (the chef's bible, « Non réalisé : … » lines). tab: the asking tab's id; force: take the
 * lane from another tab (Reprendre). A stopped director runs again from where it stopped.
 */
export function nextDirectorStep({ slug, rootDir, retry = false, reply = null, tab = null, force = false }) {
	const state = readDirector({ slug, rootDir });
	if (!state) throw new Error(`Aucun réalisateur pour « ${slug} ».`);
	if (state.status === "done") return { done: true, slug, notes: state.notes, ...(state.report ?? {}) };
	if (state.status === "failed") return { done: true, failed: true, slug, error: state.error, notes: state.notes };
	if (!force && leased(state.owner, tab)) return { busy: true, slug, lanes: state.input.lanes ?? 1 };
	if (tab) state.owner = { tab, at: new Date().toISOString() };
	state.status = "running";
	// The director's own length wins over what the agent typed into video_create_episode (director-long.mjs).
	if (state.pending && state.steps[state.index]?.kind === "setup") ensureEpisodeLength(state.input, slug, rootDir);
	const facts = episodeFacts(slug, rootDir);
	if (state.pending && retry) {
		const step = state.steps[state.index];
		state.pending.sentAt = new Date().toISOString();
		writeDirector(state, rootDir);
		return { done: false, slug, step: stepView(state, step, facts, { label: `${stepLabel(step, facts)} · reprise`, fresh: true, message: stepMessage(state, step, facts) }) };
	}
	if (state.pending) {
		const step = state.steps[state.index];
		if (step.kind === "setup" && facts.timeline && bibleOf(reply)) state.bible = bibleOf(reply);
		const { fix, issues } = settle(state, state.pending, step, facts, reply);
		if (fix) { writeDirector(state, rootDir); return { done: false, slug, step: fix }; }
		// A preparation that left no plan has nothing to build on: the director stops there and says why.
		if (step.kind === "setup" && !facts.timeline) {
			Object.assign(state, { status: "failed", error: issues[0], pending: null });
			delete state.bible;
			writeDirector(state, rootDir);
			return { done: true, failed: true, slug, error: state.error, notes: state.notes };
		}
		if (issues.length) state.notes.push({ step: step.id, issues });
		if (step.kind === "setup") expandSteps(state, facts);
		state.index += 1;
		state.pending = null;
	}
	// The helping tab's sets are its own; the review needs every set done.
	while (state.steps[state.index]?.set && (state.helped ?? []).includes(state.steps[state.index].set)) state.index += 1;
	// A helper tab silent past its lease (closed) is not waited for: its set stays as it is, in notes.
	if (state.steps[state.index]?.kind === "review" && state.helper?.set && Date.now() - Date.parse(state.helper.at) >= LANE_LEASE_MS) {
		state.notes.push({ step: `${state.helper.kind}:${state.helper.set}`, issues: ["le 2e onglet s'est arrêté avant d'avoir fini ce décor"] });
		state.helper = null;
	}
	if (state.steps[state.index]?.kind === "review" && state.helper?.set) {
		writeDirector(state, rootDir);
		return { done: false, wait: true, slug, label: `Attente du 2e onglet : ${stepLabel({ kind: state.helper.kind, set: state.helper.set }, facts)}` };
	}
	if (state.index >= state.steps.length) {
		state.status = "done";
		// what stayed unmet is said: a report on disk, and a sentence the page and the agent pass on to the user
		const written = writeDirectorReport(state, facts, (id) => stepLabel({ kind: id.split(":")[0], set: id.split(":")[1] }, facts) ?? id);
		state.report = { report: written.file, summary: written.summary };
		writeDirector(state, rootDir);
		try { writeJournalReport({ rootDir, slug }); } catch { /* the journal's report (out/journal.md) never fails the end */ }
		return { done: true, slug, notes: state.notes, ...state.report };
	}
	const step = state.steps[state.index];
	state.pending = { id: step.id, fixes: 0, sentAt: new Date().toISOString() };
	writeDirector(state, rootDir);
	return { done: false, slug, step: stepView(state, step, facts, { message: stepMessage(state, step, facts) }) };
}
