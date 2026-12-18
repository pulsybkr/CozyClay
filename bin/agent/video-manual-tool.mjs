// video_manual: the Video Studio manual (bin/video-studio/manual.mjs) on demand. The video rules used to ride at the end of
// every Studio turn's system prompt, video or not; this read-only tool hands them to the turns that make a video.
import { videoManual } from "../video-studio/manual.mjs";
export { remindingAgentTools } from "../video-studio/reminders.mjs";

export function createVideoManualTool({ fn }) {
	return fn(
		"video_manual",
		"Read the Video Studio manual: call it first, once per conversation, for any video, Short or episode request, before any other video_* tool. It says when to hand the whole video to video_direct, the steps and their order, set dressing, light, motion, cameras, the checks, sound levels and export. Not needed in a turn headed [Réalisateur · …]: that message already carries the step's rules. Pass step (plan | cast | set | motion | checks | sound | render) to read again only the part for the step you are at. Read-only.",
		{ step: { type: "string", description: "One step of the manual: plan, cast, set, motion, checks, sound or render. Omit for the whole manual" } },
		[],
		async ({ step } = {}) => ({ ok: true, manual: videoManual({ surface: "agent", step }) }),
	);
}
