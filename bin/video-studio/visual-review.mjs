import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { readProjectDocument } from "../../src/project.js";
import { readEpisode } from "./episode.mjs";
import { writeTextAtomic, writeJsonAtomic } from "./episode-io.mjs";
import { guardProjectText } from "./light-guard.mjs";
import { openHeadlessStudio } from "./headless-studio.mjs";
import { finishLookExpr, resolveLine } from "./finish-look.mjs";
import { shotFraming } from "./clip-frames.mjs";
import { fixBlock, fixTake, saveCorrections } from "./visual-fix.mjs";
import { visualSamples } from "./visual-samples.mjs";
import { visualReport } from "./visual-report.mjs";
import { inspectTake, checkCuts } from "./visual-check.mjs";

export async function reviewEpisode({ slug, rootDir, shots, studioUrl, signal, onProgress, mock, line, occlusion,
	autoFix = false, beforeCorrection, openStudio = openHeadlessStudio }) {
	if (mock) throw Error("Le contrôle visuel requiert des images Studio réelles.");
	const { paths, episode } = readEpisode(slug, { rootDir });
	const plan = readFileSync(paths.timelineFile, "utf8");
	const timeline = JSON.parse(plan);
	if (autoFix && !timeline.cinematic) throw Error("Activer la mise en scène dans le plan avant le recadrage automatique.");
	const changes = [], tasks = [];
	const wanted = shots?.length ? new Set(shots) : null;
	const selected = timeline.shots.filter(s => !wanted || wanted.has(s.id));
	if (!selected.length || wanted && selected.length !== wanted.size) throw Error("Sélection vide ou plan inconnu.");
	const source = readFileSync(paths.projectFile, "utf8");
	const raw = guardProjectText(source).text;
	const parsed = readProjectDocument(raw);
	if (!parsed.ok) throw Error(parsed.reason);
	const scenes = parsed.project.scenesDocument.scenes;
	const sceneOf = shot => scenes.find(s => s.id === "set-" + shot.set || s.id === shot.set) ?? scenes.find(s => s.name?.toLowerCase() === String(shot.set).toLowerCase());
	const rowOf = shot => sceneOf(shot)?.shotDocument?.shots?.find(r => r.id === shot.id);
	// Shots the reframe may not touch (a locked camera, a manual framing...): said at once, and no Studio opened when none is left.
	const skipped = autoFix ? selected.map(s => ({ shot: s.id, reason: fixBlock(timeline, s, rowOf(s)) })).filter(s => s.reason) : [];
	if (autoFix && skipped.length === selected.length) return { ok: true, slug, corrected: [], backup: null, skipped,
		text: "Aucun plan recadrable automatiquement (raisons dans skipped) : rien n'a été capturé. Pour la seule revue, video_stills { visualReview: true } ; recadre à la main avec video_frame_shot." };
	const aspect = timeline.width / timeline.height;
	const output = { width: Math.round(480 * Math.min(aspect, 1)), height: Math.round(480 / Math.max(aspect, 1)) };
	const report = { slug, title: timeline.title || slug, shots: [] };
	const studio = await openStudio({ slug, studioUrl, signal, timeoutMs: 90000 });
	try {
		await studio.openProject(raw);
		await studio.evaluate(finishLookExpr({ line: resolveLine(line, episode), occlusion: occlusion ?? episode.occlusion ?? false }));
		let active;
		for (const shot of selected) {
			signal?.throwIfAborted();
			const scene = sceneOf(shot), row = rowOf(shot);
			const samples = row && visualSamples(shot, row);
			const capture = async (scene, row) => {
				const frames = [];
				const result = { id: shot.id, subject: shot.subject, goal: shot.direction?.goal ?? shot.action, focus: shot.direction?.focus, frames };
				if (!samples?.length) result.issues = [{ code: "missing-row", message: "Prise absente ou durée invalide. Vérifier la synchronisation du décor." }];
				else {
					if (active !== scene.id) { await studio.switchScene(scene.id); active = scene.id; }
					for (const sample of samples) {
						signal?.throwIfAborted();
						await studio.scrub(sample.frame);
						const framing = await shotFraming(studio, row, sample.frame);
						const png = await studio.captureFraming(framing, output);
						frames.push({ ...sample, local: sample.frame - (row.startFrame ?? 0), framing, png });
					}
					Object.assign(result, inspectTake(scene, shot, frames, aspect));
				}
				return result;
			};
			const index = report.shots.length;
			report.shots.push(await capture(scene, row));
			if (autoFix && samples?.length) tasks.push({ scene, shot, row, index, capture });
			onProgress?.({ progress: report.shots.length, total: selected.length, message: shot.id });
		}
		for (const task of tasks) {
			signal?.throwIfAborted();
			const change = await fixTake({ ...task, timeline, results: report.shots });
			if (change) changes.push(change);
		}
	} finally { await studio.close(); }
	signal?.throwIfAborted();
	checkCuts(timeline, report.shots);
	const stem = join(paths.outDir, wanted ? "visual-selection" : "visual-review");
	mkdirSync(paths.outDir, { recursive: true });
	if (autoFix) {
		if (changes.length) await beforeCorrection?.();
		signal?.throwIfAborted();
		report.backup = saveCorrections(paths, source, plan, changes);
		report.corrected = changes.map(c => c.shot);
	}
	const summary = report.shots.map(({ frames, ...rest }) => ({ ...rest, frames: frames.map(({ frame, local, label }) => ({ frame, local, label })) }));
	writeTextAtomic(stem + ".html", visualReport(report));
	writeJsonAtomic(stem + ".json", { ...report, shots: summary });
	const issues = summary.flatMap(s => s.issues.map(i => ({ ...i, shot: s.id })));
	return { ok: true, slug, ...(autoFix && { corrected: report.corrected, backup: report.backup, ...(skipped.length ? { skipped } : {}) }), html: stem + ".html", json: stem + ".json", shotCount: summary.length,
		frameCount: summary.reduce((n, s) => n + s.frames.length, 0), issueCount: issues.length, issues: issues.slice(0, 20) };
}
