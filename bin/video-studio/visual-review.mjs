import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { readProjectDocument } from "../../src/project.js";
import { readEpisode } from "./episode.mjs";
import { writeTextAtomic, writeJsonAtomic } from "./episode-io.mjs";
import { guardProjectText } from "./light-guard.mjs";
import { openHeadlessStudio } from "./headless-studio.mjs";
import { finishLookExpr, resolveLine } from "./finish-look.mjs";
import { shotFraming } from "./clip-frames.mjs";
import { visualSamples } from "./visual-samples.mjs";
import { visualReport } from "./visual-report.mjs";
import { inspectTake, checkCuts } from "./visual-check.mjs";

export async function reviewEpisode({ slug, rootDir, shots, studioUrl, signal, onProgress, mock, line, occlusion,
	openStudio = openHeadlessStudio }) {
	if (mock) throw Error("Le contrôle visuel requiert des images Studio réelles.");
	const { paths, episode } = readEpisode(slug, { rootDir });
	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const wanted = shots?.length ? new Set(shots) : null;
	const selected = timeline.shots.filter(s => !wanted || wanted.has(s.id));
	if (!selected.length || wanted && selected.length !== wanted.size) throw Error("Sélection vide ou plan inconnu.");
	const raw = guardProjectText(readFileSync(paths.projectFile, "utf8")).text;
	const parsed = readProjectDocument(raw);
	if (!parsed.ok) throw Error(parsed.reason);
	const scenes = parsed.project.scenesDocument.scenes;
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
			const scene = scenes.find(s => s.id === "set-" + shot.set || s.id === shot.set) ??
				scenes.find(s => s.name?.toLowerCase() === String(shot.set).toLowerCase());
			const row = scene?.shotDocument?.shots?.find(r => r.id === shot.id);
			const samples = row && visualSamples(shot, row);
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
			report.shots.push(result);
			onProgress?.({ progress: report.shots.length, total: selected.length, message: shot.id });
		}
	} finally { await studio.close(); }
	checkCuts(timeline, report.shots);
	const stem = join(paths.outDir, wanted ? "visual-selection" : "visual-review");
	mkdirSync(paths.outDir, { recursive: true });
	const summary = report.shots.map(({ frames, ...rest }) => ({ ...rest, frames: frames.map(({ frame, local, label }) => ({ frame, local, label })) }));
	writeTextAtomic(stem + ".html", visualReport(report));
	writeJsonAtomic(stem + ".json", { ...report, shots: summary });
	const issues = summary.flatMap(s => s.issues.map(i => ({ ...i, shot: s.id })));
	return { ok: true, slug, html: stem + ".html", json: stem + ".json", shotCount: summary.length,
		frameCount: summary.reduce((n, s) => n + s.frames.length, 0), issueCount: issues.length, issues: issues.slice(0, 20) };
}
