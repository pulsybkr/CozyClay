#!/usr/bin/env node
// Video Studio phase 2: B-roll and inserts (shot.kind + focus) kept by the plan, accepted by the gates, aimed on their
// focus; and open-air sets (exteriors) judged for sky, ground and horizon instead of walls.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { syncEpisodeScene } from "../bin/video-studio/sync-scene.mjs";
import { episodeFacts, gate, setView } from "../bin/video-studio/director-gate.mjs";
import { assessSet } from "../bin/video-studio/set-quality.mjs";
import { declaredOpenAir, isOpenAir } from "../bin/video-studio/open-air.mjs";
import { resolveFocus, seedFocusCameras } from "../bin/video-studio/focus.mjs";
import { computeShotFraming } from "../bin/video-studio/framing.mjs";
import { isCharacterShot, kindIssues, normalizeKind } from "../bin/video-studio/shot-kind.mjs";
import { buildMessage, reviewMessage, setupMessage, shootMessage } from "../bin/video-studio/director-messages.mjs";
import { verdictIssues } from "../bin/video-studio/judge.mjs";
import { episodePaths } from "../bin/video-studio/episode.mjs";

const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-video-p9-"));
process.env.COZYCLAY_VROID = "off";
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

try {
	// 1. Kinds: aliases resolve, a scene shot stays as it was, B-roll keeps its focus.
	assert.equal(normalizeKind(undefined), "scene");
	assert.equal(normalizeKind("B-Roll"), "broll");
	assert.equal(normalizeKind("cutaway"), "broll");
	assert.equal(normalizeKind("detail"), "insert");
	assert.equal(normalizeKind("title"), "title", "a later layer's kind is kept");
	assert.equal(isCharacterShot({ subject: "Léo" }), true);
	assert.equal(isCharacterShot({ kind: "insert" }), false);

	const slug = "p9-demo";
	createEpisode({ rootDir: tmpRoot, slug, title: "Rue et téléphone", lang: "fr", aspect: "16:9", script: ["La rue dort encore.", "Léo regarde son téléphone.", "Un message arrive.", "Il sourit."] });
	await generateEpisodeVoice({ slug, rootDir: tmpRoot, mock: true });
	const { episode } = readEpisode(slug, { rootDir: tmpRoot });
	episode.sets = {
		rue: { name: "Rue", environment: "Une rue de quartier en extérieur, tôt le matin, trottoirs en béton, maisons basses au fond, horizon d'arbres" },
		salon: { name: "Salon", environment: "Un salon intérieur avec un canapé, une table basse et une fenêtre sur la rue, lumière du soir", cast: "Léo, 12 ans, pull jaune" },
	};
	episode.shots = [
		{ id: "S1", set: "rue", size: "EWS", view: "front", kind: "broll", focus: "la façade des maisons" },
		{ id: "S2", set: "salon", size: "MS", view: "front34L", subject: "Léo", action: "prend son téléphone sur la table basse", faces: { Léo: "neutral" } },
		{ id: "S3", set: "salon", size: "ECU", view: "front", kind: "insert", focus: "le téléphone", action: "l'écran s'allume" },
		{ id: "S4", set: "salon", size: "MCU", view: "front", subject: "Léo", action: "sourit en tenant le téléphone", faces: { Léo: "happy" } },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "Léo", shot: "S2" }, { at: "Un", shot: "S3" }, { at: "Il", shot: "S4" }];
	writeEpisode(slug, episode, { rootDir: tmpRoot });
	const { timeline } = planEpisode({ slug, rootDir: tmpRoot });
	const byId = Object.fromEntries(timeline.shots.map((shot) => [shot.id, shot]));
	assert.equal(byId.S1.kind, "broll");
	assert.equal(byId.S1.focus, "la façade des maisons");
	assert.equal(byId.S1.subject, null, "no subject is invented for B-roll");
	assert.equal(byId.S3.kind, "insert");
	assert.equal(byId.S3.focus, "le téléphone");
	assert.equal(byId.S2.kind, undefined, "a scene shot has no kind field: nothing changes for existing plans");
	assert.deepEqual(kindIssues(timeline), []);
	assert.equal(kindIssues({ shots: [{ id: "A", kind: "broll" }] }).length, 1, "a cutaway with no focus is flagged");
	assert.ok(kindIssues({ shots: Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, subject: "x" })) })[0].includes("aucun plan de coupe"), "a long plan with no B-roll is told to add some");

	// 2. Camera seeding on the focus: the first sync has an empty set; once the set is built the cameras are re-aimed.
	const synced = syncEpisodeScene({ slug, rootDir: tmpRoot });
	assert.equal(synced.ok, true);
	const paths = episodePaths(slug, { rootDir: tmpRoot });
	let project = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	const sceneOf = (id) => project.scenes.scenes.find((sc) => sc.id === `set-${id}`);
	assert.equal(sceneOf("rue").stage.characters.length, 0, "a set of B-roll only seeds no placeholder character");
	assert.ok(sceneOf("salon").stage.characters.length >= 1, "a set with a character shot still does");

	const cube = (name, x, y, z, sx, sy, sz, extra = {}) => ({ id: name.toLowerCase().replace(/\W+/g, "-"), name, renderer: "cube", x, y, z, rot: 0, scaleX: sx, scaleY: sy, scaleZ: sz, ...extra });
	sceneOf("salon").objects = [cube("Table basse", 2, 0, 1, 1.2, 0.45, 0.6), cube("Téléphone", 2.1, 0.45, 1, 0.07, 0.01, 0.15), cube("Canapé", -2, 0, -1, 2, 0.8, 0.9)];
	sceneOf("rue").objects = [cube("Maison 1", -12, 0, -9, 6, 3.2, 5), cube("Maison 2", 0, 0, -9, 6, 3.2, 5), cube("Maison 3", 12, 0, -9, 6, 3.2, 5), cube("Lampadaire", 4, 0, 3, 0.1, 4.5, 0.1)];
	writeFileSync(paths.projectFile, `${JSON.stringify(project, null, 2)}\n`);
	const dry = seedFocusCameras({ slug, rootDir: tmpRoot, dry: true });
	assert.deepEqual(dry.seeded.sort(), ["S1", "S3"], "only the B-roll and insert shots are re-aimed");
	assert.equal(seedFocusCameras({ slug, rootDir: tmpRoot }).changed, true);
	assert.equal(seedFocusCameras({ slug, rootDir: tmpRoot, dry: true }).changed, false, "seeding twice changes nothing more");
	project = JSON.parse(readFileSync(paths.projectFile, "utf8"));
	const camera = (id) => sceneOf(id === "S1" ? "rue" : "salon").shotDocument.shots.find((row) => row.id === id).cameraKeys[0].framing;
	const phone = { x: 2.1, y: 0.45, z: 1 };
	assert.ok(dist(camera("S3").pos, phone) < 1.3, `the insert's camera stands close to the phone (${dist(camera("S3").pos, phone).toFixed(2)} m)`);
	assert.ok(dist(camera("S1").pos, { x: 0, y: 1.6, z: -9 }) > 12, "the establishing shot of the houses stands well back");
	const focused = resolveFocus(sceneOf("salon"), byId.S3);
	assert.equal(focused.found, true);
	assert.ok(Math.abs(focused.target.x - 2.1) < 0.01 && focused.extent < 0.5, "the focus resolves to the phone, not the table");
	assert.equal(resolveFocus(sceneOf("rue"), byId.S1).extent > 10, true, "« les maisons » is the whole row");
	assert.deepEqual(resolveFocus(sceneOf("salon"), { focusAt: { x: 5, y: 1, z: 5 }, focusSize: 2 }).target, { x: 5, y: 1, z: 5 }, "an explicit point wins");
	// lkh5cDooI4U: an imported model is its measured size, a focus may name an extra, and a name said in full wins
	const room = {
		objects: [{ id: "mesh-3", name: "casque", renderer: "mesh", x: 0, y: 0.75, z: -1, scaleX: 1, scaleY: 1, scaleZ: 1, footprint: { width: 0.19, depth: 0.16 }, height: 0.18 }],
		stage: { characters: [1, 2, 3, 4].map((n) => ({ id: `j${n}`, subject: `Joueur ${n}`, x: n * 1.6 - 4, z: -1.3 })) },
	};
	assert.ok(resolveFocus(room, { kind: "insert", focus: "casque" }).extent < 0.25, "an 18 cm headset is no 1.2 m object");
	const extra = resolveFocus(room, { kind: "broll", focus: "Joueur 2" });
	assert.equal(extra.found, true);
	assert.ok(Math.abs(extra.target.x + 0.8) < 1e-9 && Math.abs(extra.target.z + 1.3) < 1e-9, "the extra Joueur 2, not the four players");
	assert.ok(resolveFocus(room, { kind: "broll", focus: "les joueurs" }).extent > 4, "« les joueurs » is the whole row");
	const ecuSmall = computeShotFraming({ size: "ECU", view: "front", target: { x: 0, y: 0.5, z: 0 }, focusExtent: 0.15 });
	const ecuPerson = computeShotFraming({ size: "ECU", view: "front", target: { x: 0, y: 0.5, z: 0 } });
	assert.ok(dist(ecuSmall.start.pos, { x: 0, y: 0.5, z: 0 }) < dist(ecuPerson.start.pos, { x: 0, y: 0.5, z: 0 }) / 2, "a small focus gets a closer camera");

	// 3. Gates: the plan passes with no subject on its B-roll; a set of B-roll only needs no animation.
	const facts = episodeFacts(slug, tmpRoot);
	assert.deepEqual(gate({ kind: "setup" }, { ...facts, hasProject: true }, null).filter((issue) => /subject|faces|sans figure|plans sur/.test(issue)), [], "no subject, faces or cast demanded of B-roll");
	assert.ok(!gate({ kind: "setup" }, facts, null).some((issue) => issue.includes("focus")), "every B-roll shot has its focus");
	const rueView = setView(facts, "rue");
	assert.equal(rueView.shots[0].kind, "broll");
	assert.equal(rueView.set.open, true, "the plan says « extérieur »");
	assert.equal(setView(facts, "salon").set.open, false);
	const shootRue = gate({ kind: "shoot", set: "rue" }, facts, null);
	assert.ok(!shootRue.some((issue) => issue.includes("sans animation") || issue.includes("aucun nom du cast")), "no character to animate in a B-roll-only set");
	const shootSalon = gate({ kind: "shoot", set: "salon" }, facts, null);
	assert.ok(shootSalon.some((issue) => issue.includes("sans animation")), "a set with character shots still needs its animation");

	// 4. Messages: the prepare turn explains B-roll and exteriors; a B-roll set's shoot turn animates nothing.
	const setup = setupMessage({ slug, idea: "Une rue au matin", aspect: "16:9", voice: "hugo" });
	assert.ok(setup.includes('kind "broll"') && setup.includes('kind "insert"') && setup.includes("focus"), "the prepare turn names the B-roll kinds and the focus");
	assert.ok(setup.includes("rythme") && setup.includes("un plan sur trois ou quatre") && setup.includes("transition"), "when and how much");
	assert.ok(setup.includes("extérieur") && setup.includes("rue, quartier, toit, parc, plage"), "settings may be outdoors");
	const common = { slug, k: 1, n: 2, frameCount: 120, bible: null };
	const shootStreet = shootMessage({ ...common, set: rueView.set, shots: rueView.shots });
	assert.ok(shootStreet.includes("n'appelle pas l'outil motion") && shootStreet.includes("shot.setCameraRail") && shootStreet.includes("S1 (images"), "a B-roll-only set is not animated");
	assert.ok(shootStreet.includes("plan de coupe sur la façade des maisons"));
	const salonView = setView(facts, "salon");
	const shootLiving = shootMessage({ ...common, set: salonView.set, shots: salonView.shots });
	assert.ok(shootLiving.includes("outil motion") && shootLiving.includes("frame_shot") && shootLiving.includes("plan d'insert sur le téléphone"));
	const buildStreet = buildMessage({ slug, set: rueView.set, k: 1, n: 2, shots: rueView.shots, otherNames: ["Salon"], bible: null });
	for (const word of ["builtin:overcast-field", "builtin:night-street", "stage.applyLighting", "floor: false", "fog 0,15", "bande grise", "asset_library_search", "object.duplicate"]) assert.ok(buildStreet.includes(word), `the exterior build guidance covers ${word}`);
	assert.ok(!buildStreet.includes("glow sur les écrans et les lampes") && buildStreet.includes("range 0"), "no closed-room lighting recipe for a street, a light that reaches its target");
	const buildSalon = buildMessage({ slug, set: salonView.set, k: 2, n: 2, shots: salonView.shots, otherNames: ["Rue"], bible: null });
	assert.ok(buildSalon.includes("glow sur les écrans et les lampes") && buildSalon.includes("exposure 1,2 à 1,4") && !buildSalon.includes("builtin:night-street"), "a room keeps its own recipe");
	assert.ok(reviewMessage({ slug, sets: [] }).includes("se juge sur son focus"));

	// 5. The picture judge reads a B-roll shot on its focus.
	const verdicts = { S1: { problem: "lost", confidence: 0.9, anyProblem: 0.95, readability: 1.5, focus: true }, S2: { problem: "turned_away", confidence: 0.9, anyProblem: 0.95, readability: 1.5 } };
	const judged = verdictIssues(verdicts);
	assert.ok(judged.fix[0].includes("le focus est trop petit") && judged.fix[1].includes("vu de dos"));

	// 6. Open air: judged for sky, ground, horizon, lamps; never for walls or a ceiling.
	const open = (extra = {}) => ({
		id: "set-rue", name: "Rue",
		stage: { floor: true, lighting: { preset: "overcast", sky: "#c2c7ce", hdr: "builtin:overcast-field", hdrBackground: true, fog: 0.15 }, characters: [{ id: "a", subject: "Léo", x: 3, z: 2, tint: "#2a6" }], ...extra.stage },
		shotDocument: { shots: [{ id: "S1", cameraKeys: [{ frame: 0, framing: { pos: { x: 0, y: 1.5, z: 8 } } }] }] },
		objects: [
			{ id: "g", name: "Herbe", renderer: "plane", x: 0, y: 0, z: 0, scaleX: 100, scaleY: 1, scaleZ: 100, color: "#7aa35a", material: "foliage" },
			...Array.from({ length: 16 }, (_, i) => ({ id: `o${i}`, renderer: "asset", x: -30 + i * 4, y: 0, z: i % 2 ? 30 : -25 })),
			...(extra.objects ?? []),
		],
	});
	assert.equal(isOpenAir(open(), {}), true, "an overcast look with an HDR sky is open air");
	assert.equal(isOpenAir(open(), { open: false }), false, "the plan's word wins");
	assert.equal(declaredOpenAir({ environment: "Un toit-terrasse en extérieur, la nuit" }), true);
	assert.equal(declaredOpenAir({ environment: "Un salon intérieur" }), false);
	assert.equal(declaredOpenAir({ environment: "Un salon" }), null);
	const good = assessSet(open(), [], { open: true });
	assert.equal(good.openAir, true);
	assert.deepEqual(good.issues, [], `a sky, a 100 m ground, haze and a backdrop pass with no wall and no ceiling: ${good.issues.join(" | ")}`);

	const noSky = open({ stage: { lighting: { preset: "studio", sky: null, hdr: null, fog: 0.15 } } });
	assert.ok(assessSet(noSky, [], { open: true }).issues.some((issue) => issue.includes("pas de ciel")));
	const studioSky = open({ stage: { lighting: { preset: "day", sky: "#bcd2e8", hdr: "builtin:studio-softbox", hdrBackground: true, fog: 0.15 } } });
	assert.ok(assessSet(studioSky, [], { open: true }).issues.some((issue) => issue.includes("ciel de studio")));
	const small = open();
	small.objects[0] = { ...small.objects[0], scaleX: 12, scaleZ: 12 };
	const smallIssues = assessSet(small, [], { open: true }).issues;
	assert.ok(smallIssues.some((issue) => issue.includes("le sol ne fait que 12 × 12 m")), "a ground too small for the shots");
	assert.ok(smallIssues.some((issue) => issue.includes("bord du sol")), "a camera 8 m from the edge shows it");
	// a ground laid in pieces (road, pavement, lawn: lkh5cDooI4U) is judged on all of them, not on the biggest alone
	const pieces = open();
	pieces.objects[0] = { ...pieces.objects[0], renderer: "cube", scaleX: 140, scaleY: 0.04, scaleZ: 45, z: 22.5 };
	pieces.objects.splice(1, 0, { id: "g2", name: "Pelouse", renderer: "cube", x: 0, y: 0, z: -22.5, scaleX: 140, scaleY: 0.04, scaleZ: 45, color: "#5f8a46", material: "carpet" });
	pieces.shotDocument.shots[0].cameraKeys.push({ frame: 40, framing: { pos: { x: 0, y: 1.5, z: 6 } } });
	assert.ok(!assessSet(pieces, [], { open: true }).issues.some((issue) => issue.includes("bord du sol")), "a camera on the seam of two ground pieces is far from the edge");
	pieces.objects.splice(1, 1);
	const seam = assessSet(pieces, [], { open: true }).issues.find((issue) => issue.includes("bord du sol"));
	assert.ok(seam && seam.split("la caméra de S1").length === 2, `a camera with two keys is named once: ${seam}`);
	const noGround = open();
	noGround.objects.shift();
	assert.ok(assessSet(noGround, [], { open: true }).issues.some((issue) => issue.includes("aucun grand sol")));
	const clayGround = open();
	clayGround.objects[0] = { ...clayGround.objects[0], color: undefined, material: "clay" };
	assert.ok(assessSet(clayGround, [], { open: true }).issues.some((issue) => issue.includes("gris d'argile")));
	const bare = open({ stage: { lighting: { preset: "day", sky: "#bcd2e8", hdr: null, hdrBackground: true, fog: 0 } } });
	bare.objects = bare.objects.filter((o) => o.renderer !== "asset" || Math.hypot(o.x, o.z) < 20).slice(0, 1).concat(Array.from({ length: 15 }, (_, i) => ({ id: `n${i}`, renderer: "asset", x: i * 0.3, y: 0, z: 1 })));
	bare.objects[0] = { ...bare.objects[0], scaleX: 50, scaleZ: 30 };
	assert.ok(assessSet(bare, [], { open: true }).issues.some((issue) => issue.includes("horizon reste ouvert")), "a ground edge against the sky with no haze nor backdrop");
	const night = open({ stage: { lighting: { preset: "night", sky: "#0b1426", hdr: "builtin:night-street", hdrBackground: true, fog: 0.2 } } });
	assert.ok(assessSet(night, [], { open: true }).issues.some((issue) => issue.includes("lumière(s) pratique(s)")), "a night street with no lamp");
	night.objects.push({ renderer: "light", light: { type: "point", range: 6 } }, { renderer: "light", light: { type: "point", range: 6 } });
	assert.deepEqual(assessSet(night, [], { open: true }).issues, [], "two lamps are enough");
	const walls = [{ renderer: "cube", x: 0, y: 0, z: -3, scaleX: 6, scaleY: 2.6, scaleZ: 0.2 }, { renderer: "cube", x: -3, y: 0, z: 0, scaleX: 0.2, scaleY: 2.6, scaleZ: 6 }];
	assert.equal(assessSet({ id: "s", objects: walls, stage: { lighting: { preset: "studio" } } }, []).openAir, false, "a walled studio set is not open air");
	assert.equal(isOpenAir({ stage: { lighting: { preset: "day" } } }, { wallCount: 3 }), false, "a day-lit set closed by walls stays a room unless the plan says outdoors");
	console.log("PASS verify-video-studio-p9 (B-roll and insert kinds, focus cameras, gates, exterior judgement)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
