// Reminders (lot V2): the manual is read once and forgotten after a few hundred calls, so each main video tool ends its
// successful answer with a short `remind`: what not to forget at this step and the next tool. Both surfaces (the MCP
// server and the Studio agent) wrap their tools with the helpers below; the text lives only here.
const REMINDERS = {
	video_plan: ["plan", "Faces (shots[].faces) on every spoken line; a close shot for each strong line; camera moves (zoom, push-in); an fx on the key moment; one shot with both characters; a cutaway for a group reaction. Next: video_cast."],
	video_cast: ["cast", "Check each portrait before going on; characters carry their cast name (subject). Next: video_sync_scene, then video_dress_set set by set."],
	video_dress_set: ["set", "Walls on every seen side, enough objects, light exposure 1.2+, ambient 0.4+; floor top at y=0. Next: video_shot_scene then video_animate_shot."],
	video_animate_shot: ["motion", "Hands on the named object, face toward the camera, vary poses (sit, lean, not always standing); no crossed arms. Phone, sheet, bag: hold with grip (phone.ear, phone.front, paper.read, bag.hand...); a hand-over: give {prop, to}. Next: video_check_shots."],
	video_check_shots: ["checks", "Zero fixes left before rendering; look at video_storyboard across all cuts. Next: video_sfx, then video_render_clips."],
	video_sfx: ["sound", "A sound on every gesture that matters (read warnings); generate the ones the library lacks (a prompt in sound.clips); run video_mixcheck. Next: video_render_clips."],
	video_render_clips: ["render", "All shots in one call; then video_subtitles, then video_master (check video_job_status)."],
	video_master: ["render", "Watch the final cut: captions, levels, tail. Then video_journal."],
};
const clip = (t) => (t.length < 400 ? t : t.slice(0, 399));

/** The reminder text for a tool, or null. */
export function remindFor(name) {
	const entry = REMINDERS[name];
	return entry ? clip(`${entry[1]} Detail: video_manual { step: "${entry[0]}" }.`) : null;
}

/** An object answer plus `remind` (a successful, plain object answer of a tool that has one). */
export function withRemind(name, result) {
	const remind = remindFor(name);
	if (!remind || !result || typeof result !== "object" || Array.isArray(result) || result.ok === false || result.isError) return result;
	return { ...result, remind };
}

/** An MCP text answer ({ content: [{ type: "text", text: "<json>" }] }) plus `remind` when it is a successful JSON object. */
export function withRemindText(name, result) {
	const remind = remindFor(name);
	const part = result?.content?.[0];
	if (!remind || result.isError || part?.type !== "text") return result;
	try {
		const body = JSON.parse(part.text);
		if (!body || typeof body !== "object" || Array.isArray(body) || body.ok === false) return result;
		return { ...result, content: [{ ...part, text: JSON.stringify({ ...body, remind }, null, 2) }, ...result.content.slice(1)] };
	} catch { return result; }
}

/** The MCP `tool` registrar, wrapping each handler so its successful answer carries the reminder. */
export const remindingTool = (tool) => (name, config, handler) => tool(name, config, async (...args) => withRemindText(name, await handler(...args)));

/** The agent's tool list, each handler of a tool with a reminder wrapped likewise. */
export const remindingAgentTools = (tools) => tools.map((t) => (remindFor(t.name) ? { ...t, handler: async (...args) => withRemind(t.name, await t.handler(...args)) } : t));
