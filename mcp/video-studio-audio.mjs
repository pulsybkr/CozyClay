// CozyClay 3D Video Studio MCP tools — Phase 4 (SFX library, ElevenLabs SFX + ambience mix, mixcheck).
import { z } from "zod";
import { readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { buildEpisodeSfx, listSfxLibrary } from "../bin/video-studio/sfx.mjs";
import { runEpisodeMixcheck } from "../bin/video-studio/mixcheck.mjs";

export const VIDEO_AUDIO_TOOL_ANNOTATIONS = Object.freeze({
	video_sfx_library: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	video_sfx: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	video_mixcheck: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
});

const errResult = (name, error) => ({ content: [{ type: "text", text: `${name} failed: ${error.message}` }], isError: true });

export function videoAudioTools({ tool, text }) {
	return [
		tool(
			"video_sfx_library",
			{
				title: "List cached local SFX clips",
				description:
					"Search cached and local SFX audio files (~/.cache/cozyclay/sfx and COZYCLAY_SFX_DIR) so you can reuse existing sound effects and ambiences before spending ElevenLabs SFX credits. To reuse a listed clip, name it in events, ambiences or music and leave it out of sound.clips (or give it an empty prompt): the file of that name is taken as it is; a clip given a prompt is generated anew unless that exact prompt and duration made it before.",
				inputSchema: {
					query: z.string().optional().describe("Optional keyword filter (e.g. 'whoosh', 'amb_', 'boom')"),
					rootDir: z.string().optional(),
				},
			},
			async ({ query, rootDir }) => {
				try {
					const items = listSfxLibrary({ query: query ?? "", rootDir: rootDir ?? null });
					return text(JSON.stringify({ ok: true, count: items.length, items: items.slice(0, 60) }, null, 2));
				} catch (error) { return errResult("video_sfx_library", error); }
			},
		),

		tool(
			"video_sfx",
			{
				title: "Generate ElevenLabs SFX and mix episode audio stems",
				description:
					"Optionally update episode.json sound (clips, events, ambiences, music), check local SFX cache, generate missing clips via ElevenLabs Sound Generation (ELEVENLABS_API_KEY in .env), and mix audio/sfx.wav (+ optional music.wav). Pass dry: true first to inspect cost before generating. Gains (clips are normalised to their peak): events 0.1-0.25 (15 to 20 a minute), ambiences 0.03-0.1 (one bed per set), music 0.05-0.08 (one track); the mixer lowers them under the voice. Run video_mixcheck until it answers ok before video_master.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					sound: z.record(z.string(), z.unknown()).optional().describe("Optional episode.json sound object { clips, events, ambiences, music, sfxVol, musicVol }"),
					dry: z.boolean().optional().describe("true lists missing clips and total seconds without calling ElevenLabs"),
					mock: z.boolean().optional().describe("true synthesizes placeholder SFX offline for dry-run tests"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, sound, dry, mock, rootDir }) => {
				try {
					if (sound) {
						const { episode } = readEpisode(slug, { rootDir });
						episode.sound = sound;
						writeEpisode(slug, episode, { rootDir });
					}
					const res = await buildEpisodeSfx({ slug, rootDir, dry: dry === true, mock: mock === true });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_sfx", error); }
			},
		),

		tool(
			"video_mixcheck",
			{
				title: "Audit voice-vs-SFX/music masking margin",
				description:
					"Measure voice, sfx, and music stems in 0.4 s sliding windows and report any spoken moment where SFX or music come within marginDb (default 3 dB) of the voice, plus pre-master peak level. On ok: false, returns reason, message, fix, suggestions (culprit event/ambience/music targets and suggested gains), and next steps.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					marginDb: z.number().min(0.5).max(12).optional().describe("Required clearance in dB below voice (default 3.0)"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, marginDb, rootDir }) => {
				try {
					const res = runEpisodeMixcheck({ slug, marginDb: marginDb ?? 3.0, rootDir });
					return text(JSON.stringify(res, null, 2));
				} catch (error) { return errResult("video_mixcheck", error); }
			},
		),
	];
}
