/**
 * The arithmetic every procedural material tile is drawn with (material-textures.js, material-textures-room.js):
 * integer hashes, value noise, fractal noise and Worley cells, all seamless over a 0..1 tile so the tile repeats
 * without a seam, and all from integers so every machine draws the same pixels. No three.js, no DOM.
 */

export function hash(x, y, seed) {
	let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
	h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const wrap = (i, n) => ((i % n) + n) % n;
const smooth = (t) => t * t * (3 - 2 * t);
export const step = (a, b, x) => smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));

/** Value noise on a px by py lattice over the tile, seamless at its edges. */
export function noise(u, v, px, py, seed) {
	const x = u * px, y = v * py, ix = Math.floor(x), iy = Math.floor(y);
	const fx = smooth(x - ix), fy = smooth(y - iy);
	const x0 = wrap(ix, px), x1 = wrap(ix + 1, px), y0 = wrap(iy, py), y1 = wrap(iy + 1, py);
	const a = hash(x0, y0, seed), b = hash(x1, y0, seed), c = hash(x0, y1, seed), d = hash(x1, y1, seed);
	return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export function fbm(u, v, px, py, octaves, seed) {
	let sum = 0, amp = 0.5, total = 0;
	for (let o = 0; o < octaves; o += 1) {
		sum += amp * noise(u, v, px << o, py << o, seed + o);
		total += amp;
		amp /= 2;
	}
	return sum / total;
}

/** Worley cells on an n by n jittered grid, seamless: the nearest and second
 * nearest feature distances (tile units) and the nearest cell's hash. */
export function cells(u, v, n, seed) {
	const x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y);
	let f1 = 9, f2 = 9, id = 0;
	for (let dy = -1; dy <= 1; dy += 1) {
		for (let dx = -1; dx <= 1; dx += 1) {
			const cx = ix + dx, cy = iy + dy, wx = wrap(cx, n), wy = wrap(cy, n);
			const d = Math.hypot(cx + hash(wx, wy, seed) - x, cy + hash(wx, wy, seed + 1) - y) / n;
			if (d < f1) {
				f2 = f1;
				f1 = d;
				id = hash(wx, wy, seed + 2);
			} else if (d < f2) f2 = d;
		}
	}
	return { f1, f2, id };
}
