// Recognizable 2D screen styles: messaging, video-feed, profile, game-page, search, email.
// Pure HTML/CSS generators for SVG <foreignObject> (no I/O, no randomness, no vignette).
import { HEART_SVG } from "./overlay-brands.mjs";
import { FONT, esc, fmtCount } from "./overlay-svg.mjs";

export const RECOGNIZABLE_STYLES = Object.freeze(["messaging", "video-feed", "profile", "game-page", "search", "email"]);

const STYLE_ALIASES = Object.freeze({
	messaging: "messaging", messagerie: "messaging", chat: "messaging", whatsapp: "messaging", imessage: "messaging", sms: "messaging", messenger: "messaging", telegram: "messaging", signal: "messaging",
	"video-feed": "video-feed", video: "video-feed", feed: "video-feed", fil: "video-feed", tiktok: "video-feed", youtube: "video-feed", shorts: "video-feed", reels: "video-feed",
	profile: "profile", profil: "profile", social: "profile", facebook: "profile", instagram: "profile", twitter: "profile", x: "profile", linkedin: "profile",
	"game-page": "game-page", game_page: "game-page", jeu: "game-page", shop: "game-page", store: "game-page", boutique: "game-page", fortnite: "game-page", roblox: "game-page", steam: "game-page",
	search: "search", recherche: "search", google: "search", browser: "search",
	email: "email", courriel: "email", mail: "email", gmail: "email", outlook: "email",
});

const VIEW_TO_STYLE = Object.freeze({
	messaging: "messaging", chat: "messaging", thread: "messaging",
	feed: "video-feed", video: "video-feed", shorts: "video-feed", reels: "video-feed",
	profile: "profile",
	"game-page": "game-page", shop: "game-page", store: "game-page",
	search: "search",
	email: "email", mail: "email",
});

const APP_HINTS = [
	[/whatsapp|imessage|messenger|telegram|snapchat|signal/i, "messaging"],
	[/tiktok|youtube|reels|shorts|twitch/i, "video-feed"],
	[/facebook|instagram|twitter|linkedin|x\.com/i, "profile"],
	[/fortnite|epic|steam|roblox|playstation|xbox|nintendo/i, "game-page"],
	[/google|bing|duckduckgo|safari|chrome/i, "search"],
	[/gmail|outlook|mail/i, "email"],
];

const LABELS = Object.freeze({
	fr: {
		online: "en ligne", today: "Aujourd’hui", msgPlaceholder: "Message…", following: "Suivis", forYou: "Pour toi",
		subscribe: "S’abonner", follow: "Suivre", votes: "votes", play: "JOUER",
		gameHub: "BOUTIQUE DU JEU", search: "Recherche", tabs: ["Tous", "Images", "Vidéos"],
		inbox: "Boîte de réception", reply: "Répondre", msg: "Message", profile: "Profil",
	},
	en: {
		online: "online", today: "Today", msgPlaceholder: "Message…", following: "Following", forYou: "For You",
		subscribe: "Subscribe", follow: "Follow", votes: "votes", play: "PLAY",
		gameHub: "ITEM SHOP", search: "Search", tabs: ["All", "Images", "Videos"],
		inbox: "Inbox", reply: "Reply", msg: "Message", profile: "Profile",
	},
});

const labelsFor = (lang) => LABELS[String(lang ?? "fr").toLowerCase().startsWith("en") ? "en" : "fr"];
const initialOf = (s) => esc(Array.from(String(s || "?").trim())[0] || "?");
const formatNum = (v) => (Number.isFinite(Number(v)) ? fmtCount(Number(v)) : esc(String(v ?? "")));

const ICON = Object.freeze({
	search: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="#5F6368" stroke-width="2.5"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>`,
	comment: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="40" height="40" fill="#FFFFFF"><path d="M20 2H4a2 2 0 0 0-2 2v14l4-3h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/></svg>`,
	share: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="40" height="40" fill="#FFFFFF"><path d="M14 9V5l7 7-7 7v-4.1c-5 0-8.5 1.6-11 5.1 1-5 4-10 11-11z"/></svg>`,
	send: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="#FFFFFF"><path d="M2 21l21-9L2 3v7l15 2-15 2z"/></svg>`,
	verified: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="34" height="34" fill="#1877F2"><circle cx="12" cy="12" r="10"/><path fill="#FFFFFF" d="M10.2 15.8l-3.4-3.4 1.4-1.4 2 2 5.4-5.4 1.4 1.4z"/></svg>`,
	mail: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#EA4335" stroke-width="2.2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>`,
});

/** Resolves one of the 6 recognizable styles from explicit `style`, `view`, or `app` hint, else null. */
export function resolveScreenStyle(p, view) {
	const rawStyle = String(p?.style ?? "").trim().toLowerCase();
	if (rawStyle && STYLE_ALIASES[rawStyle]) return STYLE_ALIASES[rawStyle];
	const rawView = String(view ?? "").trim().toLowerCase();
	if (VIEW_TO_STYLE[rawView]) return VIEW_TO_STYLE[rawView];
	if (rawView === "page" || rawView === "web") {
		const appStr = String(p?.app ?? p?.header ?? "");
		for (const [re, st] of APP_HINTS) if (re.test(appStr)) return st;
	}
	return null;
}

function messagingHtml({ p, bar, items, L, compact }) {
	const isImessage = /imessage|sms/i.test(`${p.style ?? ""} ${p.app ?? ""}`);
	const headBg = isImessage ? "#1C1C1E" : "#075E54";
	const canvasBg = isImessage ? "#0E1015" : "#0B141A";
	const outBg = isImessage ? "#0B84FE" : "#005C4B";
	const inBg = isImessage ? "#262629" : "#202C33";
	const sendBg = isImessage ? "#0B84FE" : "#25D366";
	const head = esc(p.title || p.from || items[0]?.from || p.app || L.msg);
	const status = esc(p.status || p.subtitle || L.online);
	const heart = p.heart ? ` ${HEART_SVG(36)}` : "";
	const fontPx = compact && items.length <= 2 ? 50 : 44;
	const dayPill = `<div style="align-self:center;background:#182229;color:#8696A0;padding:8px 22px;border-radius:999px;font-size:24px;font-weight:600;margin-bottom:auto;">${esc(p.date || L.today)}</div>`;
	const bubbles = items.slice(0, 5).map((it) => {
		const out = Boolean(it.out || it.side === "right" || it.me);
		const ticks = out ? `<span style="font-size:24px;color:${isImessage ? "#D7EBFF" : "#53BDEB"};margin-left:10px;">✓✓</span>` : "";
		const sender = it.from && !out && items.length > 1 ? `<div style="font-size:28px;font-weight:700;color:#53D79B;margin-bottom:6px;">${esc(it.from)}</div>` : "";
		const stamp = it.time ? `<span style="font-family:${FONT.ui};font-size:22px;opacity:0.74;margin-left:12px;">${esc(it.time)}</span>` : "";
		return `<div style="display:flex;justify-content:${out ? "flex-end" : "flex-start"};margin-bottom:20px;"><div style="max-width:86%;background:${out ? outBg : inBg};border-radius:28px;padding:22px 28px;font-size:${fontPx}px;line-height:1.28;color:#F6F8FA;overflow-wrap:break-word;">${sender}<span>${esc(it.text || "")}</span><div style="text-align:right;margin-top:6px;">${stamp}${ticks}</div></div></div>`;
	}).join("");
	const composer = `<div style="padding:18px 26px 26px;background:${isImessage ? "#15161B" : "#111B21"};border-top:2px solid #233138;display:flex;align-items:center;gap:16px;"><div style="flex:1;background:#202C33;border-radius:999px;padding:18px 28px;font-size:30px;color:#8696A0;">${esc(L.msgPlaceholder)}</div><div style="width:66px;height:66px;border-radius:50%;background:${sendBg};display:flex;align-items:center;justify-content:center;flex:0 0 auto;">${ICON.send}</div></div>`;
	return `<div data-screen-style="messaging" style="width:100%;height:100%;background:${canvasBg};display:flex;flex-direction:column;">${bar}<div style="background:${headBg};padding:20px 30px;display:flex;align-items:center;gap:18px;"><div style="width:68px;height:68px;border-radius:50%;background:#25D366;color:#0B141A;font-size:34px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:0 0 auto;">${initialOf(p.title || p.from || items[0]?.from)}</div><div style="min-width:0;flex:1;"><div style="font-size:42px;font-weight:700;color:#FFFFFF;display:flex;align-items:center;gap:10px;"><span>${head}</span>${heart}</div><div style="font-size:26px;color:#CBE8E2;opacity:0.9;">${status}</div></div>${p.app ? `<span style="font-family:${FONT.ui};font-size:24px;color:#D8F3DC;opacity:0.9;">${esc(p.app)}</span>` : ""}</div><div data-zone="phone-bubbles" style="padding:24px 28px 18px;flex:1;display:flex;flex-direction:column;justify-content:flex-end;gap:16px;">${dayPill}${bubbles}</div>${composer}</div>`;
}

function videoFeedHtml({ p, bar, items, L, horiz, colW }) {
	const lines = (Array.isArray(p.lines) && p.lines.length ? p.lines : items.map((i) => i.text || "")).filter(Boolean);
	const caption = esc(p.caption || p.text || lines[0] || p.title || "");
	const subLines = lines.slice(caption === esc(lines[0] || "") ? 1 : 0, 3);
	const handle = esc(String(p.handle || p.from || p.channel || "createur").replace(/^@+/, ""));
	const likes = p.likes ?? p.heart ?? "40 000";
	const comments = p.comments ?? "1 240";
	const shares = p.shares ?? "3 800";
	if (horiz) {
		const isYt = /youtube/i.test(`${p.app ?? ""} ${p.style ?? ""}`) || !p.app;
		const accent = isYt ? "#FF0000" : "#FE2C55";
		return `<div data-screen-style="video-feed" style="width:100%;height:100%;background:#0F0F0F;color:#F1F1F1;display:flex;flex-direction:column;align-items:center;">${bar}<div style="width:${colW}px;max-width:100%;flex:1;padding:18px 28px 28px;display:flex;flex-direction:column;gap:20px;"><div style="display:flex;align-items:center;gap:14px;"><span style="background:${accent};color:#FFFFFF;padding:8px 18px;border-radius:10px;font-size:28px;font-weight:800;">▶</span><span style="font-size:34px;font-weight:800;">${esc(p.app || "YouTube")}</span></div><div style="flex:1;min-height:300px;background:#1B2230;border:3px solid #2D384D;border-radius:22px;position:relative;display:flex;flex-direction:column;justify-content:center;align-items:center;padding:28px;text-align:center;"><div style="font-size:48px;font-weight:800;line-height:1.22;">${esc(p.title || caption)}</div>${subLines.length ? `<div style="margin-top:16px;font-size:36px;color:#C7D2E6;">${esc(subLines[0])}</div>` : ""}<div style="position:absolute;left:24px;right:24px;bottom:20px;height:8px;background:#3A4354;border-radius:6px;"><div style="width:62%;height:100%;background:${accent};border-radius:6px;"></div></div></div><div style="display:flex;align-items:center;justify-content:space-between;gap:16px;"><div style="display:flex;align-items:center;gap:14px;"><div style="width:56px;height:56px;border-radius:50%;background:#2E4368;font-size:28px;font-weight:800;display:flex;align-items:center;justify-content:center;">${initialOf(handle)}</div><div><div style="font-size:34px;font-weight:700;">@${handle}</div><div style="font-size:26px;color:#AAAAAA;">${formatNum(likes)} ${esc(L.votes)}</div></div></div><div style="background:#FFFFFF;color:#0F0F0F;padding:12px 26px;border-radius:999px;font-size:28px;font-weight:800;">${esc(p.cta || L.subscribe)}</div></div></div></div>`;
	}
	return `<div data-screen-style="video-feed" style="width:100%;height:100%;background:#0C1018;color:#FFFFFF;display:flex;flex-direction:column;justify-content:space-between;position:relative;">${bar}<div style="display:flex;justify-content:center;align-items:center;gap:28px;padding:10px 28px;font-size:34px;font-weight:700;">${p.app ? `<span style="position:absolute;left:28px;font-size:28px;font-weight:800;color:#FE2C55;">${esc(p.app)}</span>` : ""}<span style="opacity:0.65;">${esc(L.following)}</span><span style="border-bottom:5px solid #FE2C55;padding-bottom:6px;">${esc(L.forYou)}</span></div><div style="flex:1;display:flex;align-items:flex-end;justify-content:space-between;padding:24px 28px 34px;gap:20px;"><div style="flex:1;min-width:0;"><div style="font-size:40px;font-weight:800;margin-bottom:14px;">@${handle}</div><div style="font-size:46px;font-weight:700;line-height:1.25;overflow-wrap:break-word;">${caption}</div>${subLines.map((l) => `<div style="margin-top:12px;font-size:38px;color:#DCE4F5;overflow-wrap:break-word;">${esc(l)}</div>`).join("")}<div style="margin-top:20px;font-family:${FONT.ui};font-size:26px;color:#CBD5E8;">♪ ${esc(p.subtitle || p.audio || handle)}</div></div><div style="display:flex;flex-direction:column;align-items:center;gap:24px;flex:0 0 auto;padding-bottom:8px;"><div style="text-align:center;">${HEART_SVG(46, "#FE2C55")}<div style="font-family:${FONT.ui};font-size:26px;font-weight:700;margin-top:4px;">${formatNum(likes)}</div></div><div style="text-align:center;">${ICON.comment}<div style="font-family:${FONT.ui};font-size:26px;font-weight:700;margin-top:4px;">${formatNum(comments)}</div></div><div style="text-align:center;">${ICON.share}<div style="font-family:${FONT.ui};font-size:26px;font-weight:700;margin-top:4px;">${formatNum(shares)}</div></div></div></div><div style="height:8px;background:#272F40;"><div style="width:58%;height:100%;background:#FE2C55;"></div></div></div>`;
}

function profileHtml({ p, bar, items, L, colW }) {
	const isIg = /instagram/i.test(`${p.app ?? ""} ${p.style ?? ""}`);
	const accent = isIg ? "#E1306C" : "#1877F2";
	const lines = (Array.isArray(p.lines) && p.lines.length ? p.lines : items.map((i) => i.text || i.title || "")).filter(Boolean).slice(0, 5);
	const name = esc(p.title || p.from || p.name || L.profile);
	const votePill = p.heart ? `<span style="display:inline-flex;align-items:center;gap:10px;background:#FFF0F3;color:#C81E4C;padding:8px 20px;border-radius:999px;font-size:30px;font-weight:800;">${HEART_SVG(28, "#E1306C")} ${typeof p.heart === "number" ? formatNum(p.heart) : esc(String(p.heart))}</span>` : "";
	const cards = lines.map((l) => `<div style="background:#FFFFFF;border:2px solid #DCE2EC;border-radius:20px;padding:22px 26px;font-size:40px;line-height:1.28;color:#1C1E21;overflow-wrap:break-word;">${esc(l)}</div>`).join("");
	return `<div data-screen-style="profile" style="width:100%;height:100%;background:#F0F2F5;color:#1C1E21;display:flex;flex-direction:column;">${bar}<div style="background:${accent};color:#FFFFFF;padding:18px 32px;display:flex;justify-content:space-between;align-items:center;"><span style="font-size:34px;font-weight:800;">${esc(p.app || p.header || L.profile)}</span><span style="background:rgba(255,255,255,0.22);padding:8px 22px;border-radius:999px;font-size:28px;font-weight:700;">${esc(p.cta || L.follow)}</span></div><div style="flex:1;display:flex;justify-content:center;padding:26px 28px;"><div style="width:${colW}px;max-width:100%;display:flex;flex-direction:column;gap:18px;"><div style="background:#FFFFFF;border:2px solid #DCE2EC;border-radius:24px;padding:24px 28px;display:flex;align-items:center;gap:20px;"><div style="width:86px;height:86px;border-radius:50%;background:${accent};color:#FFFFFF;font-size:40px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:0 0 auto;">${initialOf(p.title || p.from || p.name)}</div><div style="min-width:0;flex:1;"><div style="font-size:44px;font-weight:800;display:flex;align-items:center;gap:10px;overflow-wrap:break-word;"><span>${name}</span>${ICON.verified}</div>${p.subtitle || p.handle ? `<div style="font-size:30px;color:#606770;margin-top:4px;">${esc(p.subtitle || p.handle)}</div>` : ""}</div></div>${votePill || p.text ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:14px;">${votePill}${p.text ? `<span style="font-size:34px;font-weight:600;color:#38404F;overflow-wrap:break-word;">${esc(p.text)}</span>` : ""}</div>` : ""}${cards}</div></div></div>`;
}

function gamePageHtml({ p, bar, items, L, colW }) {
	const lines = (Array.isArray(p.lines) && p.lines.length ? p.lines : items.map((i) => i.text || i.title || "")).filter(Boolean).slice(0, 4);
	const badge = esc(p.badge || p.tag || p.app || L.gameHub);
	const cta = esc(p.cta || p.price || p.status || L.play);
	return `<div data-screen-style="game-page" style="width:100%;height:100%;background:#0F1830;color:#F8FAFC;display:flex;flex-direction:column;">${bar}<div style="flex:1;display:flex;justify-content:center;padding:20px 28px 30px;"><div style="width:${colW}px;max-width:100%;display:flex;flex-direction:column;justify-content:space-between;gap:20px;"><div style="display:flex;justify-content:space-between;align-items:center;gap:14px;"><span style="background:#7C3AED;color:#FFFFFF;padding:10px 22px;border-radius:10px;font-family:${FONT.ui};font-size:28px;font-weight:800;letter-spacing:1.5px;">${badge}</span>${p.app ? `<span style="font-size:32px;font-weight:800;color:#67E8F9;">${esc(p.app)}</span>` : ""}</div><div style="background:#1A2950;border:4px solid #3B82F6;border-radius:26px;padding:30px 32px;"><div style="font-size:56px;font-weight:900;line-height:1.12;color:#FFFFFF;overflow-wrap:break-word;">${esc(p.title || p.text || L.gameHub)}</div>${p.subtitle ? `<div style="margin-top:14px;font-size:36px;color:#BAE6FD;overflow-wrap:break-word;">${esc(p.subtitle)}</div>` : ""}${p.text && p.title ? `<div style="margin-top:16px;font-size:38px;line-height:1.28;color:#E2E8F0;overflow-wrap:break-word;">${esc(p.text)}</div>` : ""}</div><div style="display:flex;flex-direction:column;gap:14px;">${lines.map((l) => `<div style="background:#162344;border-left:8px solid #38BDF8;border-radius:14px;padding:18px 24px;font-size:38px;color:#F1F5F9;overflow-wrap:break-word;">${esc(l)}</div>`).join("")}</div><div style="background:#FFE135;color:#111827;text-align:center;padding:20px 30px;border-radius:18px;font-size:40px;font-weight:900;letter-spacing:1.5px;">${cta}</div></div></div></div>`;
}

function searchHtml({ p, bar, items, L, colW }) {
	const brand = String(p.app || L.search);
	const logoHtml = /^google$/i.test(brand)
		? `<span style="color:#4285F4;">G</span><span style="color:#EA4335;">o</span><span style="color:#FBBC05;">o</span><span style="color:#4285F4;">g</span><span style="color:#34A853;">l</span><span style="color:#EA4335;">e</span>`
		: `<span style="color:#1A73E8;">${esc(brand)}</span>`;
	const query = esc(p.query || p.title || p.text || "");
	const results = items.length
		? items.slice(0, 4).map((it) => ({ url: it.url || it.from || p.url || "", title: it.title || it.text || "", snippet: it.title ? (it.text || it.subtitle || "") : "" }))
		: (Array.isArray(p.lines) ? p.lines : (p.text && p.title ? [p.text] : [])).slice(0, 4).map((l) => ({ url: p.url || "", title: l, snippet: "" }));
	const cards = results.map((r) => `<div style="background:#FFFFFF;border:2px solid #E8EAED;border-radius:18px;padding:20px 24px;">${r.url ? `<div style="font-family:${FONT.ui};font-size:24px;color:#3C4043;margin-bottom:6px;">${esc(r.url)}</div>` : ""}<div style="font-size:40px;font-weight:700;color:#1A0DAB;line-height:1.24;overflow-wrap:break-word;">${esc(r.title)}</div>${r.snippet ? `<div style="font-size:34px;color:#4D5156;margin-top:8px;line-height:1.28;overflow-wrap:break-word;">${esc(r.snippet)}</div>` : ""}</div>`).join("");
	return `<div data-screen-style="search" style="width:100%;height:100%;background:#FFFFFF;color:#202124;display:flex;flex-direction:column;">${bar}<div style="flex:1;display:flex;justify-content:center;padding:22px 28px;"><div style="width:${colW}px;max-width:100%;display:flex;flex-direction:column;gap:20px;"><div style="font-size:54px;font-weight:800;letter-spacing:-1px;">${logoHtml}</div><div style="border:3px solid #DFE1E5;border-radius:999px;padding:18px 26px;display:flex;align-items:center;gap:16px;background:#FFFFFF;">${ICON.search}<span style="font-size:38px;font-weight:600;color:#202124;overflow-wrap:break-word;">${query}</span></div><div style="display:flex;gap:28px;border-bottom:3px solid #E8EAED;padding-bottom:12px;font-size:28px;font-weight:700;">${L.tabs.map((tb, i) => `<span style="color:${i === 0 ? "#1A73E8" : "#5F6368"};${i === 0 ? "border-bottom:4px solid #1A73E8;padding-bottom:10px;" : ""}">${esc(tb)}</span>`).join("")}</div><div style="display:flex;flex-direction:column;gap:16px;">${cards}</div></div></div></div>`;
}

function emailHtml({ p, bar, items, L, colW }) {
	const lines = (Array.isArray(p.lines) && p.lines.length ? p.lines : items.map((i) => i.text || "")).filter(Boolean).slice(0, 5);
	const body = String(p.body ?? p.text ?? "");
	const sender = String(p.from || p.sender || "contact@mail.com");
	return `<div data-screen-style="email" style="width:100%;height:100%;background:#F6F8FC;color:#1F1F1F;display:flex;flex-direction:column;">${bar}<div style="background:#FFFFFF;border-bottom:3px solid #E1E5EC;padding:18px 30px;display:flex;align-items:center;gap:14px;">${ICON.mail}<span style="font-size:34px;font-weight:800;color:#202124;">${esc(p.app || L.inbox)}</span><span style="margin-left:auto;background:#FCE8E6;color:#C5221F;padding:6px 18px;border-radius:999px;font-size:26px;font-weight:700;">${esc(p.badge || L.inbox)}</span></div><div style="flex:1;display:flex;justify-content:center;padding:24px 28px;"><div style="width:${colW}px;max-width:100%;background:#FFFFFF;border:2px solid #E1E5EC;border-radius:22px;padding:28px 32px;display:flex;flex-direction:column;justify-content:space-between;gap:20px;"><div><div style="font-size:48px;font-weight:800;color:#1F1F1F;line-height:1.18;overflow-wrap:break-word;">${esc(p.subject || p.title || L.msg)}</div><div style="display:flex;align-items:center;gap:16px;margin-top:20px;padding-bottom:18px;border-bottom:2px solid #ECEFF4;"><div style="width:62px;height:62px;border-radius:50%;background:#1A73E8;color:#FFFFFF;font-size:30px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:0 0 auto;">${initialOf(sender)}</div><div style="min-width:0;flex:1;"><div style="font-size:32px;font-weight:700;color:#202124;overflow-wrap:break-word;">${esc(sender)}</div>${p.to ? `<div style="font-size:26px;color:#5F6368;">→ ${esc(p.to)}</div>` : ""}</div>${p.date || p.time ? `<span style="font-family:${FONT.ui};font-size:24px;color:#5F6368;">${esc(p.date || p.time)}</span>` : ""}</div>${body ? `<div style="margin-top:22px;font-size:42px;line-height:1.34;color:#202124;overflow-wrap:break-word;">${esc(body)}</div>` : ""}${lines.map((l) => `<div style="margin-top:14px;font-size:40px;line-height:1.32;color:#202124;overflow-wrap:break-word;">${esc(l)}</div>`).join("")}</div><div style="display:flex;gap:14px;"><span style="border:3px solid #DADCE0;border-radius:999px;padding:10px 26px;font-size:28px;font-weight:700;color:#3C4043;">↩ ${esc(L.reply)}</span></div></div></div></div>`;
}

/** Renders HTML for any of the 6 recognizable screen styles inside SVG <foreignObject>. */
export function renderStyledScreenHtml({ style, p, horiz, w, bar, items, lang }) {
	const L = labelsFor(lang ?? p?.lang);
	const colW = Math.min(800, w - 80);
	const ctx = { p, bar, items, L, horiz, colW, compact: !horiz };
	if (style === "messaging") return messagingHtml(ctx);
	if (style === "video-feed") return videoFeedHtml(ctx);
	if (style === "profile") return profileHtml(ctx);
	if (style === "game-page") return gamePageHtml(ctx);
	if (style === "search") return searchHtml(ctx);
	return emailHtml(ctx);
}
