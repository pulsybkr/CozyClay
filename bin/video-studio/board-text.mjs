// The readable text of a graphics shot, for its storyboard tile: the overlays (screen, paper, title...) that show during
// the segment, read from timeline.overlays, so a page can be proofread without running video_plan again.
import { safeSlice } from "./overlay-brands.mjs";

/** Props that style or place an overlay instead of saying something. */
const NOT_TEXT = new Set(["lang", "full", "on", "theme", "style", "color", "colour", "bg", "app", "kind", "variant", "icon", "avatar", "font", "size", "align"]);
const GRAPHIC_TEXT_CHARS = 180;

function strings(value, out, key = "") {
	if (typeof value === "string") {
		const t = value.replace(/\s+/g, " ").trim();
		if (t && !NOT_TEXT.has(key)) out.push(t);
	} else if (typeof value === "number" && key !== "" && !NOT_TEXT.has(key)) out.push(String(value));
	else if (Array.isArray(value)) for (const v of value) strings(v, out, key);
	else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) strings(v, out, k);
}

/** "type: text / text" for each flat overlay on screen during the segment, cut cleanly at `max` characters ("" when none). */
export function graphicText(seg, overlays, max = GRAPHIC_TEXT_CHARS) {
	const parts = [];
	for (const ov of overlays ?? []) {
		if (ov.on || !(ov.startFrame < seg.endFrame && ov.endFrame > seg.startFrame)) continue;
		const found = [];
		strings(ov.props, found);
		if (found.length) parts.push(found.join(" / "));
	}
	const all = parts.join(" | ");
	if (Array.from(all).length <= max) return all;
	const cut = safeSlice(all, max);
	const word = cut.replace(/[\s/|,;:.-]+\S*$/u, "");
	return `${word.length >= max / 2 ? word : cut}…`;
}
