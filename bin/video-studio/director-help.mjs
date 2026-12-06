// The video director's second lane (input.lanes 2): a second Studio tab builds and shoots sets alongside the main tab.
// It takes the last set the main lane has not reached yet, builds it, shoots it, then takes the next one from the end,
// so the two lanes meet in the middle; the main lane skips the sets listed in state.helped and starts the review only
// when the helper holds no set (director.mjs). Each tab saves only its open scene into the episode file while two lanes
// run (project-merge.mjs), and opens the saved project before each set (step.reload), so neither undoes the other.
// state.helper = { tab, at, set, kind: "build" | "shoot", pending: { fixes, sentAt, chef } } while a set is held.
import { episodeFacts, setOrder } from "./director-gate.mjs";
import { LANE_LEASE_MS, readDirector, settle, stepLabel, stepMessage, stepView, writeDirector } from "./director.mjs";

const now = () => new Date().toISOString();

/** The next set this lane may take: from the end, one the main lane has neither reached nor started, nor helped yet. */
function claimable(state, facts) {
	const ahead = (setId) => state.steps.findIndex((step) => step.set === setId) > state.index;
	return setOrder(facts.timeline).filter((setId) => ahead(setId) && !(state.helped ?? []).includes(setId)).at(-1) ?? null;
}

function view(state, facts, extra = {}) {
	const step = { id: `${state.helper.kind}:${state.helper.set}`, kind: state.helper.kind, set: state.helper.set };
	// This tab opens the episode once, before its first turn (or again after a reload of the page: retry).
	const reload = !state.helper.opened || extra.fresh === true;
	state.helper.opened = true;
	return stepView(state, step, facts, { message: stepMessage(state, step, facts), reload, ...extra, label: `2e onglet · ${extra.label ?? stepLabel(step, facts)}` });
}

/**
 * helpDirectorStep({ slug, tab, retry?, reply? }) -> { done: true } (nothing left to help with) | { busy: true }
 *   | { wait: true, label } (the plan is not ready yet) | { done: false, step } (as nextDirectorStep's)
 */
export function helpDirectorStep({ slug, rootDir, tab, retry = false, reply = null }) {
	const state = readDirector({ slug, rootDir });
	if (!state) throw new Error(`Aucun réalisateur pour « ${slug} ».`);
	if (state.status !== "running" || state.input.lanes !== 2) return { done: true, slug };
	const helper = state.helper;
	if (helper?.tab && helper.tab !== tab && Date.now() - Date.parse(helper.at) < LANE_LEASE_MS) return { busy: true, slug };
	const facts = episodeFacts(slug, rootDir);
	if (state.steps.length === 1) return { wait: true, slug, label: "2e onglet · attente de la préparation" };
	state.helper = { ...(helper ?? {}), tab, at: now() };
	const lane = state.helper;
	if (lane.set && lane.pending && retry) {
		lane.pending.sentAt = now();
		const step = view(state, facts, { label: `${stepLabel({ kind: lane.kind, set: lane.set }, facts)} · reprise`, fresh: true });
		writeDirector(state, rootDir);
		return { done: false, slug, step };
	}
	if (lane.set && lane.pending) {
		const step = { id: `${lane.kind}:${lane.set}`, kind: lane.kind, set: lane.set };
		const { fix, issues } = settle(state, lane.pending, step, facts, reply);
		if (fix) { writeDirector(state, rootDir); return { done: false, slug, step: { ...fix, label: `2e onglet · ${fix.label}` } }; }
		if (issues.length) state.notes.push({ step: step.id, issues });
		if (lane.kind === "build") {
			Object.assign(lane, { kind: "shoot", pending: { fixes: 0, sentAt: now() } });
			const step = view(state, facts);
			writeDirector(state, rootDir);
			return { done: false, slug, step };
		}
		Object.assign(lane, { set: null, kind: null, pending: null });
	}
	const next = claimable(state, facts);
	if (!next) { writeDirector(state, rootDir); return { done: true, slug }; }
	state.helped = [...(state.helped ?? []), next];
	Object.assign(lane, { set: next, kind: "build", pending: { fixes: 0, sentAt: now() } });
	const step = view(state, facts);
	writeDirector(state, rootDir);
	return { done: false, slug, step };
}
