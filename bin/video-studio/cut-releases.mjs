// A shot can start with a release without generating a prop track (the
// motion compiler never held the object in this shot). Do not carry such a
// prop into the next gesture. An actual animated track always wins.
export function cutReleases(records) {
	const releases = new Map();
	for (const { shotRow, data } of records) {
		const f = Math.max(0, Math.round(shotRow.startFrame ?? 0));
		if (!f) continue;
		for (const [actor, actions] of Object.entries(data.spec ?? {})) {
			if (!Array.isArray(actions)) continue;
			for (const action of actions) {
				if (action?.[0] !== 0 || action[1] !== "release") continue;
				const prop = action[2]?.prop;
				if (!prop) continue;
				const id = data.propIds?.[prop] ?? prop;
				const who = data.actorIds?.[actor] ?? (Object.hasOwn(data.tracks ?? {}, actor) ? actor : actor.replaceAll("_", "-"));
				if (!Object.hasOwn(data.tracks ?? {}, who)) continue;
				if (!releases.has(id)) releases.set(id, new Map());
				releases.get(id).set(f, who);
			}
		}
	}
	return releases;
}
