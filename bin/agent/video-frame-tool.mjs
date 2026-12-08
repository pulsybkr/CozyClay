// video_frame_shot in the Studio's agent: the camera of an episode shot worked out on its whole action (frame-shots.mjs),
// written into the episode's project. The Studio's work is saved into the file first (keepStudioWork), and the file is
// opened again once written, as video_animate_shot does.
import { FRAME_SHOT_HELP, frameEpisodeShots } from "../video-studio/frame-shots.mjs";
import { keepStudioWork, openEpisodeInLiveStudio } from "./video-studio-live-bridge.mjs";

export function createVideoFrameTool({ fn, rootDir, live }) {
	return fn(
		"video_frame_shot",
		FRAME_SHOT_HELP,
		{
			slug: { type: "string" },
			shotId: { type: "string" },
			shots: { type: "array", items: { type: "string" }, description: "Several shots at once, each on its plan (no setting)." },
			size: { type: "string", description: "Plan size: wide shot, medium shot, medium close-up, close-up... (or EWS, WS, MWS, MS, MCU, CU, ECU)." },
			view: { type: "string", description: "Plan view: front, front three-quarter left/right, profile left/right, rear three-quarter left/right, back, high, low, overhead." },
			height: { type: "number", description: "Camera height over the floor (m)." },
			offset: { type: "number", description: "Metres the camera moves sideways, + to its right." },
			focus: { type: "string", description: "A cutaway or an insert only: the set object to frame, in words." },
			dry: { type: "boolean", description: "true measures and answers without writing." },
		},
		["slug"],
		async ({ slug, shotId, shots, size, view, height, offset, focus, dry }) => {
			const connected = Boolean(live.liveHub?.command && live.workspaceHandle);
			if (connected && dry !== true) await keepStudioWork({ slug, rootDir, ...live });
			const res = frameEpisodeShots({ slug, rootDir, shotId: shotId ?? null, shots: shots ?? null, size, view, height, offset, focus, dry: dry === true });
			if (res.written && connected) await openEpisodeInLiveStudio({ slug, rootDir, activeSceneId: res.sceneId, ...live });
			return res;
		},
	);
}
