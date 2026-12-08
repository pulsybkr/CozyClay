#!/usr/bin/env node
// The video director's two lanes: the tab that runs it owns the main lane, a second tab helps (director-help.mjs) by
// taking sets from the end; the main lane skips them and its review waits for the helper; while two lanes run, a tab's
// save writes only its open scene into the episode file (project-merge.mjs).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nextDirectorStep, readDirector, startDirector } from "../bin/video-studio/director.mjs";
import { helpDirectorStep } from "../bin/video-studio/director-help.mjs";
import { mergeOpenScene } from "../bin/video-studio/project-merge.mjs";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { saveEpisodeFromLiveStudio } from "../bin/agent/video-studio-live-bridge.mjs";

const rootDir = mkdtempSync(join(tmpdir(), "cozyclay-video-lanes-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(rootDir, "video-studio.json"); // no worker: no chef takeover here
const PLACE = "une pièce simple avec une table en bois, deux chaises, une lampe et une étagère garnie";

try {
	// 1. Merge: the open scene of the export replaces the file's, the others stay, new assets join.
	const fileDoc = { scenes: { activeSceneId: "a", scenes: [{ id: "a", name: "A file" }, { id: "b", name: "B file" }] }, resources: { assets: [{ id: "m1" }] } };
	const liveDoc = { scenes: { activeSceneId: "b", scenes: [{ id: "a", name: "A stale" }, { id: "b", name: "B live" }] }, resources: { assets: [{ id: "m1" }, { id: "m2" }] } };
	const merged = JSON.parse(mergeOpenScene(JSON.stringify(fileDoc), JSON.stringify(liveDoc)).text);
	assert.deepEqual(merged.scenes.scenes.map((sc) => sc.name), ["A file", "B live"]);
	assert.deepEqual(merged.resources.assets.map((asset) => asset.id), ["m1", "m2"]);
	assert.equal(mergeOpenScene(JSON.stringify(fileDoc), JSON.stringify({ scenes: { activeSceneId: "x", scenes: [] } })), null);

	// 2. Ownership: the first tab holds the main lane; the helper waits for the plan.
	const { slug } = startDirector({ rootDir, idea: "Trois pièces", lanes: 2, mp4: false });
	assert.equal(readDirector({ slug, rootDir }).input.lanes, 2);
	assert.equal(nextDirectorStep({ slug, rootDir, tab: "A" }).step.kind, "setup");
	assert.equal(nextDirectorStep({ slug, rootDir, tab: "B" }).busy, true, "another tab runs this director");
	assert.equal(helpDirectorStep({ slug, rootDir, tab: "B" }).wait, true, "no plan yet");

	createEpisode({ rootDir, slug, title: "Trois pièces", lang: "fr", aspect: "9:16", script: ["On commence dans le salon, au calme, avec toute la famille.", "Puis on sort dans la rue, sous la pluie fine du soir.", "Et on termine au jardin, près du vieux cerisier en fleurs."] });
	await generateEpisodeVoice({ slug, rootDir, mock: true });
	const { episode } = readEpisode(slug, { rootDir });
	episode.sets = { salon: { name: "Salon", environment: PLACE }, rue: { name: "Rue", environment: PLACE }, jardin: { name: "Jardin", environment: PLACE } };
	episode.shots = [{ id: "S1", set: "salon", size: "WS", view: "front" }, { id: "S2", set: "rue", size: "MS", view: "front" }, { id: "S3", set: "jardin", size: "MS", view: "front" }];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "Puis", shot: "S2" }, { at: "Et", shot: "S3" }];
	writeEpisode(slug, episode, { rootDir });
	planEpisode({ slug, rootDir });
	syncEpisodeScene({ slug, rootDir });

	// 3. The main lane starts at the first set; the helper takes the last one; a third tab cannot help too.
	const salon = nextDirectorStep({ slug, rootDir, tab: "A", reply: "Bible : pâte à modeler." });
	assert.equal(salon.step.id, "build:salon");
	assert.equal(salon.step.reload, false, "the main tab holds its sets: no reopen before them");
	assert.equal(salon.step.sceneId, "set-salon");
	const jardin = helpDirectorStep({ slug, rootDir, tab: "B" });
	assert.equal(jardin.step.id, "build:jardin");
	assert.ok(jardin.step.label.startsWith("2e onglet") && jardin.step.message.includes("pâte à modeler"));
	assert.equal(jardin.step.reload, true, "the helper tab opens the episode before its first turn");
	assert.equal(helpDirectorStep({ slug, rootDir, tab: "C" }).busy, true);
	assert.deepEqual(readDirector({ slug, rootDir }).helped, ["jardin"]);

	// 4. The main lane does salon and rue (two corrections for the build and for the shoot), skips jardin, and waits for the helper.
	const mainIds = [];
	for (let i = 0; i < 11; i += 1) {
		const next = nextDirectorStep({ slug, rootDir, tab: "A" });
		mainIds.push(next.wait ? "wait" : `${next.step.id}${next.step.fix ? "+fix" : ""}`);
	}
	assert.deepEqual(mainIds, ["build:salon+fix", "build:salon+fix", "shoot:salon", "shoot:salon+fix", "shoot:salon+fix", "build:rue", "build:rue+fix", "build:rue+fix", "shoot:rue", "shoot:rue+fix", "shoot:rue+fix"]);
	assert.equal(nextDirectorStep({ slug, rootDir, tab: "A" }).wait, true, "the review waits for the helper's set");

	// 5. While two lanes run, a tab's save writes only its open scene.
	const paths = episodePaths(slug, { rootDir });
	const onFile = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	const live = structuredClone(onFile);
	live.scenes.activeSceneId = "set-jardin";
	live.scenes.scenes.find((sc) => sc.id === "set-jardin").name = "Jardin (onglet B)";
	live.scenes.scenes.find((sc) => sc.id === "set-salon").name = "Salon périmé";
	const hub = { command: async (name) => { assert.equal(name, "export_project_text"); return { ok: true, text: JSON.stringify(live) }; } };
	const saved = await saveEpisodeFromLiveStudio({ slug, rootDir, liveHub: hub, workspaceHandle: "B" });
	assert.equal(saved.activeSceneId, "set-jardin");
	const after = JSON.parse(readFileSync(paths.projectFile, "utf8")).scenes.scenes;
	assert.equal(after.find((sc) => sc.id === "set-jardin").name, "Jardin (onglet B)");
	assert.equal(after.find((sc) => sc.id === "set-salon").name, onFile.scenes.scenes.find((sc) => sc.id === "set-salon").name, "the other tab's set is kept");

	// 6. The helper finishes jardin, finds nothing left; the main lane then reviews.
	const helpIds = [];
	for (let i = 0; i < 6; i += 1) {
		const next = helpDirectorStep({ slug, rootDir, tab: "B" });
		helpIds.push(next.done ? "done" : `${next.step.id}${next.step.fix ? "+fix" : ""}`);
	}
	assert.deepEqual(helpIds, ["build:jardin+fix", "build:jardin+fix", "shoot:jardin", "shoot:jardin+fix", "shoot:jardin+fix", "done"]);
	assert.equal(readDirector({ slug, rootDir }).helper.opened, true, "and only once");
	const review = nextDirectorStep({ slug, rootDir, tab: "A" });
	assert.equal(review.step.id, "review");
	assert.ok(review.step.reload && review.step.message.includes("Jardin"));
	assert.ok(readDirector({ slug, rootDir }).notes.some((note) => note.step === "build:jardin"), "the helper's unmet checks are noted too");
	assert.equal(nextDirectorStep({ slug, rootDir, tab: "A" }).done, true);

	assert.equal(startDirector({ rootDir, idea: "Une pièce", mp4: false }).input.lanes, 1, "one lane unless asked");
	console.log("verify-video-director-lanes: ok");
} finally {
	rmSync(rootDir, { recursive: true, force: true });
}
