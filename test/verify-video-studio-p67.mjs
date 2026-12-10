#!/usr/bin/env node
// Lot B point 3 (p67): SVG layout geometry checks (no video) for:
// 1. Fullscreen phone no longer two-thirds empty (tight useful-zone zoom, larger typography, balanced vertical zones, subtitle safe zone).
// 2. 0jjs game screen: zero overlap between comms messages, top HUD, and the game scene drawing, and zero horizontal clipping in 9:16.
import assert from "node:assert/strict";
import { resolveOverlays } from "../bin/video-studio/overlay-cues.mjs";
import { frameSvg } from "../bin/video-studio/overlay-frame.mjs";
import { screenSurfaceSvg } from "../bin/video-studio/overlay-screen.mjs";

const words = [{ i: 0, w: "Test", fs: 0, e: 1 }];
const resolve = (entries) => resolveOverlays(entries, words, { fps: 24, totalFrames: 480, segments: [], shotStarts: {} });

function parseNestedScreen(svg) {
	const m = /<svg x="(-?[0-9.]+)" y="(-?[0-9.]+)" width="([0-9.]+)" height="([0-9.]+)" viewBox="([0-9.]+) ([0-9.]+) ([0-9.]+) ([0-9.]+)"/.exec(svg);
	assert.ok(m, "nested screen <svg> with viewBox must exist");
	const [, x, y, boxW, boxH, vx, vy, vw, vh] = m.map(Number);
	return { x, y, boxW, boxH, vx, vy, vw, vh };
}

function parseZoneFo(svg, zone) {
	const re = new RegExp(`<foreignObject data-zone="${zone}" x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)">([\\s\\S]*?)<\\/foreignObject>`);
	const m = re.exec(svg);
	assert.ok(m, `foreignObject data-zone="${zone}" must exist`);
	return { x: Number(m[1]), y: Number(m[2]), w: Number(m[3]), h: Number(m[4]), inner: m[5] };
}

// 1. Fullscreen phone (7708 S24 Julie lockscreen case): compact framing, big readable type, no 2/3 empty void
{
	const julieLock = {
		type: "screen", at: "f:0", dur: 6, full: true,
		device: "phone", view: "lock", clock: "17:42", date: "Mardi 14 octobre",
		items: [{ from: "Julie", heart: true, time: "17:41", text: "« Est-ce qu’elle est déjà partie ? Je suis dehors. » Mon cœur bat vite." }],
	};
	const [ov] = resolve([julieLock]);
	const svg = frameSvg([ov], 24, { width: 1080, height: 1920, fps: 24 });
	const box = parseNestedScreen(svg);

	// Tighter native viewport zoomed into the 900x1320 phone box (vs old 840x1440 which left 2/3 empty)
	const zoom = box.boxW / box.vw;
	assert.ok(zoom >= 1.25, `sparse fullscreen phone must zoom on useful zone (got ${zoom.toFixed(2)}x from ${box.vw}x${box.vh})`);
	assert.ok(box.vh <= 1050, `sparse phone viewport height stays compact (got ${box.vh})`);

	// Vertical distribution: clock + centered notification card + lockscreen footer present
	assert.ok(svg.includes('data-phone-density="compact"'), "single-item lockscreen uses compact layout");
	assert.ok(svg.includes('data-zone="phone-clock"'), "lockscreen clock zone present");
	assert.ok(svg.includes('data-zone="phone-cards"') && svg.includes("justify-content:center"), "notification card centered in available space");
	assert.ok(svg.includes('data-zone="phone-footer"'), "lockscreen bottom bar present");

	// Effective body font size in 1080px space >= 64px, and estimated occupied height >= 60% of viewport
	const cardMatch = /data-zone="phone-card"[\s\S]*?font-size:(\d+)px;line-height:1\.28/.exec(svg);
	assert.ok(cardMatch, "notification body font-size must be present");
	const bodyPx = Number(cardMatch[1]);
	assert.ok(bodyPx >= 52, `native notification font-size >= 52px (got ${bodyPx})`);
	assert.ok(bodyPx * zoom >= 64, `effective 1080px font-size >= 64px (got ${(bodyPx * zoom).toFixed(1)})`);
	const estLines = Math.ceil(Array.from(julieLock.items[0].text).length / 18);
	const estOccupied = 54 + 220 + (150 + estLines * bodyPx * 1.28) + 110;
	assert.ok(estOccupied / box.vh >= 0.65, `phone content occupies >= 65% of screen height, not 1/3 (got ${((estOccupied / box.vh) * 100).toFixed(1)}%)`);

	// Fullscreen phone card stays clear of the bottom subtitle zone (y <= 1536)
	const tr = /transform="translate\(([0-9.]+) ([0-9.]+)\)"/.exec(svg);
	assert.ok(tr, "fullscreen phone translation must exist");
	const bottomY = Number(tr[2]) + box.boxH / 2 + 18;
	assert.ok(bottomY <= 1536, `fullscreen phone bottom (${bottomY}) must stay clear of 9:16 subtitle zone (1536)`);

	// Rich multi-item lockscreen adapts viewport height while keeping zoom >= 1.15x
	const [richOv] = resolve([{
		type: "screen", at: "f:0", dur: 7, full: true, device: "phone", view: "lock",
		items: [{ from: "Julie", text: "Tu viens ?" }, { from: "Maman", text: "Rappelle-moi vite !" }, { from: "Lucas", text: "On t’attend." }],
	}]);
	const richBox = parseNestedScreen(frameSvg([richOv], 24, { width: 1080, height: 1920, fps: 24 }));
	assert.ok(richBox.vh > box.vh && richBox.boxW / richBox.vw >= 1.15, "multi-item phone expands slightly while staying zoomed");

	// Messaging thread fullscreen phone also zooms on useful zone with day pill + composer
	const [msgOv] = resolve([{
		type: "screen", at: "f:0", dur: 5, full: true, device: "phone", view: "thread", app: "WhatsApp", title: "Julie",
		items: [{ from: "Julie", text: "Est-ce qu’elle est partie ?" }, { out: true, text: "Oui, descends !" }],
	}]);
	const msgSvg = frameSvg([msgOv], 24, { width: 1080, height: 1920, fps: 24 });
	const msgBox = parseNestedScreen(msgSvg);
	assert.ok(msgBox.boxW / msgBox.vw >= 1.25, "sparse messaging phone zooms tightly");
	assert.ok(msgSvg.includes('data-zone="phone-bubbles"') && msgSvg.includes("Aujourd’hui"), "messaging phone balances vertical space");
}

// 2. 0jjs game screen: zero overlap between top HUD, game scene drawing, and comms panel
{
	const gameProps = {
		device: "monitor", view: "game", map: "ZONE FINALE", score: "12 — 14", clock: "0:42",
		alert: "À GAUCHE · TIRE !",
		items: [{ from: "Lucas", text: "À gauche. Tire !" }, { from: "Noé", text: "Je l’ai eu !", accent: true }],
	};
	const [ov] = resolve([{ type: "screen", at: "f:0", dur: 6, full: true, ...gameProps }]);
	const svgPort = frameSvg([ov], 24, { width: 1080, height: 1920, fps: 24 });
	const svgLand = frameSvg([ov], 24, { width: 1920, height: 1080, fps: 24 });

	for (const [label, svg, checkPortCrop] of [["9:16 portrait", svgPort, true], ["16:9 landscape", svgLand, false]]) {
		const box = parseNestedScreen(svg);
		const hud = parseZoneFo(svg, "game-hud");
		const comms = parseZoneFo(svg, "game-comms");
		const clipM = /<clipPath id="gs-[^"]+"><rect x="0" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"\/><\/clipPath>/.exec(svg);
		assert.ok(clipM, `${label}: game-scene clipPath must exist`);
		const sceneTop = Number(clipM[1]);
		const sceneBottom = sceneTop + Number(clipM[3]);

		// Band separation: HUD strictly above scene; comms strictly below scene; comms inside 1000px height
		assert.ok(hud.y + hud.h <= sceneTop, `${label}: top HUD bottom (${hud.y + hud.h}) must stay above game scene top (${sceneTop})`);
		assert.ok(comms.y >= sceneBottom, `${label}: comms top (${comms.y}) must stay below game scene bottom (${sceneBottom})`);
		assert.ok(comms.y + comms.h <= 1000, `${label}: comms bottom (${comms.y + comms.h}) must fit inside 1000px screen`);

		// Dedicated comms background starts at or below sceneBottom
		const bgM = /<rect data-zone="game-comms-bg" x="0" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"/.exec(svg);
		assert.ok(bgM && Number(bgM[1]) >= sceneBottom, `${label}: comms panel backdrop starts at/below sceneBottom`);

		// Every drawing element inside <g data-zone="game-scene"> stays within [sceneTop, sceneBottom]
		const sceneM = /<g data-zone="game-scene"[^>]*>([\s\S]*?)<\/g><rect x="40"/.exec(svg);
		assert.ok(sceneM, `${label}: game-scene group must exist`);
		const sceneBody = sceneM[1];
		for (const rm of sceneBody.matchAll(/<rect x="[0-9.]+" y="([0-9.]+)" width="[0-9.]+" height="([0-9.]+)"/g)) {
			const ry = Number(rm[1]), rh = Number(rm[2]);
			assert.ok(ry >= sceneTop && ry + rh <= sceneBottom, `${label}: scene building [${ry}..${ry + rh}] inside [${sceneTop}..${sceneBottom}]`);
		}
		const crossM = /translate\(([0-9.]+) ([0-9.]+)\)/.exec(sceneBody);
		assert.ok(crossM, `${label}: crosshair transform must exist`);
		const crossY = Number(crossM[2]);
		assert.ok(crossY - 56 >= sceneTop && crossY + 56 <= sceneBottom, `${label}: crosshair [${crossY - 56}..${crossY + 56}] inside [${sceneTop}..${sceneBottom}]`);
		const polyM = /<polygon points="([^"]+)"/.exec(sceneBody);
		assert.ok(polyM, `${label}: corridor polygon must exist`);
		for (const pt of polyM[1].trim().split(/\s+/)) {
			const py = Number(pt.split(",")[1]);
			assert.ok(py >= sceneTop && py <= sceneBottom, `${label}: corridor vertex y=${py} inside [${sceneTop}..${sceneBottom}]`);
		}

		// Messages live ONLY inside game-comms and NEVER clip horizontally outside 9:16 crop
		assert.ok(comms.inner.includes("Lucas") && comms.inner.includes("À gauche. Tire !"), `${label}: Lucas line in comms panel`);
		assert.ok(comms.inner.includes("Noé") && comms.inner.includes("Je l’ai eu !"), `${label}: Noé line in comms panel`);
		assert.ok(!sceneBody.includes("Lucas") && !hud.inner.includes("Lucas"), `${label}: comms text never leaks into scene or HUD`);
		if (checkPortCrop) {
			assert.ok(comms.x >= box.vx && comms.x + comms.w <= box.vx + box.vw, `${label}: comms [${comms.x}..${comms.x + comms.w}] fits inside 9:16 crop [${box.vx}..${box.vx + box.vw}]`);
			assert.ok(hud.x >= box.vx && hud.x + hud.w <= box.vx + box.vw, `${label}: top HUD [${hud.x}..${hud.x + hud.w}] fits inside 9:16 crop [${box.vx}..${box.vx + box.vw}]`);
		}
	}

	// Without comms, game scene uses full bottom area (no empty comms panel)
	const noCommsSurf = screenSurfaceSvg({ device: "monitor", view: "game", score: "12 — 14" });
	assert.ok(!noCommsSurf.includes('data-zone="game-comms"'), "no comms panel when there are no messages");
	assert.ok(noCommsSurf.includes('height="780"'), "game scene expands to bottom when no messages");
}

console.log("PASS verify-video-studio-p67 (fullscreen phone zoom/density/safe-zone + 0jjs game HUD/scene/comms non-overlap)");
