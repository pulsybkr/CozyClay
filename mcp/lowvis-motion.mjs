// The Studio agent's motion engine (lowvis), offered to MCP clients.
//
// In the Studio, the Agent panel's `motion` tool hands the request to a second model (the motion writer) that writes a
// lowvis scene and spec, compiles them with a deterministic engine, reads the measures and contact sheets and installs
// the take. MCP only had the old engine (motion.compile). These tools give an MCP client the same loop, the client
// being the writer:
//   motion_manual  -> the writer's manual (spec language, rules)
//   motion_scene   -> the open scene as a lowvis scene (the ids the writer must use)
//   motion_compile -> compile scene + spec, answer the engine's rows and contact sheets (works without an editor)
//   motion_install -> install the last compiled motion on the cast, through the editor's own commands
// The engine, the scene reader and the install are CozyClay's own (src/lowvis); nothing here re-implements them.
import { mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { BODY_INSIDE_MM, HAND_MISS_MM, TRUNK_HINGE_DEG } from "../bin/video-studio/motion-gate.mjs";

// The Studio motion tool's variant (bin/agent/motion-run.mjs): its rows (a hand off its target, inside, the reach
// assist's hinge, to the drawn), the props' drawn parts, the bodies' scale and tint. Its manual is told to an MCP client
// without what only the Studio's writer has (the request's marked texts, edit, the report call): mcpManual.
const VARIANT = "studio";
/** What an MCP client is told on top of the motion writer's manual: the rules of an episode shot (video_animate_shot). */
const EPISODE = `\n\nEPISODE SHOTS (video_shot_scene, video_animate_shot)
video_shot_scene gives a shot's scene: the set's objects as props, with the parts the Studio draws. Each video_animate_shot call sends the whole spec (and the scene when you change it).
- An action on an object aims at the object by its id: a hand target {on: "<prop id>", at?} or {prop: "<prop id>"}, sit {on}, hold, carry, place. A point in the body frame is a mime: nothing is under the hand.
- Stand the character within arm's reach of the object before the gesture (its at in the scene, or a walk that ends first): on clear floor a standing idle character auto-steps toward a target that would bend the trunk past 30 deg, otherwise the engine bends the trunk.
- Hand poses: in pose, hand: { L?, R?: "open" | "relaxed" | "fist" | "point" } sets the visible figure's hand pose (default: fist while holding, relaxed when free).
- Sit with sit {on: "<prop id>"}; add height where the seat is lower than the prop's top (a sofa drawn as one box).
- hold, carry and place move a prop that is an object of the set; a prop added to the scene alone is not drawn.
- An object in a hand: hold { prop, hand: "R" | "L" | "both" } (it follows the hand and settles on the visible hand), release to let go; never ride { joint: <a hand> }: its fixed place in the hand's frame turns with the wrist and the object floats off the hand (refused). A ride on the body (Spine2, Hips, Head...) must touch it, a backpack or a sign on the back: an object riding more than 50 mm off the body floats in the air (refused); a pile in front of the chest is carried, carry { prop } or hold { prop, hand: "both" }. An object held at the end of a shot stays in that hand in the next shots of the same set without repeating the hold (video_shot_scene's heldFromBefore names it; video_animate_shot adds the hold from frame 0, the hand starting where it was, and says so in carried); release to let go. A shot animated again does not redo the shots after it.
- Object visibility (hide / show) carries over to following shots of the same set that do not name the object (inserts included) until another shot explicitly names or shows it.
- To carry a box or bulky prop, prefer hold { prop, hand: "both" } on its sides over carry (carry spreads the hands to the full outer bounding box, flaps included); orient a held object with aim so its front/screen faces where it should.
- Reach the key moment (the contact, the seat, the grip) within the first third of the shot, then hold it to the end.
- Read the answer's lines (hand off its target, inside, assist hinge, to the drawn) and fix the spec before moving on.
- A character moved (its at, a walk, a lean) leaves the shot's camera where it was: when the answer has a camera line, call video_frame_shot { slug, shotId } to frame the camera on the whole shot (it keeps the plan's size, view and move).
- Not installed, with what to change: a hand aimed at an object that ends more than ${HAND_MISS_MM} mm from its target, a body more than ${BODY_INSIDE_MM} mm inside a prop, a trunk bent more than ${TRUNK_HINGE_DEG}° by the reach assist (without a bow asked), a moved prop the set lacks, a prop riding a hand. accept: true installs it all the same: only for a case you mean.`;
/** The motion writer's manual for an MCP client: the Studio's, less what only its writer has, plus EPISODE. */
const mcpManual = text => `${text
	.replace(/\n\nTHE REQUEST\n[^\n]*/, "")
	.replace(/ To change actions or scene entries send edit, not spec:.*?frames: n sets the length\./s, "")
	.replace("the one gate is the report's (its field says when it is taken).", "on an episode shot the one gate is video_animate_shot's (EPISODE SHOTS).")
	.replace("name it in missing.", "name it in the Missing line.")
	.replace("3. Then send report, missing and install with your last call (the tool says what each is).", "3. Then report in 2 or 3 sentences in the user's language, and end with one line:\nMissing: <what the engine could not express, or none>")}${EPISODE}`;
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const parsed = (v) => {
	if (typeof v !== "string") return v;
	try { return JSON.parse(v); } catch { throw new Error("scene and spec must be JSON objects (or JSON text)"); }
};

export const LOWVIS_TOOL_ANNOTATIONS = Object.freeze({
	motion_manual: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	motion_scene: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	motion_compile: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
	motion_install: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
});
export const LOWVIS_LIVE_TOOLS = ["motion_scene", "motion_install"];

/**
 * lowvisMotionTools(deps) -> tool definitions for the registry (tool-handlers.mjs `tool` shape).
 * deps: { tool, text, hub() (the live hub or null), workspace() (the call's workspace handle), memoryDescribe()
 * ({ characters, objects } of the in-memory scene), runAction(action, args) (one editor command, throws on refusal),
 * noLiveEditor(message) }.
 */
export function lowvisMotionTools({ tool, text, hub, workspace, memoryDescribe, runAction, noLiveEditor }) {
	// One writer session per server session: the compile tool keeps the last scene and spec, so a call may send only
	// what changed; the scene ids of the last motion_scene map lowvis ids back to Studio ids for the install.
	const session = { compile: null, name: null, ids: null, last: null };
	const engine = async () => {
		const [{ createCompileTool }, { systemPrompt }, { figureOf, lookBody }, { studioScene }, { installClip }] = await Promise.all([
			import("../src/lowvis/pi/compile-tool.mjs"),
			import("../src/lowvis/pi/prompt.mjs"),
			import("../src/lowvis/studio/figure.js"),
			import("../src/lowvis/studio/scene.js"),
			import("../src/lowvis/studio/install.js"),
		]);
		return { createCompileTool, systemPrompt, figureOf, lookBody, studioScene, installClip };
	};
	const describe = async () => {
		const live = hub();
		if (live?.connected) return { read: await live.command("describe", { parts: true }, workspace()), live: true };
		return { read: memoryDescribe(), live: false };
	};
	const freshSession = (lib) => {
		session.name = `mcp-${new Date().toISOString().replace(/[-:T.Z]/g, "").slice(0, 14)}-${randomBytes(2).toString("hex")}`;
		const outDir = join(tmpdir(), "cozyclay-mcp-motion", session.name);
		mkdirSync(outDir, { recursive: true });
		session.clipFile = join(outDir, "clip.json");
		// the drawn shapes motion_scene read (null without it: a scene's own parts stand)
		session.compile = lib.createCompileTool({ name: session.name, outDir, clipFile: session.clipFile, variant: VARIANT, figure: lib.figureOf(), shapes: session.ids?.shapes ?? null });
		session.last = null;
	};

	return [
		tool(
			"motion_manual",
			{
				title: "Motion writer manual (lowvis)",
				description:
					"The manual of the Studio's motion engine (lowvis): the scene and spec language, timing, contacts, walks, " +
					"sits, holds, props that move, how to read the engine's answer, and the rules of an episode shot (video_animate_shot). Read it once before motion_compile or video_animate_shot.",
				inputSchema: {},
			},
			async () => {
				const lib = await engine();
				return text(mcpManual(lib.systemPrompt(VARIANT, [], lib.lookBody(lib.figureOf()), lib.figureOf())));
			},
		),

		tool(
			"motion_scene",
			{
				title: "The scene as a lowvis scene",
				description:
					"Read the open scene (live editor, else the in-memory scene) as the lowvis scene a motion is written against: " +
					"characters { id, at [x, z], heading, scale } and props { id, size, at }, with the ids to use in the spec. " +
					"Starts a new motion session (the next motion_compile must send this scene, edited as needed).",
				inputSchema: {},
			},
			async () => {
				try {
					const lib = await engine();
					const { read, live } = await describe();
					const studio = lib.studioScene(read, { turn: true, tops: true, body: true, kinds: true });
					session.ids = studio.ids;
					freshSession(lib);
					return text(JSON.stringify({ source: live ? "live editor" : "in-memory scene", session: session.name, scene: studio.scene }, null, 1));
				} catch (error) {
					return { content: [{ type: "text", text: `motion_scene failed: ${error.message}` }], isError: true };
				}
			},
		),

		tool(
			"motion_compile",
			{
				title: "Compile a lowvis motion",
				description:
					"Compile a lowvis scene and motion spec (motion_manual) with the deterministic engine: answers the checks " +
					"(contacts, slides, bodies inside props, balance, reach) and contact sheets. Send the whole scene and spec the " +
					"first time; later calls may send only what changed. Needs no editor. Install the result with motion_install.",
				inputSchema: {
					scene: z.union([z.record(z.any()), z.string()]).optional().describe("lowvis scene (from motion_scene, edited)"),
					spec: z.union([z.record(z.any()), z.string()]).optional().describe("lowvis motion spec: { <id>: [[frame, action, args], ...] }"),
					look: z.any().optional().describe("contact sheet request (views, frames, focus), as the manual describes"),
					fresh: z.boolean().optional().describe("start a new session (forget the kept scene and spec)"),
				},
			},
			async ({ scene, spec, look, fresh }) => {
				try {
					const lib = await engine();
					if (!session.compile || fresh) freshSession(lib);
					const args = {};
					if (scene !== undefined) args.scene = parsed(scene);
					if (spec !== undefined) args.spec = parsed(spec);
					if (look !== undefined) args.look = parsed(look);
					if (args.scene !== undefined && !isObject(args.scene)) throw new Error("scene must be an object");
					if (args.spec !== undefined && !isObject(args.spec)) throw new Error("spec must be an object");
					const result = await session.compile.call(args);
					if (result.status === "ok") session.last = { scene: result.scene, spec: result.spec };
					return {
						content: [
							{ type: "text", text: `[${session.name}] ${result.status}\n${result.text ?? result.error ?? ""}` },
							...(result.images ?? []).map((im) => ({ type: "image", data: im.data, mimeType: im.mimeType })),
						],
						...(result.status === "ok" ? {} : { isError: true }),
					};
				} catch (error) {
					return { content: [{ type: "text", text: `motion_compile failed: ${error.message}` }], isError: true };
				}
			},
		),

		tool(
			"motion_install",
			{
				title: "Install the compiled motion",
				description:
					"Install the last motion motion_compile answered ok on the scene's characters, through the editor's own " +
					"commands (props the motion moves get tracks, missing ones become stand-ins). Needs a connected editor. " +
					"Read motion_scene before writing the motion so its ids map to the Studio's objects.",
				inputSchema: { label: z.string().max(80).optional() },
			},
			async ({ label }) => {
				const live = hub();
				if (!live?.connected) return { content: [{ type: "text", text: noLiveEditor("motion_install requires a connected CozyClay editor.") }], isError: true };
				if (!session.last) return { content: [{ type: "text", text: "No compiled motion to install: run motion_compile until it answers ok." }], isError: true };
				try {
					const lib = await engine();
					const clip = JSON.parse(readFileSync(session.clipFile, "utf8"));
					let refused = null;
					const run = async (action, args) => {
						for (let tries = 0; ; tries++) {
							try { return (await runAction(action, args)) ?? true; } catch (error) {
								if (error?.code === "STALE_SCENE" && tries < 2) continue;
								refused = error;
								return null;
							}
						}
					};
					const done = await lib.installClip(clip, run, {
						label: label ?? session.name,
						existing: session.ids ?? undefined,
						turn: true,
						body: lib.lookBody(lib.figureOf()),
						source: { name: session.name, scene: session.last.scene, spec: session.last.spec },
					});
					if (!done.ok) throw new Error(`the editor refused the install${refused ? `: ${refused.code ? `${refused.code}: ` : ""}${refused.message}` : ""}`);
					return text(JSON.stringify({ installed: true, frames: clip.frameCount, ...done }, null, 1));
				} catch (error) {
					return { content: [{ type: "text", text: `motion_install failed: ${error.message}` }], isError: true };
				}
			},
		),
	];
}
