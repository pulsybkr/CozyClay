#!/usr/bin/env node
// Video Studio light and picture checks: one light rule (director-light.mjs lightGuide), never penalised by the set gate;
// every checked shot's brightness measured; a judge that did not answer, or a set with no planned shot, is a fix, never a
// pass; the judge asked four pictures at a time, a 429 asked once more; the judge told what the characters look like.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assessSet } from "../bin/video-studio/set-quality.mjs";
import { lightIssues } from "../bin/video-studio/director-light.mjs";
import { judgeRichness, judgeStills, richnessIssues, verdictIssues } from "../bin/video-studio/judge.mjs";
import { createEpisode, episodePaths, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p14-"));
process.env.COZYCLAY_VIDEO_SETTINGS = join(tmpRoot, "video-studio.json"); // never the user's own choices
process.env.COZYCLAY_VIDEO_SOURCE_CHECK = "off";
const realFetch = globalThis.fetch;

try {
	// 1. One light rule: an interior lit as lightGuide asks (bright exposure and ambient, a full key, a front light with
	// range 0, a lamp whose range reaches its target) gets no light issue; a closed room with no lamp still does.
	const wall = (id, x, z, sx, sz) => ({ id, renderer: "cube", x, y: 0, z, scaleX: sx, scaleY: 2.6, scaleZ: sz, color: "#d8c4a8", material: "concrete" });
	const lamp = (id, range, y = 2.5) => ({ id, name: id, renderer: "light", x: 0.5, y, z: 1, light: { type: "point", range, shadow: false } });
	const props = Array.from({ length: 11 }, (_, i) => ({ id: `p${i}`, renderer: "asset", x: i * 0.4 - 2, y: 0, z: -2 }));
	const bright = (objects) => ({
		id: "set-salon", name: "Salon", objects,
		stage: { keyLight: { intensity: 1.0 }, lighting: { preset: "interior", exposure: 1.3, ambient: 0.85 }, characters: [{ id: "a", subject: "Léo", x: -1.5, z: 0, tint: "#286471" }, { id: "b", subject: "Mia", x: 1, z: -1, tint: "#a75542" }] },
	});
	const walls = [wall("w1", 0, -3, 6, 0.2), wall("w2", -3, 0, 0.2, 6), wall("w3", 3, 0, 0.2, 6)];
	const lit = bright([...walls, ...props, lamp("Face", 0), lamp("Chaude", 0, 2.2), lamp("Lampe", 6)]);
	const set = assessSet(lit, []);
	assert.equal(set.interior, true);
	assert.deepEqual(set.issues, [], `a set lit by lightGuide is not flagged: ${set.issues.join(" | ")}`);
	assert.deepEqual(lightIssues(lit), [], "its lights reach their targets");
	const dark = assessSet(bright([...walls, ...props, { id: "p11", renderer: "asset" }, { id: "p12", renderer: "asset" }]), []);
	assert.ok(dark.issues.some((issue) => issue.includes("aucune lumière pratique")), "a closed room without a lamp is still flagged");

	// 2. The judge's style says what it will see.
	const styles = [];
	const okJev = async (url, init) => {
		styles.push(JSON.parse(init.body).state.style);
		return { ok: true, status: 200, json: async () => ({ model: "jev-test", answers: { problem: { choice: "none", confidence: 0.9 }, any_problem: { noul: 0.1 }, readability: { score: 3 } } }) };
	};
	const key = { TYPESAFE_API_KEY: "test" };
	const one = [{ id: "S1", png: Buffer.from("S1") }];
	await judgeStills(one, { env: key, fetchImpl: okJev });
	await judgeStills(one, { env: key, fetchImpl: okJev, look: "anime" });
	await judgeStills(one, { env: key, fetchImpl: okJev, look: "mannequin" });
	assert.ok(/anime/.test(styles[0]) && /blocky/.test(styles[0]), "unknown cast: both figures described");
	assert.ok(/anime/.test(styles[1]) && !/blocky/.test(styles[1]), "an anime cast");
	assert.ok(/blocky/.test(styles[2]) && !/anime/.test(styles[2]), "box mannequins");

	// 3. A judge that refuses (401): nothing passes, every shot is named "non jugé".
	const frames = ["S1", "S2", "S3"].map((id) => ({ id, png: Buffer.from(id) }));
	const refused = await judgeStills(frames, { env: key, fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ error: "bad key" }) }), pauseMs: 0 });
	assert.equal(refused.available, true);
	const refusedIssues = verdictIssues(refused.verdicts);
	assert.deepEqual(refusedIssues.fix.map((line) => line.split(" ")[0]), ["S1", "S2", "S3"], "an unjudged shot is a fix");
	assert.ok(refusedIssues.fix.every((line) => line.includes("non jugé") && line.includes("401") && line.includes("relance video_check_shots")));
	const bareRefused = richnessIssues((await judgeRichness(frames.slice(0, 1), { env: key, fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }) })).verdicts);
	assert.ok(bareRefused.length === 1 && bareRefused[0].includes("non jugé") && bareRefused[0].includes("decor: true"), "the decor check too");

	// 4. A 429 (or a timeout) is asked once more; at most four pictures are asked at a time.
	const calls = new Map();
	let inFlight = 0, peak = 0;
	const busyOnce = async (url, init) => {
		const id = Object.keys(JSON.parse(init.body).assets)[0];
		calls.set(id, (calls.get(id) ?? 0) + 1);
		inFlight += 1; peak = Math.max(peak, inFlight);
		await new Promise((resolve) => setTimeout(resolve, 10));
		inFlight -= 1;
		if (calls.get(id) === 1 && id.startsWith("S1-")) return { ok: false, status: 429, json: async () => ({}) };
		if (calls.get(id) === 1 && id.startsWith("S2-")) throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
		return okJev(url, init);
	};
	const many = Array.from({ length: 10 }, (_, i) => ({ id: `S${i + 1}`, png: Buffer.from(String(i)) }));
	const busy = await judgeStills(many, { env: key, fetchImpl: busyOnce, pauseMs: 0 });
	assert.ok(Object.values(busy.verdicts).every((v) => !v.error), `judged after one more ask: ${JSON.stringify(busy.verdicts.S1)}`);
	assert.equal(calls.get("S1-frame"), 2, "the 429 was asked once more");
	assert.equal(calls.get("S2-frame"), 2, "the timeout was asked once more");
	assert.equal(verdictIssues(busy.verdicts).fix.length, 0);
	assert.ok(peak <= 4 && peak >= 2, `pictures in flight at once: ${peak}`);
	const twice = new Map();
	const always429 = async (url, init) => { const id = Object.keys(JSON.parse(init.body).assets)[0]; twice.set(id, (twice.get(id) ?? 0) + 1); return { ok: false, status: 429, json: async () => ({}) }; };
	const stillBusy = await judgeStills(one, { env: key, fetchImpl: always429, pauseMs: 0 });
	assert.equal(twice.get("S1-frame"), 2, "asked once more, not in a loop");
	assert.match(verdictIssues(stillBusy.verdicts).fix[0], /^S1 : non jugé \(Jev 429/);

	// 5. video_check_shots against a fake Studio: brightness measured on every shot, an unjudged shot reported, no shot = a fix.
	const slug = "lumiere";
	createEpisode({ rootDir: tmpRoot, slug, title: "Lumière", lang: "fr", aspect: "9:16", script: ["Léo entre dans le salon.", "Il allume la lampe."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = { salon: { name: "Salon", environment: "un salon intérieur" } };
	episode.shots = [
		{ id: "S1", set: "salon", size: "WS", view: "front", subject: "Léo", action: "entre dans le salon" },
		{ id: "S2", set: "salon", size: "MS", view: "front34L", subject: "Léo", action: "allume la lampe" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "allume", shot: "S2" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	planEpisode({ slug, rootDir: tmpRoot });
	syncEpisodeScene({ slug, rootDir: tmpRoot });
	const paths = episodePaths(slug, { rootDir: tmpRoot });
	const doc = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	doc.scenes.activeSceneId = "set-salon";
	const salon = doc.scenes.scenes.find((scene) => scene.id === "set-salon");
	salon.objects = []; // nothing for the view measure to open a headless Studio for
	const shotsOfSalon = salon.shotDocument.shots;
	const color = (c) => execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", `color=c=${c}:s=1080x1920`, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);
	let picture = color("0x141414");
	const liveHub = { command: async (name, args) => {
		if (name === "export_project_text") return { ok: true, text: JSON.stringify(doc) };
		if (name === "capture_framing_png") return { dataUrl: `data:image/png;base64,${picture.toString("base64")}`, frame: args.frame };
		throw new Error(name);
	} };
	const check = createVideoStudioAgentTools({ rootDir: tmpRoot, liveHub, workspaceHandle: "ws" }).find((tool) => tool.name === "video_check_shots");
	const record = () => JSON.parse(readFileSync(join(paths.outDir, "checks", "set-salon.json"), "utf8"));

	process.env.COZYCLAY_JUDGE = "off";
	const darkShots = await check.handler({ slug });
	assert.deepEqual(darkShots.shots, ["S1", "S2"]);
	assert.equal(darkShots.judged, false);
	assert.deepEqual(darkShots.issues.filter((line) => line.includes("trop sombre")).map((line) => line.split(" ")[0]), ["S1", "S2"], "every shot's brightness is measured, not only the decor's widest");
	assert.ok(record().fix.some((line) => line.includes("trop sombre") && line.includes("exposure")), "the dark shots reach the gate (fix)");
	picture = color("0x9a9a9a");
	assert.ok(!(await check.handler({ slug })).issues.some((line) => line.includes("trop sombre")), "a bright picture is not flagged");

	delete process.env.COZYCLAY_JUDGE;
	process.env.TYPESAFE_API_KEY = "test";
	globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: "bad key" }) });
	const refusedCheck = await check.handler({ slug });
	assert.equal(refusedCheck.judged, false, "no verdict at all: not judged");
	assert.deepEqual(refusedCheck.unjudged.map((miss) => miss.id), ["S1", "S2"]);
	assert.match(refusedCheck.unjudged[0].reason, /401/);
	assert.ok(refusedCheck.issues.filter((line) => line.includes("non jugé")).length === 2, "the unjudged shots are issues");
	assert.ok(record().fix.some((line) => line.includes("non jugé") && line.includes("relance video_check_shots")), "and reach the gate");
	assert.match(refusedCheck.next, /relance video_check_shots/);
	assert.doesNotMatch(refusedCheck.next, /passent le contrôle/);
	let asked = 0;
	globalThis.fetch = async (url, init) => (asked += 1) === 1 ? { ok: false, status: 401, json: async () => ({}) } : okJev(url, init);
	const halfCheck = await check.handler({ slug });
	assert.equal(halfCheck.judged, "partiel");
	assert.equal(halfCheck.unjudged.length, 1);
	assert.ok(styles.at(-1).includes("blocky") && !styles.at(-1).includes("anime"), "a cast without skins is described as box mannequins");
	globalThis.fetch = realFetch;
	delete process.env.TYPESAFE_API_KEY;
	process.env.COZYCLAY_JUDGE = "off";

	// 6. The decor check judges the wide shots only (EWS, WS, MWS, whatever the timeline writes), never a face before a wall;
	// a decor with none is not judged (a note, no fix, judged false), and brightness is still measured on its widest shots.
	const timelineBefore = readFileSync(paths.timelineFile, "utf8");
	const decorOf = async (sizes, luma = "0xa0a0a0") => {
		const tl = JSON.parse(timelineBefore);
		tl.shots = sizes.map((size, i) => ({ ...tl.shots[i % 2], id: `S${i + 1}`, size }));
		writeFileSync(paths.timelineFile, JSON.stringify(tl));
		salon.shotDocument.shots = sizes.map((_, i) => ({ ...shotsOfSalon[i % 2], id: `S${i + 1}` }));
		picture = color(luma);
		const judgedIds = new Set();
		process.env.TYPESAFE_API_KEY = "test";
		delete process.env.COZYCLAY_JUDGE;
		globalThis.fetch = async (url, init) => { for (const id of Object.keys(JSON.parse(init.body).assets)) judgedIds.add(id.split("-")[0]); return okJev(url, init); };
		const result = await check.handler({ slug, decor: true });
		globalThis.fetch = realFetch;
		delete process.env.TYPESAFE_API_KEY;
		process.env.COZYCLAY_JUDGE = "off";
		return { result, judgedIds: [...judgedIds].sort(), file: JSON.parse(readFileSync(join(paths.outDir, "checks", "set-salon.decor.json"), "utf8")) };
	};
	const oneWide = await decorOf(["WS", "MCU", "CU"]);
	assert.deepEqual(oneWide.judgedIds, ["S1"], "a wide shot and two tight ones: only the wide one goes to the judge");
	assert.equal(oneWide.result.judged, true);
	assert.deepEqual(oneWide.result.shots, ["S1", "S2"], "the two widest shots are still captured and measured");
	const spelled = await decorOf(["medium-wide shot", "wide shot"]);
	assert.deepEqual(spelled.judgedIds, ["S1", "S2"], "sizes written in full are recognised");
	const tight = await decorOf(["MS", "CU"]);
	assert.deepEqual(tight.judgedIds, [], "no wide shot: the decor judge is not asked");
	assert.equal(tight.result.judged, false);
	assert.deepEqual(tight.file.fix, [], "no fix: neither a fault nor a pass");
	assert.ok(tight.file.notes.some((line) => line.includes("décor non jugé") && line.includes("aucun plan large")), "the record says so");
	assert.deepEqual(tight.result.notes, tight.file.notes);
	assert.match(tight.result.next, /Décor non jugé/);
	assert.doesNotMatch(tight.result.next, /habité/, "no success announced");
	assert.deepEqual(tight.result.shots, ["S1", "S2"], "brightness still measured on the widest shots");

	// 7. Burnt pictures are flagged, clear readable ones are not, dark ones still are.
	const burnt = (await decorOf(["MS", "CU"], "0xf8f8f8")).file.fix;
	assert.ok(burnt.some((line) => line.startsWith("S1 est trop clair") && line.includes("light.intensity") && line.includes("0,4 à 0,5")), `burnt: ${burnt.join(" | ")}`);
	assert.deepEqual((await decorOf(["MS", "CU"], "0xa0a0a0")).file.fix, [], "a clear, readable picture is not flagged");
	assert.ok((await decorOf(["MS", "CU"], "0x141414")).file.fix.some((line) => line.startsWith("S1 est trop sombre")), "a dark one still is");
	writeFileSync(paths.timelineFile, timelineBefore);

	salon.shotDocument.shots = [];
	const none = await check.handler({ slug });
	assert.equal(none.ok, false);
	assert.deepEqual(none.shots, []);
	assert.match(none.issues[0], /aucun plan de la timeline/);
	assert.match(record().fix[0], /aucun plan de la timeline/, "no shot checked is a fix for the gate, not a pass");
	const noneDecor = await check.handler({ slug, decor: true });
	assert.match(noneDecor.issues[0], /aucun plan de la timeline.*decor: true/);
	assert.match(JSON.parse(readFileSync(join(paths.outDir, "checks", "set-salon.decor.json"), "utf8")).fix[0], /aucun plan/);
	salon.shotDocument.shots = shotsOfSalon;

	console.log("PASS verify-video-studio-p14 (one light rule, exposure on every shot, unjudged and unchecked shots are fixes, judge pacing and style)");
} finally {
	globalThis.fetch = realFetch;
	rmSync(tmpRoot, { recursive: true, force: true });
}
