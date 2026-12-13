// video_plan { merge: true }: a long episode is planned act by act, one call per act, instead of one call carrying 150+ shots.
// What a call sends is added to what episode.json already holds: sets by id, shots and acts by id, edit cues, fx,
// overlays, transitions and grades appended (a cue already there, same shot at the same moment, is not doubled). Without merge, video_plan replaces as before.
import { validateDirection } from "./cinematic.mjs";

const byId = (current, incoming) => {
	const out = [...(current ?? [])];
	for (const item of incoming) {
		const at = out.findIndex((old) => old?.id !== undefined && old.id === item?.id);
		if (at === -1) out.push(item); else out[at] = item;
	}
	return out;
};

const appended = (current, incoming, key) => {
	const seen = new Set((current ?? []).map(key));
	return [...(current ?? []), ...incoming.filter((item) => !seen.has(key(item)))];
};

/** { sets, shots, edit, fx, overlays, transitions, grades, acts } as video_plan should store them: the caller's own (merge false) or merged onto the episode's (merge true). */
export function mergePlanFields(episode, { sets, shots, edit, fx, overlays, transitions, grades, acts }, merge) {
	if (!merge) return { sets, shots, edit, fx, overlays, transitions, grades, acts };
	const cue = (entry) => `${entry?.shot}@${entry?.at ?? entry?.atWord ?? entry?.time ?? entry?.atSec ?? entry?.frame ?? ""}`;
	return {
		sets: sets ? { ...(episode.sets ?? {}), ...sets } : sets,
		shots: shots ? byId(episode.shots, shots) : shots,
		edit: edit ? appended(episode.edit, edit, cue) : edit,
		fx: fx ? appended(episode.fx, fx, (item) => JSON.stringify(item)) : fx,
		overlays: overlays ? appended(episode.overlays, overlays, (item) => JSON.stringify(item)) : overlays,
		transitions: transitions ? appended(episode.transitions, transitions, (item) => JSON.stringify(item)) : transitions,
		grades: grades ? appended(episode.grades, grades, (item) => JSON.stringify(item)) : grades,
		acts: acts ? byId(episode.acts, acts) : acts,
	};
}

const LISTS = ["acts", "sets", "shots", "edit", "fx", "overlays", "transitions", "grades"];
const VALUES = ["finish", "lead", "tail", "hook", "cinematic"];

/** True when a video_plan call carries something to store (a list or a value), false for a plain recompile. */
export const hasPlanFields = (fields) => LISTS.some((key) => fields[key]) || VALUES.some((key) => fields[key] !== undefined);

/** Stores a video_plan call's fields on the episode (merged when merge is true) and returns it; hook is the declared opening hook (plan-staging.mjs). */
export function applyPlanFields(episode, fields, merge) {
	const merged = mergePlanFields(episode, fields, merge);
	for (const key of LISTS) if (merged[key]) episode[key] = merged[key];
	for (const key of VALUES) if (fields[key] !== undefined) episode[key] = fields[key];
	validateDirection(episode);
	return episode;
}
