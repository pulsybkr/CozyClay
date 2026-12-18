// The drawn part of the layers over the picture (fx-layers.mjs): a camera viewfinder, a social live, a CCTV readout and
// the body of a phone. Same contract as overlay-ui.mjs ({ defaults, state, draw }), drawn on the whole frame. White
// text with a thin dark outline, no dark band and no dark edge; in 9:16 every text sits above the captions (CAPTION_TOP).
import { CAPTION_TOP, FONT, REF_FPS, esc, fmtCount, r2 } from "./overlay-svg.mjs";
import { phoneScreen } from "./fx-layers.mjs";

const RED = "#E5322D";
const two = (n) => String(Math.floor(n)).padStart(2, "0");
/** 3725 s -> "01:02:05"; a day wraps at 24 h. */
const clock = (sec) => { const s = Math.max(0, Math.floor(sec + 1e-9)) % 86400; return `${two(s / 3600)}:${two((s % 3600) / 60)}:${two(s % 60)}`; };
const word = (x, y, size, text, anchor = "start", weight = 600, font = FONT.ui) => `<text x="${r2(x)}" y="${r2(y)}" text-anchor="${anchor}" font-family="${font}" font-size="${r2(size)}" font-weight="${weight}" fill="#FFFFFF" stroke="#000000" stroke-opacity="0.55" stroke-width="${r2(size / 9)}" paint-order="stroke">${esc(text)}</text>`;

/** A viewer count: "1 240", "12,4 k" in French; "1,240", "12.4K" otherwise. */
function viewerCount(n, fr = true) {
	const v = Math.max(0, Math.round(n));
	if (v < 10_000) return fr ? fmtCount(v) : v.toLocaleString("en-US");
	const k = (v / 1000).toFixed(v < 100_000 ? 1 : 0);
	return fr ? `${k.replace(".", ",")} k` : `${k}K`;
}

/** The frame's margins: below the app bar of a 9:16 feed at the top, the captions' top as the floor of the texts. */
function frameBox(ctx) {
	const s = ctx.portrait ? 1 : 0.85;
	return { s, top: ctx.H * (ctx.portrait ? 0.085 : 0.075), side: ctx.W * (ctx.portrait ? 0.07 : 0.045), floor: ctx.portrait ? ctx.H * CAPTION_TOP : ctx.H * 0.93 };
}

function viewfinder(p, sec, ctx) {
	const { s, top, side } = frameBox(ctx), m = Math.min(ctx.W, ctx.H), arm = 0.09 * m, bottom = ctx.H - top;
	const corners = [[side, top, 1, 1], [ctx.W - side, top, -1, 1], [side, bottom, 1, -1], [ctx.W - side, bottom, -1, -1]]
		.map(([x, y, sx, sy]) => `<path d="M ${r2(x)} ${r2(y + sy * arm)} L ${r2(x)} ${r2(y)} L ${r2(x + sx * arm)} ${r2(y)}" fill="none" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="${r2(6 * s)}" stroke-linecap="round"/>`).join("");
	const y = top + 70 * s, on = Math.floor(sec * 2) % 2 === 0;
	const rec = `${on ? `<circle cx="${r2(side + 44 * s)}" cy="${r2(y - 19 * s)}" r="${r2(17 * s)}" fill="${RED}"/>` : ""}${word(side + 76 * s, y, 56 * s, p.rec)}`;
	const timer = word(ctx.W / 2, y, 56 * s, clock(p.start + sec), "middle", 500);
	let battery = "";
	if (p.battery !== false) {
		const bw = 74 * s, bh = 36 * s, bx = ctx.W - side - 30 * s - bw, by = y - 19 * s - bh / 2, fill = Math.max(0, (bw - 10 * s) * p.battery / 100);
		battery = `<rect x="${r2(bx)}" y="${r2(by)}" width="${r2(bw)}" height="${r2(bh)}" rx="${r2(6 * s)}" fill="none" stroke="#FFFFFF" stroke-width="${r2(4 * s)}"/><rect x="${r2(bx + bw + 2 * s)}" y="${r2(by + bh * 0.3)}" width="${r2(6 * s)}" height="${r2(bh * 0.4)}" fill="#FFFFFF"/><rect x="${r2(bx + 5 * s)}" y="${r2(by + 5 * s)}" width="${r2(fill)}" height="${r2(bh - 10 * s)}" fill="${p.battery <= 20 ? RED : "#FFFFFF"}"/>`;
	}
	const cross = `<path d="M ${r2(ctx.W / 2 - 22 * s)} ${r2(ctx.H / 2)} H ${r2(ctx.W / 2 + 22 * s)} M ${r2(ctx.W / 2)} ${r2(ctx.H / 2 - 22 * s)} V ${r2(ctx.H / 2 + 22 * s)}" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="${r2(3 * s)}"/>`;
	return corners + rec + timer + battery + cross;
}

function live(p, progress, ctx) {
	const { s, top, side } = frameBox(ctx), h = 74 * s, size = 44 * s;
	const lw = Array.from(p.label).length * size * 0.62 + 48 * s;
	const pill = `<rect x="${r2(side)}" y="${r2(top)}" width="${r2(lw)}" height="${r2(h)}" rx="${r2(12 * s)}" fill="${RED}"/>${word(side + lw / 2, top + h / 2 + size * 0.36, size, p.label, "middle", 700, FONT.title)}`;
	const count = viewerCount(p.viewers + (p.viewersTo - p.viewers) * progress, p.fr);
	const cx = side + lw + 18 * s, cw = 96 * s + Array.from(count).length * size * 0.62, ey = top + h / 2;
	const eye = `<path d="M ${r2(cx + 20 * s)} ${r2(ey)} Q ${r2(cx + 44 * s)} ${r2(ey - 22 * s)} ${r2(cx + 68 * s)} ${r2(ey)} Q ${r2(cx + 44 * s)} ${r2(ey + 22 * s)} ${r2(cx + 20 * s)} ${r2(ey)} Z" fill="none" stroke="#FFFFFF" stroke-width="${r2(4 * s)}"/><circle cx="${r2(cx + 44 * s)}" cy="${r2(ey)}" r="${r2(8 * s)}" fill="#FFFFFF"/>`;
	return `${pill}<rect x="${r2(cx)}" y="${r2(top)}" width="${r2(cw)}" height="${r2(h)}" rx="${r2(12 * s)}" fill="#000000" fill-opacity="0.4"/>${eye}${word(cx + 82 * s, ey + size * 0.36, size, count, "start", 600)}`;
}

function cctv(p, sec, ctx) {
	const { s, top, side } = frameBox(ctx), y = top + 58 * s, size = 46 * s;
	return word(side, y, size, `${p.day} ${clock(p.start + sec)}`, "start", 500) + word(ctx.W - side, y, size, p.label, "end", 600);
}

function phoneBody(p, ctx) {
	const r = phoneScreen(ctx.W, ctx.H, p.scale), m = Math.min(r.w, r.h), b = 0.045 * m, R = 0.11 * m;
	const rect = (x, y, w, h, rr) => `M ${r2(x + rr)} ${r2(y)} H ${r2(x + w - rr)} A ${r2(rr)} ${r2(rr)} 0 0 1 ${r2(x + w)} ${r2(y + rr)} V ${r2(y + h - rr)} A ${r2(rr)} ${r2(rr)} 0 0 1 ${r2(x + w - rr)} ${r2(y + h)} H ${r2(x + rr)} A ${r2(rr)} ${r2(rr)} 0 0 1 ${r2(x)} ${r2(y + h - rr)} V ${r2(y + rr)} A ${r2(rr)} ${r2(rr)} 0 0 1 ${r2(x + rr)} ${r2(y)} Z`;
	// the hole is 2 units inside the screen, so the picture's square corners and edges stay under the body
	const body = `<path d="${rect(r.x - b, r.y - b, r.w + 2 * b, r.h + 2 * b, R + b)} ${rect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, R)}" fill="#0B0B0E" fill-rule="evenodd" stroke="#3A3A42" stroke-width="3"/>`;
	const tall = r.h >= r.w, lens = 0.018 * m;
	const camera = tall ? `<circle cx="${r2(r.x + r.w / 2)}" cy="${r2(r.y + lens * 2.4)}" r="${r2(lens)}" fill="#050507"/>` : `<circle cx="${r2(r.x + lens * 2.4)}" cy="${r2(r.y + r.h / 2)}" r="${r2(lens)}" fill="#050507"/>`;
	const button = tall ? `<rect x="${r2(r.x + r.w + b - 2)}" y="${r2(r.y + r.h * 0.22)}" width="${r2(0.012 * m)}" height="${r2(0.1 * r.h)}" rx="3" fill="#2A2A30"/>` : `<rect x="${r2(r.x + r.w * 0.22)}" y="${r2(r.y - b - 0.012 * m + 2)}" width="${r2(0.1 * r.w)}" height="${r2(0.012 * m)}" rx="3" fill="#2A2A30"/>`;
	return body + camera + button;
}

export const hud = {
	defaults: { position: "center" },
	state(props, t, d) {
		const sec = Number(props.clock || 0) + t / REF_FPS, k = d > 0 ? Math.min(1, t / d) : 0;
		return { sec: r2(sec), progress: Number((props.p0 + (props.p1 - props.p0) * k).toFixed(4)) };
	},
	draw(props, st, ctx) {
		if (props.kind === "viewfinder") return viewfinder(props, st.sec, ctx);
		if (props.kind === "live") return live(props, st.progress, ctx);
		if (props.kind === "cctv") return cctv(props, st.sec, ctx);
		if (props.kind === "phone_frame") return phoneBody(props, ctx);
		return "";
	},
};
