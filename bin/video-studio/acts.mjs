// Acts of a long episode: episode.acts = [{ id, title, beat?, fromShot }] (fromShot: the shot id the act opens on) compiled
// into timeline.acts with their place in the edit, so the director can order its work and the audit can judge each act.
import { median } from "./pace-long.mjs";

/** timeline.acts from episode.acts and the compiled segments; each segment gets its `act` id. Empty when no acts are declared. */
export function compileActs(rawActs, segments, { fps = 24 } = {}) {
	if (!Array.isArray(rawActs) || !rawActs.length || !segments.length) return [];
	const firstSegment = new Map();
	segments.forEach((seg, i) => { if (!firstSegment.has(seg.shot)) firstSegment.set(seg.shot, i); });
	const seen = new Set();
	const starts = rawActs.map((act, i) => {
		const id = String(act?.id ?? `act${i + 1}`);
		if (seen.has(id)) throw new Error(`Act id "${id}" is used twice in episode.acts.`);
		seen.add(id);
		const ref = act?.fromShot ?? act?.startShot ?? act?.shot;
		if (ref === undefined || ref === null || ref === "") {
			if (i === 0) return 0;
			throw new Error(`Act "${id}" has no fromShot (the id of the shot it opens on).`);
		}
		const at = firstSegment.get(String(ref));
		if (at === undefined) throw new Error(`Act "${id}": fromShot "${ref}" is not a shot of the edit.`);
		return i === 0 ? 0 : at; // the first act always opens the film
	});
	for (let i = 1; i < starts.length; i += 1) {
		if (starts[i] <= starts[i - 1]) throw new Error(`Acts must follow the edit's order: "${rawActs[i].id ?? `act${i + 1}`}" (fromShot ${rawActs[i].fromShot ?? rawActs[i].startShot}) does not come after the previous act.`);
	}
	return rawActs.map((act, i) => {
		const from = starts[i], to = i + 1 < starts.length ? starts[i + 1] : segments.length; // [from, to)
		const id = String(act?.id ?? `act${i + 1}`);
		const inAct = segments.slice(from, to);
		inAct.forEach((seg) => { seg.act = id; });
		const startFrame = inAct[0].startFrame, endFrame = inAct[inAct.length - 1].endFrame;
		const durationSec = Number(((endFrame - startFrame) / fps).toFixed(3));
		return {
			id, title: String(act?.title ?? id), ...(act?.beat ? { beat: String(act.beat) } : {}),
			startShot: inAct[0].shot, fromShot: inAct[0].shot, endShot: inAct[inAct.length - 1].shot,
			startSegment: from, endSegment: to - 1, segmentCount: inAct.length,
			startFrame, endFrame, startSec: Number((startFrame / fps).toFixed(3)), endSec: Number((endFrame / fps).toFixed(3)), durationSec,
			cutsPerMin: durationSec > 0 ? Number(((inAct.length / durationSec) * 60).toFixed(1)) : 0,
			medianShotSec: Number(median(inAct.map((seg) => seg.durationSec)).toFixed(2)),
			sets: [...new Set(inAct.map((seg) => seg.set))],
			shotIds: [...new Set(inAct.map((seg) => seg.shot))],
		};
	});
}

export function renderActsMarkdown(acts) {
	if (!acts?.length) return [];
	return [
		"## Acts", "",
		"| Act | Title | Beat | Time | Dur | Cuts | Cuts/min | Median | Sets |",
		"|---|---|---|---|---|---|---|---|---|",
		...acts.map((act) => `| ${act.id} | ${act.title.replace(/\|/g, "\\|")} | ${act.beat ?? "—"} | ${act.startSec.toFixed(1)}–${act.endSec.toFixed(1)}s | ${act.durationSec.toFixed(1)}s | ${act.segmentCount} | ${act.cutsPerMin} | ${act.medianShotSec}s | ${act.sets.join(", ")} |`),
		"",
	];
}
