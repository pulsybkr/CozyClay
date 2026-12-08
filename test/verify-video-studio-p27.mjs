#!/usr/bin/env node
// Video Studio actions that read without sound: the props a shot's action needs, and planning words the engine can keep.
// No Studio, no render:
//   (a) plan.mjs keeps a shot's props (short names, trimmed) as it keeps says, and refuses props that are not a list of
//       short names;
//   (b) action-props.mjs propIssues: a declared prop the shot's built set holds (by the focus.mjs name rule: "Phone"
//       for "téléphone", "Carton" for "cartons") says nothing; one it lacks gives the line with the shot, the prop and
//       the set; a shot without props, a set not built yet say nothing; the three project shapes; one set only;
//   (c) the planning and staging texts (director's turns, both manuals, the skill, both video_plan descriptions) promise
//       no finger gesture, and ask for arm's reach, the key moment early, the object aimed at by name, the motion grid,
//       an impossible action said before the shot, and props.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { propIssues } from "../bin/video-studio/action-props.mjs";
import { buildMessage, setupMessage, shootMessage } from "../bin/video-studio/director-messages.mjs";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";

let failures = 0;
const expect = (name, condition, detail = "") => { console.log(`${condition ? "PASS" : "FAIL"} ${name}${condition ? "" : ` — ${detail}`}`); if (!condition) failures += 1; };

// --- (a) the plan ------------------------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), "p27-"));
const plan = (slug, shots) => {
	mkdirSync(join(root, "episodes", slug), { recursive: true });
	writeFileSync(join(root, "episodes", slug, "episode.json"), JSON.stringify({ slug, fps: 24, aspect: "9:16", shots, edit: shots.map((s, i) => ({ at: `s:${i * 2}`, shot: s.id })) }));
	return planEpisode({ slug, rootDir: root }).timeline;
};
const kept = plan("kept", [{ id: "S1", set: "salon", subject: "Noé", action: "tient son téléphone devant lui", props: ["téléphone", " carton "] }, { id: "S2", set: "salon", subject: "Noé" }]);
expect("video_plan keeps a shot's props (trimmed), as it keeps says", JSON.stringify(kept.shots[0].props) === JSON.stringify(["téléphone", "carton"]) && !("props" in kept.shots[1]), JSON.stringify(kept.shots));
const refused = (props) => { try { plan(`bad-${Math.random().toString(36).slice(2, 8)}`, [{ id: "S1", set: "salon", subject: "Noé", props }]); return null; } catch (error) { return error.message; } };
for (const [label, props] of [["a string", "téléphone"], ["a number in the list", [42]], ["an empty name", [""]], ["a 41-character name", ["x".repeat(41)]], ["seven names", ["a1", "b2", "c3", "d4", "e5", "f6", "g7"]], ["an object", { Noé: "téléphone" }]]) {
	const message = refused(props);
	expect(`props refused: ${label}`, Boolean(message) && message.includes("S1") && message.includes("props"), String(message));
}
expect("an empty props list plans with no props", !("props" in plan("empty", [{ id: "S1", set: "salon", subject: "Noé", props: [] }]).shots[0]));

// --- (b) propIssues -----------------------------------------------------------------------------------------------------
const object = (name, extra = {}) => ({ id: `o-${name}`, name, renderer: "asset", x: 0, y: 0, z: 0, scaleX: 0.2, scaleY: 0.2, scaleZ: 0.2, ...extra });
const timeline = {
	sets: { salon: { name: "Salon" }, rue: { name: "Rue" } },
	shots: [
		{ id: "S20", set: "salon", subject: "Noé", props: ["téléphone"] },
		{ id: "S14", set: "salon", subject: "Noé", props: ["cartons"] },
		{ id: "S3", set: "salon", subject: "Noé" },
		{ id: "S8", set: "rue", subject: "Noé", props: ["parapluie"] },
	],
};
const salon = (objects) => ({ id: "set-salon", name: "Salon", objects });
const full = [salon([object("Phone"), object("Carton"), object("Canapé", { scaleX: 2 })])];
expect("props the set holds, by an approaching name (Phone, Carton): nothing (the unbuilt set says nothing)", propIssues(timeline, full).length === 0, JSON.stringify(propIssues(timeline, full)));
const bare = [salon([object("Carton"), object("Canapé")])];
const lines = propIssues(timeline, bare);
expect("a prop the set lacks: one line with the shot, the prop and the set", lines.length === 1 && lines[0].startsWith("S20 : ") && lines[0].includes("« téléphone »") && lines[0].includes("« Salon »") && lines[0].includes("hold"), JSON.stringify(lines));
expect("a hidden object does not count", propIssues(timeline, [salon([object("Phone", { hidden: true }), object("Carton")])]).length === 1);
expect("the three project shapes give the same lines", [{ scenesDocument: { scenes: bare } }, { scenes: { scenes: bare } }].every((project) => JSON.stringify(propIssues(timeline, project)) === JSON.stringify(lines)));
const both = [...bare, { id: "set-rue", name: "Rue", objects: [object("Lampadaire")] }];
expect("set: only that set's shots", propIssues(timeline, both).length === 2 && propIssues(timeline, both, { set: "rue" }).length === 1 && propIssues(timeline, both, { set: "rue" })[0].startsWith("S8 : "), JSON.stringify(propIssues(timeline, both)));
expect("no shot with props: nothing", propIssues({ sets: timeline.sets, shots: [timeline.shots[2]] }, bare).length === 0);

// --- (c) the texts ------------------------------------------------------------------------------------------------------
const set = { name: "Salon", sceneId: "set-salon", environment: "un salon", cast: "Noé", light: "chaude" };
const shots = [{ id: "S1", start: 0, end: 47, size: "MS", view: "front", subject: "Noé", action: "tient son téléphone devant lui, assis sur le canapé", props: ["téléphone"] }];
const setup = setupMessage({ slug: "x", idea: "une idée", aspect: "9:16", voice: "hugo" });
const build = buildMessage({ slug: "x", set, k: 1, n: 1, shots, otherNames: [], bible: null });
const shoot = shootMessage({ slug: "x", set, k: 1, n: 1, shots, frameCount: 48, bible: null });
const manuals = { agent: videoManual({ surface: "agent" }), mcp: videoManual({ surface: "mcp" }) };
const skill = readFileSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md", "utf8");
const directing = readFileSync("plugins/cozyclay/skills/cozyclay-video/references/directing-3d.md", "utf8");
const describe = {
	agent: createVideoStudioAgentTools({ rootDir: root }).find((t) => t.name === "video_plan").description,
	mcp: createToolHandlers({}).find((t) => t.name === "video_plan").description,
};
// Hand poses (G3: open, relaxed, fist, point) are now supported and documented; fine finger manipulation stays excluded.
const texts = { setup, build, shoot, "agent manual": manuals.agent, "mcp manual": manuals.mcp, skill, directing, "agent video_plan": describe.agent, "mcp video_plan": describe.mcp };
for (const [name, text] of Object.entries(texts)) {
	// Never suggest fine finger gestures as a supported action without an explicit negation.
	const stripped = text.replace(/no fine finger manipulation[^.;]*/gi, "").replace(/un geste fin des doigts[^.;]*/gi, "");
	expect(`${name}: no fine finger manipulation promised`, !/\b(pinch(?:es|ing)?|leaf(?:s|ing)? through|type on|typing on)\b/i.test(stripped), stripped);
}
expect("the hand poses (relaxed, open, fist, point) are documented in setup and both manuals", setup.includes("La main a quatre poses : relâchée, ouverte, en poing") && setup.includes("pointer") && Object.values(manuals).every((m) => m.includes("The hand has four poses: relaxed, open, fist") && m.includes("point")));
expect("fine finger manipulation is explicitly ruled out in setup, manuals, skill, and directing", setup.includes("geste fin des doigts") && Object.values(manuals).every((m) => m.includes("no fine finger manipulation")) && skill.includes("no fine finger manipulation") && directing.includes("no fine finger manipulation"));
expect("setup: one action read in silhouette, a named seat, props", setup.includes("lisible en silhouette") && setup.includes("pas une intention") && setup.includes("s'asseoir seulement sur un siège du décor, nommé") && setup.includes('props: ["téléphone"]'));
expect("build: the shot's props shown, arm's reach toward the camera", build.includes("[accessoires : téléphone]") && build.includes("moins de 0,5 m entre l'épaule et l'objet") && build.includes("tournés vers la caméra du plan"));
expect("shoot: reach, target by name, key moment early and held, no torso bend", shoot.includes("moins de 0,5 m entre l'épaule et l'objet") && shoot.includes("Vise l'objet par son nom") && shoot.includes("premier tiers du plan, puis tient jusqu'à la fin") && shoot.includes("Ne compense jamais une distance par une flexion du buste"));
expect("shoot: the grid of the action shots before passing them", shoot.includes('video_motion_grid { slug: "x", shots: ["S1"] }') && shoot.includes("sort du cadre"));
expect("shoot: an impossible action is said before shooting, with the nearest one", shoot.includes("se signale avant de tourner, pas après") && shoot.includes("« montre de la main ouverte »"));
for (const [surface, manual] of Object.entries(manuals)) {
	expect(`${surface} manual: reach, key moment, target by name, grid, props`, manual.includes("under 0.5 m from shoulder to object") && manual.includes("first third of the shot") && manual.includes("Aim at the object by its name") && /video_motion_grid[^.]*before passing it[^.]*leaves the frame/.test(manual) && manual.includes('props: ["phone"]'));
}
expect("skill: reach, key moment, target by name, grid, props", skill.includes("under 0.5 m from shoulder to object") && skill.includes("first third of the shot") && skill.includes("Aim at the object by its name") && skill.includes("`video_motion_grid` before passing it") && skill.includes('`shots[].props: ["phone"]`'));
for (const [surface, text] of Object.entries(describe)) expect(`${surface} video_plan description names props`, text.includes('shots[].props: ["phone"]'), text);

console.log(failures ? `\n${failures} failure(s)` : "\nall p27 checks pass");
process.exit(failures ? 1 : 0);
