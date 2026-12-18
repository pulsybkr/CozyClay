#!/usr/bin/env node
// Lot 8 (Écrans et écrits) unit & contract verification: OFL fonts, brand guardrails, UTF-16 safe slicing,
// reading-time floor, screen/paper overlays (all devices/views/styles), 9:16 horizontal zoom, 3D surface SVGs,
// upgraded toast readability, and removal of nonexistent video_overlays citations.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HEART_SVG, countReadableChars, minReadDurationSec, safeSlice } from "../bin/video-studio/overlay-brands.mjs";
import { isGraphicKind, overlayDirectionWarnings, resolveOverlays } from "../bin/video-studio/overlay-cues.mjs";
import { describeFrame, frameSvg } from "../bin/video-studio/overlay-frame.mjs";
import { paperSurfaceSvg } from "../bin/video-studio/overlay-paper.mjs";
import { screenSurfaceSvg } from "../bin/video-studio/overlay-screen.mjs";

const words = ["Imagine", "le", "message", "de", "Julie", "sur", "son", "écran", "verrouillé"].map((w, i) => ({ i, w, fs: i * 12, e: (i + 1) * 0.5 }));
const baseCtx = { fps: 24, totalFrames: 480, segments: [], shotStarts: { S2: 24, S24: 48, G1: 96 } };
const resolve = (entries, extra = {}) => resolveOverlays(entries, words, { ...baseCtx, ...extra });

// 1. Bundled OFL fonts & licenses in public/fonts/
{
	const fontDir = "public/fonts";
	for (const f of ["caveat-latin.woff2", "noto-emoji-faces.woff2", "noto-emoji-symbols.woff2"]) {
		const buf = readFileSync(join(fontDir, f));
		assert.ok(buf.length > 10_000, `${f} should be non-empty`);
		assert.equal(buf.subarray(0, 4).toString("ascii"), "wOF2", `${f} must be valid WOFF2`);
	}
	for (const lic of ["Caveat-OFL.txt", "Noto-Emoji-OFL.txt"]) {
		assert.ok(existsSync(join(fontDir, lic)), `${lic} must exist`);
		assert.match(readFileSync(join(fontDir, lic), "utf8"), /SIL Open Font License/i);
	}
	const readme = readFileSync(join(fontDir, "README.md"), "utf8");
	assert.match(readme, /Caveat/);
	assert.match(readme, /Noto Emoji/);
}

// 2. Real brand names are allowed on screens and papers (brand guardrail removed in Lot B, verified in p65)
{
	assert.doesNotThrow(() => resolve([
		{ type: "screen", at: "f:0", device: "phone", view: "page", app: "Uber", title: "Course en approche", text: "Signalement enregistré" },
		{ type: "paper", at: "f:0", style: "note", text: "Écris-moi sur WhatsApp" },
	]));
}

// 3. UTF-16 safe slicing (never splits surrogate pairs) & code-point limits
{
	const textWithEmoji = `${"a".repeat(239)}🔥bc`;
	const sliced = safeSlice(textWithEmoji, 240);
	assert.equal(Array.from(sliced).length, 240);
	assert.ok(sliced.endsWith("🔥"), "emoji at boundary stays intact");
	assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(sliced), "no lone high surrogate");
	const longScreen = `${"é".repeat(599)}😂fin`;
	const [ovScreen, ovToast] = resolve([
		{ type: "screen", at: "f:0", device: "phone", view: "lock", text: longScreen },
		{ type: "toast", at: "f:0", text: textWithEmoji },
	]);
	assert.equal(Array.from(ovScreen.props.text).length, 600, "screen allows up to 600 code points");
	assert.ok(ovScreen.props.text.endsWith("😂"));
	assert.equal(Array.from(ovToast.props.text).length, 240, "legacy toast keeps 240 code points");
	assert.ok(ovToast.props.text.endsWith("🔥"));
	assert.match(HEART_SVG(40), /<svg[^>]+viewBox="0 0 24 24"/);
}

// 4. Reading-time floor & graphic segment spanning
{
	const julieText = "Est-ce qu’elle est déjà partie ? Je suis dehors !"; // 49 chars, 8 words
	assert.equal(countReadableChars({ text: julieText }), 49);
	assert.equal(minReadDurationSec({ text: julieText }), 2.67, `8 words -> 2.67s at 3 words/s (got ${minReadDurationSec({ text: julieText })})`);
	assert.equal(minReadDurationSec({ text: "OK" }), 1.5, "short text hits 1.5s floor");

	const [julieOv] = resolve([{ type: "screen", at: "S24", device: "phone", view: "lock", clock: "17:42", items: [{ from: "Julie", heart: true, text: "Est-ce qu’elle est déjà partie ? Je suis dehors." }] }]);
	assert.ok(julieOv.endSec - julieOv.startSec >= 2.95, `Julie message duration should be >= 3.0s (got ${julieOv.endSec - julieOv.startSec})`);

	assert.equal(isGraphicKind("screen"), true);
	assert.equal(isGraphicKind("page"), true);
	const segs = [{ kind: "screen", startFrame: 96, endFrame: 216 }, { kind: "page", startFrame: 216, endFrame: 312 }];
	const [gScreen, gPaper] = resolve([
		{ type: "screen", at: "G1", device: "monitor", view: "game", score: "12 — 14" },
		{ type: "paper", at: "f:216", style: "grade", score: "15 / 20" },
	], { segments: segs });
	assert.equal(gScreen.endFrame, 216); assert.equal(gScreen.props.full, true);
	assert.equal(gPaper.endFrame, 312); assert.equal(gPaper.props.full, true);
}

// 5. All screen devices/views & all paper styles (deterministic, <foreignObject>, horizontal 9:16 zoom, 3D surface SVGs)
{
	const origRandom = Math.random;
	Math.random = () => { throw new Error("Math.random is banned in overlays"); };
	try {
		const screenCases = [
			{ device: "phone", view: "lock", clock: "17:42", items: [{ from: "Julie", heart: true, text: "« Est-ce qu’elle est déjà partie ? » Cœur 😂" }] },
			{ device: "phone", view: "thread", title: "Julie", heart: true, items: [{ from: "Julie", text: "Tu arrives ?" }, { out: true, text: "Dans 5 min" }] },
			{ device: "phone", view: "call", from: "Maman" },
			{ device: "phone", view: "photo", caption: "Photo de famille du Dr Patel", badge: "ALBUM" },
			{ device: "phone", view: "page", app: "VTC", title: "Course vers l’hôpital", lines: ["Départ : 4 min", "Chauffeur : Karim"], status: "En approche" },
			{ device: "laptop", view: "email", from: "direction@lycee.fr", subject: "Convocation", body: "Présence requise à 8h00." },
			{ device: "laptop", view: "doc", title: "Rapport", text: "Synthèse des résultats." },
			{ device: "laptop", view: "web", url: "profil.exemple/dr-patel", title: "Dr Patel", lines: ["Chirurgien", "Marié, deux enfants"] },
			{ device: "monitor", view: "game", map: "ZONE FINALE", score: "12 — 14", clock: "0:42", alert: "À GAUCHE · TIRE !", items: [{ from: "Lucas", text: "À gauche. Tire !" }, { from: "Noé", text: "Je l’ai eu !" }] },
			{ device: "monitor", view: "call", from: "Équipe Alpha" },
			{ device: "monitor", view: "photo", caption: "Capture d’écran" },
			{ device: "tv", view: "news", badge: "DIRECT", channel: "INFO 24", headline: "Alerte météo", chyron: "Orages attendus ce soir" },
			{ device: "tv", view: "match", teamA: "BLEUS", teamB: "ROUGES", score: "3 — 2", clock: "88:12" },
			{ device: "tv", view: "show", title: "Le Grand Débat", subtitle: "Édition spéciale" },
			{ device: "tv", view: "game", score: "5 — 4" },
			{ device: "tv", view: "static" },
			{ device: "tv", view: "off" },
			{ device: "tablet", orientation: "portrait", view: "page", title: "Dossier médical", text: "Rendez-vous confirmé." },
			{ device: "tablet", orientation: "landscape", view: "doc", title: "Formulaire", text: "Contact d’urgence : Maman" },
		];
		for (const sc of screenCases) {
			const [ov] = resolve([{ type: "screen", at: "f:0", dur: 6, ...sc }]);
			const desc = describeFrame([ov], 20, { fps: 24 });
			assert.equal(desc.length, 1);
			assert.equal(desc[0].state.device, sc.device);
			const svg = frameSvg([ov], 20, { width: 1080, height: 1920, fps: 24 });
			assert.equal(svg, frameSvg([ov], 20, { width: 1080, height: 1920, fps: 24 }), `pure draw for ${sc.device}/${sc.view}`);
			if (sc.view !== "static" && sc.view !== "off") assert.ok(svg.includes("<foreignObject"), `${sc.device}/${sc.view} uses <foreignObject>`);
			const surf = screenSurfaceSvg(sc, { t: 10 });
			assert.match(surf, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
		}

		// Horizontal screen zoom in 9:16 vs full 16:9
		const [monFull] = resolve([{ type: "screen", at: "f:0", dur: 3, full: true, device: "monitor", view: "game", score: "12 — 14", alert: "CIBLE MANQUÉE" }]);
		const svgPort = frameSvg([monFull], 20, { width: 1080, height: 1920, fps: 24 });
		const svgLand = frameSvg([monFull], 20, { width: 1920, height: 1080, fps: 24 });
		const nestedVb = (s) => {
			const m = /<svg x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" viewBox="([0-9.]+) ([0-9.]+) ([0-9.]+) ([0-9.]+)"/.exec(s);
			assert.ok(m, "nested screen viewBox must exist");
			return m.slice(1).map(Number);
		};
		const [px, py, pw, ph] = nestedVb(svgPort);
		const [, , lw, lh] = nestedVb(svgLand);
		assert.ok(pw < 1200 && px > 0, `9:16 portrait zooms into useful zone (got viewBox ${px} ${py} ${pw} ${ph})`);
		assert.equal(lw, 1600, "16:9 landscape shows full 1600px monitor width");
		assert.equal(lh, 1000);

		const [monLeft] = resolve([{ type: "screen", at: "f:0", dur: 3, full: true, device: "monitor", view: "game", score: "3 — 1", focus: "left" }]);
		const [monRight] = resolve([{ type: "screen", at: "f:0", dur: 3, full: true, device: "monitor", view: "game", score: "3 — 1", focus: "right" }]);
		const [monBottom] = resolve([{ type: "screen", at: "f:0", dur: 3, full: true, device: "tv", view: "news", headline: "Alerte", focus: "bottom" }]);
		assert.equal(nestedVb(frameSvg([monLeft], 20, { width: 1080, height: 1920, fps: 24 }))[0], 0);
		const [rx, , rw] = nestedVb(frameSvg([monRight], 20, { width: 1080, height: 1920, fps: 24 }));
		assert.equal(rx + rw, 1600);
		const [, by, , bh] = nestedVb(frameSvg([monBottom], 20, { width: 1080, height: 1920, fps: 24 }));
		assert.equal(by + bh, 900);

		// All 6 paper styles + standalone 3D texture export
		for (const pCase of [
			{ style: "note", title: "Mot", text: "« Rendez-vous à 14h » — n’oublie pas !", from: "Emma" },
			{ style: "letter", date: "12 octobre", title: "Chère Chloé,", text: "Je voulais te dire la vérité.", from: "Lucas" },
			{ style: "card", header: "RENDEZ-VOUS MÉDICAL", title: "Dr Patel", date: "Mardi 14 oct.", time: "14h30", location: "Service chirurgie", stamp: "CONFIRMÉ" },
			{ style: "sign", text: "Invite-moi à sortir", full: true },
			{ style: "grade", subject: "Mathématiques", score: "15 / 20", note: "« Peut mieux faire ! »", from: "Lucas" },
			{ style: "poster", header: "SÉLECTIONS", title: "Équipe de cheerleading", lines: ["Gymnase nord", "Vendredi 17h"], date: "OUVERT À TOUS" },
		]) {
			const [ov] = resolve([{ type: "paper", at: "f:0", dur: 5, ...pCase }]);
			const svg = frameSvg([ov], 20, { width: 1080, height: 1920, fps: 24 });
			assert.ok(svg.includes("<foreignObject"), `paper/${pCase.style} uses <foreignObject>`);
			const surf = paperSurfaceSvg(pCase, { width: 880, height: 1140 });
			assert.match(surf, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 880 1140"/);
		}

		// Layer order: fullscreen screen/paper draws under chip/toast
		const layered = resolve([
			{ type: "chip", at: "f:0", dur: 3, label: "DIRECT" },
			{ type: "screen", at: "f:0", dur: 3, full: true, device: "phone", view: "lock", text: "Salut" },
		]);
		assert.equal(describeFrame(layered, 20, { fps: 24 })[0].type, "screen", "full-frame screen draws at layer 0");
	} finally { Math.random = origRandom; }
}

// 6. Upgraded toast (font >= 48, wraps cleanly within 940px) & zero nonexistent video_overlays strings
{
	const [tOv] = resolve([{ type: "toast", at: "f:0", dur: 2, text: "Photo envoyée aux parents avec un texte beaucoup plus long pour tester le retour à la ligne automatique" }]);
	const svg = frameSvg([tOv], 20, { width: 1080, height: 1920, fps: 24 });
	const fontMatch = /font-size="(\d+)"/.exec(svg);
	assert.ok(fontMatch && Number(fontMatch[1]) >= 48, `toast font-size must be >= 48 (got ${fontMatch?.[1]})`);
	const rectW = /<rect x="[^"]+" y="[^"]+" width="([0-9.]+)"/.exec(svg);
	assert.ok(rectW && Number(rectW[1]) <= 940, `toast width must fit 940px in 9:16 (got ${rectW?.[1]})`);
	assert.ok((svg.match(/<text /g) || []).length >= 2, "long toast wraps onto multiple lines");

	for (const file of ["bin/video-studio/overlay-composite.mjs", "bin/video-studio/overlay-episode.mjs"]) {
		assert.ok(!readFileSync(file, "utf8").includes("video_overlays"), `${file} must not cite nonexistent video_overlays`);
	}
}

// 3.6: a screen or paper with no readable text is refused (naming the fields), a switched-off tv is not; voice tags never reach the
// screen; a text that reads like a direction to the film crew is advised (not refused).
{
	assert.throws(() => resolve([{ type: "screen", at: "f:0", dur: 3, device: "phone", view: "page", app: "Uber" }]), /no readable text.*title, text, body/);
	assert.throws(() => resolve([{ type: "paper", at: "f:0", dur: 3, style: "note" }]), /no readable text/);
	assert.doesNotThrow(() => resolve([{ type: "screen", at: "f:0", dur: 3, device: "tv", view: "off" }]));
	const [tagged] = resolve([{ type: "screen", at: "f:0", dur: 3, device: "phone", view: "page", title: "[excited] Bravo", lines: ["[whispers] chut", "ok"], items: [{ text: "<emphasis>oui</emphasis> non" }] }]);
	assert.equal(tagged.props.title, "Bravo"); assert.deepEqual(tagged.props.lines, ["chut", "ok"]); assert.equal(tagged.props.items[0].text, "oui non");
	const [dial] = resolve([{ type: "dial", at: "f:0", dur: 3, value: 41, suffix: " jours" }]);
	assert.equal(dial.props.suffix, " jours", "a suffix keeps its leading space");
	const ovs = resolve([
		{ type: "screen", at: "f:0", dur: 4, device: "phone", view: "page", title: "Close-up on the phone showing the message" },
		{ type: "paper", at: "f:0", dur: 4, style: "note", text: "Écris-moi sur WhatsApp" },
		{ type: "screen", at: "f:0", dur: 4, device: "phone", view: "page", title: "Show the overlay" },
	]);
	const advice = overlayDirectionWarnings(ovs, "fr");
	assert.equal(advice.length, 2); assert.match(advice[0], /ov01.*consigne de réalisation/); assert.match(advice[1], /ov03/);
	assert.equal(overlayDirectionWarnings(ovs.slice(1, 2), "fr").length, 0, "a French line is not flagged");
}

console.log("verify-video-studio-p54: ok");
