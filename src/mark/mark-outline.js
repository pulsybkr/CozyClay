// The outline of a mark, drawn from its shape and seed alone: a list of closed polygons [[x, z], ...] in metres on the
// mark's own plane, centred on 0, the longest extent exactly `size`. No clock and no Math.random: the same mark always
// gives the same polygons.
const TAU = Math.PI * 2;

function rng(seed) {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// A closed lumpy ring: radius 1 plus a few low harmonics (amp / k each), stretched along `angle`.
function blob(rand, cx, cz, radius, amp, { points = 28, stretch = 1, angle = 0 } = {}) {
	const harmonics = [2, 3, 4, 5].map((k) => ({ k, phase: rand() * TAU, weight: (rand() * 0.6 + 0.4) * (amp / k) }));
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	return Array.from({ length: points }, (_, i) => {
		const a = (i / points) * TAU;
		const r = radius * (1 + harmonics.reduce((sum, h) => sum + h.weight * Math.sin(h.k * a + h.phase), 0));
		const [lx, lz] = [Math.cos(a) * r * stretch, Math.sin(a) * r];
		return [cx + lx * cos - lz * sin, cz + lx * sin + lz * cos];
	});
}

// A tapering strip along a wobbling line from x = -0.5 to 0.5, `width` at its fattest, offset sideways by `lane`.
function strip(rand, width, wobble, lane, { from = -0.5, to = 0.5, steps = 16 } = {}) {
	const [p1, p2, p3] = [rand() * TAU, rand() * TAU, rand() * TAU];
	const centre = (t) => lane + wobble * (Math.sin(t * 5 + p1) * 0.6 + Math.sin(t * 11 + p2) * 0.25);
	const half = (t) => Math.max(0.0015, (width / 2) * Math.pow(Math.sin(Math.PI * t), 0.6) * (0.75 + 0.25 * Math.sin(t * 9 + p3)));
	const at = (i) => i / steps;
	const side = (sign) => Array.from({ length: steps + 1 }, (_, i) => [from + (to - from) * at(i), centre(at(i)) + sign * half(at(i))]);
	return [...side(1), ...side(-1).reverse()];
}

function build(mark, rand) {
	switch (mark.shape) {
		case "puddle": return [blob(rand, 0, 0, 0.5, 0.2, { points: 32 })];
		case "stain": {
			const polygons = [blob(rand, 0, 0, 0.36, 0.34, { points: 28 })];
			for (let i = 0, n = 2 + Math.floor(rand() * 3); i < n; i += 1) {
				const [a, d] = [rand() * TAU, 0.5 + rand() * 0.25];
				polygons.push(blob(rand, Math.cos(a) * d, Math.sin(a) * d, 0.04 + rand() * 0.06, 0.2, { points: 10 }));
			}
			return polygons;
		}
		case "splash": {
			const polygons = [blob(rand, 0, 0, 0.2, 0.3, { points: 24 })];
			for (let i = 0, n = 9 + Math.floor(rand() * 5); i < n; i += 1) {
				const [a, d] = [(i / n) * TAU + (rand() - 0.5) * 0.4, 0.3 + rand() * 0.65];
				polygons.push(blob(rand, Math.cos(a) * d, Math.sin(a) * d, 0.03 + (1 - d) * 0.09, 0.15, { points: 10, stretch: 1.6 + rand() * 0.8, angle: a }));
			}
			return polygons;
		}
		case "trace": return [strip(rand, 0.22, 0.05, 0, { steps: 20 })];
		case "scratch": {
			const polygons = [strip(rand, 0.03, 0.04, 0)];
			for (let i = 0, n = Math.floor(rand() * 3); i < n; i += 1) {
				const from = -0.5 + rand() * 0.25;
				polygons.push(strip(rand, 0.014, 0.04, (rand() - 0.5) * 0.09, { from, to: from + 0.5 + rand() * 0.4 }));
			}
			return polygons;
		}
		default: return [];
	}
}

/** The polygons of a normalized mark (mark-record.js normalizeMark): [[[x, z], ...], ...]. */
export function markOutline(mark) {
	const polygons = build(mark, rng(mark.seed));
	const extent = Math.max(1e-6, ...polygons.flat().map(([x, z]) => Math.max(Math.abs(x), Math.abs(z))));
	const [cos, sin] = [Math.cos((mark.turn * Math.PI) / 180), Math.sin((mark.turn * Math.PI) / 180)];
	const scale = mark.size / 2 / extent;
	return polygons.map((polygon) => polygon.map(([x, z]) => {
		const [sx, sz] = [x * scale, z * scale * mark.aspect];
		return [Number((sx * cos - sz * sin).toFixed(5)), Number((sx * sin + sz * cos).toFixed(5))];
	}));
}
