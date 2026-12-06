// The pace audit of a long episode (plan.mjs auditPace delegates here when the profile is long): the opening runs about
// 27+ cuts/min over its first 90 s, the median shot sits near 2.7 s, a hold of 4 to 12 s is fine (action inside), anything
// past 12 s warns, each act keeps a living pace, and the film lands near its target length. Warnings stay a short list.
const MAX_LISTED = 12;

export function median(values) {
	if (!values.length) return 0;
	const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const cap = (lines, what) => (lines.length > MAX_LISTED ? [...lines.slice(0, MAX_LISTED), `… and ${lines.length - MAX_LISTED} more ${what}.`] : lines);

export function longPaceWarnings({ segments, profile, acts, totalDurationSec, openingCutsPerMin, monotony }) {
	const out = [];
	const medianShotSec = Number(median(segments.map((seg) => seg.durationSec)).toFixed(2));
	if (totalDurationSec >= 30 && openingCutsPerMin < profile.openingMinCutsPerMin) {
		out.push(`Opening pace is slow (${openingCutsPerMin} cuts/min in the first ${profile.openingSec}s; target >= ${profile.openingMinCutsPerMin} cuts/min).`);
	}
	if (medianShotSec > 3.3) out.push(`Median shot is ${medianShotSec}s (long form targets about ${profile.medianTargetSec}s): cut more often, on a change of shot size.`);
	const tooLong = segments.filter((seg) => seg.durationSec > profile.holdWarnSec);
	out.push(...cap(tooLong.map((seg) => `Long shot ${seg.id} (${seg.shot}) is ${seg.durationSec.toFixed(2)}s (> ${profile.holdWarnSec}s): split it, or keep it only with action inside.`), "long shots"));
	const holds = segments.filter((seg) => seg.durationSec > 6);
	if (segments.length >= 20 && holds.length > segments.length * 0.1) out.push(`${holds.length} of ${segments.length} shots hold more than 6s: holds are the exception in long form (under 10% of the cuts).`);
	for (const act of acts) {
		if (act.segmentCount >= 4 && act.cutsPerMin < profile.minActCutsPerMin) out.push(`Act ${act.id} "${act.title}" is slow (${act.cutsPerMin} cuts/min; target >= ${profile.minActCutsPerMin}).`);
	}
	if (!acts.length && totalDurationSec >= 120) out.push("No acts declared (episode.acts): structure a long episode in acts (video_plan acts: [{ id, title, fromShot }]).");
	if (profile.targetSec && totalDurationSec > 0 && Math.abs(totalDurationSec - profile.targetSec) > profile.targetSec * 0.2) {
		out.push(`Length is ${totalDurationSec.toFixed(0)}s for a target of ${profile.targetSec}s (more than 20% off): adjust the script.`);
	}
	out.push(...cap(monotony.map((m) => `Consecutive identical framing ${m.prev} -> ${m.next} (${m.set}: ${m.size}/${m.view}).`), "identical framings"));
	return { warnings: out, medianShotSec };
}
