// video_direct: the agent's way to start the video director (bin/video-studio/director.mjs) when the user asks it to make a
// whole video. The director then sends one focused turn per step from the page (src/workflow/video-director-client.js),
// so this turn has to end right after the call.
import { startDirector } from "../video-studio/director.mjs";
import { assertVideoFound } from "../video-studio/video-source.mjs";
import { emitVideoStudioEvent } from "./video-studio-routes.mjs";

export function createVideoDirectorTool({ fn, rootDir }) {
	return fn(
		"video_direct",
		"Make a whole video automatically, step by step: when the user asks for a complete video from a :8005 videoId or from an idea, call this once and then END YOUR TURN. The video director then sends you one focused request per turn (prepare, then for each set: build, animate, frame; then storyboard review, then sound and MP4 export) and checks each step before the next.",
		{
			videoId: { type: "string", description: "The :8005 video ID whose script to use" },
			idea: { type: "string", description: "The video idea, in the user's words, when there is no videoId" },
			aspect: { type: "string", enum: ["9:16", "16:9"] },
			voice: { type: "string", description: "'hugo' (default), 'lea' or an ElevenLabs voiceId" },
			mp4: { type: "boolean", description: "Also mix the sound and export the final MP4 at the end (default true)" },
			targetSec: { type: "number", description: "Target length in seconds. Over 120 s the video is long form (script in acts on the seven-beat formula, 8-20 sets, many cuts; 360 = 6 min). Omit for a short of 15-60 s" },
			format: { type: "string", enum: ["short", "long"], description: "'long' alone means a 6-minute target" },
			resolution: { type: "string", enum: ["1080p", "2k", "4k"], description: "The final clips' size (default 1080p); only the final render pays for it" },
		},
		[],
		async ({ videoId, idea, aspect, voice, mp4, targetSec, format, resolution }) => {
			await assertVideoFound(videoId ? String(videoId).trim() : null);
			const director = startDirector({ rootDir, videoId, idea, aspect: aspect || "9:16", voice: voice || "hugo", mp4: mp4 !== false, targetSec, format, resolution });
			emitVideoStudioEvent({ type: "director.start", slug: director.slug });
			return {
				ok: true,
				slug: director.slug,
				next: "Le réalisateur est lancé. Termine ton tour maintenant, sans appeler d'autre outil : ses étapes arrivent comme de nouveaux messages, une par tour.",
			};
		},
	);
}
