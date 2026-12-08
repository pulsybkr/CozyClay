// The Studio side of the episode journal (bin/video-studio/journal.mjs). agentJournal(state) listens to one agent session
// (agent-runner.mjs subscribes it next to its own transcript listener) and writes, surface "studio", actor the model: a
// `tool` line per executed tool (args masked and cut, ms, ok, error, result summary), a `session` line the first time the
// session touches an episode, and the turn's final answer as a `message` (role "answer"). video_note writes its own `note`
// (video-journal-tools.mjs), so it gets no tool line.
// Which episode a call belongs to, in order: its `slug` argument; the episode of the turn when the director sent it (the
// route notes each step it hands to the page, noteDirectorTurn); the episode the Studio last opened or saved through this
// server (noteStudioEpisode: the project routes and the Studio events), inferred; the last episode a call of this session
// named, inferred. None: nothing is written. The open project's own mark (workspace.videoEpisode) is not read: the turn's
// context does not carry it, and exporting the project (tens of MB) for every call is not worth it.
// Also here: the long tools' phases (phaseJournal: render-clips.mjs, master.mjs), the surface they run for (journalScoped:
// the agent's video tools run inside it), and the Studio's project saves (journalSave, projectChanges).
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { journalFile, logEvent, summarizeResult } from "../video-studio/journal.mjs";

/** Where the Studio's lines go (a test points rootDir at its folder and freezes the clock); the sidecar keeps the defaults. */
export const studioJournal = { rootDir: undefined, now: () => Date.now() };

// The agent's video tools run inside this scope: what they start (a render, a master) writes its phases as the Studio's,
// with the model that called it; a call in flight is known by its toolCallId from its start event to its end.
const scope = new AsyncLocalStorage();
const inflight = new Map();
/** The handler, run in the Studio agent's scope; same arguments, same answer, same error. */
export const journalScoped = (handler) => (args, context) => scope.run({ surface: "studio", actor: inflight.get(context?.toolCallId) ?? null }, () => handler(args, context));
/** The model that made the tool call running now, or null. */
export const scopedActor = () => scope.getStore()?.actor ?? null;

/**
 * A writer of `phase` lines for one long tool's run: phase(name, ms, clip?, end?), end: when the phase ended (default now).
 * surface: the caller's when it says (the Studio's routes), else the agent's scope, else "mcp" (the MCP server calls these
 * functions without one). Never throws.
 */
export function phaseJournal({ rootDir, slug, tool, surface = null }) {
	const store = scope.getStore();
	return (name, ms, clip, end) => logEvent({ rootDir, slug, surface: surface ?? store?.surface ?? "mcp", actor: store?.actor ?? null, kind: "phase", tool, name, ms: Math.max(0, Math.round(ms)), clip, ...(Number.isFinite(end) ? { now: () => end } : {}) });
}

// The director's steps as the page received them: { slug, rootDir, step, head } (the newest last, at most 32).
const HEAD = 200;
const directorTurns = [];
/** The director route handed `step` (its message) to the page: the turn that carries it works on `slug`. */
export function noteDirectorTurn({ slug, rootDir, step }) {
	if (typeof step?.message !== "string" || !step.message.trim()) return;
	directorTurns.push({ slug, rootDir, step: step.id ?? null, head: step.message.trim().slice(0, HEAD) });
	if (directorTurns.length > 32) directorTurns.shift();
}
const directorTurnOf = (text) => (typeof text === "string" ? directorTurns.findLast((turn) => text.includes(turn.head)) ?? null : null);

let studioEpisode = null;
/** The Studio opened or saved this episode through this server (null forgets it). */
export function noteStudioEpisode(target) {
	studioEpisode = typeof target?.slug === "string" ? { slug: target.slug, rootDir: target.rootDir } : null;
}

const answerOf = (messages) => {
	const last = (Array.isArray(messages) ? messages : []).findLast((message) => message?.role === "assistant");
	return (Array.isArray(last?.content) ? last.content : []).filter((part) => part?.type === "text" && typeof part.text === "string").map((part) => part.text).join("\n").trim();
};
const errorOf = (result) => (Array.isArray(result?.content) ? result.content.find((part) => part?.type === "text")?.text : null) || "Tool execution failed.";

/** The pi Agent listener of one session (state: the runner's session state). Synchronous, and it never throws. */
export function agentJournal(state) {
	const calls = new Map(), opened = new Set();
	let named = null, turn = null;
	const actor = () => state.currentModel?.id ?? (typeof state.lastInput?.model === "string" ? state.lastInput.model : null);
	const write = (target, fields) => logEvent({ rootDir: target.rootDir, slug: target.slug, surface: "studio", actor: actor(), now: studioJournal.now, ...(target.inferred ? { inferred: true } : {}), ...fields });
	const session = (target, at) => {
		const key = `${target.rootDir ?? ""}\u0000${target.slug}`;
		if (opened.has(key)) return;
		const model = [state.provider, state.currentModel?.id].filter(Boolean).join("/") || actor() || undefined;
		if (logEvent({ rootDir: target.rootDir, slug: target.slug, surface: "studio", actor: actor(), kind: "session", model, now: () => at })) opened.add(key);
	};
	const turnOf = () => {
		if (turn?.input !== state.lastInput) turn = { input: state.lastInput, director: directorTurnOf(state.lastInput?.text), last: null };
		return turn;
	};
	const targetOf = (args) => {
		if (typeof args?.slug === "string" && args.slug) return { slug: args.slug, rootDir: studioJournal.rootDir, named: true };
		const { director } = turnOf();
		if (director) return { slug: director.slug, rootDir: director.rootDir };
		const known = studioEpisode ?? named;
		return known ? { ...known, inferred: true } : null;
	};
	const start = (event) => {
		const target = targetOf(event.args);
		calls.set(event.toolCallId, { at: studioJournal.now(), target, args: event.args });
		inflight.set(event.toolCallId, actor());
		if (target) session(target, studioJournal.now());
	};
	const end = (event) => {
		const call = calls.get(event.toolCallId) ?? { at: studioJournal.now(), target: targetOf(null), args: undefined };
		calls.delete(event.toolCallId);
		inflight.delete(event.toolCallId);
		const { target } = call;
		if (!target) return;
		session(target, call.at);
		if (target.named && journalFile(target)) named = { slug: target.slug, rootDir: target.rootDir };
		if (event.toolName !== "video_note") {
			const summary = event.isError ? { ok: false, error: errorOf(event.result) } : summarizeResult(event.result?.details !== undefined ? event.result.details : event.result);
			const { ok, error, ...result } = summary;
			write(target, { kind: "tool", name: event.toolName, args: call.args, ms: Math.max(0, studioJournal.now() - call.at), ok, error, result });
		}
		turnOf().last = target;
	};
	const finish = (event) => {
		const { director, last } = turnOf();
		turn = null;
		const target = director ?? last;
		const text = answerOf(event.messages);
		if (!target || !text) return;
		session(target, studioJournal.now());
		write(target, { kind: "message", role: "answer", ...(director?.step ? { step: director.step } : {}), text });
	};
	return (event) => {
		try {
			if (state.surface !== "studio") return;
			if (event?.type === "tool_execution_start") start(event);
			else if (event?.type === "tool_execution_end") end(event);
			else if (event?.type === "agent_end") finish(event);
		} catch { /* the journal never changes the turn it records */ }
	};
}

// A project save: what changed, scene by scene, compared by id (never the whole project serialised): objects (lights
// apart), characters, shots, lights added / removed / changed; the shots whose camera changed (ids, at most 10); whether
// the scene's light settings (stage.lighting, stage.keyLight) changed. An element counts as changed when its own JSON does.
const scenesOf = (project) => (Array.isArray(project) ? project : project?.scenesDocument?.scenes ?? project?.scenes?.scenes ?? []);
const isLight = (object) => object?.renderer === "light";
const GROUPS = {
	objects: (scene) => (scene?.objects ?? []).filter((object) => !isLight(object)),
	lights: (scene) => (scene?.objects ?? []).filter(isLight),
	characters: (scene) => scene?.stage?.characters ?? [],
	shots: (scene) => scene?.shotDocument?.shots ?? [],
};
const same = (a, b) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function compareById(before, after) {
	const old = new Map(before.map((item) => [item?.id, item]));
	const ids = new Set(after.map((item) => item?.id));
	const out = { added: 0, removed: before.filter((item) => !ids.has(item?.id)).length, changed: 0 };
	for (const item of after) {
		if (!old.has(item?.id)) out.added += 1;
		else if (!same(old.get(item.id), item)) out.changed += 1;
	}
	return out;
}

/** { <scene id>: { added?, removed?, objects?, lights?, characters?, shots?: { added, removed, changed }, cameras?: [ids], lighting?: true } }, only what changed. */
export function projectChanges(before, after) {
	const old = new Map(scenesOf(before).map((scene) => [scene?.id, scene]));
	const changes = {};
	for (const scene of scenesOf(after)) {
		const prev = old.get(scene?.id);
		old.delete(scene?.id);
		const entry = prev ? {} : { added: true };
		for (const [group, list] of Object.entries(GROUPS)) {
			const counts = compareById(list(prev), list(scene));
			if (counts.added || counts.removed || counts.changed) entry[group] = counts;
		}
		const cameras = prev ? GROUPS.shots(scene).filter((shot) => {
			const was = GROUPS.shots(prev).find((row) => row?.id === shot?.id);
			return was && !(same(was.cameraKeys, shot.cameraKeys) && same(was.camera, shot.camera));
		}).map((shot) => shot.id) : [];
		if (cameras.length) entry.cameras = cameras.slice(0, 10);
		if (prev && !(same(prev.stage?.lighting, scene.stage?.lighting) && same(prev.stage?.keyLight, scene.stage?.keyLight))) entry.lighting = true;
		if (Object.keys(entry).length) changes[scene?.id] = entry;
	}
	for (const id of old.keys()) changes[id] = { removed: true };
	return changes;
}

/**
 * The Studio saved `after` (a parsed project) over the episode's project; `previous`: the file the save replaced (its .bak),
 * or null when there was none. One `save` line when something changed, none otherwise. Never throws.
 */
export function journalSave({ rootDir, slug, previous, after }) {
	try {
		if (!journalFile({ rootDir, slug })) return null;
		const before = previous && existsSync(previous) ? JSON.parse(readFileSync(previous, "utf8")) : [];
		const changes = projectChanges(before, after);
		return Object.keys(changes).length ? logEvent({ rootDir, slug, surface: "studio", actor: null, kind: "save", changes, now: studioJournal.now }) : null;
	} catch {
		return null;
	}
}
