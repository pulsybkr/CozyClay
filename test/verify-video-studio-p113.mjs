#!/usr/bin/env node
// Lot V2: video_manual { step } and the `remind` the main tools end their answer with.
import assert from "node:assert/strict";
import { MANUAL_STEPS, videoManual } from "../bin/video-studio/manual.mjs";
import { remindFor, withRemind, withRemindText, remindingTool, remindingAgentTools } from "../bin/video-studio/reminders.mjs";
import { createVideoManualTool } from "../bin/agent/video-manual-tool.mjs";

const TOOLS = { plan: "video_plan", cast: "video_cast", checks: "video_storyboard", sound: "video_sfx", render: "video_render_clips" };
for (const surface of ["agent", "mcp"]) {
	const full = videoManual({ surface });
	assert.match(full.split("\n")[0], /video_manual \{ step:/, "the full manual starts with the step line");
	for (const step of Object.keys(MANUAL_STEPS)) {
		const part = videoManual({ surface, step });
		assert.ok(part.length < full.length / 2, `${surface}/${step} shorter than the full manual (${part.length} vs ${full.length})`);
		for (const line of part.split("\n").slice(1)) assert.ok(full.includes(line), `${step} line comes from the full manual`);
		if (TOOLS[step]) assert.ok(part.includes(TOOLS[step]), `${surface}/${step} names ${TOOLS[step]}`);
	}
	assert.ok(videoManual({ surface, step: "set" }).includes(surface === "mcp" ? "video_dress_set" : "verify_result"));
	assert.ok(videoManual({ surface, step: "motion" }).includes(surface === "mcp" ? "video_animate_shot" : "frame_shot"));
	const unknown = videoManual({ surface, step: "nope" });
	for (const step of Object.keys(MANUAL_STEPS)) assert.ok(unknown.includes(step));
	assert.ok(unknown.length < 400);
	assert.equal(videoManual({ surface, step: "" }), full);
}
// Agent surface: the tool takes step.
const tool = createVideoManualTool({ fn: (name, d, props, req, handler) => ({ name, props, handler }) });
assert.ok(tool.props.step);
assert.equal((await tool.handler({ step: "cast" })).manual, videoManual({ surface: "agent", step: "cast" }));
assert.equal((await tool.handler({})).manual, videoManual({ surface: "agent" }));

// Reminders.
const names = ["video_plan", "video_cast", "video_dress_set", "video_animate_shot", "video_check_shots", "video_sfx", "video_render_clips", "video_master"];
for (const n of names) {
	const r = remindFor(n);
	assert.ok(r && r.length < 400 && /video_manual \{ step: "[a-z]+" \}/.test(r), `${n} remind`);
	assert.ok(Object.keys(MANUAL_STEPS).includes(r.match(/step: "([a-z]+)"/)[1]));
}
assert.equal(remindFor("video_stills"), null);
assert.match(remindFor("video_plan"), /faces/);
assert.match(remindFor("video_check_shots"), /Zero fixes/);
assert.match(remindFor("video_render_clips"), /video_subtitles/);
assert.ok(withRemind("video_plan", { ok: true }).remind);
assert.equal(withRemind("video_plan", { ok: false }).remind, undefined);
assert.equal(withRemind("video_stills", { ok: true }).remind, undefined);
const text = (s) => ({ content: [{ type: "text", text: s }] });
const registered = {};
const wrapped = remindingTool((name, cfg, handler) => { registered[name] = handler; });
wrapped("video_master", {}, async () => text(JSON.stringify({ ok: true, file: "x.mp4" })));
wrapped("video_check_shots", {}, async () => ({ ...text("check failed"), isError: true }));
wrapped("video_stills", {}, async () => text(JSON.stringify({ ok: true })));
assert.ok(JSON.parse((await registered.video_master()).content[0].text).remind);
assert.equal(JSON.parse((await registered.video_master()).content[0].text).file, "x.mp4");
assert.equal((await registered.video_check_shots()).content[0].text, "check failed");
assert.equal(JSON.parse((await registered.video_stills()).content[0].text).remind, undefined);
assert.deepEqual(withRemindText("video_plan", text("not json")), text("not json"));
const agent = remindingAgentTools([{ name: "video_sfx", handler: async () => ({ ok: true }) }, { name: "video_stills", handler: async () => ({ ok: true }) }]);
assert.ok((await agent[0].handler()).remind);
assert.equal((await agent[1].handler()).remind, undefined);
console.log("video-studio-p113 OK");
