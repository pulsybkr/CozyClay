#!/usr/bin/env node
// Lot B point 1 (p65): real brand guard removed from overlay-brands.mjs / overlay-cues.mjs,
// fictional-interface instructions removed from MCP manual, video_plan description and SKILL.md,
// and 6 recognizable screen styles (messaging, video-feed, profile, game-page, search, email) rendered in SVG.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as overlayBrands from "../bin/video-studio/overlay-brands.mjs";
import { resolveOverlays } from "../bin/video-studio/overlay-cues.mjs";
import { frameSvg } from "../bin/video-studio/overlay-frame.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { screenSurfaceSvg } from "../bin/video-studio/overlay-screen.mjs";
import { RECOGNIZABLE_STYLES, resolveScreenStyle } from "../bin/video-studio/overlay-screen-styles.mjs";

const words = ["Fortnite", "WhatsApp", "Facebook", "Google", "Gmail", "TikTok"].map((w, i) => ({ i, w, fs: i * 24, e: (i + 1) * 1.0 }));
const resolve = (entries) => resolveOverlays(entries, words, { fps: 24, totalFrames: 720, segments: [], shotStarts: { S8: 48 } });

// 1. assertNoRealBrands and brand refusal list are gone from overlay-brands.mjs and overlay-cues.mjs
assert.equal(overlayBrands.assertNoRealBrands, undefined, "assertNoRealBrands must be removed");
assert.equal(overlayBrands.findRefusedBrand, undefined, "findRefusedBrand must be removed");
assert.equal(overlayBrands.REFUSED_BRANDS, undefined, "REFUSED_BRANDS must be removed");
assert.ok(!readFileSync("bin/video-studio/overlay-cues.mjs", "utf8").includes("assertNoRealBrands"), "overlay-cues.mjs must not call assertNoRealBrands");

// 2. Real brand names are accepted on both screen and paper overlays (including xnlyioidv-e Fortnite/Facebook case)
const brandCases = [
	{ type: "screen", at: "f:0", dur: 4, device: "phone", view: "thread", app: "WhatsApp", from: "Julie", items: [{ from: "Julie", text: "Tu arrives ?" }, { out: true, text: "Dans 5 min" }] },
	{ type: "screen", at: "f:0", dur: 5, device: "laptop", view: "profile", app: "Facebook", title: "Papa de Léo", heart: 40000, lines: ["Dessin Poulet Pané pour Fortnite", "40 000 votes !"] },
	{ type: "screen", at: "f:0", dur: 4, device: "phone", view: "page", app: "Uber", title: "Course Uber", text: "Chauffeur à 3 min" },
	{ type: "screen", at: "f:0", dur: 4, device: "phone", view: "feed", app: "TikTok", handle: "leo_8ans", caption: "Mon skin Fortnite !" },
	{ type: "screen", at: "f:0", dur: 4, device: "laptop", view: "search", app: "Google", query: "skin Poulet Pané Fortnite", lines: ["Boutique officielle Fortnite"] },
	{ type: "screen", at: "f:0", dur: 4, device: "laptop", view: "email", app: "Gmail", from: "epic@epicgames.com", subject: "Poulet Pané", body: "Votre dessin arrive en jeu !" },
	{ type: "paper", at: "f:0", dur: 4, style: "letter", title: "Cher Fortnite,", text: "Ajoutez le skin Poulet Pané !" },
];
const resolved = resolve(brandCases);
assert.equal(resolved.length, brandCases.length);
assert.equal(resolved[1].props.app, "Facebook");
assert.equal(resolved[6].props.title, "Cher Fortnite,");

// 3. All 6 recognizable styles exist, resolve from style/view/app, and render distinct SVG signatures
assert.deepEqual([...RECOGNIZABLE_STYLES], ["messaging", "video-feed", "profile", "game-page", "search", "email"]);
assert.equal(resolveScreenStyle({ style: "messagerie" }, "page"), "messaging");
assert.equal(resolveScreenStyle({ app: "WhatsApp" }, "page"), "messaging");
assert.equal(resolveScreenStyle({ app: "TikTok" }, "page"), "video-feed");
assert.equal(resolveScreenStyle({ app: "Facebook" }, "page"), "profile");
assert.equal(resolveScreenStyle({ app: "Fortnite" }, "page"), "game-page");
assert.equal(resolveScreenStyle({ app: "Google" }, "page"), "search");
assert.equal(resolveScreenStyle({ app: "Gmail" }, "page"), "email");

const styleCases = [
	{ style: "messaging", device: "phone", app: "WhatsApp", title: "Julie", items: [{ from: "Julie", text: "Tu es là ?" }, { out: true, text: "Oui, j’arrive !" }], expect: ["#075E54", "#005C4B", "✓✓", "WhatsApp"] },
	{ style: "video-feed", device: "phone", app: "TikTok", handle: "leo_draw", caption: "Poulet Pané viral", likes: 40000, expect: ["#FE2C55", "@leo_draw", "40 000", "Pour toi"] },
	{ style: "profile", device: "phone", app: "Facebook", title: "Dr Patel", subtitle: "Chirurgien", heart: 1200, lines: ["Photo de famille"], expect: ["#1877F2", "Dr Patel", "1 200"] },
	{ style: "game-page", device: "laptop", app: "Fortnite", badge: "ÉPIQUE", title: "Poulet Pané", lines: ["Armure dorée"], cta: "OBTENIR", expect: ["#0F1830", "#FFE135", "Fortnite", "OBTENIR"] },
	{ style: "search", device: "laptop", app: "Google", query: "Dr Patel", items: [{ url: "hopital.fr", title: "Service chirurgie", text: "Horaires" }], expect: ["#1A0DAB", "#4285F4", "Dr Patel", "Service chirurgie"] },
	{ style: "email", device: "phone", app: "Gmail", from: "epic@epicgames.com", subject: "Votre skin", body: "Félicitations !", expect: ["#EA4335", "Gmail", "Votre skin", "Répondre"] },
];

for (const sc of styleCases) {
	const [ov] = resolve([{ type: "screen", at: "f:0", dur: 5, full: true, ...sc }]);
	const svgPort = frameSvg([ov], 24, { width: 1080, height: 1920, fps: 24 });
	const svgLand = frameSvg([ov], 24, { width: 1920, height: 1080, fps: 24 });
	assert.equal(svgPort, frameSvg([ov], 24, { width: 1080, height: 1920, fps: 24 }), `${sc.style} must be deterministic`);
	assert.ok(svgPort.includes(`data-screen-style="${sc.style}"`), `${sc.style} portrait carries style marker`);
	assert.ok(svgLand.includes(`data-screen-style="${sc.style}"`), `${sc.style} landscape carries style marker`);
	for (const token of sc.expect) assert.ok(svgPort.includes(token), `${sc.style} SVG must include "${token}"`);
	const surf = screenSurfaceSvg(sc);
	assert.ok(surf.includes(`data-screen-style="${sc.style}"`), `${sc.style} 3D surface SVG carries style marker`);
}

// English UI labels work across recognizable styles
const enEmail = screenSurfaceSvg({ style: "email", lang: "en", from: "team@epic.com", subject: "Skin live", body: "Ready!" });
assert.ok(enEmail.includes("Inbox") && enEmail.includes("Reply") && !enEmail.includes("Boîte de réception"), "email style respects lang=en");

// 4. Instructions updated in MCP manual, agent manual, video_plan description, and SKILL.md
const mcpManual = videoManual({ surface: "mcp" });
const agentManual = videoManual({ surface: "agent" });
const mcpToolSrc = readFileSync("mcp/video-studio.mjs", "utf8");
const skillMd = readFileSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md", "utf8");
for (const [name, text] of [["MCP manual", mcpManual], ["agent manual", agentManual], ["mcp/video-studio.mjs", mcpToolSrc], ["SKILL.md", skillMd]]) {
	assert.doesNotMatch(text, /no real brands|fictional profil|real brand names[^.;\n]*refused|interfaces fictives/i, `${name} must not forbid real brands or mandate fictional interfaces`);
	assert.match(text, /messaging\|video-feed\|profile\|game-page\|search\|email|messaging.*video-feed.*profile.*game-page.*search.*email/i, `${name} must document recognizable screen styles`);
}

console.log(`PASS verify-video-studio-p65 (${brandCases.length} real-brand cases, ${styleCases.length} recognizable styles, 4 instruction surfaces checked)`);
