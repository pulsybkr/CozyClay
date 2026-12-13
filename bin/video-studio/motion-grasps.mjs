// Merge per-shot shape tables into the character's scene-long take. Local
// metres depend on the character scale used when compiling each shot.
export function sceneGrasps(total, scale) {
	const frames = Array(total).fill(null), shapes = [], manual = Array(total).fill(0);
	const body = Array(total).fill(null), bend = Array(total).fill(false);
	function put(take, start, end) {
		const g = take.grasps, offset = shapes.length, ratio = (take.scale ?? 1) / scale;
		const resize = v => ratio === 1 ? v : v.map(x => x * ratio);
		for (const parts of g?.shapes ?? []) shapes.push(parts.map(part => ({
			...part, half: resize(part.half), offset: resize(part.offset),
		})));
		for (let f = start; f <= end; f++) {
			const k = Math.min(take.frameCount - 1, f - start);
			frames[f] = g?.frames[k]?.map(p => ({
				...p, shape: p.shape + offset, offset: resize(p.offset),
				...(p.sip ? { sip: { ...p.sip, rim: resize(p.sip.rim) } } : {}),
			})) ?? null;
			manual[f] = g?.manual?.[k] ?? 0;
			body[f] = g?.body?.[k] ?? null;
			bend[f] = Array.isArray(g?.bend) ? g.bend[k] : Boolean(g?.bend);
		}
	}
	function copy(to, from) {
		for (const channel of [frames, manual, body, bend]) channel[to] = channel[from];
	}
	function channels() {
		if (!frames.some(Boolean)) return {};
		return { grasps: { shapes, frames, ...(manual.some(Boolean) ? { manual } : {}),
			...(body.some(Boolean) ? { body, bend } : {}) } };
	}
	return { put, copy, channels };
}
