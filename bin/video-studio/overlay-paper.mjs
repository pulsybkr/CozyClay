// Paper & printed writing overlay (note, letter, card, sign, grade, poster) + standalone paperSurfaceSvg() for 3D textures.
// Pure functions only: HTML/CSS inside SVG <foreignObject> wraps French accents and Caveat handwriting; no vignette.
import { FONT, clamp, envelope, esc, num, r2 } from "./overlay-svg.mjs";

const STYLES = new Set(["note", "letter", "card", "sign", "grade", "poster"]);
const normStyle = (p) => (STYLES.has(p.style) ? p.style : "note");
const PAPER_UI = Object.freeze({
	fr: { gradeSubject: "Devoir surveillé", cardHeader: "CARTE", posterHeader: "ANNONCE" },
	en: { gradeSubject: "Exam paper", cardHeader: "CARD", posterHeader: "NOTICE" },
});
const paperLabels = (p) => PAPER_UI[String(p?.lang ?? "fr").toLowerCase().startsWith("en") ? "en" : "fr"];

function nativeSize(style) {
	if (style === "card") return [880, 620];
	if (style === "sign") return [900, 680];
	if (style === "grade" || style === "letter") return [880, 1140];
	if (style === "poster") return [880, 1160];
	return [860, 920];
}

const fo = (w, h, html) => `<foreignObject x="0" y="0" width="${r2(w)}" height="${r2(h)}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${r2(w)}px;height:${r2(h)}px;box-sizing:border-box;overflow:hidden;-webkit-font-smoothing:antialiased;"><style>*{box-sizing:border-box}</style>${html}</div></foreignObject>`;

function textLines(p) {
	if (Array.isArray(p.lines) && p.lines.length) return p.lines.map(String);
	if (Array.isArray(p.items) && p.items.length) return p.items.map((it) => (typeof it === "string" ? it : [it.label, it.value ?? it.text ?? it.title].filter(Boolean).join(" : ")));
	return [];
}

function paperInner(p, style, w, h) {
	const L = paperLabels(p);
	const lines = textLines(p);
	const bodyText = String(p.body ?? p.text ?? "");
	const handFont = p.font === "serif" ? FONT.serif : FONT.hand;

	if (style === "grade") {
		const rules = Array.from({ length: 14 }, (_, i) => `<line x1="0" y1="${176 + i * 68}" x2="${w}" y2="${176 + i * 68}" stroke="#CBD8EA" stroke-width="2"/>`).join("");
		const bg = `<rect width="${w}" height="${h}" rx="12" fill="#FCFBF4"/>${rules}<line x1="126" y1="0" x2="126" y2="${h}" stroke="#E38B8B" stroke-width="3"/>`;
		const rawScore = String(p.score ?? p.grade ?? "").trim();
		const scoreBadge = rawScore ? `<div data-zone="paper-score" style="border:6px solid #C92A2A;border-radius:40px;padding:10px 28px;transform:rotate(-5deg);background:rgba(201,42,42,0.06);flex:0 0 auto;"><div style="font-family:${FONT.hand};font-size:94px;font-weight:700;line-height:1;color:#C92A2A;white-space:nowrap;">${esc(rawScore)}</div></div>` : "";
		const subject = esc(p.subject ?? p.title ?? L.gradeSubject);
		const note = esc(p.note ?? bodyText ?? "");
		const student = p.from || p.name ? `<div style="font-family:${FONT.hand};font-size:44px;color:#33405A;">${esc(p.from || p.name)}</div>` : "";
		const html = `<div style="width:100%;height:100%;padding:48px 46px 56px 152px;display:flex;flex-direction:column;justify-content:space-between;">`
			+ `<div><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:18px;"><div style="min-width:0;flex:1;"><div style="font-family:${FONT.title};font-size:34px;font-weight:700;letter-spacing:1px;color:#3E4D6B;text-transform:uppercase;">${subject}</div>${student}${p.date ? `<div style="font-family:${FONT.ui};font-size:28px;color:#6D7C99;margin-top:6px;">${esc(p.date)}</div>` : ""}</div>`
			+ `${scoreBadge}</div>`
			+ (note ? `<div style="margin-top:64px;font-family:${FONT.hand};font-size:66px;font-weight:600;line-height:1.25;color:#C92A2A;overflow-wrap:break-word;">${note}</div>` : "")
			+ (lines.length ? `<div style="margin-top:42px;font-family:${FONT.hand};font-size:52px;line-height:1.34;color:#24304A;overflow-wrap:break-word;">${lines.map((l) => `<div style="margin-bottom:14px;">${esc(l)}</div>`).join("")}</div>` : "")
			+ `</div>${p.footer ? `<div style="font-family:${FONT.hand};font-size:44px;color:#C92A2A;text-align:right;">${esc(p.footer)}</div>` : ""}</div>`;
		return bg + fo(w, h, html);
	}

	if (style === "sign") {
		const accent = p.accent || "#D97A2B";
		const bg = `<rect width="${w}" height="${h}" rx="18" fill="#FFF7D6" stroke="#CBB985" stroke-width="6"/>`
			+ `<rect x="44" y="-14" width="150" height="46" rx="4" transform="rotate(-7 119 9)" fill="#EAE0BE" opacity="0.92"/>`
			+ `<rect x="${w - 194}" y="-14" width="150" height="46" rx="4" transform="rotate(6 ${w - 119} 9)" fill="#EAE0BE" opacity="0.92"/>`;
		const mainText = esc(bodyText || p.title || "");
		const sz = Array.from(bodyText || p.title || "").length > 34 ? 76 : 104;
		const html = `<div style="width:100%;height:100%;padding:64px 58px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;">`
			+ (p.header ? `<div style="font-family:${FONT.title};font-size:34px;font-weight:700;letter-spacing:2px;color:#7B5E2B;margin-bottom:20px;">${esc(p.header)}</div>` : "")
			+ `<div style="font-family:${FONT.hand};font-size:${sz}px;font-weight:700;line-height:1.12;color:#1D192B;overflow-wrap:break-word;max-width:100%;">${mainText}</div>`
			+ `<div style="width:280px;height:10px;border-radius:6px;background:${accent};margin-top:34px;"></div>`
			+ (p.subtitle ? `<div style="font-family:${FONT.hand};font-size:54px;color:#4C3E24;margin-top:24px;overflow-wrap:break-word;">${esc(p.subtitle)}</div>` : "")
			+ `</div>`;
		return bg + fo(w, h, html);
	}

	if (style === "card") {
		const accent = p.accent || "#2B5B6C";
		const bg = `<rect width="${w}" height="${h}" rx="22" fill="#FCFBF7" stroke="#D5CFC2" stroke-width="5"/>`;
		const rows = [
			p.date || p.time ? [p.date, p.time].filter(Boolean).join(" · ") : "",
			p.location || "",
			...lines,
			bodyText,
		].filter(Boolean);
		const stamp = p.stamp ? `<div style="position:absolute;right:40px;bottom:34px;border:5px solid #C93D3B;color:#C93D3B;padding:8px 22px;border-radius:12px;font-family:${FONT.ui};font-size:32px;font-weight:700;letter-spacing:2px;transform:rotate(-8deg);">${esc(p.stamp)}</div>` : "";
		const html = `<div style="position:relative;width:100%;height:100%;display:flex;flex-direction:column;">`
			+ `<div style="background:${accent};color:#FAF8F2;padding:28px 42px;border-radius:18px 18px 0 0;"><div style="font-family:${FONT.ui};font-size:28px;letter-spacing:2px;opacity:0.88;">${esc(p.header || L.cardHeader)}</div><div style="font-family:${FONT.title};font-size:52px;font-weight:800;margin-top:6px;overflow-wrap:break-word;">${esc(p.title || "")}</div></div>`
			+ `<div style="padding:34px 42px;flex:1;display:flex;flex-direction:column;gap:18px;">`
			+ (p.subtitle ? `<div style="font-family:${FONT.title};font-size:40px;font-weight:700;color:#2E3B4E;overflow-wrap:break-word;">${esc(p.subtitle)}</div>` : "")
			+ rows.slice(0, 4).map((row) => `<div style="font-family:${FONT.title};font-size:46px;line-height:1.28;color:#1D2433;overflow-wrap:break-word;">${esc(row)}</div>`).join("")
			+ `</div>${stamp}</div>`;
		return bg + fo(w, h, html);
	}

	if (style === "poster") {
		const accent = p.accent || "#D4523B";
		const bg = `<rect width="${w}" height="${h}" rx="12" fill="#F6EFE2"/><rect x="22" y="22" width="${w - 44}" height="${h - 44}" rx="8" fill="none" stroke="#1E2436" stroke-width="6"/>`;
		const html = `<div style="width:100%;height:100%;padding:56px 60px;display:flex;flex-direction:column;justify-content:space-between;text-align:center;">`
			+ `<div><div style="display:inline-block;background:${accent};color:#FFF8EE;padding:12px 30px;border-radius:10px;font-family:${FONT.ui};font-size:32px;font-weight:700;letter-spacing:3px;">${esc(p.header || L.posterHeader)}</div>`
			+ `<div style="font-family:${FONT.title};font-size:74px;font-weight:900;line-height:1.08;color:#1B2030;margin-top:34px;overflow-wrap:break-word;">${esc(p.title || bodyText)}</div>`
			+ (p.subtitle ? `<div style="font-family:${FONT.title};font-size:42px;font-weight:600;color:#47526B;margin-top:22px;overflow-wrap:break-word;">${esc(p.subtitle)}</div>` : "")
			+ `</div><div style="border-top:4px solid #1E2436;border-bottom:4px solid #1E2436;padding:30px 10px;display:flex;flex-direction:column;gap:16px;">`
			+ (lines.length ? lines.slice(0, 4).map((l) => `<div style="font-family:${FONT.title};font-size:46px;font-weight:600;color:#1F2536;overflow-wrap:break-word;">${esc(l)}</div>`).join("") : (p.title && bodyText ? `<div style="font-family:${FONT.title};font-size:48px;color:#1F2536;overflow-wrap:break-word;">${esc(bodyText)}</div>` : ""))
			+ `</div><div style="font-family:${FONT.ui};font-size:36px;font-weight:700;color:${accent};">${esc(p.date || p.footer || p.location || "")}</div></div>`;
		return bg + fo(w, h, html);
	}

	// note & letter: warm cream paper with subtle fold/lines and Caveat handwritten typography
	const isLetter = style === "letter";
	const ruleCount = isLetter ? 11 : 8;
	const ruleLines = Array.from({ length: ruleCount }, (_, i) => `<line x1="56" y1="${210 + i * 76}" x2="${w - 56}" y2="${210 + i * 76}" stroke="#E3D9C1" stroke-width="2"/>`).join("");
	const fold = isLetter ? `<line x1="0" y1="${r2(h * 0.5)}" x2="${w}" y2="${r2(h * 0.5)}" stroke="#DFD5BC" stroke-width="3" stroke-dasharray="14 10"/>` : `<polygon points="${w - 86},0 ${w},86 ${w - 86},86" fill="#E9DEC4"/>`;
	const bg = `<rect width="${w}" height="${h}" rx="12" fill="${isLetter ? "#F9F2E1" : "#FBF5E6"}" stroke="#DDD2B8" stroke-width="4"/>${ruleLines}${fold}`;
	const sz = Array.from(bodyText).length > 140 ? 52 : 62;
	const html = `<div style="width:100%;height:100%;padding:56px 64px;display:flex;flex-direction:column;justify-content:space-between;">`
		+ `<div>${p.date ? `<div style="font-family:${handFont};font-size:42px;color:#5B5243;text-align:right;margin-bottom:14px;">${esc(p.date)}</div>` : ""}`
		+ (p.title ? `<div style="font-family:${handFont};font-size:66px;font-weight:700;color:#1D2230;margin-bottom:22px;overflow-wrap:break-word;">${esc(p.title)}</div>` : "")
		+ (bodyText ? `<div style="font-family:${handFont};font-size:${sz}px;font-weight:600;line-height:1.28;color:#1F2433;overflow-wrap:break-word;">${esc(bodyText)}</div>` : "")
		+ (lines.length ? `<div style="margin-top:20px;font-family:${handFont};font-size:56px;font-weight:600;line-height:1.32;color:#1F2433;overflow-wrap:break-word;">${lines.slice(0, 6).map((l) => `<div style="margin-bottom:12px;">${esc(l)}</div>`).join("")}</div>` : "")
		+ `</div>${p.from || p.footer ? `<div style="font-family:${handFont};font-size:54px;font-weight:700;color:#2E364D;text-align:right;margin-top:20px;">${esc(p.from || p.footer)}</div>` : ""}</div>`;
	return bg + fo(w, h, html);
}

/** Standalone paper surface SVG (for 3D texture export and embedded 2D rendering). */
export function paperSurfaceSvg(props, { width, height, lang } = {}) {
	const raw = props && typeof props === "object" ? props : {};
	const p = lang && !raw.lang ? { ...raw, lang } : raw;
	const style = normStyle(p);
	const [defW, defH] = nativeSize(style);
	const w = Math.round(num(width, defW)), h = Math.round(num(height, defH));
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${paperInner(p, style, w, h)}</svg>`;
}

export const paper = {
	defaults: { position: { x: 0.5, y: 0.435 }, half: (p) => (p.full ? [0, 0] : [450, 560]) },
	state(props, t, d) {
		const style = normStyle(props);
		return { ...envelope(t, d, 5, 5), style, full: Boolean(props.full), tilt: num(props.tilt, style === "note" || style === "sign" ? -1.4 : 0) };
	},
	draw(props, st, ctx) {
		const { W, H, portrait } = ctx, [natW, natH] = nativeSize(st.style);
		const maxW = st.full ? (portrait ? 940 : 1260) : (portrait ? 880 : 1020);
		const maxH = st.full ? (portrait ? 1240 : 920) : (portrait ? 1120 : 820);
		const s = Math.min(maxW / natW, maxH / natH);
		const boxW = Math.round(natW * s), boxH = Math.round(natH * s);
		const sheet = `<rect x="${r2(-boxW / 2 + 10)}" y="${r2(-boxH / 2 + 14)}" width="${boxW}" height="${boxH}" rx="16" fill="#0B0E17" opacity="0.28"/>`
			+ `<svg x="${r2(-boxW / 2)}" y="${r2(-boxH / 2)}" width="${boxW}" height="${boxH}" viewBox="0 0 ${natW} ${natH}">${paperInner(props, st.style, natW, natH)}</svg>`;
		if (st.full) {
			const backdrop = `<defs><pattern id="pg-grid" width="56" height="56" patternUnits="userSpaceOnUse"><path d="M 56 0 L 0 0 0 56" fill="none" stroke="#2D3548" stroke-width="1.5"/></pattern></defs><rect width="${W}" height="${H}" fill="#232A3A"/><rect width="${W}" height="${H}" fill="url(#pg-grid)"/>`;
			const fy = portrait ? H * 0.44 : H * 0.5;
			return `<g opacity="${r2(st.alpha)}">${backdrop}<g transform="translate(${r2(W / 2)} ${r2(fy)}) rotate(${r2(st.tilt)})">${sheet}</g></g>`;
		}
		return `<g transform="translate(${r2(ctx.cx)} ${r2(ctx.cy)}) rotate(${r2(st.tilt)}) scale(${r2(Math.max(0, st.scale))})" opacity="${r2(clamp(st.alpha))}">${sheet}</g>`;
	},
};
