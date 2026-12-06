// The schematic beat: a full-frame graphic that explains one fact. A dark blueprint grid with registration marks, cream
// lines that draw on, arrows, labels that pop on, numbers that count up, line icons that light up. Items are placed
// as fractions of the frame (so one drawing fits 16:9 and 9:16) and timed in seconds from the schematic's start.
import { PAL, FONT, backOut, clamp, easeOut, envelope, esc, fmtCount, lerp, num, r2 } from "./overlay-svg.mjs";

const REF = 24;
const KINDS = ["label", "count", "arrow", "line", "box", "circle", "icon", "bar"];
const ICON_PATHS = Object.freeze({
	tower: "M -44 50 Q -26 0 -36 -50 L 36 -50 Q 26 0 44 50 Z M 50 50 L 50 -20 L 70 -20 L 70 50",
	wind: "M 0 -20 L -6 50 L 6 50 Z M 0 -20 m 0 0 L 0 -76 M 0 -20 L 48 8 M 0 -20 L -48 8",
	solar: "M -60 20 L -36 -30 L 60 -30 L 36 20 Z M -48 -5 L 48 -5 M -12 -30 L -24 20 M 24 -30 L 12 20 M 0 20 L 0 50",
	dam: "M -60 -40 L -40 50 L 40 50 L 60 -40 Z M -20 10 Q -10 30 -20 50 M 10 10 Q 20 30 10 50",
	factory: "M -60 50 L -60 0 L -30 -20 L -30 0 L 0 -20 L 0 0 L 30 -20 L 30 50 Z M 40 50 L 40 -50 L 58 -50 L 58 50",
	bolt: "M 10 -56 L -30 6 L -4 6 L -14 56 L 32 -12 L 4 -12 Z",
	drop: "M 0 -56 Q 40 -4 40 20 A 40 40 0 0 1 -40 20 Q -40 -4 0 -56 Z",
	sun: "M 0 -22 A 22 22 0 1 1 -0.1 -22 M 0 -56 V -38 M 0 38 V 56 M -56 0 H -38 M 38 0 H 56 M -40 -40 L -28 -28 M 28 28 L 40 40 M -40 40 L -28 28 M 28 -28 L 40 -40",
});

/** The state of one item `t` frames after its own start (before it, `shown` is false). */
function itemState(item, t) {
	const kind = KINDS.includes(item.k) ? item.k : "label";
	const base = { k: kind, shown: t >= 0 };
	if (t < 0) return base;
	const dur = Math.max(1, num(item.dur, kind === "arrow" ? 0.35 : kind === "count" ? 1.2 : 0.5) * REF);
	if (kind === "label") return { ...base, scale: r2(backOut(t / 6)) };
	if (kind === "count") {
		const dec = Math.max(0, Math.min(3, Math.round(num(item.decimals, 0))));
		const value = lerp(num(item.from, 0), num(item.to, 0), easeOut(t / dur));
		return { ...base, value: r2(value), text: `${fmtCount(value, dec)}${item.suffix ?? ""}` };
	}
	if (kind === "icon") return { ...base, on: t >= num(item.on, 0) * REF ? 1 : 0, pulse: r2(Math.sin(clamp((t - num(item.on, 0) * REF) / 10) * Math.PI)) };
	if (kind === "bar") return { ...base, p: r2(easeOut(t / dur)) };
	return { ...base, p: r2(easeOut(t / dur)), done: t >= dur };
}

export const schematic = {
	defaults: { position: "center" },
	state(props, t, d) {
		const items = (Array.isArray(props.items) ? props.items : []).map((item, i) => itemState(item, t - num(item.at, 0.3 + i * 0.45) * REF));
		return { ...envelope(t, d, 4, 6), scroll: r2((t * 0.4) % 40), items };
	},
	draw(props, st, ctx) {
		const { W, H, u } = ctx, fx = (v) => r2(num(v, 0.5) * W), fy = (v) => r2(num(v, 0.5) * H);
		const sheet = `<defs><pattern id="g1" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="${PAL.grid}" stroke-width="1.5"/></pattern><pattern id="g5" width="200" height="200" patternUnits="userSpaceOnUse"><path d="M 200 0 L 0 0 0 200" fill="none" stroke="${PAL.grid}" stroke-width="3"/></pattern><radialGradient id="gl"><stop offset="0%" stop-color="#2A4466" stop-opacity="0.9"/><stop offset="100%" stop-color="#2A4466" stop-opacity="0"/></radialGradient></defs>`
			+ `<rect width="${W}" height="${H}" fill="${PAL.ground}"/><circle cx="${W / 2}" cy="${H * 0.48}" r="${Math.max(W, H) * 0.6}" fill="url(#gl)"/>`
			+ `<g transform="translate(${st.scroll} 0)"><rect x="-80" width="${W + 160}" height="${H}" fill="url(#g1)"/><rect x="-80" width="${W + 160}" height="${H}" fill="url(#g5)"/></g>`
			+ [[60, 60, 1, 1], [W - 60, 60, -1, 1], [60, H - 60, 1, -1], [W - 60, H - 60, -1, -1]].map(([x, y, sx, sy]) => `<path d="M ${x} ${y + sy * 40} L ${x} ${y} L ${x + sx * 40} ${y}" stroke="${PAL.dim}" stroke-width="3" fill="none"/>`).join("");
		const heading = props.title ? `<text x="${r2(100)}" y="${r2(112 * u)}" font-family="${FONT.ui}" font-size="${r2(34 * u)}" letter-spacing="5" fill="${PAL.dim}">${esc(String(props.title).toLocaleUpperCase("fr"))}</text>` : "";
		const items = (props.items ?? []).map((item, i) => drawItem(item, st.items[i], { fx, fy, u, W, H })).join("");
		return `<g opacity="${st.alpha}">${sheet}${heading}${items}</g>`;
	},
};

const draw = (d, p, color, width, fill = "none") => `<path d="${d}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="${r2(1 - p)}" stroke="${color}" stroke-width="${width}" fill="${p >= 1 ? fill : "none"}" stroke-linecap="round" stroke-linejoin="round"/>`;

function drawItem(item, s, c) {
	if (!s?.shown) return "";
	const color = item.accent ? PAL.live : item.dim ? PAL.dim : PAL.text, lw = 5 * c.u;
	const x = c.fx(item.x), y = c.fy(item.y);
	if (s.k === "label") {
		const size = num(item.size, 44) * c.u;
		const sub = item.sub ? `<text y="${r2(size * 0.8)}" text-anchor="${item.anchor ?? "middle"}" font-family="${FONT.ui}" font-size="${r2(size * 0.58)}" letter-spacing="2" fill="${PAL.dim}">${esc(item.sub)}</text>` : "";
		return `<g transform="translate(${x} ${y}) scale(${s.scale})"><text text-anchor="${item.anchor ?? "middle"}" font-family="${FONT.ui}" font-size="${r2(size)}" font-weight="500" letter-spacing="2" fill="${color}">${esc(item.text)}</text>${sub}</g>`;
	}
	if (s.k === "count") return `<text x="${x}" y="${y}" text-anchor="middle" font-family="${FONT.ui}" font-size="${r2(num(item.size, 72) * c.u)}" font-weight="500" fill="${item.dim ? PAL.dim : PAL.live}" style="filter:drop-shadow(0 0 14px rgba(255,194,122,0.4))">${esc(s.text)}</text>`;
	if (s.k === "arrow") {
		const [x0, y0] = (item.from ?? [0.3, 0.5]).map((v, i) => (i ? c.fy(v) : c.fx(v))), [x1, y1] = (item.to ?? [0.7, 0.5]).map((v, i) => (i ? c.fy(v) : c.fx(v)));
		const bend = num(item.bend, 0.12), mx = (x0 + x1) / 2 - (y1 - y0) * bend, my = (y0 + y1) / 2 + (x1 - x0) * bend, a = Math.atan2(y1 - my, x1 - mx), hd = 24 * c.u;
		const head = s.done ? `<path d="M ${r2(x1 - hd * Math.cos(a - 0.45))} ${r2(y1 - hd * Math.sin(a - 0.45))} L ${x1} ${y1} L ${r2(x1 - hd * Math.cos(a + 0.45))} ${r2(y1 - hd * Math.sin(a + 0.45))}" stroke="${color}" stroke-width="${lw}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : "";
		return draw(`M ${x0} ${y0} Q ${r2(mx)} ${r2(my)} ${x1} ${y1}`, s.p, color, lw) + head;
	}
	if (s.k === "line") {
		const pts = (item.pts ?? []).map(([px, py]) => `${c.fx(px)} ${c.fy(py)}`);
		return pts.length > 1 ? draw(`M ${pts.join(" L ")}${item.closed ? " Z" : ""}`, s.p, color, lw) : "";
	}
	if (s.k === "box") { const w = c.fx(item.w ?? 0.2), h = c.fy(item.h ?? 0.2); return draw(`M ${x} ${y} h ${w} v ${h} h ${-w} Z`, s.p, color, lw); }
	if (s.k === "circle") { const r = r2(num(item.r, 0.08) * c.W); return draw(`M ${x - r} ${y} a ${r} ${r} 0 1 1 ${2 * r} 0 a ${r} ${r} 0 1 1 ${-2 * r} 0`, s.p, color, lw); }
	if (s.k === "bar") { const w = c.fx(item.w ?? 0.06), h = c.fy(item.h ?? 0.3) * s.p; return `<rect x="${r2(x - w / 2)}" y="${r2(y - h)}" width="${w}" height="${r2(h)}" rx="6" fill="${item.dim ? PAL.dim : PAL.live}" opacity="0.9"/>`; }
	const lit = s.on ? PAL.live : PAL.dim, scale = num(item.s, 1) * c.u * (1 + 0.12 * (s.pulse ?? 0));
	return `<g transform="translate(${x} ${y}) scale(${r2(scale)})" stroke="${lit}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"${s.on ? ` style="filter:drop-shadow(0 0 10px ${PAL.glow})"` : ""}><path d="${ICON_PATHS[item.icon] ?? ICON_PATHS.bolt}"/></g>`;
}
