// The Studio finish a video render asks for (src/stage-finish.js FINISH_LOOKS): the toon line in a dark shade of the
// surface's own colour with three light steps by default (chosen 2026-12-11 from the V1 style clips), or the black line
// and two steps from before with line "classic"; either one with contact occlusion. Stills, clips (local, Modal GPU
// daemon, render job) and their cache hashes all read it here.

const LINE_STYLES = Object.freeze(["color", "classic"]);

/** The line style of a render: the tool's own argument, else episode.line, else COZYCLAY_VIDEO_LINE, else "color". */
export const resolveLine = (asked, episode, env = process.env) => {
	const value = LINE_STYLES.includes(asked) ? asked : LINE_STYLES.includes(episode?.line) ? episode.line : env.COZYCLAY_VIDEO_LINE;
	return value === "classic" ? "classic" : "color";
};

/** The FINISH_LOOKS name for a render: toon, toonVideo (occlusion), toonClassic, toonClassicVideo. */
export const finishLookName = ({ occlusion = false, line = "color" } = {}) => `toon${line === "classic" ? "Classic" : ""}${occlusion ? "Video" : ""}`;

/** The Studio expression that puts that look on the scene (stage-finish-view.jsx window.__cozyFinish). */
export const finishLookExpr = (options) => `window.__cozyFinish?.(${JSON.stringify(finishLookName(options))})`;
