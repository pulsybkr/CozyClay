// The gate before the expensive render (video_render_clips): the clips are not drawn while a set was never checked, the last
// check of a set still has fixes, or scene shots have no motion installed (audit: five episodes were rendered and mastered
// with 23 to 38 fixes left open, one with 5 of 49 shots animated). skipChecks + reason lets a fix kept on purpose through
// (a deliberate back view); the reason is written in the episode journal like a video_note. A refusal is an answer, not an error.
import { existsSync, readFileSync } from "node:fs";
import { mannequinCharacters } from "./gate-mannequins.mjs";
import { openFixes, uncheckedSets, unanimatedShots } from "./master-unfinished.mjs";
import { readEpisode } from "./episode.mjs";
import { logEvent } from "./journal.mjs";

const NAMED = 8;
const plural = (n, one, many = `${one}s`) => (n > 1 ? many : one);
const list = (items) => `${items.slice(0, NAMED).join(", ")}${items.length > NAMED ? "…" : ""}`;

/**
 * null when the render may start, else the refusal { ok:false, code:"CHECKS_OPEN", ... }. surface: the journal's ("mcp", "studio", "cli").
 * Never throws: an episode that cannot be read is left to the render's own error.
 */
export function renderGate({ slug, rootDir, skipChecks = false, reason = "", surface = "mcp", actor = null, now = Date.now } = {}) {
	let paths, timeline;
	try {
		({ paths } = readEpisode(slug, { rootDir }));
		if (!existsSync(paths.timelineFile)) return null;
		timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	} catch { return null; }
	const unchecked = uncheckedSets(paths, timeline), sets = openFixes(paths), fixCount = sets.reduce((n, s) => n + s.count, 0);
	const animation = unanimatedShots(paths, timeline), missing = animation.shots;
	const figures = mannequinCharacters(paths, rootDir), figureCount = figures.reduce((n, f) => n + f.characters.length, 0);
	if (!unchecked.length && !fixCount && !missing.length && !figureCount) return null;
	const why = String(reason ?? "").trim();
	const summary = [
		...(unchecked.length ? [`${unchecked.length} ${plural(unchecked.length, "décor")} jamais contrôlé${unchecked.length > 1 ? "s" : ""}`] : []),
		...(fixCount ? [`${fixCount} ${plural(fixCount, "correction")} ouverte${fixCount > 1 ? "s" : ""}`] : []),
		...(missing.length ? [`${missing.length} plan${missing.length > 1 ? "s" : ""} sur ${animation.of} sans animation`] : []),
		...(figureCount ? [`${figureCount} ${plural(figureCount, "personnage")} resté${figureCount > 1 ? "s" : ""} en mannequin de blocs`] : []),
	].join(", ");
	if (skipChecks && why) {
		logEvent({ rootDir, slug: paths.slug, surface, actor, kind: "note", decision: `Rendu des clips lancé malgré : ${summary}`, why, about: "video_render_clips", now });
		return null;
	}
	const lines = [
		...unchecked.map((u) => `- ${u.set} : jamais contrôlé (${u.shots.length} ${plural(u.shots.length, "plan")} de scène : ${list(u.shots)}) ; lance video_check_shots { set: "${u.set}" }`),
		...sets.map((s) => `- ${s.set} : ${s.count} ${plural(s.count, "correction")} ouverte${s.count > 1 ? "s" : ""} au dernier contrôle, dont « ${s.first.slice(0, 2).join(" » ; « ")} »`),
		...(missing.length ? [`- ${missing.length} ${plural(missing.length, "plan")} de scène sur ${animation.of} sans animation installée (${list(missing)}) : video_animate_shot pour chacun`] : []),
		...figures.map((f) => `- ${f.scene} : ${list(f.characters)} sans peau VRoid (mannequin de blocs) ; video_dress_set characters avec subject (le nom du cast), puis video_cast { slug, apply: true } ; un personnage sans figure : video_cast { characters }`),
	];
	const note = `Rendu refusé : ${summary}. Le rendu des clips est long et cher, il ne part pas sur un travail non fini.\n${lines.join("\n")}\n` +
		"Que faire : corrige (video_frame_shot, video_dress_set, video_animate_shot...), puis relance video_check_shots pour chaque décor jusqu'à zéro correction, puis relance video_render_clips. " +
		"Si une correction est gardée exprès (par exemple un plan de dos voulu), relance video_render_clips avec skipChecks: true et reason: \"pourquoi\" (la raison est écrite dans le journal)." +
		(skipChecks ? " Tu as passé skipChecks sans reason : écris-la." : "");
	return {
		ok: false, code: "CHECKS_OPEN", slug: paths.slug,
		...(unchecked.length ? { unchecked } : {}),
		...(fixCount ? { openFixes: { count: fixCount, sets } } : {}),
		...(figureCount ? { mannequins: { count: figureCount, scenes: figures } } : {}),
		...(missing.length ? { unanimated: { count: missing.length, of: animation.of, shots: missing } } : {}),
		note,
	};
}
