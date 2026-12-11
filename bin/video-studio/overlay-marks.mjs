// On-screen elements, part 2: the marks. A tag (a value with a cross or a tick drawn on), a floating label, a marquee
// with marching ants, a toast, and pop-in rings. Same contract as overlay-ui.mjs: { defaults, state, draw }.
import { PAL, FONT, backOut, bold, clamp, easeOut, envelope, esc, num, place, r2, rnd, wrapWords } from "./overlay-svg.mjs";

/** A tag's lines and pill width: wrapped so the pill and its mark fit in `budget` drawing units (the frame's width at the readable size). */
function tagLayout(props, budget = Infinity) {
	const text = String(props.text ?? ""), markRoom = props.mark ? 180 : 20;
	const maxChars = Math.max(6, Math.floor((budget - markRoom - 70) / 34));
	const lines = Array.from(text).length > maxChars ? wrapWords(text, maxChars) : [text];
	const w = Math.max(148, Math.max(...lines.map((l) => Array.from(l).length)) * 34 + 70);
	return { lines, w, h: 92 + (lines.length - 1) * 64 };
}

export const tag = {
	defaults: { position: { x: 0.5, y: 0.4 }, text: 56, half: (p, budget) => { const { w, h } = tagLayout(p, budget); return [w / 2 + (p.mark ? 90 : 10), h / 2 + 6]; } },
	state(props, t, d) {
		const markAt = num(props.markAt, 8);
		return { ...envelope(t, d, 6, 6), markP: props.mark ? r2(clamp((t - markAt) / 4)) : 0 };
	},
	draw(props, st, ctx) {
		const { lines, w, h } = tagLayout(props, ctx.budget);
		const m = st.markP;
		const mark = !props.mark || m <= 0 ? "" : props.mark === "x"
			? `<path d="M ${w / 2 + 18} -30 L ${w / 2 + 76} 28 M ${w / 2 + 76} -30 L ${w / 2 + 18} 28" stroke="${PAL.bad}" stroke-width="15" stroke-linecap="round" fill="none" stroke-dasharray="170" stroke-dashoffset="${r2(170 * (1 - m))}"/>`
			: `<path d="M ${w / 2 + 16} 0 L ${w / 2 + 38} 26 L ${w / 2 + 82} -32" stroke="${PAL.good}" stroke-width="15" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke-dasharray="110" stroke-dashoffset="${r2(110 * (1 - m))}"/>`;
		const text = lines.map((line, i) => `<text y="${r2(19 + (i - (lines.length - 1) / 2) * 64)}" text-anchor="middle" font-family="${FONT.ui}" font-size="56" font-weight="500" ${bold(PAL.text, 1.6)}>${esc(line)}</text>`).join("");
		const body = `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${lines.length > 1 ? 36 : 46}" fill="${PAL.pill}" opacity="0.88" stroke="${PAL.text}" stroke-width="4"/>${text}${mark}`;
		return place(ctx.cx, ctx.cy, st.scale * ctx.u, body, st.alpha);
	},
};

const FLOAT_LEN = 24;
export const float = {
	defaults: { position: { x: 0.5, y: 0.45 } },
	state(props, t) {
		if (t > FLOAT_LEN) return { alive: false, scale: 0, rise: 60, alpha: 0 };
		return { alive: true, scale: r2(backOut(t / 6)), rise: r2(easeOut(t / FLOAT_LEN) * 60), alpha: r2(clamp((FLOAT_LEN - t) / 8)) };
	},
	draw(props, st, ctx) {
		if (!st.alive) return "";
		const body = `<text y="${-st.rise}" text-anchor="middle" font-family="${FONT.title}" font-weight="800" font-size="${r2(72 * st.scale)}" fill="${props.color ?? PAL.gold}" stroke="${PAL.ink}" stroke-width="6" paint-order="stroke">${esc(props.text ?? "")}</text>`;
		return place(ctx.cx, ctx.cy, ctx.u, body, st.alpha);
	},
};

/** A box size from props: a value up to 1 is a fraction of the frame, above 1 world units. */
const extent = (v, whole, fallback) => { const n = num(v, fallback); return n <= 1 ? n * whole : n; };

export const marquee = {
	defaults: { position: "center" },
	state(props, t, d) {
		const draw = easeOut(t / 7);
		return { draw: r2(draw), ants: draw >= 1 ? (t * 2) % 24 : 0, alpha: r2(clamp((d - t) / 5)) };
	},
	draw(props, st, ctx) {
		const w = extent(props.w, ctx.W, 0.3), h = extent(props.h, ctx.H, 0.25), x = -w / 2, y = -h / 2, per = 2 * (w + h);
		const color = props.color ?? PAL.cool, done = st.draw >= 1;
		const dash = done ? "14 10" : `${r2(per * st.draw)} ${r2(per)}`;
		const handles = done ? [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([hx, hy]) => `<rect x="${hx - 9}" y="${hy - 9}" width="18" height="18" rx="3" fill="${PAL.text}" stroke="${color}" stroke-width="4"/>`).join("") : "";
		const label = props.label && done ? `<g transform="translate(${x} ${y - 22})"><rect y="-34" width="${String(props.label).length * 21 + 34}" height="44" rx="10" fill="${color}"/><text x="17" y="-3" font-family="${FONT.ui}" font-size="30" font-weight="500" fill="${PAL.ink}">${esc(props.label)}</text></g>` : "";
		const body = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}" opacity="${r2(0.08 * st.draw)}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${PAL.ink}" stroke-width="9" opacity="${r2(0.5 * st.draw)}" stroke-dasharray="${dash}" stroke-dashoffset="${-st.ants}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${color}" stroke-width="5" stroke-dasharray="${dash}" stroke-dashoffset="${-st.ants}"/>${handles}${label}`;
		return place(ctx.cx, ctx.cy, ctx.u, body, st.alpha);
	},
};

/** A toast's lines and box, at most `maxW` drawing units wide. */
function toastLayout(text, maxW) {
	const charW = 30, padL = 78, padR = 42, lineH = 58;
	const lines = toastLines(String(text ?? ""), Math.max(14, Math.floor((maxW - padL - padR) / charW)));
	const longest = Math.max(1, ...lines.map((l) => Array.from(l).length));
	return { lines, padL, lineH, w: Math.min(maxW, Math.max(220, longest * charW + padL + padR)), h: lines.length === 1 ? 88 : 34 + lines.length * lineH };
}

function toastLines(text, maxChars) {
	const raw = wrapWords(text, maxChars);
	if (raw.length <= 3) return raw.length ? raw : [""];
	const tail = raw.slice(2).join(" ");
	return [raw[0], raw[1], tail.length > maxChars ? `${Array.from(tail).slice(0, Math.max(1, maxChars - 1)).join("")}…` : tail];
}

export const toast = {
	// 1320 drawing units at most (16:9), the frame's width at the readable size in 9:16 (overlay-frame.mjs budget)
	defaults: { position: { x: 0.5, y: 0.14 }, text: 48, half: (p, budget = Infinity) => { const { w, h } = toastLayout(p.text, Math.min(1320, budget)); return [w / 2, h / 2]; } },
	state(props, t, d) { return envelope(t, d, 6, 6); },
	draw(props, st, ctx) {
		const fontSize = 48, { lines, padL, lineH, w, h } = toastLayout(props.text, Math.min(1320, ctx.budget ?? Infinity));
		const topY = -h / 2 + 22 + fontSize * 0.78;
		const tspans = lines.map((line, i) => `<text x="${r2(-w / 2 + padL)}" y="${r2(lines.length === 1 ? 16 : topY + i * lineH)}" font-family="${FONT.ui}" font-size="${fontSize}" font-weight="500" letter-spacing="1.5" ${bold(PAL.text, 1.3)}>${esc(line)}</text>`).join("");
		const body = `<rect x="${r2(-w / 2)}" y="${r2(-h / 2)}" width="${r2(w)}" height="${r2(h)}" rx="${lines.length === 1 ? 44 : 30}" fill="${PAL.pill}" opacity="0.9" stroke="${PAL.text}" stroke-width="3"/><circle cx="${r2(-w / 2 + 40)}" cy="0" r="12" fill="${props.color ?? PAL.live}"/>${tspans}`;
		return place(ctx.cx, ctx.cy, st.scale * ctx.u, body, st.alpha);
	},
};

const RING_LEN = 18;
export const rings = {
	defaults: { position: "center" },
	state(props, t) {
		const r0 = num(props.r, 60);
		const list = [0, 1, 2].map((i) => ({ r: r2(r0 + (t - i * 4) * 26), alpha: r2(clamp(1 - (t - i * 4) / 14)) })).filter((ring) => ring.r > r0 && ring.alpha > 0);
		return { alive: t < RING_LEN, rings: list, glint: props.sparkle === false ? 0 : r2(Math.sin(clamp(t / RING_LEN) * Math.PI)) };
	},
	draw(props, st, ctx) {
		if (!st.alive) return "";
		const color = props.color ?? "#FFE7B3";
		const circles = st.rings.map((ring) => `<circle r="${ring.r}" fill="none" stroke="${color}" stroke-width="6" opacity="${ring.alpha}"/>`).join("");
		const spark = st.glint > 0 ? `<g transform="rotate(${Math.round(rnd(7, 1) * 30 + st.glint * 40)}) scale(${r2(st.glint * 1.2)})"><path d="M 0 -40 Q 6 -6 40 0 Q 6 6 0 40 Q -6 6 -40 0 Q -6 -6 0 -40 Z" fill="${PAL.gold}"/></g>` : "";
		return place(ctx.cx, ctx.cy, ctx.u, circles + spark, 1);
	},
};
