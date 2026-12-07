// The page side of the video director (bin/video-studio/director.mjs): one loop per page that asks the server for the
// next step, sends its message to the Studio's Agent box as a new turn (agent-bus.js) and, when that turn has ended,
// asks again, until the director says done. The server decides the steps and checks each one; this only carries them.
// A step marked fresh starts a new conversation first (each set's messages stand alone; an empty context is faster).
// The loop pauses (Reprendre resumes it) when the user stops a turn or no Agent box is open. A page reloaded while a turn
// ran resumes by itself once the Agent box is back, sending that step again; so does Reprendre after a failed turn.
// Two lanes (« 2 décors en parallèle »): the tab that starts the director runs the main lane and opens a second Studio
// tab (?videoHelper=<slug>) that runs the helping lane (director-help.mjs) with its own Agent box. Each tab is known to
// the server by a tab id kept in sessionStorage (a reload keeps it); a step marked reload first opens the saved project
// in this tab, so the sets the other tab made are there. A step marked cast first puts the episode's anime figures and
// faces on the characters (dressCast), then opens the project again. The helping lane's status is kept per tab (sessionStorage).
import { studioAgent, watchStudioAgent } from "./agent-bus.js";

const STORAGE_KEY = "cozyclay.video.director";
const HELP_PARAM = "videoHelper";
const RESUME_DELAY_MS = 3000;
const WAIT_MS = 5000;
const SETTLE_MS = 1000;
const listeners = new Set();
const helperSlug = () => { try { return new URLSearchParams(globalThis.location?.search ?? "").get(HELP_PARAM); } catch { return null; } };
const store = () => (helperSlug() ? globalThis.sessionStorage : globalThis.localStorage);
let status = readStored();
let running = false;
let unsent = null;

function tabId() {
	try {
		let id = globalThis.sessionStorage?.getItem(`${STORAGE_KEY}.tab`);
		if (!id) { id = globalThis.crypto.randomUUID(); globalThis.sessionStorage?.setItem(`${STORAGE_KEY}.tab`, id); }
		return id;
	} catch { return null; }
}

function readStored() {
	try {
		const kept = JSON.parse(store()?.getItem(STORAGE_KEY) ?? "null");
		if (!kept?.slug) return null;
		// "running" in storage: the page went away during the loop; its turn never reached the director.
		return kept.state === "running" ? { ...kept, state: "interrupted", retry: true, note: "Reprise après rechargement de la page…" } : kept.state === "done" ? kept : { ...kept, state: "paused" };
	} catch { return null; }
}

function update(patch) {
	status = { ...(status ?? {}), ...patch };
	try { store()?.setItem(STORAGE_KEY, JSON.stringify(status)); } catch { /* the status stays in this page */ }
	for (const listener of [...listeners]) listener(status);
}

/** The director as this page sees it: { slug, lane: "main" | "help", state: "running" | "paused" | "interrupted" | "done" | "error", label, index, total, note, notes } or null. */
export const directorStatus = () => status;

export function subscribeDirector(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

async function post(url, body = null) {
	const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
	return data;
}

/** Resolves with the store's state once pred(state) holds. */
function until(chat, pred) {
	return new Promise((resolve) => {
		if (pred(chat.getState())) { resolve(chat.getState()); return; }
		const unsubscribe = chat.subscribe((state) => { if (pred(state)) { unsubscribe(); resolve(state); } });
	});
}

/** What the agent wrote in the turn that just ended, every answer of it (the server keeps the chef's bible and the « Non réalisé : » lines). */
function lastReply(state) {
	const items = state.items ?? [];
	const from = items.findLastIndex((item) => item.kind === "user");
	return items.slice(from + 1).filter((item) => item.kind === "assistant").map((item) => item.text).join("\n\n").slice(-6000) || null;
}

/** The saved project into this tab, on the step's scene (two lanes: the other tab saved its sets there). */
async function reopenProject(slug, sceneId) {
	const res = await fetch(`/agent/video/episodes/${encodeURIComponent(slug)}/project`);
	if (!res.ok || !globalThis.window?.__cozyclayProject?.open) throw new Error("Le projet de l'épisode n'a pas pu être rouvert dans cet onglet.");
	const project = await res.json();
	if (sceneId && project?.scenes) project.scenes.activeSceneId = sceneId;
	await globalThis.window.__cozyclayProject.open(JSON.stringify(project));
	await sleep(SETTLE_MS); // the Agent box reads the opened document's identity (host, epoch) before the turn goes
}

/**
 * The cast's figures onto this tab's characters (a step marked cast): the live project goes into the episode file first, so
 * nothing made since the last save is lost, then the server puts each figure and the plan's faces on it. True: it changed.
 */
async function dressCast(slug) {
	const project = globalThis.window?.__cozyclayProject;
	if (!project?.export) return false;
	const at = `/agent/video/episodes/${encodeURIComponent(slug)}`, detail = await fetch(at).then(r => r.json()).catch(() => null);
	const text = await project.export(detail?.title || slug);
	const saved = await fetch(`${at}/project`, { method: "PUT", headers: { "content-type": "application/json" }, body: typeof text === "string" ? text : JSON.stringify(text) });
	if (!saved.ok) throw new Error("Le projet n'a pas pu être enregistré avant la pose des personnages.");
	return (await post(`${at}/director/cast`)).changed === true;
}

const paused = (note, retry = false) => { update({ state: "paused", note, retry }); return false; };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One step: the next message once the Agent is idle, then its turn to the end. False: the loop pauses. */
async function step(slug, force) {
	let agent = studioAgent();
	if (!agent) return paused("Ouvre le panneau Agent du Studio, puis Reprendre.", status?.retry === true);
	await until(agent.store, (state) => !state.streaming);
	// A step the server gave but no turn carried yet (paused before it went) goes first: asking again would check it unrun.
	if (!unsent || unsent.slug !== slug) {
		const help = status?.lane === "help";
		const next = await post(`/agent/video/episodes/${encodeURIComponent(slug)}/director/${help ? "help" : "next"}`, { retry: status?.retry === true, reply: status?.reply ?? null, tab: tabId(), force });
		update({ retry: false, reply: null });
		if (next.busy) return paused(help ? "Un autre onglet aide déjà ce réalisateur." : "Ce réalisateur tourne dans un autre onglet. Reprendre le reprend ici.");
		if (next.wait) { update({ label: next.label, note: "" }); await sleep(WAIT_MS); return status?.state === "running"; }
		if (next.failed) { update({ state: "error", label: "Préparation impossible", note: next.error || "", notes: next.notes ?? [] }); return false; }
		if (next.done) { update({ state: "done", label: help ? "2e onglet : plus aucun décor à prendre" : "Vidéo terminée", notes: next.notes ?? [], note: help ? "" : next.summary ?? "" }); return false; }
		unsent = { slug, ...next.step };
		update({ label: unsent.label, index: unsent.index, total: unsent.total });
	}
	if (status?.state !== "running") return false;
	agent = studioAgent();
	if (!agent) return paused("Le panneau Agent s'est fermé : rouvre-le, puis Reprendre.");
	await until(agent.store, (state) => !state.streaming); // a message typed meanwhile went first
	if (unsent.cast && await dressCast(slug)) unsent.reload = true;
	if (unsent.reload) await reopenProject(slug, unsent.sceneId);
	if (unsent.fresh) agent.store.newSession?.();
	agent.send(unsent.message, unsent.agent ? { ...unsent.agent, attachments: [] } : null); // the chef's or the set worker's model (Video Studio)
	if (!agent.store.getState().streaming) return paused("L'Agent n'a pas pu démarrer ce tour (scène pas prête ?). Reprendre le renverra.");
	unsent = null;
	const ended = await until(agent.store, (state) => !state.streaming);
	update({ reply: lastReply(ended) });
	if (ended.lastTurn?.status === "stopped") return paused("Tour arrêté. Reprendre vérifie cette étape et continue.");
	if (ended.lastTurn?.status === "failed") return paused(`Le tour a échoué${ended.lastTurn.failure?.message ? ` (${ended.lastTurn.failure.message})` : ""}. Reprendre renvoie cette étape.`, true);
	return status?.state === "running";
}

/** runDirector(slug, { force? }): runs (or resumes) that episode's director lane in this page until it is done or pauses. force: take the main lane from another tab. */
export async function runDirector(slug, { force = false } = {}) {
	if (!slug) return;
	if (running) { if (status?.slug === slug) update({ state: "running", note: "" }); return; }
	running = true;
	const lane = helperSlug() === slug ? "help" : "main";
	update({ slug, lane, state: "running", note: "", ...(status?.slug === slug ? {} : { label: "Démarrage…", index: 0, total: 0, notes: [], retry: false, reply: null }) });
	try { let first = force; while (await step(slug, first)) first = false; }
	catch (error) { update({ state: "error", note: error?.message || String(error) }); }
	finally { running = false; }
}

/** startDirector({ videoId?, idea?, aspect, voice, mp4, lanes? }) -> slug; the server creates the director, this page runs it. lanes 2: a second Studio tab helps. */
export async function startDirector(input) {
	const helper = input.lanes === 2 ? globalThis.open?.("about:blank", "_blank", "popup,width=1400,height=900") : null; // opened during the click (or the browser blocks it), as its own window: a background tab is throttled, its Studio stalls
	try {
		const { slug } = await post("/agent/video/director/start", input);
		if (helper) helper.location.href = `${globalThis.location.pathname}?${HELP_PARAM}=${encodeURIComponent(slug)}`;
		runDirector(slug);
		return slug;
	} catch (error) { helper?.close(); throw error; }
}

/** Pause: the running turn is stopped and the director waits for Reprendre. */
export async function pauseDirector() {
	if (!status?.slug) return;
	update({ state: "paused", note: "En pause." });
	studioAgent()?.store.stop?.();
	if (status.lane !== "help") await post(`/agent/video/episodes/${encodeURIComponent(status.slug)}/director/stop`).catch(() => {});
}

/**
 * The server's director.start event (the agent's video_direct tool) runs it here, when this page has the Agent box; a
 * director the page left running (reload) resumes as soon as the Agent box is mounted; a helper tab starts helping then.
 */
export function listenDirectorEvents() {
	// After a reload the Agent box first restores its last conversation: the step goes once that has settled.
	const help = helperSlug();
	const resume = (agent) => {
		const wanted = help ? !running && status?.state !== "done" && status?.state !== "paused" : status?.state === "interrupted";
		if (agent && wanted) setTimeout(() => { if (studioAgent() && !running) runDirector(help || status.slug); }, RESUME_DELAY_MS);
	};
	const unwatch = watchStudioAgent(resume);
	resume(studioAgent());
	if (help || typeof EventSource === "undefined") return unwatch;
	const events = new EventSource("/agent/video/events");
	events.onmessage = (message) => {
		try {
			const event = JSON.parse(message.data);
			if (event?.type === "director.start" && event.slug && studioAgent()) runDirector(event.slug);
		} catch { /* not an event of ours */ }
	};
	return () => { events.close(); unwatch(); };
}
