import { readEpisode, writeEpisode } from "../video-studio/episode.mjs";
import { buildEpisodeSfx, listSfxLibrary } from "../video-studio/sfx.mjs";
import { runEpisodeMixcheck } from "../video-studio/mixcheck.mjs";
import { scopedActor } from "./video-journal.mjs";
import { renderGate } from "../video-studio/render-gate.mjs";
import { renderEpisodeClips } from "../video-studio/render-clips.mjs";
import { buildEpisodeSubtitles } from "../video-studio/subtitles.mjs";
import { masterEpisodeAuto } from "../video-studio/modal-master.mjs";

export function createVideoStudioFinishTools({ fn, rootDir, syncFromStudio }) {
	return [
		fn(
			"video_sfx_library",
			"List cached/local SFX clips before generating new ElevenLabs sound effects. To reuse a listed clip, name it in events, ambiences or music and leave it out of sound.clips (or give it an empty prompt): the file of that name is taken as it is; a clip given a prompt is generated anew unless that exact prompt and duration made it before.",
			{ query: { type: "string" } },
			[],
			async ({ query }) => {
				const items = listSfxLibrary({ query: query ?? "", rootDir: rootDir ?? null });
				return { ok: true, count: items.length, items: items.slice(0, 60) };
			},
		),

		fn(
			"video_sfx",
			"Update episode.json sound (clips/events/ambiences/music), generate missing SFX via ElevenLabs (dry: true to check cost first), and mix audio/sfx.wav.",
			{ slug: { type: "string" }, sound: { type: "object" }, dry: { type: "boolean" }, mock: { type: "boolean" } },
			["slug"],
			async ({ slug, sound, dry, mock }) => {
				if (sound) {
					const { episode } = readEpisode(slug, { rootDir });
					episode.sound = sound;
					writeEpisode(slug, episode, { rootDir });
				}
				return buildEpisodeSfx({ slug, rootDir, dry: dry === true, mock: mock === true });
			},
		),

		fn(
			"video_mixcheck",
			"Check voice-vs-SFX/music masking margin (default 3 dB in 0.4s windows) before mastering; on ok: false, returns message, fix, suggestions (culprit targets and suggested gains), and next steps.",
			{ slug: { type: "string" }, marginDb: { type: "number" } },
			["slug"],
			async ({ slug, marginDb }) => runEpisodeMixcheck({ slug, marginDb: marginDb ?? 3.0, rootDir }),
		),

		fn(
			"video_render_clips",
			"Auto-save the live Studio project and render per-shot 3D Toon MP4 clips (out/clips/<shotId>.mp4) with content-hash caching. resolution (final clips only): 1080p, 2k or 4k; left out, the user's choice (COZYCLAY_FINAL_RESOLUTION) or 1080p. The master keeps the clips' resolution. Refuses (ok:false, code CHECKS_OPEN) while a set was never checked, its last video_check_shots has fixes, or scene shots have no motion: fix and check again, or pass skipChecks: true with a reason when a fix is kept on purpose (journaled). force is only the cache bypass.",
			{ slug: { type: "string" }, shots: { type: "array", items: { type: "string" } }, scale: { type: "number" }, resolution: { type: "string", enum: ["1080p", "2k", "4k"] }, force: { type: "boolean" }, skipChecks: { type: "boolean", description: "Render although checks are open or shots unanimated (needs reason)" }, reason: { type: "string", description: "With skipChecks: why the fix is kept" }, mock: { type: "boolean" }, occlusion: { type: "boolean", description: "Opt-in contact occlusion (toonVideo look, default false)" }, line: { type: "string", enum: ["color", "classic"], description: "Line style: color (default) or classic (black ink, two light steps); else episode.line" } },
			["slug"],
			async ({ slug, shots, scale, resolution, force, skipChecks, reason, mock, occlusion, line }) => {
				const refused = renderGate({ slug, rootDir, skipChecks: skipChecks === true, reason, surface: "studio", actor: scopedActor() });
				if (refused) return refused;
				await syncFromStudio(slug, mock === true);
				return renderEpisodeClips({ slug, rootDir, shots: shots ?? null, scale: scale ?? 1.0, resolution: resolution ?? null, force: force === true, mock: mock === true, occlusion: occlusion ?? null, line: line ?? null });
			},
		),

		fn(
			"video_subtitles",
			"Generate word-synced ASS subtitles (out/subtitles.ass) with active-word highlight.",
			{ slug: { type: "string" }, maxWords: { type: "integer" } },
			["slug"],
			async ({ slug, maxWords }) => buildEpisodeSubtitles({ slug, rootDir, maxWords: maxWords ?? null }),
		),

		fn(
			"video_master",
			"Assemble final MP4 with cuts, FX, burned ASS captions, and two-pass EBU R128 -14 LUFS mastering into out/<slug>-final.mp4.",
			{ slug: { type: "string" }, subtitles: { type: "boolean" }, targetLufs: { type: "number" } },
			["slug"],
			async ({ slug, subtitles, targetLufs }) => masterEpisodeAuto({ slug, rootDir, subtitles: subtitles !== false, targetLufs: targetLufs ?? -14 }),
		),
	];
}
