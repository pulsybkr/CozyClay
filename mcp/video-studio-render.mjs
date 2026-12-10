// CozyClay 3D Video Studio MCP tools — Phase 5 (per-shot 3D clip rendering, ASS subtitles, -14 LUFS mastering).
import { z } from "zod";
import { renderEpisodeClips } from "../bin/video-studio/render-clips.mjs";
import { buildEpisodeSubtitles } from "../bin/video-studio/subtitles.mjs";
import { masterEpisodeAuto } from "../bin/video-studio/modal-master.mjs";

export const VIDEO_RENDER_TOOL_ANNOTATIONS = Object.freeze({
	video_render_clips: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	video_subtitles: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_master: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
});

const errResult = (name, error) => ({ content: [{ type: "text", text: `${name} failed${error?.code ? ` (${error.code})` : ""}: ${error.message}` }], isError: true });

function progressBridge(extra) {
	const token = extra?._meta?.progressToken;
	const send = extra?.sendNotification;
	if (token === undefined || typeof send !== "function") return { onProgress: null, stop: () => {} };
	let last = { progress: 0, total: 1, message: "Rendu en cours" };
	const emit = (update) => {
		last = { ...last, ...update };
		void Promise.resolve(send({ method: "notifications/progress", params: { progressToken: token, progress: last.progress, total: last.total, message: last.message } })).catch(() => {});
	};
	const timer = setInterval(() => emit({}), 15_000);
	timer.unref?.();
	return { onProgress: emit, stop: () => clearInterval(timer) };
}

export function videoRenderTools({ tool, text }) {
	return [
		tool(
			"video_render_clips",
			{
				title: "Render per-shot 3D Toon MP4 clips with content-hash cache",
				description:
					"Render every unique shot in timeline.json from episodes/<slug>/project.cclayproject into out/clips/<shotId>.mp4 using headless CozyClay 3D Toon (or mock: true offline). Skips unchanged shots via manifest hash caching.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					shots: z.array(z.string()).optional().describe("Optional subset of shot IDs to render"),
					scale: z.number().min(0.25).max(1).optional().describe("Resolution scale vs full aspect (default 1.0)"),
					force: z.boolean().optional(),
					mock: z.boolean().optional(),
					occlusion: z.boolean().optional().describe("Opt-in contact occlusion (toonVideo look, default false)"),
					renderMode: z.enum(["modal", "modal-strict", "local"]).optional().describe("modal (default: deployed Modal app cozyclay, fails clearly on error without silent local fallback), modal-strict (same), or local"),
					studioUrl: z.string().url().optional(),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, shots, scale, force, mock, occlusion, renderMode, studioUrl, rootDir }, extra) => {
				const bridge = progressBridge(extra);
				try {
					const res = await renderEpisodeClips({ slug, rootDir, shots: shots ?? null, scale: scale ?? 1.0, force: force === true, mock: mock === true, occlusion: occlusion ?? null, renderMode: renderMode ?? null, studioUrl: studioUrl ?? null, signal: extra?.signal ?? null, onProgress: bridge.onProgress });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_render_clips", error); }
				finally { bridge.stop(); }
			},
		),

		tool(
			"video_subtitles",
			{
				title: "Generate word-synced ASS subtitles",
				description:
					"Build episodes/<slug>/out/subtitles.ass from words.json with active-word yellow highlight and 9:16/16:9 safe-zone layout.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					maxWords: z.number().int().min(1).max(10).optional().describe("Max words per caption chunk (default 3 on 9:16, 6 on 16:9)"),
					font: z.string().optional(),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, maxWords, font, rootDir }) => {
				try {
					const res = buildEpisodeSubtitles({ slug, rootDir, maxWords: maxWords ?? null, font: font || "DejaVu Sans" });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_subtitles", error); }
			},
		),

		tool(
			"video_master",
			{
				title: "Assemble episode edit, post-FX, subtitles, and -14 LUFS audio master",
				description:
					"Concatenate rendered per-shot clips according to timeline.json with reverse/look/flash/shake/freeze/zoom_punch FX, burn ASS word-synced captions, mix voice/SFX/music stems with two-pass EBU R128 -14 LUFS loudness normalization, and output out/<slug>-final.mp4 + out/report.json.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					subtitles: z.boolean().optional().describe("true (default) burns out/subtitles.ass into the final MP4"),
					targetLufs: z.number().min(-24).max(-9).optional().describe("Target integrated loudness in LUFS (default -14)"),
					truePeak: z.number().min(-3).max(-0.5).optional().describe("True peak ceiling in dBTP (default -1.5)"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, subtitles, targetLufs, truePeak, rootDir }, extra) => {
				try {
					const res = await masterEpisodeAuto({ slug, rootDir, subtitles: subtitles !== false, targetLufs: targetLufs ?? -14, truePeak: truePeak ?? -1.5, signal: extra?.signal ?? null });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_master", error); }
			},
		),
	];
}
