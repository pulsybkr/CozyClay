import { lowvisMotionTools, LOWVIS_TOOL_ANNOTATIONS, LOWVIS_LIVE_TOOLS } from "./lowvis-motion.mjs";
import { assetLibraryTools, ASSET_LIBRARY_TOOL_ANNOTATIONS, ASSET_LIBRARY_LIVE_TOOLS } from "./asset-library.mjs";
import { videoStudioTools, VIDEO_STUDIO_TOOL_ANNOTATIONS, VIDEO_STUDIO_LIVE_TOOLS } from "./video-studio.mjs";

export const EXTRA_LIVE_TOOLS = Object.freeze([
	...LOWVIS_LIVE_TOOLS,
	...ASSET_LIBRARY_LIVE_TOOLS,
	...VIDEO_STUDIO_LIVE_TOOLS,
]);

export const EXTRA_TOOL_ANNOTATIONS = Object.freeze({
	...LOWVIS_TOOL_ANNOTATIONS,
	...ASSET_LIBRARY_TOOL_ANNOTATIONS,
	...VIDEO_STUDIO_TOOL_ANNOTATIONS,
});

export const extraTools = ({
	tool,
	text,
	hub,
	workspace,
	stage,
	scene,
	executeStudioCommand,
	runStudioCommand,
	noLiveEditor,
	liveError,
}) => [
	...lowvisMotionTools({
		tool,
		text,
		hub,
		workspace,
		memoryDescribe: () => ({ characters: stage().characters ?? [], objects: scene().objects ?? [] }),
		runAction: async (action, args) => {
			const receipt = await executeStudioCommand({ action, args });
			if (receipt?.ok === false) {
				const msg = receipt.message ?? receipt.error?.message ?? JSON.stringify(receipt).slice(0, 300);
				throw Object.assign(new Error(msg), { code: receipt.code ?? receipt.error?.code });
			}
			return receipt;
		},
		noLiveEditor,
	}),
	...assetLibraryTools({ tool, text, hub, runStudioCommand, noLiveEditor, liveError }),
	...videoStudioTools({ tool, text }),
];
