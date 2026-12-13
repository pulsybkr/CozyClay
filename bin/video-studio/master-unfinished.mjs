// What the master says is not finished (it masters all the same): the scene shots no motion was installed for
// (motions/<shot>.json, written by video_animate_shot) and the fixes the last video_check_shots of each set left open
// (out/checks/<sceneId>.json, its `fix` list). ep-7703753163030940942 was mastered with 5 of its 49 scene shots
// animated, ep-koiazzgg80m with 23 open fixes: the agent is told so in the result and out/report.json.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isCharacterShot } from "./shot-kind.mjs";

const FIRST = 3; // fix texts quoted per set
const SHOTS_NAMED = 12;

function readJson(file) {
	try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; }
}

/** The open fixes of the last check of each set: [{ set, at, count, first }] (sets with none left out). */
export function openFixes(paths) {
	const dir = join(paths.outDir, "checks");
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter((f) => /^.+\.json$/.test(f) && !f.endsWith(".decor.json")).sort().flatMap((f) => {
		const check = readJson(join(dir, f)), fix = Array.isArray(check?.fix) ? check.fix.filter((t) => typeof t === "string" && t.trim()) : [];
		if (!fix.length) return [];
		return [{ set: check.sceneId ?? f.replace(/\.json$/, ""), ...(check.at ? { at: check.at } : {}), count: fix.length, first: fix.slice(0, FIRST) }];
	});
}

/**
 * Sets with scene shots in the timeline that no video_check_shots ever wrote a check for (out/checks/<set-id>.json or
 * <id>.json, the decor checks excluded): [{ set, shots }]. The render gate (render-gate.mjs) asks for them.
 */
export function uncheckedSets(paths, timeline) {
	const bySet = new Map();
	for (const shot of (timeline?.shots ?? []).filter((s) => isCharacterShot(s))) {
		const set = String(shot.set ?? ""), ids = bySet.get(set) ?? [];
		bySet.set(set, [...ids, shot.id]);
	}
	const has = (set) => [`set-${set}`, set].some((id) => existsSync(join(paths.outDir, "checks", `${id}.json`)));
	return [...bySet].filter(([set]) => set && !has(set)).map(([set, shots]) => ({ set, shots }));
}

/** The scene shots with no motion installed: { shots, of }. */
export function unanimatedShots(paths, timeline) {
	const scene = (timeline?.shots ?? []).filter((shot) => isCharacterShot(shot));
	return { of: scene.length, shots: scene.filter((shot) => !existsSync(join(paths.dir, "motions", `${shot.id}.json`))).map((shot) => shot.id) };
}

/**
 * { unfinished?, unfinishedWarning? } for the master's result and report: unfinished = { unanimated: { count, of, shots },
 * openFixes: { count, sets: [{ set, at, count, first }] } }, both parts present only when they have something.
 */
export function unfinishedWork(paths, timeline) {
	const scene = (timeline?.shots ?? []).filter((shot) => isCharacterShot(shot));
	const missing = scene.filter((shot) => !existsSync(join(paths.dir, "motions", `${shot.id}.json`))).map((shot) => shot.id);
	const sets = openFixes(paths), fixCount = sets.reduce((n, s) => n + s.count, 0);
	if (!missing.length && !fixCount) return {};
	const unfinished = {
		...(missing.length ? { unanimated: { count: missing.length, of: scene.length, shots: missing } } : {}),
		...(fixCount ? { openFixes: { count: fixCount, sets } } : {}),
	};
	const parts = [];
	if (missing.length) parts.push(`${missing.length} plan${missing.length > 1 ? "s" : ""} de scène sur ${scene.length} sans animation installée (${missing.slice(0, SHOTS_NAMED).join(", ")}${missing.length > SHOTS_NAMED ? "…" : ""}) : leurs personnages restent figés ; video_animate_shot pour chacun, puis video_render_clips`);
	if (fixCount) parts.push(`${fixCount} correction${fixCount > 1 ? "s" : ""} encore ouverte${fixCount > 1 ? "s" : ""} dans le dernier video_check_shots (${sets.map((s) => `${s.set} : ${s.count}`).join(", ")}) ; corrige-les puis relance video_check_shots`);
	return { unfinished, unfinishedWarning: `Attention : la vidéo est masterisée mais pas finie : ${parts.join(" ; ")}. Refais ensuite video_master.` };
}
