// CozyClay 3D Video Studio MCP tools — Phase 3 (per-shot lowvis motion & 6-9 frame motion flipbook grids).
import { readFileSync } from "node:fs";
import { z } from "zod";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { remoteRender } from "../bin/video-studio/render-remote.mjs";
import { BODY_INSIDE_MM, HAND_MISS_MM, HAND_TOUCH_MM, TRUNK_HINGE_DEG } from "../bin/video-studio/motion-gate.mjs";
import { renderMotionGrid } from "../bin/video-studio/motiongrid.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";
import { SURFACE_HELP } from "../bin/video-studio/surface-advice.mjs";
import { MARKS_HELP } from "../bin/video-studio/set-marks.mjs";
import { BREAKS_HELP } from "../bin/video-studio/set-breaks.mjs";
import { AFTERS_HELP } from "../bin/video-studio/set-afters.mjs";
import { BACKDROP_HELP } from "../bin/video-studio/set-backdrop.mjs";
import { FRAME_SHOT_HELP, frameEpisodeShots } from "../bin/video-studio/frame-shots.mjs";

export const VIDEO_MOTION_TOOL_ANNOTATIONS = Object.freeze({
	video_dress_set: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
	video_shot_scene: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_animate_shot: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_motion_grid: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	video_frame_shot: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
});

const errResult = (name, error) => ({ content: [{ type: "text", text: `${name} failed: ${error.message}` }], isError: true });

export function videoMotionTools({ tool, text }) {
	return [
		tool(
			"video_dress_set",
			{
				title: "Dress a 3D set inside an episode project",
				description:
					"Directly update one set inside episodes/<slug>/project.cclayproject with a lighting preset, cast characters, floor/wall primitives ({ kind, id, x, z, y: base height, rot, size: [width, height, depth] in metres, color, material }; no size is a 1 m cube), and downloaded/embedded Polyfork or Poly Pizza 3D GLB models (search IDs with asset_library_search first). lighting may be an object { preset, sky, skyTop, ambient, fill, fog, exposure, wind, keyLight }; wind: 0..1, a light breath of air on hair and loose clothes; 0 for a closed room without air; default 0.3. " + SURFACE_HELP + " " + MARKS_HELP + " " + BREAKS_HELP + " " + AFTERS_HELP + " " + BACKDROP_HELP + " For an open-air set, the answer's quality.issues names each wide shot whose horizon is open (more than 60 % of the frame's width), with the side to close.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					set: z.string().min(1).max(64),
					lighting: z.union([z.enum(["studio", "day", "overcast", "golden", "dusk", "night", "interior", "stage"]), z.record(z.string(), z.unknown())]).optional(),
					characters: z.array(z.record(z.string(), z.unknown())).optional(),
					primitives: z.array(z.record(z.string(), z.unknown())).optional(),
					lights: z.array(z.record(z.string(), z.unknown())).optional(),
					libraryAssets: z.array(z.record(z.string(), z.unknown())).optional(),
					removeIds: z.array(z.string()).optional(),
					clearObjects: z.boolean().optional(),
					refitCameras: z.boolean().optional(),
					updates: z.array(z.record(z.string(), z.unknown())).optional(),
					baseboards: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
					rugs: z.array(z.record(z.string(), z.unknown())).optional(),
					marks: z.array(z.record(z.string(), z.unknown())).optional(),
					breaks: z.array(z.record(z.string(), z.unknown())).optional(),
					afters: z.array(z.record(z.string(), z.unknown())).optional(),
					backdrop: z.union([z.boolean(), z.record(z.string(), z.unknown()), z.array(z.record(z.string(), z.unknown()))]).optional(),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, set, lighting, characters, primitives, lights, libraryAssets, removeIds, clearObjects, refitCameras, updates, baseboards, rugs, marks, breaks, afters, backdrop, rootDir }) => {
				try {
					return text(JSON.stringify(await dressEpisodeSet({ slug, set, lighting: lighting ?? null, characters: characters ?? null, primitives: primitives ?? null, lights: lights ?? null, libraryAssets: libraryAssets ?? null, removeIds: removeIds ?? null, clearObjects: clearObjects === true, refitCameras: refitCameras !== false, updates: updates ?? null, baseboards: baseboards ?? null, rugs: rugs ?? null, marks: marks ?? null, breaks: breaks ?? null, afters: afters ?? null, backdrop: backdrop ?? null, rootDir }), null, 2));
				} catch (error) { return errResult("video_dress_set", error); }
			},
		),

		tool(
			"video_shot_scene",
			{
				title: "Read one episode shot as a lowvis motion scene",
				description:
					"Read the CozyClay scene and frame budget for one episode shot (characters, props with the parts the Studio draws, Studio IDs, startFrame..endFrame) as a lowvis scene JSON before writing a short per-shot motion spec. heldFromBefore: the objects still in a hand at the end of the shot before of the same set; they stay in that hand unless the spec names them. keptFromBefore: the props that shot put down (the scene has them where it left them) or put on a body (ride { joint, of }: put on again from frame 0), which stay so unless the spec names them.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					shotId: z.string().min(1).max(64).describe("Shot id from timeline.json (e.g. 'S1')"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, shotId, rootDir }) => {
				try {
					return text(JSON.stringify(await lowvisSceneForShot({ slug, shotId, rootDir }), null, 2));
				} catch (error) { return errResult("video_shot_scene", error); }
			},
		),

		tool(
			"video_animate_shot",
			{
				title: "Compile and install a short lowvis animation for one episode shot",
				description:
					`Compile an independent short (1.5-3.5s) lowvis motion spec for one episode shot (motion_manual: the spec language and the episode-shot rules), save motions/<shotId>.json, and stitch its raw bone track, with the tracks of the set objects it holds, carries or places, into episodes/<slug>/project.cclayproject at that shot's exact frame range without affecting other shots. Show a change with the object that changes (tip a door, cup or lid, launch a thrown object, hide/show for intact to broken, ride { joint, of } for a worn number or badge: motion_manual's Examples), not with a gesture alone. The answer's checksText has the engine's lines (hand off its target, inside a prop, trunk bent by the reach assist): read them and fix the spec. Refused, with what to change and nothing installed: a hand aimed at an object that ends more than ${HAND_MISS_MM} mm from its target, a body more than ${BODY_INSIDE_MM} mm inside a prop (normal hand/forearm touch on a placed object accepted up to ${HAND_TOUCH_MM} mm; sit advice for seats, beds and sofas, and for any seat-high prop the body sits on or goes into at the hips or thighs; the refusal's clear.at is the character's at out of the box, the depth plus 10 cm), a trunk bent more than ${TRUNK_HINGE_DEG}° by the reach assist without a bow asked, or a moved prop that is not an object of the set. The same spec and scene as a refusal kept for the shot is answered at once (repeated: true), without compiling: change what it names.`,
				inputSchema: {
					slug: z.string().min(1).max(64),
					shotId: z.string().min(1).max(64),
					spec: z.record(z.string(), z.unknown()).describe("lowvis motion spec: { <charId>: [[frame, action, args], ...] }"),
					scene: z.record(z.string(), z.unknown()).optional().describe("Optional edited lowvis scene override"),
					install: z.boolean().optional().describe("true (default) stitches the compiled motion into project.cclayproject"),
					accept: z.boolean().optional().describe("true installs a motion the checks refuse (a hand that misses the object it aims at, a body inside a prop, a moved prop the set lacks): only for a case you mean"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, shotId, spec, scene, install, accept, rootDir }, extra) => {
				try {
					const res = await animateEpisodeShot({ slug, shotId, spec, scene: scene ?? null, install: install !== false, accept: accept === true, rootDir, remote: remoteRender(), signal: extra?.signal ?? null });
					return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }], ...(res.ok ? {} : { isError: true }) };
				} catch (error) { return errResult("video_animate_shot", error); }
			},
		),

		tool(
			"video_motion_grid",
			{
				title: "Render 6-9 frame motion flipbook contact sheets per shot",
				description:
					"Capture evenly spaced frames across one or more episode shots and compose out/grids/<shotId>.jpg flipbook contact sheets to audit character animation and camera motion before final rendering. Pass attachImage: true to inspect the first grid inline.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					shots: z.array(z.string()).optional().describe("Optional shot IDs (defaults to all shots in timeline.json)"),
					count: z.number().int().min(2).max(12).optional().describe("Frames per flipbook grid (default 6, or 9)"),
					mock: z.boolean().optional(),
					studioUrl: z.string().url().optional(),
					attachImage: z.boolean().optional().describe("true attaches the first generated grid JPEG inline"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, shots, count, mock, studioUrl, attachImage, rootDir }, extra) => {
				try {
					const res = await renderMotionGrid({ slug, shots: shots ?? null, count: count ?? 6, mock: mock === true, studioUrl: studioUrl ?? null, rootDir, signal: extra?.signal ?? null });
					const content = [{ type: "text", text: JSON.stringify(res, null, 2) }];
					if (attachImage === true && res.grids[0]?.gridFile) {
						content.push({ type: "image", data: readFileSync(res.grids[0].gridFile).toString("base64"), mimeType: "image/jpeg" });
					}
					return { content };
				} catch (error) { return errResult("video_motion_grid", error); }
			},
		),

		tool(
			"video_frame_shot",
			{
				title: "Frame an episode shot's camera on its whole action",
				description: FRAME_SHOT_HELP,
				inputSchema: {
					slug: z.string().min(1).max(64),
					shotId: z.string().min(1).max(64).optional().describe("Shot id from timeline.json (e.g. 'S2')"),
					shots: z.array(z.string().min(1).max(64)).max(200).optional().describe("Several shots at once, each on its plan (no setting)"),
					size: z.string().min(1).max(40).optional().describe("Plan size: extreme wide shot, wide shot, medium-wide shot, medium shot, medium close-up, close-up, extreme close-up (or EWS, WS, MWS, MS, MCU, CU, ECU)"),
					view: z.string().min(1).max(40).optional().describe("Plan view: front, front three-quarter left/right, profile left/right, rear three-quarter left/right (over the shoulder), back, high, low, overhead"),
					height: z.number().min(0.3).max(30).optional().describe("Camera height over the floor (m)"),
					offset: z.number().min(-5).max(5).optional().describe("Metres the camera moves sideways, + to its right"),
					focus: z.string().min(1).max(160).optional().describe("A cutaway or an insert only: the set object to frame, in words"),
					dry: z.boolean().optional().describe("true measures and answers without writing"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, shotId, shots, size, view, height, offset, focus, dry, rootDir }) => {
				try {
					const res = frameEpisodeShots({ slug, rootDir, shotId: shotId ?? null, shots: shots ?? null, size, view, height, offset, focus, dry: dry === true });
					return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }], ...(res.ok ? {} : { isError: true }) };
				} catch (error) { return errResult("video_frame_shot", error); }
			},
		),
	];
}
