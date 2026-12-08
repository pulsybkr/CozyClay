// CozyClay 3D Video Studio MCP tools — Phase 3 (per-shot lowvis motion & 6-9 frame motion flipbook grids).
import { readFileSync } from "node:fs";
import { z } from "zod";
import { animateEpisodeShot, lowvisSceneForShot } from "../bin/video-studio/motion-shots.mjs";
import { renderMotionGrid } from "../bin/video-studio/motiongrid.mjs";
import { dressEpisodeSet } from "../bin/video-studio/dress-set.mjs";

export const VIDEO_MOTION_TOOL_ANNOTATIONS = Object.freeze({
	video_dress_set: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
	video_shot_scene: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_animate_shot: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_motion_grid: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
});

const errResult = (name, error) => ({ content: [{ type: "text", text: `${name} failed: ${error.message}` }], isError: true });

export function videoMotionTools({ tool, text }) {
	return [
		tool(
			"video_dress_set",
			{
				title: "Dress a 3D set inside an episode project",
				description:
					"Directly update one set inside episodes/<slug>/project.cclayproject with a lighting preset, cast characters, floor/wall primitives, and downloaded/embedded Polyfork or Poly Pizza 3D GLB models (search IDs with asset_library_search first). lighting may be an object { preset, sky, skyTop, ambient, fill, fog, exposure, wind, keyLight }; wind: 0..1, a light breath of air on hair and loose clothes; 0 for a closed room without air; default 0.3.",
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
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, set, lighting, characters, primitives, lights, libraryAssets, removeIds, clearObjects, refitCameras, rootDir }) => {
				try {
					return text(JSON.stringify(await dressEpisodeSet({ slug, set, lighting: lighting ?? null, characters: characters ?? null, primitives: primitives ?? null, lights: lights ?? null, libraryAssets: libraryAssets ?? null, removeIds: removeIds ?? null, clearObjects: clearObjects === true, refitCameras: refitCameras !== false, rootDir }), null, 2));
				} catch (error) { return errResult("video_dress_set", error); }
			},
		),

		tool(
			"video_shot_scene",
			{
				title: "Read one episode shot as a lowvis motion scene",
				description:
					"Read the CozyClay scene and frame budget for one episode shot (characters, props, Studio IDs, startFrame..endFrame) as a lowvis scene JSON before writing a short per-shot motion spec.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					shotId: z.string().min(1).max(64).describe("Shot id from timeline.json (e.g. 'S1')"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, shotId, rootDir }) => {
				try {
					return text(JSON.stringify(lowvisSceneForShot({ slug, shotId, rootDir }), null, 2));
				} catch (error) { return errResult("video_shot_scene", error); }
			},
		),

		tool(
			"video_animate_shot",
			{
				title: "Compile and install a short lowvis animation for one episode shot",
				description:
					"Compile an independent short (1.5-3.5s) lowvis motion spec for one episode shot, save motions/<shotId>.json, and stitch its raw bone track into episodes/<slug>/project.cclayproject at that shot's exact frame range without affecting other shots.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					shotId: z.string().min(1).max(64),
					spec: z.record(z.string(), z.unknown()).describe("lowvis motion spec: { <charId>: [[frame, action, args], ...] }"),
					scene: z.record(z.string(), z.unknown()).optional().describe("Optional edited lowvis scene override"),
					install: z.boolean().optional().describe("true (default) stitches the compiled motion into project.cclayproject"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, shotId, spec, scene, install, rootDir }) => {
				try {
					const res = await animateEpisodeShot({ slug, shotId, spec, scene: scene ?? null, install: install !== false, rootDir });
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
			async ({ slug, shots, count, mock, studioUrl, attachImage, rootDir }) => {
				try {
					const res = await renderMotionGrid({ slug, shots: shots ?? null, count: count ?? 6, mock: mock === true, studioUrl: studioUrl ?? null, rootDir });
					const content = [{ type: "text", text: JSON.stringify(res, null, 2) }];
					if (attachImage === true && res.grids[0]?.gridFile) {
						content.push({ type: "image", data: readFileSync(res.grids[0].gridFile).toString("base64"), mimeType: "image/jpeg" });
					}
					return { content };
				} catch (error) { return errResult("video_motion_grid", error); }
			},
		),
	];
}
