// Advice in video_plan's answer (never a refusal): an on-screen text that reads like a direction to the film crew, not like
// the words of the story. Every readable field of an overlay is drawn as written, so "close-up on the phone" would be shown.
import { visitReadableStrings } from "./overlay-brands.mjs";

const DIRECTION_RE = /\b(?:overlay|shot|close[- ]?up|zoom(?:s|ed)? (?:in|on)|show(?:s|ing)?|display(?:s|ing)?|fade (?:in|out)|cut to|camera|on[- ]screen|screen shows?|text (?:reads|says)|pop[- ]?up)\b/i;
const EN_WORDS = /\b(?:the|and|with|of|on|in|to|is|are|you|your|this|that|for|from)\b/gi;

/** Warnings (strings) for the overlays whose readable text looks like a production direction. `lang`: the episode's language. */
export function overlayDirectionWarnings(overlays, lang = "fr") {
	const out = [], french = String(lang || "fr").toLowerCase().startsWith("fr");
	for (const ov of overlays ?? []) {
		const bad = [];
		visitReadableStrings(ov.props, (text) => {
			const english = french && (text.match(EN_WORDS) ?? []).length >= 2;
			if (english || DIRECTION_RE.test(text)) bad.push(text);
		});
		if (bad.length) out.push(`${ov.id} (${ov.type}) : le texte affiché « ${bad[0].slice(0, 60)}${bad[0].length > 60 ? "…" : ""} » ressemble à une consigne de réalisation${french ? " (anglais, ou mot comme show / display / close-up / overlay / shot)" : ""} : tout champ lisible est écrit tel quel à l'écran. Réécris-le avec les mots que le spectateur doit lire, dans la langue de la vidéo.`);
	}
	return out;
}
