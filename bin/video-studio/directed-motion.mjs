import { actShot } from "./acting-direction.mjs";
import { blockShot } from "./blocking.mjs";
import { frameEpisodeShots } from "./frame-shots.mjs";

// A motion uses Lowvis ids, the plan uses cast names and the Studio stores
// its own ids. Keep ambiguous names for the blocking solver to reject.
export function withCast(ids, characters) {
	const names = new Map((characters ?? []).map(c => [c.id, [c.subject, c.name].filter(Boolean)]));
	const cast = Object.fromEntries(Object.entries(ids.characters ?? {}).map(([id, key]) => [id, names.get(key) ?? []]));
	return { ...ids, cast };
}

// The motion is already installed. A blocked camera should be reported
// without asking the caller to compile and save the very same take again.
export function frameInstalledShot(shot, slug, rootDir) {
	if (!shot.direction?.camera || shot.direction.camera.locked) return {};
	try {
		const result = frameEpisodeShots({ slug, rootDir, shotId: shot.id });
		return { framing: result.shots[0] };
	} catch (error) {
		return { framing: { status: "skipped", why: error.message } };
	}
}

export function stageShot(shot, scene, spec, ids) {
	const staged = blockShot(shot, scene, spec, ids);
	const reaction = actShot(shot, staged.scene, staged.spec, ids);
	return { ...staged, spec: reaction.spec, notes: [...(staged.notes ?? []), ...reaction.notes] };
}
