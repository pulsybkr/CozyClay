// Generic 2D screen overlay (phone, laptop, monitor, tv, tablet) + standalone screenSurfaceSvg() for 3D textures.
// Pure functions only: HTML/CSS inside SVG <foreignObject> wraps French accents and Noto Emoji; no vignette.
import { HEART_SVG } from "./overlay-brands.mjs";
import { renderStyledScreenHtml, resolveScreenStyle } from "./overlay-screen-styles.mjs";
import { FONT, PAL, clamp, envelope, esc, num, r2, rnd } from "./overlay-svg.mjs";

const DEVICES = new Set(["phone", "laptop", "monitor", "tv", "tablet"]);
const UI = Object.freeze({
	fr: { call: "Appel entrant", live: "DIRECT", off: "VEILLE", msg: "Message", doc: "Document", news: "INFO", photo: "Photo", page: "Profil", game: "PARTIE" },
	en: { call: "Incoming call", live: "LIVE", off: "STANDBY", msg: "Message", doc: "Document", news: "NEWS", photo: "Photo", page: "Profile", game: "MATCH" },
});
const DEFAULT_VIEW = Object.freeze({ phone: "lock", laptop: "web", monitor: "game", tv: "news", tablet: "page" });
const DEFAULT_FOCUS = Object.freeze({ game: "hud", email: "content", doc: "content", web: "content", news: "bottom", match: "top" });

const normDevice = (p) => (DEVICES.has(p.device) ? p.device : "phone");
const normView = (p, dev) => String(p.view ?? p.screen ?? DEFAULT_VIEW[dev] ?? "lock");
const isHorizDevice = (dev, p) => dev === "laptop" || dev === "monitor" || dev === "tv" || (dev === "tablet" && p.orientation === "landscape");
const uiLabels = (p) => UI[p.lang === "en" ? "en" : "fr"];

function nativeSize(dev, p, full = true) {
	if (dev === "tv") return [1600, 900];
	if (dev === "laptop" || dev === "monitor") return [1600, 1000];
	if (dev === "tablet") return p.orientation === "landscape" ? [1440, 1000] : [960, 1320];
	return [840, full ? 1440 : 1140];
}

function cropBox(natW, natH, focus, boxW, boxH, zoomIn) {
	if (!zoomIn) return { x: 0, y: 0, w: natW, h: natH };
	const ratio = boxW / boxH;
	const band = focus === "top" || focus === "bottom";
	const h = band ? Math.round(natH * 0.78) : natH;
	let w = Math.min(natW, Math.round(h * ratio));
	let ch = Math.min(natH, Math.round(w / ratio));
	if (w > natW * 0.72) { w = Math.round(natW * 0.72); ch = Math.min(natH, Math.round(w / ratio)); }
	const x = focus === "left" ? 0 : focus === "right" ? natW - w : Math.round((natW - w) / 2);
	const y = focus === "top" ? 0 : focus === "bottom" ? natH - ch : Math.round((natH - ch) / 2);
	return { x, y, w, h: ch };
}

const fo = (x, y, w, h, html) => `<foreignObject x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${r2(w)}px;height:${r2(h)}px;box-sizing:border-box;overflow:hidden;font-family:${FONT.title};color:#F6F1E8;-webkit-font-smoothing:antialiased;"><style>*{box-sizing:border-box}</style>${html}</div></foreignObject>`;

function phoneItems(p) {
	if (Array.isArray(p.items) && p.items.length) return p.items;
	if (p.text || p.body || p.from || p.sender) return [{ from: p.from ?? p.sender ?? "", text: p.text ?? p.body ?? "", heart: !!p.heart, time: p.time ?? "", out: !!p.out }];
	return [];
}

function statusBarHtml(clock, dark = true) {
	const fg = dark ? "#DCE3F2" : "#262C3D";
	return `<div style="display:flex;justify-content:space-between;align-items:center;padding:24px 40px 10px;font-family:${FONT.ui};font-size:28px;font-weight:500;color:${fg};opacity:0.9;"><span>${esc(clock || "14:20")}</span><span style="display:flex;gap:14px;align-items:center;"><span style="display:inline-block;width:28px;height:14px;border:3px solid ${fg};border-radius:4px;position:relative;"><span style="display:block;width:78%;height:100%;background:${fg};"></span></span></span></div>`;
}

function phoneHtml(p, view) {
	const L = uiLabels(p), items = phoneItems(p);
	const bar = statusBarHtml(p.clock, view !== "page");
	if (view === "lock") {
		const cards = items.slice(0, 3).map((it) => {
			const heart = it.heart || p.heart ? ` ${HEART_SVG(46)}` : "";
			const initial = esc(Array.from(String(it.from || p.title || "?").trim())[0] || "?");
			return `<div style="background:#262D42;border:3px solid #445074;border-radius:34px;padding:34px 36px;margin-bottom:24px;"><div style="display:flex;align-items:center;gap:18px;margin-bottom:18px;"><div style="width:62px;height:62px;border-radius:50%;background:#6A4C82;color:#FAF6FF;display:flex;align-items:center;justify-content:center;font-size:32px;font-weight:700;flex:0 0 auto;">${initial}</div><div style="font-size:48px;font-weight:700;color:#FAF5EC;display:flex;align-items:center;gap:12px;flex:1;min-width:0;"><span>${esc(it.from || p.from || L.msg)}</span>${heart}</div>${it.time ? `<span style="font-family:${FONT.ui};font-size:26px;color:#A5B2CC;">${esc(it.time)}</span>` : ""}</div><div style="font-size:50px;line-height:1.32;color:#F5EFE6;overflow-wrap:break-word;word-break:break-word;">${esc(it.text || "")}</div></div>`;
		}).join("");
		const date = p.date ? `<div style="font-size:34px;color:#B8C4DC;margin-top:8px;">${esc(p.date)}</div>` : "";
		return `<div style="width:100%;height:100%;background:#181D2B;display:flex;flex-direction:column;">${bar}<div style="text-align:center;padding:34px 30px 44px;"><div style="font-family:${FONT.ui};font-size:126px;font-weight:500;letter-spacing:2px;color:#FAF5EC;line-height:1;">${esc(p.clock || "17:42")}</div>${date}</div><div style="padding:0 36px;flex:1;">${cards}</div></div>`;
	}
	if (view === "thread") {
		const head = esc(p.title || p.from || items[0]?.from || L.msg);
		const heart = p.heart ? ` ${HEART_SVG(40)}` : "";
		const bubbles = items.slice(0, 5).map((it) => {
			const out = Boolean(it.out || it.side === "right" || it.me);
			return `<div style="display:flex;justify-content:${out ? "flex-end" : "flex-start"};margin-bottom:22px;"><div style="max-width:86%;background:${out ? "#5C4072" : "#2A3248"};border:2px solid ${out ? "#7C5B96" : "#404B6B"};border-radius:30px;padding:24px 30px;font-size:48px;line-height:1.3;color:#F8F4EC;overflow-wrap:break-word;">${it.from && !out && items.length > 1 ? `<div style="font-size:30px;font-weight:700;color:#F2B872;margin-bottom:8px;">${esc(it.from)}</div>` : ""}${esc(it.text || "")}</div></div>`;
		}).join("");
		return `<div style="width:100%;height:100%;background:#161A26;display:flex;flex-direction:column;">${bar}<div style="padding:20px 36px 26px;border-bottom:3px solid #2A3248;font-size:46px;font-weight:700;display:flex;align-items:center;gap:14px;"><span>${head}</span>${heart}</div><div style="padding:32px 34px;flex:1;">${bubbles}</div></div>`;
	}
	if (view === "call") {
		const who = esc(p.from || p.title || L.call);
		const initial = esc(Array.from(String(p.from || p.title || "?").trim())[0] || "?");
		return `<div style="width:100%;height:100%;background:#161C2C;display:flex;flex-direction:column;justify-content:space-between;">${bar}<div style="text-align:center;padding:60px 40px;"><div style="width:184px;height:184px;margin:0 auto 36px;border-radius:50%;background:#5C4072;border:5px solid #8A6AA4;display:flex;align-items:center;justify-content:center;font-size:84px;font-weight:700;">${initial}</div><div style="font-size:64px;font-weight:700;color:#FAF5EC;overflow-wrap:break-word;">${who}</div><div style="font-size:38px;color:#B5C1D8;margin-top:18px;">${esc(p.subtitle || p.status || L.call)}</div></div><div style="display:flex;justify-content:space-around;padding:0 80px 90px;"><div style="width:128px;height:128px;border-radius:50%;background:#D9534F;display:flex;align-items:center;justify-content:center;font-size:56px;font-weight:700;">✕</div><div style="width:128px;height:128px;border-radius:50%;background:#3D9A73;display:flex;align-items:center;justify-content:center;font-size:56px;font-weight:700;">✓</div></div></div>`;
	}
	if (view === "photo") {
		const cap = esc(p.caption || p.text || p.title || L.photo);
		const sub = p.subtitle || p.date ? `<div style="font-size:32px;color:#AEB8CE;margin-top:10px;">${esc(p.subtitle || p.date)}</div>` : "";
		return `<div style="width:100%;height:100%;background:#141822;display:flex;flex-direction:column;">${bar}<div style="flex:1;margin:20px 36px;border-radius:28px;background:#26324A;border:3px solid #445373;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:36px;text-align:center;"><div style="width:140px;height:140px;border-radius:50%;background:#4E638A;margin-bottom:24px;border:5px solid #90A4C8;"></div><div style="width:260px;height:110px;border-radius:70px 70px 24px 24px;background:#3D5174;border:4px solid #7C92BA;"></div>${p.badge ? `<div style="margin-top:28px;padding:10px 24px;border-radius:999px;background:#161C2B;font-size:32px;color:#F2B872;">${esc(p.badge)}</div>` : ""}</div><div style="padding:22px 40px 56px;"><div style="font-size:48px;font-weight:600;line-height:1.28;overflow-wrap:break-word;">${cap}</div>${sub}</div></div>`;
	}
	const rows = (Array.isArray(p.lines) ? p.lines : items.map((i) => i.text || i.title || "")).filter(Boolean).slice(0, 6);
	const bodyRows = rows.map((line) => `<div style="background:#FFFFFF;border:2px solid #DCD6CA;border-radius:22px;padding:24px 28px;margin-bottom:18px;font-size:46px;line-height:1.28;color:#1F2433;overflow-wrap:break-word;">${esc(line)}</div>`).join("");
	return `<div style="width:100%;height:100%;background:#F5F1E9;color:#1F2433;display:flex;flex-direction:column;">${bar}<div style="background:#563D6E;color:#FAF6FF;padding:28px 36px;"><div style="font-size:30px;opacity:0.86;">${esc(p.app || p.header || L.page)}</div><div style="font-size:52px;font-weight:700;margin-top:6px;overflow-wrap:break-word;">${esc(p.title || L.page)}</div></div><div style="padding:30px 34px;flex:1;">${p.subtitle ? `<div style="font-size:38px;font-weight:600;color:#4B5368;margin-bottom:22px;overflow-wrap:break-word;">${esc(p.subtitle)}</div>` : ""}${bodyRows || (p.text ? `<div style="font-size:48px;line-height:1.32;color:#1F2433;overflow-wrap:break-word;">${esc(p.text)}</div>` : "")}${p.status ? `<div style="display:inline-block;margin-top:12px;padding:12px 26px;border-radius:999px;background:#F2994A;color:#1A1230;font-size:34px;font-weight:700;">${esc(p.status)}</div>` : ""}</div></div>`;
}

function gameSurface(p, w, h, t) {
	const L = uiLabels(p), cx = w / 2, cy = h * 0.48;
	const pulse = 1 + 0.06 * Math.sin((t / 12) * Math.PI);
	const lines = Array.isArray(p.items) && p.items.length ? p.items : (Array.isArray(p.lines) ? p.lines.map((tx) => ({ text: tx })) : (p.text ? [{ from: p.from || "", text: p.text }] : []));
	const comms = lines.slice(0, 3).map((it) => `<div style="display:flex;align-items:baseline;gap:16px;background:rgba(15,23,36,0.92);border-left:6px solid ${it.accent ? PAL.bad : PAL.live};border-radius:14px;padding:16px 22px;margin-top:12px;font-size:42px;line-height:1.25;overflow-wrap:break-word;">${it.from ? `<span style="font-weight:800;color:${it.accent ? "#FF8A7A" : "#FFC27A"};flex:0 0 auto;">${esc(it.from)} :</span>` : ""}<span style="color:#F6F1E8;">${esc(it.text || "")}</span></div>`).join("");
	const alertHtml = p.alert || p.objective ? `<div style="margin:26px auto 0;display:inline-block;background:${p.alert ? "#C93D3B" : "#D97A2B"};color:#FFF9F0;border-radius:16px;padding:14px 32px;font-size:44px;font-weight:800;letter-spacing:1px;">${esc(p.alert || p.objective)}</div>` : "";
	const bg = `<rect width="${w}" height="${h}" fill="#0E1726"/>`
		+ `<g stroke="#1C2C45" stroke-width="2">${Array.from({ length: 13 }, (_, i) => `<line x1="0" y1="${r2(i * (h / 12))}" x2="${w}" y2="${r2(i * (h / 12))}"/>`).join("")}${Array.from({ length: 17 }, (_, i) => `<line x1="${r2(i * (w / 16))}" y1="0" x2="${r2(i * (w / 16))}" y2="${h}"/>`).join("")}</g>`
		+ `<polygon points="${r2(cx - 420)},${h} ${r2(cx - 190)},${r2(cy + 40)} ${r2(cx + 190)},${r2(cy + 40)} ${r2(cx + 420)},${h}" fill="#15243A" stroke="#284266" stroke-width="3"/>`
		+ `<rect x="${r2(cx - 250)}" y="${r2(cy - 60)}" width="130" height="170" rx="8" fill="#1B304D" stroke="#355A88" stroke-width="3"/>`
		+ `<rect x="${r2(cx + 120)}" y="${r2(cy - 90)}" width="150" height="200" rx="8" fill="#1B304D" stroke="#355A88" stroke-width="3"/>`
		+ `<g transform="translate(${r2(cx)} ${r2(cy)}) scale(${r2(pulse)})" stroke="${PAL.cool}" stroke-width="4" fill="none"><circle r="44" opacity="0.7"/><circle r="10" fill="${PAL.live}" stroke="none"/><path d="M -68 0 H -22 M 22 0 H 68 M 0 -68 V -22 M 0 22 V 68"/></g>`
		+ `<rect x="44" y="44" width="210" height="210" rx="18" fill="#132033" stroke="#2D4669" stroke-width="3"/><circle cx="149" cy="149" r="76" fill="none" stroke="#2E547A" stroke-width="2"/><circle cx="149" cy="149" r="9" fill="${PAL.good}"/><circle cx="182" cy="122" r="8" fill="${PAL.bad}"/>`
		+ `<rect x="${w - 254}" y="44" width="210" height="140" rx="18" fill="#132033" stroke="#2D4669" stroke-width="3"/><rect x="${w - 226}" y="86" width="154" height="20" rx="10" fill="#233754"/><rect x="${w - 226}" y="86" width="116" height="20" rx="10" fill="${PAL.good}"/><rect x="${w - 226}" y="128" width="154" height="20" rx="10" fill="#233754"/><rect x="${w - 226}" y="128" width="94" height="20" rx="10" fill="${PAL.cool}"/>`;
	const hudW = Math.min(820, w - 120), hudX = (w - hudW) / 2;
	const hud = `<div style="width:100%;height:100%;display:flex;flex-direction:column;justify-content:space-between;padding:34px 20px 44px;"><div style="text-align:center;"><div style="display:inline-flex;align-items:center;gap:28px;background:rgba(15,23,36,0.94);border:3px solid #355078;border-radius:24px;padding:16px 34px;"><span style="font-family:${FONT.ui};font-size:32px;color:#9FB6D8;">${esc(p.map || p.title || L.game)}</span><span style="font-family:${FONT.ui};font-size:60px;font-weight:700;color:#FAF5EC;">${esc(p.score || "12 — 14")}</span><span style="font-family:${FONT.ui};font-size:34px;color:${PAL.live};">${esc(p.clock || p.round || "0:42")}</span></div><div>${alertHtml}</div></div><div>${comms}</div></div>`;
	return bg + fo(hudX, 0, hudW, h, hud);
}

function desktopHtml(p, view, w) {
	const L = uiLabels(p);
	const colW = Math.min(820, w - 120);
	const chrome = `<div style="height:64px;background:#222A3B;border-bottom:2px solid #33405B;display:flex;align-items:center;padding:0 28px;gap:14px;"><span style="width:16px;height:16px;border-radius:50%;background:#5B6884;"></span><span style="width:16px;height:16px;border-radius:50%;background:#5B6884;"></span><span style="width:16px;height:16px;border-radius:50%;background:#5B6884;"></span><div style="margin:0 auto;background:#161C29;border-radius:12px;padding:8px 28px;font-family:${FONT.ui};font-size:28px;color:#C8D3E8;max-width:700px;overflow:hidden;white-space:nowrap;">${esc(p.url || p.header || p.title || (view === "doc" ? L.doc : L.msg))}</div></div>`;
	const lines = (Array.isArray(p.lines) ? p.lines : (Array.isArray(p.items) ? p.items.map((i) => i.text || i.title || "") : [])).filter(Boolean);
	const bodyText = p.body || p.text || "";
	const dark = view === "call" || view === "photo";
	const content = view === "email"
		? `<div style="font-size:34px;color:#52607A;margin-bottom:10px;">${esc(p.from ? `${p.from}${p.to ? ` → ${p.to}` : ""}` : "")}</div><div style="font-size:52px;font-weight:800;color:#1A2030;margin-bottom:24px;overflow-wrap:break-word;">${esc(p.subject || p.title || L.msg)}</div><div style="font-size:44px;line-height:1.36;color:#232B3D;overflow-wrap:break-word;">${esc(bodyText || lines.join(" "))}</div>`
		: view === "call"
			? `<div style="text-align:center;padding-top:90px;"><div style="width:180px;height:180px;border-radius:50%;background:#563D6E;border:5px solid #8A6AA4;margin:0 auto 28px;display:flex;align-items:center;justify-content:center;font-size:82px;font-weight:700;">${esc(Array.from(String(p.from || p.title || "?").trim())[0] || "?")}</div><div style="font-size:58px;font-weight:700;">${esc(p.from || p.title || L.call)}</div><div style="font-size:38px;color:#B4C2DC;margin-top:14px;">${esc(p.subtitle || p.status || L.call)}</div></div>`
			: view === "photo"
				? `<div style="background:#24314A;border:3px solid #44567A;border-radius:24px;height:520px;display:flex;align-items:center;justify-content:center;margin-bottom:28px;"><div style="width:180px;height:180px;border-radius:50%;background:#4E638A;border:5px solid #90A4C8;"></div></div><div style="font-size:46px;font-weight:600;text-align:center;overflow-wrap:break-word;">${esc(p.caption || p.text || p.title || L.photo)}</div>`
				: `<div style="font-size:52px;font-weight:800;color:#1A2030;margin-bottom:22px;overflow-wrap:break-word;">${esc(p.title || L.doc)}</div>${p.subtitle ? `<div style="font-size:36px;color:#515E78;margin-bottom:22px;">${esc(p.subtitle)}</div>` : ""}<div style="font-size:44px;line-height:1.38;color:#232B3D;overflow-wrap:break-word;">${esc(bodyText)}</div>${lines.map((l) => `<div style="margin-top:16px;padding:18px 24px;background:#EAE5DA;border-radius:16px;font-size:42px;color:#1F2636;overflow-wrap:break-word;">${esc(l)}</div>`).join("")}`;
	return `<div style="width:100%;height:100%;background:${dark ? "#141A26" : "#F5F2EB"};color:${dark ? "#F6F1E8" : "#1F2636"};display:flex;flex-direction:column;">${chrome}<div style="flex:1;display:flex;justify-content:center;padding:42px 36px;"><div style="width:${colW}px;max-width:100%;">${content}</div></div></div>`;
}

function tvSurface(p, view, w, h, t) {
	const L = uiLabels(p);
	if (view === "game") return gameSurface(p, w, h, t);
	if (view === "off") return `<rect width="${w}" height="${h}" fill="#11151E"/><circle cx="${w - 48}" cy="${h - 44}" r="9" fill="#D9534F"/>`;
	if (view === "static") {
		const seed = Math.floor(t) * 97 + 13;
		const cells = Array.from({ length: 180 }, (_, i) => {
			const c = Math.round(60 + rnd(seed, i) * 165);
			const col = i % 18, row = Math.floor(i / 18);
			return `<rect x="${r2(col * (w / 18))}" y="${r2(row * (h / 10))}" width="${r2(w / 18 + 1)}" height="${r2(h / 10 + 1)}" fill="rgb(${c},${c},${c})"/>`;
		}).join("");
		return `<rect width="${w}" height="${h}" fill="#222"/>${cells}`;
	}
	const colW = Math.min(820, w - 120);
	const body = view === "match"
		? `<div style="display:flex;flex-direction:column;justify-content:center;align-items:center;height:100%;gap:34px;"><div style="padding:10px 28px;border-radius:999px;background:#C93D3B;font-size:32px;font-weight:800;">${esc(p.clock || L.live)}</div><div style="display:flex;align-items:center;gap:36px;background:#1A2B45;border:4px solid #3C5D8C;border-radius:28px;padding:34px 48px;"><span style="font-size:50px;font-weight:700;">${esc(p.teamA || "ÉQUIPE A")}</span><span style="font-family:${FONT.ui};font-size:78px;font-weight:700;color:${PAL.live};">${esc(p.score || "2 — 1")}</span><span style="font-size:50px;font-weight:700;">${esc(p.teamB || "ÉQUIPE B")}</span></div>${p.text ? `<div style="font-size:44px;color:#DCE6F7;text-align:center;">${esc(p.text)}</div>` : ""}</div>`
		: `<div style="display:flex;flex-direction:column;justify-content:space-between;height:100%;padding:48px 0 42px;"><div style="display:flex;align-items:center;gap:18px;"><span style="background:#C93D3B;padding:10px 24px;border-radius:10px;font-size:32px;font-weight:800;">${esc(p.badge || L.live)}</span><span style="font-family:${FONT.ui};font-size:32px;color:#B8CAE6;">${esc(p.channel || L.news)}</span></div><div style="background:rgba(16,28,48,0.92);border-left:10px solid ${PAL.live};border-radius:16px;padding:32px 36px;"><div style="font-size:56px;font-weight:800;line-height:1.2;overflow-wrap:break-word;">${esc(p.headline || p.title || L.news)}</div>${p.subtitle ? `<div style="font-size:38px;color:#C8D6EC;margin-top:16px;">${esc(p.subtitle)}</div>` : ""}</div><div style="background:#D9534F;color:#FFF9F0;padding:20px 30px;border-radius:12px;font-size:44px;font-weight:700;overflow-wrap:break-word;">${esc(p.chyron || p.text || "")}</div></div>`;
	return `<rect width="${w}" height="${h}" fill="#122136"/>` + fo((w - colW) / 2, 0, colW, h, body);
}

function surfaceInner(p, dev, view, w, h, t) {
	if (dev === "tv") return tvSurface(p, view, w, h, t);
	if (view === "game" && !p.style) return gameSurface(p, w, h, t);
	const style = resolveScreenStyle(p, view);
	const horiz = isHorizDevice(dev, p);
	if (style) {
		const darkBar = style === "messaging" || style === "video-feed" || style === "game-page";
		const bar = horiz ? "" : statusBarHtml(p.clock, darkBar);
		return fo(0, 0, w, h, renderStyledScreenHtml({ style, p, horiz, w, bar, items: phoneItems(p), lang: p.lang }));
	}
	if (dev === "phone" || (dev === "tablet" && !horiz)) return fo(0, 0, w, h, phoneHtml(p, view));
	return fo(0, 0, w, h, desktopHtml(p, view, w));
}

/** Standalone screen surface SVG (for 3D texture export and embedded 2D rendering). */
export function screenSurfaceSvg(props, { width, height, t = 0 } = {}) {
	const p = props && typeof props === "object" ? props : {};
	const dev = normDevice(p), view = normView(p, dev);
	const [defW, defH] = nativeSize(dev, p);
	const w = Math.round(num(width, defW)), h = Math.round(num(height, defH));
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${surfaceInner(p, dev, view, w, h, t)}</svg>`;
}

export const screen = {
	defaults: { position: { x: 0.5, y: 0.435 }, half: (p) => (p.full ? [0, 0] : [460, 560]) },
	state(props, t, d) {
		const dev = normDevice(props), view = normView(props, dev);
		const focus = String(props.focus ?? DEFAULT_FOCUS[view] ?? "center");
		return { ...envelope(t, d, 5, 5), device: dev, view, focus, full: Boolean(props.full), frame: Math.floor(t) };
	},
	draw(props, st, ctx) {
		const { W, H, portrait } = ctx, dev = st.device, horiz = isHorizDevice(dev, props), full = st.full;
		const [natW, natH] = nativeSize(dev, props, full || !portrait);
		const boxW = full ? (portrait ? (horiz ? 1020 : 880) : (horiz ? 1640 : 540)) : (portrait ? (horiz ? 940 : 840) : (horiz ? 1160 : 480));
		const boxH = full ? (portrait ? (horiz ? 1180 : 1440) : (horiz ? 940 : 940)) : (portrait ? (horiz ? 900 : 1140) : (horiz ? 720 : 840));
		const zoomIn = portrait && horiz;
		const crop = cropBox(natW, natH, st.focus, boxW, boxH, zoomIn);
		const inner = surfaceInner(props, dev, st.view, natW, natH, st.frame);
		const nested = `<svg x="${r2(-boxW / 2)}" y="${r2(-boxH / 2)}" width="${r2(boxW)}" height="${r2(boxH)}" viewBox="${crop.x} ${crop.y} ${crop.w} ${crop.h}" preserveAspectRatio="xMidYMid slice">${inner}</svg>`;
		const bezel = dev === "phone" || dev === "tablet" ? 18 : 22;
		const rx = dev === "phone" ? 54 : dev === "tablet" ? 40 : 24;
		const clipId = `sc-${dev}-${st.view}-${Math.round(boxW)}`;
		const stand = dev === "monitor" || dev === "tv" ? `<rect x="-70" y="${r2(boxH / 2 + bezel)}" width="140" height="32" rx="6" fill="#2A3244"/><rect x="-150" y="${r2(boxH / 2 + bezel + 26)}" width="300" height="18" rx="9" fill="#354058"/>` : "";
		const laptopBase = dev === "laptop" ? `<path d="M ${r2(-boxW / 2 - 46)} ${r2(boxH / 2 + bezel)} H ${r2(boxW / 2 + 46)} L ${r2(boxW / 2 + 18)} ${r2(boxH / 2 + bezel + 28)} H ${r2(-boxW / 2 - 18)} Z" fill="#3A445C"/>` : "";
		const card = `<defs><clipPath id="${clipId}"><rect x="${r2(-boxW / 2)}" y="${r2(-boxH / 2)}" width="${r2(boxW)}" height="${r2(boxH)}" rx="${Math.max(12, rx - 14)}"/></clipPath></defs>`
			+ `<rect x="${r2(-boxW / 2 - bezel)}" y="${r2(-boxH / 2 - bezel)}" width="${r2(boxW + bezel * 2)}" height="${r2(boxH + bezel * 2)}" rx="${rx}" fill="#222836" stroke="#45516E" stroke-width="4"/>`
			+ `<g clip-path="url(#${clipId})">${nested}</g>${stand}${laptopBase}`;
		if (full) {
			const backdrop = `<defs><pattern id="sg-grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M 48 0 L 0 0 0 48" fill="none" stroke="#1D2738" stroke-width="1.5"/></pattern></defs><rect width="${W}" height="${H}" fill="#141C2A"/><rect width="${W}" height="${H}" fill="url(#sg-grid)"/>`;
			const fy = portrait ? H * 0.44 : H * 0.5;
			return `<g opacity="${r2(st.alpha)}">${backdrop}<g transform="translate(${r2(W / 2)} ${r2(fy)})">${card}</g></g>`;
		}
		return `<g transform="translate(${r2(ctx.cx)} ${r2(ctx.cy)}) scale(${r2(Math.max(0, st.scale))})" opacity="${r2(clamp(st.alpha))}">${card}</g>`;
	},
};
