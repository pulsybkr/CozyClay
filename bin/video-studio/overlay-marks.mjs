// On-screen elements, part 2: the marks. A tag (a value with a cross or a tick drawn on), a floating label, a marquee
// with marching ants, a toast, and pop-in rings. Same contract as overlay-ui.mjs: { defaults, state, draw }.
import { PAL, FONT, backOut, clamp, easeOut, envelope, esc, num, place, r2, rnd } from "./overlay-svg.mjs";

export const tag = {
	defaults: { position: { x: 0.5, y: 0.4 }, half: (p) => [Math.max(148, String(p.text ?? "").length * 34 + 70) / 2 + (p.mark ? 90 : 10), 52] },
	state(props, t, d) {
		const markAt = num(props.markAt, 8);
		return { ...envelope(t, d, 6, 6), markP: props.mark ? r2(clamp((t - markAt) / 4)) : 0 };
	},
	draw(props, st, ctx) {
		const text = String(props.text ?? ""), w = Math.max(148, text.length * 34 + 70);
		const m = st.markP;
		const mark = !props.mark || m <= 0 ? "" : props.mark === "x"
			? `<path d="M ${w / 2 + 18} -30 L ${w / 2 + 76} 28 M ${w / 2 + 76} -30 L ${w / 2 + 18} 28" stroke="${PAL.bad}" stroke-width="13" stroke-linecap="round" fill="none" stroke-dasharray="170" stroke-dashoffset="${r2(170 * (1 - m))}"/>`
			: `<path d="M ${w / 2 + 16} 0 L ${w / 2 + 38} 26 L ${w / 2 + 82} -32" stroke="${PAL.good}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke-dasharray="110" stroke-dashoffset="${r2(110 * (1 - m))}"/>`;
		const body = `<rect x="${-w / 2}" y="-46" width="${w}" height="92" rx="46" fill="${PAL.pill}" opacity="0.72"/><rect x="${-w / 2}" y="-46" width="${w}" height="92" rx="46" fill="none" stroke="${PAL.text}" stroke-width="3" opacity="0.85"/><text y="19" text-anchor="middle" font-family="${FONT.ui}" font-size="56" font-weight="500" fill="${PAL.text}">${esc(text)}</text>${mark}`;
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

export const toast = {
	defaults: { position: { x: 0.5, y: 0.14 }, half: (p) => [(String(p.text ?? "").length * 28 + 90) / 2, 38] },
	state(props, t, d) { return envelope(t, d, 6, 6); },
	draw(props, st, ctx) {
		const text = String(props.text ?? ""), w = text.length * 28 + 90;
		const body = `<rect x="${-w / 2}" y="-34" width="${w}" height="68" rx="34" fill="${PAL.pill}" opacity="0.8"/><circle cx="${-w / 2 + 34}" cy="0" r="9" fill="${props.color ?? PAL.live}"/><text x="14" y="12" text-anchor="middle" font-family="${FONT.ui}" font-size="32" font-weight="500" letter-spacing="4" fill="${PAL.text}">${esc(text)}</text>`;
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
