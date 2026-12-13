import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { withEpisodeLockSync, writeTextAtomic } from "./episode-io.mjs";
import { frameShotCamera } from "./shot-camera.mjs";
import { checkCuts } from "./visual-check.mjs";
import { compareFrames } from "./visual-pixels.mjs";

const correctable = new Set(["outside", "subtitle", "overlap", "face-back", "face-profile", "face-bowed"]);
const key = issue => issue.code + "/" + issue.message;

function* candidates(scene, shot, row) {
	const plans = [{}];
	if (shot.direction.focus === "face") {
		// With a partner keep the side chosen by the sequence director.
		if (!shot.direction.partner) plans.push({ view: "front" }, { view: "front34L" }, { view: "front34R" });
		else plans.push({ variant: 2 }, { variant: 3 }, { variant: 1 });
	} else plans.push({ variant: 2 }, { variant: 3 }, { variant: 1 });
	const seen = new Set([JSON.stringify(row.cameraKeys)]);
	for (const { variant, ...settings } of plans) {
		const r = frameShotCamera(scene, { shot, row, settings, variant, quick: true });
		if (r.blocked || !r.keys?.length || (r.keptAfter ?? r.after)?.head < 1) continue;
		if (shot.direction.focus === "hands" && r.composition !== "hands") continue;
		const hash = JSON.stringify(r.keys);
		if (seen.has(hash)) continue;
		seen.add(hash);
		yield { cameraKeys: r.keys, camera: { ...row.camera, mode: "keys" }, subjectIds: [r.character.id] };
	}
}

function newBadCut(timeline, results, index, candidate) {
	const cuts = shots => {
		const rows = shots.map(({ id, frames }) => ({ id, frames, issues: [] }));
		checkCuts(timeline, rows);
		return new Set(rows.flatMap(r => r.issues.map(i => r.id + "/" + key(i))));
	};
	const before = cuts(results);
	const after = cuts(results.map((r, i) => i === index ? candidate : r));
	return [...after].some(k => !before.has(k));
}

/** Why the automatic reframe leaves this shot as it is (a short French reason), or null when it may try cameras on it. */
export function fixBlock(timeline, shot, row) {
	const d = shot.direction;
	if (!timeline.cinematic) return "plan sans mise en scène (cinematic)";
	if (!row) return "prise absente du projet";
	if (!d?.camera) return "aucune intention de caméra (direction.camera)";
	if (d.camera.locked) return `caméra verrouillée (${d.camera.reason || "verrouillée"}) : à recadrer avec video_frame_shot`;
	if (row.camera?.mode && row.camera.mode !== "keys") return `caméra en mode ${row.camera.mode}, pas en clés`;
	if (!["face", "hands", "pair"].includes(d.focus)) return `cadrage ${d.focus || "sans focus"} : seuls face, hands et pair se recadrent`;
	return null;
}

// Render candidate keys using the same Studio state and the original frame
// numbers. No changes to the saved document until all checks have completed.
export async function fixTake({ scene, shot, row, results, index, timeline, capture, propose = candidates }) {
	const old = results[index];
	if (fixBlock(timeline, shot, row) || !old.issues.some(i => correctable.has(i.code))) return null;
	const before = new Set(old.issues.map(key));
	const attempts = [];
	old.correction = { accepted: false, attempts };
	for (const patch of propose(scene, shot, row)) {
		if (attempts.length >= 3) break;
		const next = { ...row, ...patch };
		const trial = { ...scene, shotDocument: { ...scene.shotDocument, shots: scene.shotDocument.shots.map(r => r === row ? next : r) } };
		const result = await capture(trial, next);
		const attempt = { issues: result.issues.map(i => i.code) };
		attempts.push(attempt);
		if (result.issues.length >= old.issues.length || result.issues.some(i => !before.has(key(i)))) continue;
		if (!result.frames.some((f, i) => compareFrames(f.png, old.frames[i].png).change > 0.001)) {
			attempt.rejected = "unchanged";
			continue;
		}
		if (newBadCut(timeline, results, index, result)) {
			attempt.rejected = "same-cut";
			continue;
		}
		results[index] = { ...result, correction: { accepted: true, attempts, resolved: old.issues.filter(i => !result.issues.some(n => key(n) === key(i))) } };
		return { scene: scene.id, shot: shot.id, patch };
	}
	return null;
}

export function saveCorrections(paths, source, plan, changes) {
	if (!changes.length) return null;
	const doc = JSON.parse(source);
	for (const change of changes) {
		const scene = doc.scenes.scenes.find(s => s.id === change.scene);
		const row = scene?.shotDocument?.shots?.find(s => s.id === change.shot);
		if (!row) throw Error("Prise introuvable pendant la sauvegarde.");
		Object.assign(row, change.patch);
	}
	const backup = join(paths.outDir, "before-reframe-" + randomUUID() + ".cclayproject");
	withEpisodeLockSync(paths, () => {
		if (readFileSync(paths.projectFile, "utf8") !== source || readFileSync(paths.timelineFile, "utf8") !== plan)
			throw Error("Le projet ou le montage a changé pendant le contrôle. Aucun recadrage enregistré.");
		writeTextAtomic(backup, source);
		writeTextAtomic(paths.projectFile, JSON.stringify(doc));
	});
	return backup;
}
