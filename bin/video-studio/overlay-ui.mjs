// On-screen elements, part 1: the title card, the power chip, the dial and the gauge. Each element is
// { defaults, state(props, t, d), draw(props, st, ctx) }: `t` is the frame inside the element on the 24 fps animation
// clock, `d` its length on that clock; `state` is the plain numbers it shows (the tests read it), `draw` makes the SVG.
import { EDGE, PAL, FONT, backOut, bold, caps, clamp, easeOut, envelope, esc, fmtClock, fmtCount, lerp, num, place, r2, wrapWords } from "./overlay-svg.mjs";

const sanitize = (w) => caps(w).replace(/[^\p{L}\p{N}]/gu, "");

export const title = {
	defaults: { position: { x: 0.5, y: 0.2 } },
	state(props, t, d) {
		const accentT = num(props.accentT, 34);
		const pulse = t >= accentT && t < accentT + 12 ? 1 + 0.14 * Math.sin(((t - accentT) / 12) * Math.PI) : 1;
		return { line1: clamp((t - 2) / 9) > 0 ? backOut((t - 2) / 9) : 0, line2: clamp((t - 5) / 9) > 0 ? backOut((t - 5) / 9) : 0, pulse: r2(pulse), alpha: r2(clamp((d - t) / 8)) };
	},
	draw(props, st, ctx) {
		const cap = ctx.portrait ? 112 : 128, maxW = ctx.portrait ? 960 : 1720;
		let size = cap, lines = wrapWords(caps(props.line2 ?? props.text ?? ""), Math.max(8, Math.floor(maxW / (size * 0.66))));
		const longest = Math.max(1, ...lines.map((l) => l.length));
		if (longest * size * 0.66 > maxW) { size = Math.floor(maxW / (longest * 0.66)); lines = wrapWords(caps(props.line2 ?? props.text ?? ""), Math.max(8, Math.floor(maxW / (size * 0.66)))); }
		const accent = props.accent ? sanitize(props.accent) : null;
		const small = Math.round(size / 2);
		const l1 = props.line1 ? `<g transform="scale(${r2(st.line1)})"><text text-anchor="middle" font-family="${FONT.title}" font-weight="600" font-size="${small}" letter-spacing="4" fill="${PAL.text}" stroke="${PAL.ink}" stroke-width="8" paint-order="stroke">${esc(caps(props.line1))}</text></g>` : "";
		const body = lines.map((line, i) => {
			const spans = line.split(" ").map((w, j) => {
				const hit = accent && sanitize(w) === accent;
				return `<tspan${hit ? ` fill="${PAL.gold}" font-size="${r2(size * st.pulse)}"` : ""}>${j ? " " : ""}${esc(w)}</tspan>`;
			}).join("");
			return `<g transform="translate(0 ${r2((i + 1) * size * 1.05 + (props.line1 ? small * 0.2 : -size * 0.4))}) scale(${r2(st.line2)})"><text text-anchor="middle" font-family="${FONT.title}" font-weight="800" font-size="${size}" fill="${PAL.live}" stroke="${PAL.ink}" stroke-width="12" paint-order="stroke" style="filter:drop-shadow(0 0 22px rgba(242,153,74,0.55))">${spans}</text></g>`;
		}).join("");
		return place(ctx.cx, ctx.cy, 1, l1 + body, st.alpha);
	},
};

const ICONS = Object.freeze({
	rewind: `<path d="M 0 -24 L -26 0 L 0 24 Z M 30 -24 L 4 0 L 30 24 Z" fill="${PAL.glow}"/>`,
	pause: `<path d="M -12 -22 L -2 -22 L -2 22 L -12 22 Z M 8 -22 L 18 -22 L 18 22 L 8 22 Z" fill="${PAL.glow}"/>`,
	play: `<path d="M -14 -24 L 22 0 L -14 24 Z" fill="${PAL.glow}"/>`,
	fast: `<path d="M -24 -22 L -2 0 L -24 22 Z M -2 -22 L 20 0 L -2 22 Z" fill="${PAL.glow}"/>`,
	skip: `<path d="M -24 -22 L -2 0 L -24 22 Z M -2 -22 L 20 0 L -2 22 Z M 22 -22 L 30 -22 L 30 22 L 22 22 Z" fill="${PAL.glow}"/>`,
	copy: `<g fill="none" stroke="${PAL.glow}" stroke-width="5" stroke-linejoin="round"><rect x="-14" y="-22" width="26" height="32" rx="4"/><rect x="-2" y="-10" width="26" height="32" rx="4"/></g>`,
	bolt: `<path d="M 6 -26 L -14 4 L -2 4 L -8 26 L 14 -6 L 2 -6 Z" fill="${PAL.glow}"/>`,
	snow: `<g stroke="${PAL.cool}" stroke-width="5" stroke-linecap="round"><path d="M 0 -24 V 24 M -21 -12 L 21 12 M -21 12 L 21 -12"/></g>`,
	dot: `<circle r="12" fill="${PAL.bad}"/>`,
});

export const chip = {
	defaults: { position: "top-left", text: 44, half: () => [30, 52] },
	state(props, t, d) {
		const env = envelope(t, d, 5, 5);
		return { ...env, blink: Math.floor(t / 5) % 2 ? 1 : 0.5, label: caps(props.label ?? "") };
	},
	draw(props, st, ctx) {
		const label = st.label, w = 136 + Array.from(label).length * 32, right = ctx.cx > ctx.W * 0.55;
		const ox = right ? -w + 30 : -30;
		const icon = ICONS[props.icon] ?? ICONS.dot;
		// anchored on one side: a long label shrinks to the room left on the other side rather than hang off the frame
		const k = Math.min(ctx.u, Math.floor((100 * (right ? ctx.cx - EDGE : ctx.W - EDGE - ctx.cx)) / Math.max(1, w - 30)) / 100); // floored: place() rounds to 0.01
		const body = `<rect x="${ox}" y="-48" width="${w}" height="96" rx="48" fill="${PAL.pill}" opacity="0.88" stroke="${PAL.text}" stroke-width="3"/><g transform="translate(${ox + 58} 0) scale(1.1)" opacity="${st.blink}">${icon}</g><text x="${ox + 104}" y="15" font-family="${FONT.ui}" font-size="44" font-weight="500" letter-spacing="4" ${bold(PAL.text)}>${esc(label)}</text>`;
		return place(ctx.cx, ctx.cy, st.scale * k, body, st.alpha);
	},
};

export const dial = {
	defaults: { position: "top-right", text: 44, half: () => [92, 118] },
	state(props, t, d) {
		const mode = ["stopwatch", "countdown", "battery"].includes(props.mode) ? props.mode : "stopwatch";
		const sec = d / 24;
		const from = num(props.from, mode === "countdown" ? Math.round(sec) : mode === "battery" ? 100 : 0);
		const to = num(props.to, mode === "countdown" ? 0 : mode === "battery" ? 0 : Math.round(sec));
		const value = lerp(from, to, clamp(t / Math.max(1, d)));
		const lo = Math.min(from, to), hi = Math.max(from, to);
		// a unit (suffix: " jours", " km") makes it a count, never a clock: format "clock" alone keeps the clock with a suffix
		const counted = props.format === "number" || mode === "battery" || (props.suffix !== undefined && props.suffix !== null && props.suffix !== "" && props.format !== "clock");
		const main = counted ? fmtCount(Math.round(value)) : fmtClock(value), unit = counted ? String(props.suffix ?? (mode === "battery" ? "%" : "")) : "";
		return { mode, value: r2(value), p: r2(hi > lo ? (value - lo) / (hi - lo) : 1), readout: `${main}${unit}`, main, unit, ...envelope(t, d, 6, 6) };
	},
	draw(props, st, ctx) {
		const r = 84, c = 2 * Math.PI * r, low = st.mode !== "stopwatch" && st.p < 0.2, color = low ? PAL.bad : PAL.live, inner = 2 * r * 0.8;
		const fit = (text, cap) => Math.min(cap, Math.floor(inner / (Math.max(1, Array.from(text).length) * 0.6)));
		const unit = String(st.unit ?? "").trim();
		// a word unit goes under the number ("41" over "jours"); a sign ("%") stays on its line
		const readout = unit.length > 1
			? `<text y="8" text-anchor="middle" font-family="${FONT.ui}" font-size="${fit(st.main, 62)}" font-weight="500" ${bold(color, 2)}>${esc(st.main)}</text><text y="44" text-anchor="middle" font-family="${FONT.ui}" font-size="${fit(unit, 28)}" font-weight="500" letter-spacing="1" ${bold(PAL.text, 0.8)}>${esc(unit)}</text>`
			: `<text y="${r2(fit(st.readout, 52) * 0.36)}" text-anchor="middle" font-family="${FONT.ui}" font-size="${fit(st.readout, 52)}" font-weight="500" ${bold(color, 1.6)}>${esc(st.readout)}</text>`;
		const body = `<circle r="${r}" fill="${PAL.pill}" opacity="0.88"/><circle r="${r}" fill="none" stroke="${PAL.text}" stroke-width="6" opacity="0.95"/><circle r="${r - 2}" fill="none" stroke="${color}" stroke-width="14" stroke-dasharray="${r2(c)}" stroke-dashoffset="${r2(c * (1 - clamp(st.p)))}" transform="rotate(-90)"/><rect x="-16" y="${-r - 30}" width="32" height="20" rx="4" fill="${PAL.text}"/>${readout}`;
		return place(ctx.cx, ctx.cy, st.scale * ctx.u, body, st.alpha);
	},
};

export const gauge = {
	defaults: { position: "top-left", half: () => [20, 62] },
	state(props, t, d) {
		const norm = (v) => (v > 1 ? v / 100 : v);
		const from = norm(num(props.from, 0)), to = norm(num(props.to, 1));
		const p = lerp(from, to, easeOut(t / Math.max(1, Math.min(d - 6, 36))));
		const danger = num(props.danger, 0.8), low = num(props.low, 0);
		return { p: r2(clamp(p)), percent: Math.round(clamp(p) * 100), alarm: p > danger || (low > 0 && p < low), ...envelope(t, d, 6, 6) };
	},
	draw(props, st, ctx) {
		const w = 420, right = ctx.cx > ctx.W * 0.55, ox = right ? -w : 0;
		const body = `<rect x="${ox - 20}" y="-58" width="${w + 40}" height="110" rx="22" fill="${PAL.pill}" opacity="0.66"/><text x="${ox}" y="-16" font-family="${FONT.ui}" font-size="28" letter-spacing="4" fill="${PAL.text}" opacity="0.88">${esc(caps(props.label ?? ""))}</text><text x="${ox + w}" y="-16" text-anchor="end" font-family="${FONT.ui}" font-size="28" font-weight="500" fill="${st.alarm ? PAL.bad : PAL.live}">${st.percent}%</text><rect x="${ox}" y="2" width="${w}" height="26" rx="13" fill="#fff" opacity="0.12"/><rect x="${ox}" y="2" width="${r2(w * st.p)}" height="26" rx="13" fill="${st.alarm ? PAL.bad : PAL.live}"/>`;
		return place(ctx.cx, ctx.cy, st.scale * ctx.u, body, st.alpha);
	},
};
