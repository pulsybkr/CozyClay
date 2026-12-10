#!/usr/bin/env node
// Lot C point 1 (p69): point-lights with shadow: true placed live in the Studio are guarded on every Video Studio boundary
// (saveEpisodeFromLiveStudio / video_save_project, WebUI PUT /project, video_stills, video_render_clips, director lightIssues),
// matching video_dress_set and video_sync_scene (3c1714ff), while spot-light and directional-light keep shadow: true.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { renderEpisodeStills } from "../bin/video-studio/stills.mjs";
import { renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { guardProjectLights, guardProjectText } from "../bin/video-studio/light-guard.mjs";
import { lightIssues } from "../bin/video-studio/director-light.mjs";
import { saveEpisodeFromLiveStudio } from "../bin/agent/video-studio-live-bridge.mjs";
import { handleVideoStudioRoute } from "../bin/agent/video-studio-routes.mjs";
import { createSceneObject } from "../src/scene-objects.js";

function injectLiveLights(projectText, ptName = "Plafonnier Live", spName = "Clé Fenêtre") {
	const doc = JSON.parse(projectText);
	const scene = doc.scenes.scenes[0];
	const pt = { ...createSceneObject("point-light", scene.objects, { x: 0, z: 0 }), name: ptName };
	pt.light = { ...pt.light, shadow: true, intensity: 2 };
	const sp = { ...createSceneObject("spot-light", [...scene.objects, pt], { x: 2, z: 1 }), name: spName };
	sp.light = { ...sp.light, shadow: true, intensity: 100 };
	scene.objects.push(pt, sp);
	return { text: JSON.stringify(doc), ptId: pt.id, spId: sp.id };
}

function mockReqRes(method, urlPath, body) {
	const req = Readable.from(body ? [Buffer.from(body, "utf8")] : []);
	req.method = method;
	req.url = urlPath;
	let status = 0, raw = "";
	const res = {
		writeHead(code) { status = code; },
		end(chunk = "") { raw += String(chunk); },
	};
	return { req, res, read: () => ({ status, json: JSON.parse(raw) }) };
}

// 1. Unit checks: guardProjectLights & guardProjectText
{
	const clean = JSON.stringify({ scenes: { scenes: [{ id: "set-a", objects: [{ id: "s1", light: { type: "spot", shadow: true } }] }] } });
	const resClean = guardProjectText(clean);
	assert.equal(resClean.changed, false, "clean project with spot shadow is untouched");
	assert.equal(resClean.text, clean);
	assert.deepEqual(resClean.warnings, []);

	const dirtyDoc = {
		scenes: {
			scenes: [
				{ id: "set-a", objects: [{ id: "p1", name: "Lampe A", light: { type: "point", shadow: true, intensity: 2 } }] },
				{ id: "set-b", objects: [{ id: "d1", name: "Soleil", light: { type: "directional", shadow: true, intensity: 1 } }, { id: "p2", name: "Lampe B", light: { type: "point", shadow: true } }] },
			],
		},
	};
	const warnings = guardProjectLights(dirtyDoc);
	assert.deepEqual(warnings.map((w) => `${w.code}:${w.id}`), ["POINT_LIGHT_SHADOW:p1", "POINT_LIGHT_SHADOW:p2"]);
	assert.equal(dirtyDoc.scenes.scenes[0].objects[0].light.shadow, false);
	assert.equal(dirtyDoc.scenes.scenes[1].objects[0].light.shadow, true, "directional-light keeps shadow: true");
	assert.equal(dirtyDoc.scenes.scenes[1].objects[1].light.shadow, false);
}

// 2. Director lightIssues catches visible point-light shadow: true
{
	const scene = {
		objects: [
			{ id: "pt-on", name: "Lampe Salon", renderer: "light", light: { type: "point", shadow: true, range: 0 } },
			{ id: "pt-off", name: "Veilleuse", renderer: "light", light: { type: "point", shadow: false, range: 0 } },
			{ id: "sp-on", name: "Fenêtre", renderer: "light", light: { type: "spot", shadow: true, range: 0 } },
		],
	};
	const issues = lightIssues(scene);
	assert.equal(issues.length, 1, `expected 1 issue, got ${JSON.stringify(issues)}`);
	assert.match(issues[0], /point-light « Lampe Salon ».*shadow: false.*spot-light/);
}

// 3. End-to-end live Studio save, WebUI PUT, video_stills, and video_render_clips
const root = mkdtempSync(join(tmpdir(), "cozyclay-p69-"));
try {
	const slug = "live-lights";
	createEpisode({ rootDir: root, slug, title: "Live Lights", lang: "fr", aspect: "9:16", script: ["Léo allume la lampe."] });
	await generateEpisodeVoice({ slug, rootDir: root, mock: true });
	const { episode, paths } = readEpisode(slug, { rootDir: root });
	episode.sets = { salon: { name: "Salon", environment: "un salon lumineux avec un canapé et une table" } };
	episode.shots = [{ id: "S1", set: "salon", size: "WS", view: "front", subject: "Léo", action: "regarde la lampe" }];
	episode.edit = [{ at: "start", shot: "S1" }];
	writeEpisode(slug, episode, { rootDir: root });
	planEpisode({ slug, rootDir: root });
	syncEpisodeScene({ slug, rootDir: root });
	const baseText = readFileSync(paths.projectFile, "utf8");

	// 3a. Live Studio save (video_save_project / saveEpisodeFromLiveStudio)
	const live = injectLiveLights(baseText, "Plafonnier Live", "Spot Fenêtre");
	const liveHub = { command: async (name) => (name === "export_project_text" ? { ok: true, text: live.text } : { ok: true }) };
	const saved = await saveEpisodeFromLiveStudio({ slug, rootDir: root, liveHub, workspaceHandle: "ws-1" });
	assert.equal(saved.saved, true);
	assert.equal(saved.warnings?.length, 1, "saveEpisodeFromLiveStudio reports POINT_LIGHT_SHADOW warning");
	assert.equal(saved.warnings[0].code, "POINT_LIGHT_SHADOW");
	assert.match(saved.warnings[0].message, /Plafonnier Live/);
	const afterSave = JSON.parse(readFileSync(paths.projectFile, "utf8")).scenes.scenes[0].objects;
	assert.equal(afterSave.find((o) => o.id === live.ptId).light.shadow, false, "saved live point-light forced to shadow: false");
	assert.equal(afterSave.find((o) => o.id === live.spId).light.shadow, true, "saved live spot-light keeps shadow: true");

	// 3b. WebUI HTTP PUT /agent/video/episodes/:slug/project
	const webui = injectLiveLights(baseText, "Lampe WebUI", "Spot WebUI");
	const { req, res, read } = mockReqRes("PUT", `/agent/video/episodes/${slug}/project`, webui.text);
	const handled = await handleVideoStudioRoute(req, res, `/agent/video/episodes/${slug}/project`, { rootDir: root });
	assert.equal(handled, true);
	const put = read();
	assert.equal(put.status, 200);
	assert.equal(put.json.warnings?.length, 1, "WebUI PUT returns POINT_LIGHT_SHADOW warning");
	assert.equal(put.json.warnings[0].code, "POINT_LIGHT_SHADOW");
	const afterPut = JSON.parse(readFileSync(paths.projectFile, "utf8")).scenes.scenes[0].objects;
	assert.equal(afterPut.find((o) => o.id === webui.ptId).light.shadow, false);
	assert.equal(afterPut.find((o) => o.id === webui.spId).light.shadow, true);

	// 3c. video_stills guards an unguarded project file on disk before rendering
	const forStills = injectLiveLights(baseText, "Lampe Stills", "Spot Stills");
	writeFileSync(paths.projectFile, forStills.text, "utf8");
	const stills = await renderEpisodeStills({ slug, rootDir: root, mock: true, scale: 0.25 });
	assert.equal(stills.ok, true);
	assert.equal(stills.warnings?.length, 1, "renderEpisodeStills reports POINT_LIGHT_SHADOW warning");
	assert.equal(stills.warnings[0].code, "POINT_LIGHT_SHADOW");
	const afterStills = JSON.parse(readFileSync(paths.projectFile, "utf8")).scenes.scenes[0].objects;
	assert.equal(afterStills.find((o) => o.id === forStills.ptId).light.shadow, false);
	assert.equal(afterStills.find((o) => o.id === forStills.spId).light.shadow, true);

	// 3d. video_render_clips guards an unguarded project file on disk before rendering
	const forClips = injectLiveLights(baseText, "Lampe Clips", "Spot Clips");
	writeFileSync(paths.projectFile, forClips.text, "utf8");
	const clips = await renderEpisodeClips({ slug, rootDir: root, mock: true, scale: 0.25 });
	assert.equal(clips.ok, true);
	assert.equal(clips.warnings?.length, 1, "renderEpisodeClips reports POINT_LIGHT_SHADOW warning");
	assert.equal(clips.warnings[0].code, "POINT_LIGHT_SHADOW");
	const afterClips = JSON.parse(readFileSync(paths.projectFile, "utf8")).scenes.scenes[0].objects;
	assert.equal(afterClips.find((o) => o.id === forClips.ptId).light.shadow, false);
	assert.equal(afterClips.find((o) => o.id === forClips.spId).light.shadow, true);

	console.log("PASS verify-video-studio-p69 (Lot C point 1: live Studio point-light shadow guard across save, PUT, stills, clips, director)");
} finally {
	rmSync(root, { recursive: true, force: true });
}
