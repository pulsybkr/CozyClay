#!/usr/bin/env node
// Video Studio picture check and anime cast over MCP, on files, without any real service (fake fetch for the judge and
// for VRoid, PNG stills made with ffmpeg): video_check_shots reads the stills video_stills drew, measures every one's
// brightness (judge or not), names the shots the judge did not answer for, asks for video_stills when a still is missing
// or stale, writes the same record as the Studio agent's check, and never answers with a picture; video_cast browses the
// catalogue, makes a figure and puts it on the project's cast character, and says clearly when VRoid is down.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { stillOutput, stillTarget } from "../bin/video-studio/stills.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";
import { buildUe5Glb } from "./fixtures/ue5-character-glb.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p17-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json"); // never the user's own choices
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const realFetch = globalThis.fetch;
const noNetwork = async (url) => { throw new Error(`no network in this test: ${url}`); };

try {
	// An episode with two sets: the salon has a dark still (S1) and a bright one (S2), the street has none (S3).
	const slug = "controle";
	createEpisode({ rootDir: tmpRoot, slug, title: "Contrôle", lang: "fr", aspect: "9:16", script: ["Léo entre dans le salon.", "Il allume la lampe.", "Puis il sort dans la rue."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon", environment: "un salon intérieur", cast: ["Léo, 30 ans"] }, rue: { name: "Rue", environment: "une rue extérieure", cast: ["Léo"] } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front", subject: "Léo", action: "entre dans le salon" },
		{ id: "S2", set: "salon", size: "MS", view: "front34L", subject: "Léo", action: "allume la lampe" },
		{ id: "S3", set: "rue", size: "WS", view: "front", subject: "Léo", action: "sort dans la rue" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "allume", shot: "S2" }, { at: "sort", shot: "S3" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	const { timeline } = planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const paths = episodePaths(slug, { rootDir: tmpRoot });
	const project = () => JSON.parse(readFileSync(paths.projectFile, "utf8"));
	const salon = () => project().scenes.scenes.find((scene) => scene.id === "set-salon");

	// The stills as video_stills writes them: <id>.png and the manifest's hash for the project as it stands.
	const output = stillOutput(timeline.aspect, 0.5);
	const color = (c) => execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", `color=c=${c}:s=${output.width}x${output.height}`, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);
	const drawStill = (id, png) => {
		const scene = salon(), row = scene.shotDocument.shots.find((r) => r.id === id), shot = timeline.shots.find((s) => s.id === id);
		const { frame, hash } = stillTarget({ scene, shotRow: row, shot, output });
		mkdirSync(paths.stillsDir, { recursive: true });
		writeFileSync(join(paths.stillsDir, `${id}.png`), png);
		const file = join(paths.stillsDir, "manifest.json");
		const manifest = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { shots: {} };
		manifest.shots[id] = { hash, frame, width: output.width, height: output.height, provider: "cozyclay-headless" };
		writeFileSync(file, JSON.stringify(manifest));
	};
	drawStill("S1", color("0x141414"));
	drawStill("S2", color("0x9a9a9a"));

	// 1. The registry: both tools, with their annotations, memory-only (they work on files).
	const tools = createToolHandlers({});
	const byName = new Map(tools.map((t) => [t.name, t]));
	assert.deepEqual(byName.get("video_check_shots").annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true });
	assert.deepEqual(byName.get("video_cast").annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true });
	assert.equal(byName.get("video_check_shots").live, false);
	assert.equal(byName.get("video_cast").live, false);
	const call = async (name, args) => {
		const res = await byName.get(name).handler({ rootDir: tmpRoot, ...args });
		assert.notEqual(res.isError, true, `${name} failed: ${res.content?.[0]?.text}`);
		return res;
	};
	const answer = (res) => JSON.parse(res.content[0].text);
	const record = (name) => JSON.parse(readFileSync(join(paths.outDir, "checks", `${name}.json`), "utf8"));

	// 2. No judge: judged false, the brightness is measured anyway; the dark still is an issue, the bright one is not.
	process.env.COZYCLAY_JUDGE = "off";
	globalThis.fetch = noNetwork;
	const noJudgeRes = await call("video_check_shots", { slug });
	const noJudge = answer(noJudgeRes);
	assert.equal(noJudge.judged, false);
	assert.deepEqual(noJudge.shots, ["S1", "S2"], "the salon's two stills are checked");
	const dark = noJudge.issues.filter((line) => line.includes("trop sombre"));
	assert.deepEqual(dark.map((line) => line.split(" ")[0]), ["S1"], `only the dark still is too dark: ${dark.join(" | ")}`);
	assert.ok(record("set-salon").fix.some((line) => line.startsWith("S1 est trop sombre")), "the dark still reaches the record (fix)");
	assert.ok(!record("set-salon").fix.some((line) => line.startsWith("S2")), "the bright one does not");
	assert.deepEqual(Object.keys(record("set-salon")).sort(), ["at", "fix", "judged", "model", "notes", "sceneId", "shots", "unjudged", "verdicts"], "the same fields as the agent's record");
	assert.match(noJudge.next, /video_dress_set/, `next names the MCP tool for light: ${noJudge.next}`);

	// 3. A set with no still: a line that says to run video_stills, never a pass (in the answer and in the record).
	const rueLine = noJudge.issues.find((line) => line.includes("Rue"));
	assert.ok(rueLine && rueLine.includes("S3") && rueLine.includes("video_stills"), `the street asks for video_stills: ${rueLine}`);
	assert.ok(record("set-rue").fix.some((line) => line.includes("video_stills")), "and so does its record");
	const rueOnly = answer(await call("video_check_shots", { slug, set: "rue" }));
	assert.equal(rueOnly.ok, false, "nothing checked is not a pass");
	assert.deepEqual(rueOnly.shots, []);
	assert.match(rueOnly.next, /video_stills/);

	// 4. The answer carries sentences and paths, never a picture.
	for (const res of [noJudgeRes]) {
		assert.ok(res.content.every((block) => block.type === "text"), "text blocks only");
		assert.doesNotMatch(res.content[0].text, /data:image|iVBORw0KGgo|"png"/, "no picture in the text");
	}

	// 5. A judge that refuses (401): every salon shot is « non jugé » in the issues, not judged.
	delete process.env.COZYCLAY_JUDGE;
	process.env.TYPESAFE_API_KEY = "test";
	globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: "bad key" }) });
	const refused = answer(await call("video_check_shots", { slug, set: "salon" }));
	assert.equal(refused.judged, false);
	assert.deepEqual(refused.unjudged.map((miss) => miss.id), ["S1", "S2"]);
	assert.equal(refused.issues.filter((line) => line.includes("non jugé") && line.includes("401")).length, 2, refused.issues.join(" | "));
	assert.ok(record("set-salon").fix.some((line) => line.includes("non jugé")), "and they reach the record");
	assert.doesNotMatch(refused.next, /passent le contrôle/);

	// 6. A still drawn before the set changed is stale: video_stills again, not judged on the old picture.
	const changed = project();
	changed.scenes.scenes.find((scene) => scene.id === "set-salon").stage.lighting = { preset: "interior", exposure: 1.3, ambient: 0.8 };
	writeFileSync(paths.projectFile, JSON.stringify(changed));
	process.env.COZYCLAY_JUDGE = "off";
	const stale = answer(await call("video_check_shots", { slug, set: "salon" }));
	assert.deepEqual(stale.shots, [], "a stale still is not checked");
	assert.ok(stale.issues.some((line) => line.includes("S1, S2") && line.includes("video_stills") && line.includes("force: true")), stale.issues.join(" | "));
	drawStill("S1", color("0x141414"));
	drawStill("S2", color("0x9a9a9a"));

	// 7. decor: true: the set's widest shots, the decor record, the brightness measured there too.
	const decor = answer(await call("video_check_shots", { slug, set: "salon", decor: true }));
	assert.deepEqual(decor.shots, ["S1", "S2"]);
	assert.ok(decor.issues.some((line) => line.startsWith("S1 est trop sombre")));
	assert.ok(existsSync(join(paths.outDir, "checks", "set-salon.decor.json")), "the decor record");
	assert.match(decor.next, /decor: true/);
	globalThis.fetch = realFetch;
	delete process.env.TYPESAFE_API_KEY;

	// 7 bis. The decor check judges the wide shots only (EWS, WS, MWS, whatever the timeline writes), never a face before a
	// wall; a decor with none is not judged (a note, no fix, judged false), brightness still measured on its widest stills.
	const salonShots = timeline.shots.filter((s) => s.set === "salon"), otherShots = timeline.shots.filter((s) => s.set !== "salon"), salonRows = salon().shotDocument.shots;
	const decorOf = async (sizes, luma = "0xa0a0a0") => {
		timeline.shots = [...sizes.map((size, i) => ({ ...salonShots[i % 2], id: `D${i + 1}`, size })), ...otherShots];
		writeFileSync(paths.timelineFile, JSON.stringify(timeline));
		const doc = project();
		doc.scenes.scenes.find((scene) => scene.id === "set-salon").shotDocument.shots = sizes.map((_, i) => ({ ...salonRows[i % 2], id: `D${i + 1}` }));
		writeFileSync(paths.projectFile, JSON.stringify(doc));
		sizes.forEach((_, i) => drawStill(`D${i + 1}`, color(luma)));
		const judgedIds = new Set();
		process.env.TYPESAFE_API_KEY = "test";
		delete process.env.COZYCLAY_JUDGE;
		globalThis.fetch = async (url, init) => {
			for (const id of Object.keys(JSON.parse(init.body).assets)) judgedIds.add(id.split("-")[0]);
			return { ok: true, status: 200, json: async () => ({ model: "jev-test", answers: { richness: { score: 3 }, bare: { noul: 0.1 } } }) };
		};
		const result = answer(await call("video_check_shots", { slug, set: "salon", decor: true }));
		globalThis.fetch = realFetch;
		delete process.env.TYPESAFE_API_KEY;
		process.env.COZYCLAY_JUDGE = "off";
		return { result, judgedIds: [...judgedIds].sort(), file: record("set-salon.decor") };
	};
	const oneWide = await decorOf(["WS", "MCU", "CU"]);
	assert.deepEqual(oneWide.judgedIds, ["D1"], "a wide shot and two tight ones: only the wide one goes to the judge");
	assert.deepEqual(oneWide.result.shots, ["D1", "D2"], "the two widest stills are still measured");
	const spelled = await decorOf(["medium-wide shot", "wide shot"]);
	assert.deepEqual(spelled.judgedIds, ["D1", "D2"], "sizes written in full are recognised");
	const tight = await decorOf(["MS", "CU"]);
	assert.deepEqual(tight.judgedIds, [], "no wide shot: the decor judge is not asked");
	assert.equal(tight.result.judged, false);
	assert.deepEqual(tight.file.fix, [], "no fix: neither a fault nor a pass");
	assert.ok(tight.file.notes.some((line) => line.includes("décor non jugé") && line.includes("aucun plan large")), "the record says so");
	assert.deepEqual(tight.result.notes, tight.file.notes);
	assert.match(tight.result.next, /Décor non jugé/);
	assert.doesNotMatch(tight.result.next, /habité/, "no success announced");
	assert.deepEqual(tight.result.sets[0].shots, ["D1", "D2"]);

	// 7 ter. Burnt pictures are flagged, clear readable ones are not, dark ones still are.
	const burnt = (await decorOf(["MS", "CU"], "0xf8f8f8")).file.fix;
	assert.ok(burnt.some((line) => line.startsWith("D1 est trop clair") && line.includes("light.intensity") && line.includes("0,4 à 0,5")), `burnt: ${burnt.join(" | ")}`);
	assert.deepEqual((await decorOf(["MS", "CU"], "0xa0a0a0")).file.fix, [], "a clear, readable picture is not flagged");
	assert.ok((await decorOf(["MS", "CU"], "0x141414")).file.fix.some((line) => line.startsWith("D1 est trop sombre")), "a dark one still is");

	// 8. video_cast against a fake VRoid service: browse, make a figure (put on the project's « Léo »), images opt-out.
	process.env.COZYCLAY_VROID_URL = "http://vroid.test";
	const { bytes: vrm } = buildUe5Glb();
	const portrait = color("0x8090a0");
	const asked = [];
	globalThis.fetch = async (url, init = {}) => {
		const path = new URL(url).pathname;
		asked.push(`${init.method ?? "GET"} ${path}`);
		if (path === "/api/schema") return new Response("{}");
		if (path === "/api/catalog") return new Response(JSON.stringify({ items: [{ id: "tops-1", label: "Sweat bleu", gender: "unisex" }] }));
		if (path === "/api/characters") return new Response(JSON.stringify({ id: "leo_1" }), { status: 201 });
		if (path.endsWith("download.vrm")) return new Response(vrm);
		if (path.endsWith(".png")) return new Response(portrait);
		return new Response("{}", { status: 404 });
	};
	const browsed = answer(await call("video_cast", { slug, browse: ["tops"], gender: "male" }));
	assert.deepEqual(browsed.planned, ["Léo"]);
	assert.deepEqual(browsed.catalogue.tops, ["tops-1 | Sweat bleu"]);
	const named = project();
	for (const scene of named.scenes.scenes) for (const character of scene.stage.characters) character.subject = "Léo";
	writeFileSync(paths.projectFile, JSON.stringify(named));
	const madeRes = await call("video_cast", { slug, characters: [{ name: "Léo", recipe: { gender: "male" } }] });
	const made = answer(madeRes);
	assert.equal(made.ok, true, JSON.stringify(made.members));
	assert.deepEqual(made.missing, []);
	assert.ok(existsSync(join(paths.dir, "cast", "leo.vrm")), "the figure is kept in cast/");
	assert.deepEqual(made.applied.skinned, ["Léo"], "the figure goes on the project's Léo");
	assert.ok(salon().stage.characters[0].skin, "the project's character wears it");
	assert.ok(madeRes.content.some((block) => block.type === "image"), "the portrait comes back to compare with the bible");
	assert.ok(asked.includes("POST /api/characters"));
	const quiet = await call("video_cast", { slug, characters: [{ name: "Léo", recipe: { gender: "male" } }], attachPortraits: false });
	assert.ok(quiet.content.every((block) => block.type === "text"), "attachPortraits: false: no picture");
	// a recipe whose outfit has no top and no one-piece is refused before the service is asked (bare torso, 15/12)
	const sentBefore = asked.filter((c) => c === "POST /api/characters").length;
	const bare = answer(await call("video_cast", { slug, characters: [{ name: "Léo", recipe: { gender: "male", outfit: { bottoms: "b1", shoes: "s1" } } }], attachPortraits: false }));
	assert.equal(bare.ok, false);
	assert.match(bare.members[0].error, /ni haut ni robe/);
	assert.equal(asked.filter((c) => c === "POST /api/characters").length, sentBefore, "the service was not called for it");
	const dressed = answer(await call("video_cast", { slug, characters: [{ name: "Léo", recipe: { gender: "male", outfit: { tops: "tops-1", bottoms: "b1" } } }], attachPortraits: false }));
	assert.equal(dressed.ok, true, "a recipe with a top passes");
	const applied = answer(await call("video_cast", { slug, apply: true }));
	assert.equal(applied.applied.changed, false, "apply again: nothing left to put on");

	// 9. VRoid absent: a clear answer, the episode goes on with the Studio's figures.
	globalThis.fetch = async () => { throw new Error("connect ECONNREFUSED"); };
	const down = answer(await call("video_cast", { slug, browse: ["tops"] }));
	assert.equal(down.ok, false);
	assert.equal(down.reason, "vroid_unavailable");
	assert.match(down.note, /VRoid ne répond pas/);
	assert.equal(JSON.parse(readFileSync(join(paths.dir, "cast", "cast.json"), "utf8")).unavailable, true);

	console.log("PASS verify-video-studio-p17 (MCP video_check_shots on the stills: brightness always, unjudged and missing stills are fixes, no picture in the answer; MCP video_cast: browse, make, put on, VRoid down)");
} finally {
	globalThis.fetch = realFetch;
	rmSync(tmpRoot, { recursive: true, force: true });
}
