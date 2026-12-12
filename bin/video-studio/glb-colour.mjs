// The dominant flat colour of a GLB (a plain material colour weighted by the vertices it covers), for the pieces of a broken
// imported model: they are boxes, and a box in the model's own colour reads as the same thing. A model that is all texture has none.
const toHex = (linear) => {
	const srgb = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
	return `#${linear.slice(0, 3).map((c) => srgb(c).toString(16).padStart(2, "0")).join("")}`;
};

/** "#rrggbb" of the plain material colour that covers the most vertices of the GLB `bytes` (an ArrayBuffer), or null. */
export function dominantGlbColour(bytes) {
	try {
		const view = new DataView(bytes);
		if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(16, true) !== 0x4e4f534a) return null;
		const json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, view.getUint32(12, true))));
		const weight = new Map();
		for (const mesh of json.meshes ?? []) {
			for (const prim of mesh.primitives ?? []) {
				const material = json.materials?.[prim.material]?.pbrMetallicRoughness;
				if (!material || material.baseColorTexture) continue;
				weight.set(prim.material, (weight.get(prim.material) ?? 0) + (json.accessors?.[prim.attributes?.POSITION]?.count ?? 1));
			}
		}
		const best = [...weight].sort((a, b) => b[1] - a[1])[0];
		if (!best) return null;
		const factor = json.materials[best[0]].pbrMetallicRoughness.baseColorFactor ?? [1, 1, 1, 1];
		return toHex(factor);
	} catch { return null; }
}
