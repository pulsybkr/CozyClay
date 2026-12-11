#!/usr/bin/env node
// p82 (lot C1, docs/notes/audit-causalite-etats-2026-12-11.md): a change the story tells is shown by the object that
// changes. The five rules (an object changes on screen; the after state appears on the shot that shows it, never dressed
// before its cause; an insert on a screen carries a screen overlay; a worn accessory rides the body; the gesture stands in
// only when no object or engine verb can show the action) reach the MCP manual, the agent manual, the cozyclay-video
// skill, the director's messages and the video_plan / motion descriptions; the motion manual's examples of tip, launch,
// hide / show, { joint, of } and ride compile with the lowvis compile tool and do what they say. Text and engine only.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { videoManual } from "../bin/video-studio/manual.mjs";
import { setupMessage, shootMessage } from "../bin/video-studio/director-messages.mjs";
import { fxDirection } from "../bin/video-studio/video-cues.mjs";
import { videoStudioTools } from "../mcp/video-studio.mjs";
import { videoMotionTools } from "../mcp/video-studio-motion.mjs";
import { createVideoStudioAgentTools } from "../bin/agent/video-studio-tools.mjs";
import { specFormat, systemPrompt } from "../src/lowvis/pi/prompt.mjs";
import { createCompileTool } from "../src/lowvis/pi/compile-tool.mjs";
import { INDEX as J, JOINT_COUNT } from "../src/lowvis/rig17.js";

const plain = (text) => text.replace(/`/g, "");
// the five rules, as each English surface words them (the skill in Markdown, backticks dropped)
const RULES = {
	a: /every change the narration tells has an object that changes (on screen|in the picture): held, put down, handed over, thrown \(launch\), tipped \(tip[^)]*\), hidden or shown \(hide \/ show/i,
	b: /The after state \([^)]*puddle[^)]*\) is never dressed into the set before its cause: it appears on the shot that shows it, and the before state is gone there/,
	c: /An insert on a screen carries a screen overlay/,
	d: /A worn accessory \(badge, number, tie, bag\) is an object riding the body \(ride \{ joint: "Spine2", of \}\) and stays on it in the following shots/,
	e: /Show the object that changes\s+whenever an object or an engine verb can \([^)]*tip[^)]*\); only an action\s+none of them can show is said before (the shot is )?animat/,
};
const OLD = [/An action the engine cannot play is said before/i, /with the nearest one it can play/];
const skill = plain(readFileSync("plugins/cozyclay/skills/cozyclay-video/SKILL.md", "utf8"));
for (const [where, text] of [["mcp manual", videoManual({ surface: "mcp" })], ["agent manual", videoManual({ surface: "agent" })], ["skill", skill]]) {
	for (const [rule, re] of Object.entries(RULES)) assert.match(text, re, `${where}: rule ${rule}`);
	for (const re of OLD) assert.doesNotMatch(text, re, `${where}: the stand-in gesture is no longer unconditional (${re})`);
	assert.match(text, /Inserts and B-roll stay welcome: they show the change/, `${where}: shot variety kept`);
	assert.doesNotMatch(text.slice(text.search(RULES.a), text.search(RULES.a) + 900), /refus|blocking/i, `${where}: the rules are advice, no gate`);
}
assert.match(videoManual({ surface: "agent" }), /an action no object or engine verb can show is said before animating, with the nearest gesture/, "agent manual, who drives: the stand-in is conditional");
assert.match(videoManual({ surface: "mcp" }), /appears on the shot[^.]*\.[^]*shots\[\]\.appears and shots\[\]\.gone for props that enter or leave mid-scene and for a change of state/, "PRESENCE names the change of state");
assert.match(videoManual({ surface: "mcp" }), /its Examples of tip, launch, ride and hide \/ show/, "MCP step g points at the motion manual's examples");

// the director (French): the plan step carries the five rules, the shoot step the conditional stand-in, fx do not replace a change
const setup = setupMessage({ slug: "x", idea: "une idée", aspect: "9:16", voice: "hugo" });
for (const re of [/Cause → effet visible : chaque changement que dit la narration a un objet qui change à l'écran/, /L'état « après » \([^)]*\) n'est jamais posé au décor avant sa cause : déclare-le avec appears au plan qui le montre, et l'état « avant » avec gone/, /Un insert sur un écran porte un calque screen/, /Un accessoire porté \([^)]*\) est un objet attaché au corps \(ride \{ joint \}\) et le reste dans les plans suivants/]) assert.match(setup, re, `director plan step: ${re}`);
const shoot = shootMessage({ slug: "x", set: { name: "Salle", sceneId: "set-a" }, k: 1, n: 1, shots: [{ id: "S1", start: 0, end: 47, subject: "Lina", action: "renverse le gobelet" }], frameCount: 48 });
assert.match(shoot, /Montre l'objet qui change dès qu'un objet ou un verbe du moteur le peut[^.]*\. Seule une action qu'aucun d'eux ne peut montrer se signale avant de tourner/);
assert.match(shoot, /basculer un objet \(tip : porte, gobelet, couvercle\)/, "the director's list of what the engine plays names tip");
assert.match(fxDirection(), /Une particule ou un effet accompagne un changement, il ne le remplace pas/);

// the tool descriptions: video_plan on both surfaces, video_animate_shot (MCP motion), the Studio motion tool
const meta = (name, def) => ({ name, ...def });
const mcpPlan = videoStudioTools({ tool: meta, text: (v) => v }).find((t) => t.name === "video_plan").description;
const agentPlan = createVideoStudioAgentTools({ rootDir: mkdtempSync(join(tmpdir(), "cozyclay-p82-")) }).find((t) => t.name === "video_plan").description;
for (const [where, d] of [["MCP video_plan", mcpPlan], ["agent video_plan", agentPlan]]) {
	assert.match(d, /Every change the narration tells has an object that changes on screen \(held, put down, handed over, launch, tip, hide\/show\)/, `${where}: rule a`);
	assert.match(d, /the after object \(puddle, broken, open\) appears on the shot that shows it, never dressed before its cause, the before one is gone/, `${where}: rule b`);
	assert.match(d, /an insert on a screen carries a screen overlay/, `${where}: rule c`);
	assert.match(d, /rides the body \(ride \{ joint \}\) in the following shots/, `${where}: rule d`);
}
assert.match(videoMotionTools({ tool: meta, text: (v) => v }).find((t) => t.name === "video_animate_shot").description, /Show a change with the object that changes \(tip [^)]*launch[^)]*hide\/show[^)]*ride \{ joint, of \}[^)]*motion_manual's Examples\), not with a gesture alone/);
assert.match(readFileSync("bin/agent/motion-door.mjs", "utf8"), /A change the story tells is shown by the object that changes: name it in request/);

// the motion manual's examples: in the SPEC text of every variant, on the scene they name, and they compile and play
const SCENE = {
	frames: 60,
	characters: [{ id: "a", at: [0, 0], heading: 0 }, { id: "b", at: [0.55, 0], heading: 0 }],
	props: [{ id: "table", size: [0.9, 0.75, 0.6], at: [0, 0.375, 0.6] }, ...[
		["door", [0.9, 2, 0.05], [1.5, 1, 1.5]], ["cup", [0.08, 0.1, 0.08], [0.25, 0.8, 0.45]], ["lid", [0.32, 0.22, 0.01], [-0.2, 0.86, 0.75]],
		["ball", [0.08, 0.08, 0.08], [-0.21, 0.79, 0.09]], ["vase", [0.12, 0.25, 0.12], [-0.3, 0.875, 0.45]], ["shards", [0.2, 0.03, 0.2], [-0.3, 0.765, 0.45]],
		["bib", [0.2, 0.2, 0.01], [0.55, 1.2, 0.2]],
	].map(([id, size, at]) => ({ id, size, at, moves: true }))],
};
const spec = specFormat(), block = spec.slice(spec.indexOf("\nExamples: "));
assert.ok(block.length > 1 && block.length < 2000, "the SPEC text ends with its examples, short");
const flat = block.replace(/\s+/g, " ");
assert.ok(flat.includes("a at [0, 0] and b at [0.55, 0], heading 0"), "the examples name their characters");
for (const p of SCENE.props) assert.ok(flat.includes(`${p.id} [${p.size.join(", ")}] at [${p.at.join(", ")}]`), `the examples name ${p.id} as the test's scene has it`);
for (const v of ["studio", "base", "lean"]) assert.ok(systemPrompt(v).includes(block.trim().split("\n")[0]), `${v}: the examples reach the writer's manual`);
/** Every `<id>: [[...]]` of the examples, merged by id and ordered by frame, as a spec. */
function examples(text) {
	const out = {}, re = /(\w+): \[\[/g;
	for (let m; (m = re.exec(text));) {
		let i = m.index + m[0].length - 2, depth = 0, j = i;
		for (; j < text.length; j++) if (text[j] === "[") depth++; else if (text[j] === "]" && --depth === 0) break;
		(out[m[1]] ??= []).push(...JSON.parse(text.slice(i, j + 1).replace(/([{,]\s*)(\w+):/g, '$1"$2":')));
	}
	for (const acts of Object.values(out)) acts.sort((x, y) => x[0] - y[0]);
	return out;
}
const ex = examples(block);
assert.deepEqual(Object.keys(ex).sort(), ["a", "ball", "bib", "cup", "door", "lid", "shards", "vase"], "one example per verb: tip x3, launch, hide/show, { joint, of }, ride");
for (const [id, verb] of [["door", "tip"], ["cup", "tip"], ["lid", "tip"], ["ball", "launch"], ["vase", "hide"], ["shards", "show"], ["bib", "ride"]]) assert.ok(ex[id].some((k) => k[1] === verb), `${id}: ${verb}`);
const out = mkdtempSync(join(tmpdir(), "cozyclay-p82-motion-"));
try {
	const tool = createCompileTool({ name: "p82", outDir: out, clipFile: join(out, "clip.json"), variant: "studio" });
	const r = tool.call({ scene: SCENE, spec: ex });
	assert.equal(r.status, "ok", `the examples compile: ${r.error ?? ""}`);
	assert.doesNotMatch(r.text, /off its target|riding the drawn body|engine error/, "no hand off its target, no prop off the body");
	const clip = JSON.parse(readFileSync(join(out, "clip.json"), "utf8")), prop = (id) => clip.props.find((p) => p.id === id), F = clip.frameCount;
	const turned = (id) => 2 * Math.acos(Math.min(1, Math.abs(prop(id).quat.slice(-4)[3]))) * 180 / Math.PI;
	// tipped 90 deg about its hinge or edge: the door swung toward the characters, the cup on its side, the lid shut toward a
	const lands = { door: [1.05, 1, 1.05], cup: [0.34, 0.79, 0.45], lid: [-0.2, 0.75, 0.64] };
	for (const [id, end] of Object.entries(lands)) {
		const c = prop(id).pos.slice((F - 1) * 3, F * 3);
		assert.ok(Math.abs(turned(id) - 90) < 1 && c.every((v, k) => Math.abs(v - end[k]) < 0.01), `${id} tipped 90 deg to [${end}] (${turned(id).toFixed(1)} deg, [${c.map((v) => v?.toFixed(2))}])`);
	}
	const ball = prop("ball").pos, at = (f) => ball.slice(f * 3, f * 3 + 3);
	assert.ok(at(F - 1)[2] - at(24)[2] > 1 && at(F - 1)[1] < 0.2, `the ball flew off and came down (${at(F - 1).map((v) => v.toFixed(2))})`);
	assert.deepEqual([prop("vase").shown[39], prop("vase").shown[40], prop("shards").shown[0], prop("shards").shown[39], prop("shards").shown[40]], [1, 0, 0, 0, 1], "vase and shards swap on frame 40");
	const joint = (id, f, j) => { const c = clip.characters.find((ch) => ch.id === id), i = (f * JOINT_COUNT + j) * 3; return c.pos.slice(i, i + 3); };
	const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
	assert.ok(d(joint("a", 30, J.LeftHand), joint("b", 30, J.RightArm)) < 0.15, "a's left hand on b's right shoulder");
	for (const f of [0, 30, F - 1]) assert.ok(d(prop("bib").pos.slice(f * 3, f * 3 + 3), joint("b", f, J.Spine2)) < 0.2, `the bib rides b's chest (f${f})`);
	// a tip or move that would place its prop nowhere is refused by name, never an ok clip with the prop lost
	for (const [act, why] of [[[20, "tip", { pivot: [1.05, 1], axis: [0, 1, 0], deg: 90 }], /door tip at frame 20: pivot wants/], [[20, "tip", { pivot: [1.05, 1, 1.5], axis: [0, 0, 0], deg: 90 }], /door tip at frame 20: axis wants/], [[20, "move", { to: [1, 1] }], /door move at frame 20: to wants/]]) {
		const refused = tool.call({ scene: SCENE, spec: { door: [act] } });
		assert.notEqual(refused.status, "ok", `${JSON.stringify(act)} is refused`);
		assert.match(`${refused.error ?? ""} ${refused.text ?? ""}`, why);
	}
} finally { rmSync(out, { recursive: true, force: true }); }

console.log("verify-video-studio-p82: ok (five rules on every surface, conditional stand-in gesture, motion examples compile and play)");
