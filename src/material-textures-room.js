/**
 * Room surfaces for the material presets (material-presets.js parquet, chevron, tile, checker, carpet, wallpaper,
 * wallpaper-motif, plaster, polished-concrete, paneling): floors and walls drawn by code, so a set's large surfaces
 * carry a readable pattern instead of one flat colour. Same contract as material-textures.js (its PATTERNS spreads
 * these in): (u, v) over one seamless tile, 0..1 each, to [albedo, height, roughness, mask]; u runs across, v along
 * the part's own y (up on a wall, depth on a floor). Every size below is in metres on the preset's tile; a joint is at
 * least a texel and a half wide (a 256 px tile), so it still reads after the texture's mipmaps.
 */

import { fbm, hash, noise, step, wrap } from "./material-noise.js";

const TAU = 2 * Math.PI;
// A joint: 1 inside a gap narrower than `half` metres from a board's edge, 0 on the board, soft over one texel.
const joint = (edge, half, texel) => 1 - step(half, half + texel, edge);

export const ROOM_PATTERNS = {
	// Parquet on a 1.2 m tile: eight rows of 0.15 m boards, 0.6 m long, each row shifted by a quarter, each board its own
	// tone, the grain along the board, 4 mm dark joints.
	planks(u, v) {
		const row = Math.floor(v * 8), cv = v * 8 - row;
		const along = u * 2 + Math.floor(hash(row, 0, 111) * 4) / 4, col = Math.floor(along), cu = along - col;
		const gap = joint(Math.min(Math.min(cu, 1 - cu) * 0.6, Math.min(cv, 1 - cv) * 0.15), 0.002, 0.005);
		const fibre = noise(u, v, 6, 160, 112), ring = (0.5 + 0.5 * Math.sin(TAU * (v * 48 + 2 * fbm(u, v, 4, 2, 3, 113)))) ** 4;
		const tone = hash(wrap(col, 2), row, 114);
		return [0.4 * tone + 0.2 * fibre - 0.15 * ring - 0.6 * gap, 1 - gap + 0.15 * fibre, 0.15 * fibre + 0.25 * gap, 0];
	},
	// Chevron (point de Hongrie) on a 1.2 m tile: four 0.3 m columns of 45-degree boards about 8.5 cm wide, the boards of
	// one column pointing up, the next down, a joint between boards and along each column seam.
	chevron(u, v) {
		const x = u * 4, col = Math.floor(x), lu = x - col;
		const s = v * 10 + (col % 2 ? 1 - lu : lu) * 2.5, row = Math.floor(s), cs = s - row;
		const gap = joint(Math.min(Math.min(cs, 1 - cs) * 0.085, Math.min(lu, 1 - lu) * 0.3), 0.002, 0.005);
		const fibre = 0.5 + 0.5 * Math.sin(TAU * (s * 7 + 1.5 * fbm(u, v, 4, 4, 2, 121)));
		const tone = hash(wrap(col, 4), wrap(row, 10), 122);
		return [0.4 * tone + 0.15 * fibre - 0.6 * gap, 1 - gap + 0.1 * fibre, 0.15 * fibre + 0.25 * gap, 0];
	},
	// Tiles on a 0.9 m tile: three by three 0.3 m squares, each its own shade of glaze, 6 mm grout (the mask).
	tiles(u, v) {
		const x = u * 3, y = v * 3, i = Math.floor(x), j = Math.floor(y), cu = x - i, cv = y - j;
		const grout = joint(Math.min(cu, 1 - cu, cv, 1 - cv) * 0.3, 0.003, 0.004);
		const glaze = fbm(u, v, 6, 6, 3, 132);
		return [0.3 * hash(i, j, 131) + 0.12 * glaze - 0.2 * grout, 1 - 0.9 * grout + 0.05 * glaze, 0.5 * grout + 0.1 * glaze, grout];
	},
	// A checkerboard on a 0.6 m tile: 0.3 m squares, every other one the mask colour, a 3 mm joint between them.
	checker(u, v) {
		const x = u * 2, y = v * 2, i = Math.floor(x), j = Math.floor(y), cu = x - i, cv = y - j;
		const line = joint(Math.min(cu, 1 - cu, cv, 1 - cv) * 0.3, 0.0015, 0.003);
		const glaze = fbm(u, v, 6, 6, 3, 142);
		return [0.2 * hash(i, j, 141) + 0.1 * glaze - 0.5 * line, 1 - 0.8 * line + 0.05 * glaze, 0.4 * line + 0.1 * glaze, (i + j) % 2 ? 1 - line : 0];
	},
	// Carpet on a 0.5 m tile: dense pile, tufts and soft patches where the pile lies the other way.
	carpet(u, v) {
		const pile = noise(u, v, 256, 256, 151), tuft = noise(u, v, 64, 64, 152), patch = fbm(u, v, 4, 4, 4, 153);
		return [0.45 * patch + 0.25 * tuft + 0.15 * pile, 0.6 * tuft + 0.4 * pile, 0.1 * pile, 0];
	},
	// Striped wallpaper on a 0.5 m tile: two 25 cm repeats of a broad light stripe and a thin dark pinstripe, on paper.
	stripes(u, v) {
		const x = (u * 2) % 1, texel = 2 / 256;
		const broad = step(0.05 - texel, 0.05, x) * (1 - step(0.45, 0.45 + texel, x));
		const pin = 1 - step(0.012, 0.012 + texel, Math.abs(x - 0.72));
		const paper = fbm(u, v, 16, 16, 2, 161);
		return [0.5 * broad - 0.45 * pin + 0.08 * paper, 0.3 * broad + 0.5 * paper, 0.1 * paper, 0];
	},
	// Wallpaper with a small motif on a 0.4 m tile: a 10 cm grid of diamonds, every other row shifted half a step,
	// a dot between them.
	motif(u, v) {
		const y = v * 4, row = Math.floor(y), x = u * 4 + (row % 2 ? 0.5 : 0);
		const dx = Math.abs(x - Math.floor(x) - 0.5), dy = Math.abs(y - row - 0.5), texel = 4 / 256;
		const diamond = 1 - step(0.24, 0.24 + texel, dx + dy), dot = 1 - step(0.07, 0.07 + texel, Math.hypot(0.5 - dx, 0.5 - dy));
		const paper = fbm(u, v, 16, 16, 2, 171);
		return [-0.6 * diamond - 0.35 * dot + 0.08 * paper, 0.3 * diamond + 0.5 * paper, 0.1 * paper, 0];
	},
	// Hand-trowelled plaster on a 1.5 m tile: broad sweeps, the arcs a trowel leaves, fine sand.
	plaster(u, v) {
		const sweep = fbm(u, v, 3, 3, 4, 181), arc = noise(u + 0.15 * sweep, v, 12, 4, 182), sand = noise(u, v, 128, 128, 183);
		return [0.35 * sweep + 0.25 * arc + 0.1 * sand, 0.3 * sweep + 0.5 * arc + 0.2 * sand, 0.2 * arc, 0];
	},
	// Polished concrete (béton ciré) on a 2 m tile: soft clouds of tone, trowel streaks, rare dark flecks, no pits.
	polished(u, v) {
		const cloud = fbm(u, v, 2, 2, 5, 191), streak = fbm(u + 0.1 * cloud, v, 6, 3, 3, 192), fleck = step(0.9, 0.97, noise(u, v, 96, 96, 193));
		return [0.5 * cloud + 0.2 * streak - 0.15 * fleck, 0.3 * cloud + 0.2 * streak, 0.2 * streak - 0.3 * cloud, 0];
	},
	// Panelling (lambris) on a 0.48 m tile: four 12 cm boards standing up the wall, a V-groove between them, the grain
	// along each board.
	paneling(u, v) {
		const x = u * 4, i = Math.floor(x), cu = x - i;
		const groove = joint(Math.min(cu, 1 - cu) * 0.12, 0.003, 0.003);
		const fibre = noise(u, v, 160, 6, 201), ring = (0.5 + 0.5 * Math.sin(TAU * (u * 12 + 1.5 * fbm(u, v, 4, 2, 3, 202)))) ** 4;
		return [0.3 * hash(wrap(i, 4), 0, 203) + 0.2 * fibre - 0.2 * ring - 0.6 * groove, 1 - groove + 0.2 * fibre, 0.1 * fibre + 0.2 * groove, 0];
	},
};
