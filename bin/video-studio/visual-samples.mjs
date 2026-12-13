// Timeline cues are local to the source take. Studio ranges include both
// endpoints, even when the take has been shortened since planning.
export function visualSamples(shot, row) {
	const start = row?.startFrame ?? 0;
	const end = row?.endFrame ?? start + (shot?.neededFrames ?? 1) - 1;
	if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) return [];
	const last = end - start;
	const { acting, edit, focus } = shot?.direction ?? {};
	const kind = shot?.blocking?.kind;
	const contact = ["handoff", "hug", "handshake"].includes(kind);
	const detail = contact || focus === "hands";
	const fallback = contact ? (kind === "handoff" ? 0.6 : 0.43) : 0.5;
	const cue = [shot?.blocking?.frame, edit?.frame].find(Number.isSafeInteger);
	const key = Math.min(last, Math.max(0, cue ?? Math.round(last * fallback)));
	const frames = new Map();
	const add = (local, label) => {
		const frame = start + Math.min(last, Math.max(0, local));
		if (!frames.has(frame)) frames.set(frame, label);
	};

	add(key, contact ? "Contact prévu" : "Instant clé");
	if (Number.isSafeInteger(acting?.frame) && Number.isSafeInteger(acting.over) && acting.over >= 0) {
		add(acting.frame + acting.over, "Fin de réaction");
	}
	add(0, "Début");
	add(last, detail ? "Retrait" : "Fin");
	if (detail) {
		add(key - Math.min(7, Math.round(key / 2)), "Approche");
		// blocking-pair releases the prop five frames after the handoff.
		if (frames.size < 5) add(key + (kind === "handoff" ? 6 : 8), kind === "handoff" ? "Après la remise" : "Après le geste");
	}
	if (frames.size < 3) add(Math.round(last / 2), "Milieu");
	return [...frames].map(([frame, label]) => ({ frame, label })).sort((a, b) => a.frame - b.frame);
}
