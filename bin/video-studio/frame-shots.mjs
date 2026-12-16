// video_frame_shot (MCP and the Studio's agent): the camera of planned shots worked out on the whole shot (shot-camera.mjs)
// and written into episodes/<slug>/project.cclayproject as the Studio's frame_shot writes a framed shot: camera keys, keys
// mode, the shot's subject named (the keys' moves ride that subject, src/camera-move.js cameraMoveAt). A cutaway or an
// insert is never framed on a character: left as it is, or aimed at the focus it is given (focus.mjs). Two shots in a row
// of one set left with the same camera (same size and view, cameras under SAME_M and SAME_DEG apart) are told.
// reframeHint is video_animate_shot's line when the motion it installed takes the subject out of its shot's camera.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { withEpisodeLockSync, writeJsonAtomic } from "./episode-io.mjs";
import { createProjectDocument, readProjectDocument } from "../../src/project.js";
import { fovToFocalMm, shotAspectRatio } from "../../src/shot.js";
import { readEpisode } from "./episode.mjs";
import { focusCameraKeys } from "./focus.mjs";
import { measureSceneMeshes } from "./mesh-geometry.mjs";
import { normalizeSizeKey, normalizeViewKey } from "./framing.mjs";
import { isFocusShot, normalizeKind } from "./shot-kind.mjs";
import { isWallLike } from "./set-quality.mjs";
import { cameraTrack, num, shotCast } from "./shot-body.mjs";
import { frameShotCamera, SIZE_SLACK } from "./shot-camera.mjs";
import { clearView } from "./frame-clear-view.mjs";

const SAME_M = 0.5, SAME_DEG = 15; // two cameras this close, looking this alike, make the same picture
const DEG = 180 / Math.PI;
const pct = (share) => `${Math.round(share * 100)} %`;
const r2 = (n) => Number(n.toFixed(2));
const forward = (f) => [-Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), -Math.cos(f.yaw) * Math.cos(f.pitch)];

export const FRAME_SHOT_HELP = `Frame one episode shot's camera on the whole shot, in episodes/<slug>/project.cclayproject (camera keys, as the Studio's frame_shot writes them). With no setting it lays the plan's size, view and move (timeline.json) round where the shot's subject really is during its take, from the side its body faces, then turns the camera, and widens its lens ${Math.round((SIZE_SLACK - 1) * 100)} % at most, so the whole head, and the hands and the action's object from a medium shot outward, stay in the picture from the first frame to the last. It moves the camera: it never changes the size, the view or the move, and it does not centre the subject. Settings, to vary the shots: size and view in the plan's words (view: front, front three-quarter left/right, profile left/right, rear three-quarter left/right for over the shoulder, back, high, low, overhead), height (camera metres over the floor: above the eyes looks down, below them looks up), offset (metres sideways, + to the camera's right: the subject moves off-centre to the left). A cutaway or an insert is never framed on a character: it is left as it is, or aimed at focus (a set object, in words); a car, a cabinet or another solid piece between its camera and the focus makes it try the nearby views and heights too (told in changed), or name the obstacle when none is clear. A wall or furniture hiding the head makes it try the nearby views itself (the view asked lower and higher, then front three-quarter, front, the other three-quarter, high, low; the size and the move kept, never the same size and view as the shot before or after when another is clear) and write the first clear one, told in the answer's changed field; with none clear it writes nothing and lists the views tried and what blocks each. The answer gives the camera set (position, height, aim, lens), the share of the shot the head is in the picture before and after, and the next or previous shot of the set left with the same framing. Call it again after video_animate_shot moves a subject.`;

function load(slug, rootDir) {
	const { episode, paths } = readEpisode(slug, { rootDir });
	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}): ${paths.projectFile}`);
	const where = new Map();
	measureSceneMeshes(parsed.project.scenesDocument.scenes, parsed.project.assets);
	for (const scene of parsed.project.scenesDocument.scenes ?? []) for (const row of scene.shotDocument?.shots ?? []) where.set(row.id, { scene, row });
	return { episode, paths, timeline, project: parsed.project, where, planned: new Map((timeline.shots ?? []).map((s) => [s.id, s])) };
}

/** The camera a row starts on, as the Studio plays it (null without one). */
const startCamera = (scene, row) => cameraTrack(scene, row, shotCast(scene, Math.round(num(row.endFrame))))(Math.round(num(row.startFrame)));

/** A framing told to the agent: where the camera stands and looks, its lens, how far the head is. */
function cameraOf(keys, ref, stage) {
	const f = keys[0].framing, fwd = forward(f), dist = Math.hypot(ref[0] - f.pos.x, ref[1] - f.pos.y, ref[2] - f.pos.z);
	const focalMm = fovToFocalMm(f.fovDeg / DEG, stage?.sensorId, shotAspectRatio(stage?.shotAspect));
	return { position: [f.pos.x, f.pos.y, f.pos.z], height: f.pos.y, lookAt: fwd.map((v, k) => r2([f.pos.x, f.pos.y, f.pos.z][k] + v * dist)), focalMm: Math.round(focalMm), fovDeg: f.fovDeg, distance: r2(dist), keys: keys.length };
}

/** How far the camera moved and turned at the shot's start: { metres, degrees }, or null without a camera before. */
function change(before, after) {
	if (!before?.pos) return null;
	const a = forward(before), b = forward(after), cos = a.reduce((s, v, k) => s + v * b[k], 0);
	return { metres: r2(Math.hypot(after.pos.x - before.pos.x, after.pos.y - before.pos.y, after.pos.z - before.pos.z)), degrees: Math.round(Math.acos(Math.max(-1, Math.min(1, cos))) * DEG) };
}

/** One scene shot framed on its subject: the row's new fields and what is told, or a status that writes nothing. */
function sceneShot(scene, shot, row, asked, dry, planShot = shot, avoid) {
	let r = frameShotCamera(scene, { shot, row, settings: asked }), settings = asked, changed = null, tried = null;
	if (r.blocked) { const found = clearView(scene, { shot, row, settings: asked }, r, avoid); if (found.r) ({ r, settings, changed } = found); else tried = found.tried; }
	if (r.why) return { status: "skipped", why: r.why };
	const planView = planShot?.view ?? shot.view ?? "front", planSize = planShot?.size ?? shot.size ?? "MS";
	const viewChanged = Boolean(settings.view && normalizeViewKey(settings.view) !== normalizeViewKey(shot.view));
	const sizeChanged = Boolean(settings.size && normalizeSizeKey(settings.size) !== normalizeSizeKey(shot.size));
	const view = settings.view && normalizeViewKey(settings.view) !== normalizeViewKey(planView) ? ` The plan says view "${planView}": ${dry ? "set it in the plan too (video_plan)" : `updated in timeline.json to "${settings.view}"`} so the checks measure the face for it.` : "";
	if (r.blocked) return { status: "blocked", text: `A ${isWallLike(r.blocked) ? "wall" : "piece of furniture"} ("${r.blocked.name || r.blocked.id}") stands between the camera and ${r.character.id}'s head on most of the shot: nothing written.${tried ? ` Views tried, size and move kept: ${tried.map((t) => `${t.view}${t.height !== undefined ? ` at ${t.height} m` : ""} (${t.obstacle})`).join("; ")}. Move the object or the character that hides the head.` : r.other ? ` The other side is clear: view "${r.other}".` : " Move the camera (height, offset), the object or the character."}`, ...(tried ? { tried } : {}) };
	const notes = [], check = r.keptAfter ?? r.after;
	const detail = r.composition === "hands" || r.composition === "object";
	if (changed) notes.push(`The ${changed.from.view} view was blocked (${changed.because}): framed from the ${changed.to.view} view${changed.to.height !== undefined ? ` at ${changed.to.height} m` : ""} instead, the size and the move kept.`);
	if (detail) {
		if (check.all < 1) notes.push(`The ${r.composition} leave the safe area on ${pct(1 - check.all)} of the shot.`);
	} else if (check.head < 1) notes.push(`The head still leaves the picture on ${pct(1 - check.head)} of the shot: it travels ${r2(r.travel)} m, more than a still ${r.size} keeps; widen the size in the plan, shorten the travel, or plan a move that goes with it.`);
	else if (r.entryExit && r.after.head < 1) notes.push(`Entry/exit allowed by the action (${r.entryExit.enters && r.entryExit.leaves ? "entrance and exit" : r.entryExit.enters ? "entrance" : "exit"}): the head stays in the picture on 100 % of the interior of the shot (${pct(r.after.head)} overall).`);
	else if (check.all < 1) notes.push(`The hands or the action's object leave the picture on ${pct(1 - check.all)} of the shot (the head stays in).`);
	if (view) notes.push(view.trim());
	if (settings.size && normalizeSizeKey(settings.size) !== normalizeSizeKey(planSize) && !dry) notes.push(`The plan size "${planSize}" was updated in timeline.json to "${settings.size}" so the checks read the played size.`);
	const before = startCamera(scene, row);
	const planPatch = !dry && (viewChanged || sizeChanged) ? { ...(viewChanged ? { view: settings.view } : {}), ...(sizeChanged ? { size: settings.size } : {}) } : null;
	return {
		status: "framed", character: r.character.id, row: { cameraKeys: r.keys, camera: { ...(row.camera ?? {}), mode: "keys" }, subjectIds: [r.character.id] }, planPatch,
		told: { subject: r.character.id, size: r.size, view: r.view, move: shot.move ?? "static", camera: cameraOf(r.keys, r.ref, scene.stage), ...(changed ? { changed } : {}), ...(r.widened > 1.01 ? { lensWidened: r2(r.widened) } : {}),
			...(planPatch ? { timelineUpdated: planPatch } : {}),
			...(r.composition ? { composition: r.composition } : {}),
			...(r.contact ? { contactInPicture: pct(check.all), contactFrames: r.contact } : {}),
			headInPicture: { before: pct(r.previousHead ?? r.before.head), after: pct(r.visibleHead ?? r.after.head) }, allInPicture: { before: pct(r.before.all), after: pct(r.after.all) },
			headTravel: r2(r.travel), ...(before ? { moved: change(before, r.keys[0].framing) } : {}), ...(row.camera?.mode && row.camera.mode !== "keys" ? { replaced: `${row.camera.mode} camera` } : {}), ...(notes.length ? { notes } : {}) },
	};
}

/** A cutaway or an insert: aimed at the focus it is given; asked alone, at the plan's own focus in the set as it now
 *  stands (a piece moved since); else left as it is (framing a whole set keeps a cutaway placed by hand). Never framed
 *  on a character. */
function focusShot(scene, shot, row, settings, aspect, alone = false) {
	if (!settings.focus && !settings.size && !settings.view && !(alone && (shot.focus || shot.focusAt))) return { status: "skipped", why: `${normalizeKind(shot.kind) === "insert" ? "an insert" : "a cutaway"}: not framed on a character; give focus (a set object, in words) to aim it` };
	const aimed = { ...shot, ...(settings.focus ? { focus: settings.focus, focusAt: undefined } : {}), ...(settings.size ? { size: settings.size } : {}), ...(settings.view ? { view: settings.view } : {}) };
	const report = {}, keys = focusCameraKeys(scene, aimed, { startFrame: num(row.startFrame), endFrame: num(row.endFrame), aspect, report });
	const unused = ["height", "offset"].filter((k) => settings[k] !== undefined), notes = [...(unused.length ? [`${unused.join(" and ")} not used on a cutaway or an insert.`] : []), ...(report.notes ?? [])];
	return { status: "framed", row: { cameraKeys: keys, camera: { ...(row.camera ?? {}), mode: "keys" } }, told: { focus: aimed.focus, size: normalizeSizeKey(aimed.size), view: normalizeViewKey(aimed.view), keys: keys.length, ...(report.changed ? { changed: report.changed } : {}), ...(notes.length ? { notes } : {}) } };
}

/** The "SIZE view" kinds of the scene shots just before and after `id` in the edit, in its set: a view should not repeat them. */
function neighbourKinds(state, id) {
	const shots = state.timeline.shots ?? [], i = shots.findIndex((s) => s.id === id), here = shots[i], kinds = new Set();
	for (const n of [shots[i - 1], shots[i + 1]]) if (n && here && n.set === here.set && !isFocusShot(n)) kinds.add(`${normalizeSizeKey(n.size)} ${normalizeViewKey(n.view)}`);
	return kinds;
}

/** The pairs of shots in a row of one set whose cameras make the same picture, one of them among `ids`: sentences. */
function sameFramings(state, ids, settingsOf) {
	const lines = [], shots = state.timeline.shots ?? [];
	for (let i = 1; i < shots.length; i++) {
		const [a, b] = [shots[i - 1], shots[i]], wa = state.where.get(a.id), wb = state.where.get(b.id);
		if (a.set !== b.set || !wa || !wb || wa.scene !== wb.scene || (!ids.has(a.id) && !ids.has(b.id))) continue;
		const kind = (s) => [normalizeSizeKey(settingsOf(s.id).size ?? s.size), normalizeViewKey(settingsOf(s.id).view ?? s.view)].join(" ");
		const ca = startCamera(wa.scene, wa.row), cb = startCamera(wb.scene, wb.row);
		if (kind(a) !== kind(b) || !ca?.pos || !cb?.pos) continue;
		const { metres, degrees } = change(ca, cb);
		if (metres < SAME_M && degrees < SAME_DEG) lines.push(`${a.id} and ${b.id} follow each other with the same framing (${kind(a)}, cameras ${metres} m and ${degrees}° apart): two shots in a row should not; change the view, the size or the height of one (video_frame_shot { view, size, height }).`);
	}
	return lines;
}

/**
 * frameEpisodeShots({ slug, rootDir, shotId | shots, size, view, height, offset, focus, dry }) -> { ok, framed, shots: [{ id,
 * status, ... }], sameFraming: [sentences], written }. Settings are for one shot only; several shots take their plan's.
 */
export function frameEpisodeShots({ slug, rootDir, shotId = null, shots = null, size, view, height, offset, focus, dry = false } = {}) {
	const ids = [...new Set(shots?.length ? shots : shotId ? [shotId] : [])];
	if (!ids.length) throw new Error("video_frame_shot needs shotId (or shots: [ids]).");
	const settings = Object.fromEntries(Object.entries({ size, view, height, offset, focus }).filter(([, v]) => v !== undefined && v !== null && v !== ""));
	if (ids.length > 1 && Object.keys(settings).length) throw new Error("size, view, height, offset and focus set one shot's camera: send them with one shotId.");
	const { paths: lockPaths } = readEpisode(slug, { rootDir });
	return withEpisodeLockSync(lockPaths, () => {
		const state = load(slug, rootDir), report = [], locked = [];
	let timelineChanged = false;
	for (const id of ids) {
		const shot = state.planned.get(id), at = state.where.get(id);
		if (!shot || !at) { report.push({ id, status: "skipped", why: shot ? "not synced into the project (video_sync_scene)" : "not in timeline.json" }); continue; }
		const planShot = (state.episode?.shots ?? []).find((s) => s.id === id) ?? shot;
		const out = isFocusShot(shot) ? focusShot(at.scene, shot, at.row, settings, state.timeline.aspect || "9:16", ids.length === 1) : sceneShot(at.scene, shot, at.row, settings, dry, planShot, neighbourKinds(state, id));
		if (out.row && !dry) {
			Object.assign(at.row, out.row);
			if (shot.direction?.camera && Object.keys(settings).length) {
				shot.direction.camera.locked = true;
				shot.direction.camera.reason = "Cadrage manuel";
				timelineChanged = true; locked.push(id);
			}
		}
		if (out.planPatch && !dry) {
			Object.assign(shot, out.planPatch);
			if (shot.direction?.camera) for (const seg of state.timeline.segments ?? []) if (seg.shot === id) Object.assign(seg, out.planPatch);
			timelineChanged = true;
		}
		report.push({ id, status: out.status, ...(out.why ? { why: out.why } : {}), ...(out.text ? { text: out.text } : {}), ...(out.tried ? { tried: out.tried } : {}), ...(out.told ?? {}) });
	}
	const framed = report.filter((r) => r.status === "framed").map((r) => r.id), written = framed.length > 0 && !dry;
	if (written) {
		const { project, paths, episode } = state;
		writeJsonAtomic(paths.projectFile, createProjectDocument({ scenesDocument: project.scenesDocument, workspaceLayout: project.workspaceLayout, name: project.name || episode.title || paths.slug, castStyle: project.castStyle, assets: project.assets, savedAt: Date.now(), workflow: project.workflow }));
		if (timelineChanged) writeJsonAtomic(paths.timelineFile, state.timeline);
	}
	const sameFraming = sameFramings(state, new Set(framed), (id) => (ids.length === 1 && id === ids[0] ? settings : {}));
	const sceneId = framed.length ? state.where.get(framed[0]).scene.id : null;
	return { ok: report.every((r) => r.status !== "blocked"), slug: state.paths.slug, sceneId, framed, written, shots: report, ...(sameFraming.length ? { sameFraming } : {}), ...lockNote(state.paths, locked) };
	});
}

/** { autoFix: sentence } when a framing by hand locked a cinematic shot's camera: before any autoFix (no
 *  visual-review.json yet) it says to run autoFix first, as the hand's framing makes autoFix leave the shot; after, it
 *  says the shot is now the hand's. Said in the tool's answer, it outlives an agent's summarised context. */
function lockNote(paths, locked) {
	if (!locked.length) return {};
	const list = locked.join(", ");
	if (!["visual-review.json", "visual-selection.json"].some((f) => existsSync(join(paths.outDir, f)))) return { autoFix: `${list}: camera now locked (Cadrage manuel), and no video_stills { autoFix: true } has run on this episode yet. autoFix leaves a locked camera: on a cinematic plan run video_stills { autoFix: true } first, then frame by hand only the shots it leaves (its skipped), and render the stills once after the last framing, not after each.` };
	return { autoFix: `${list}: camera now locked (Cadrage manuel); autoFix will leave it. Render the stills once after the last framing, not after each.` };
}

/**
 * video_animate_shot's line after an install: { camera: sentence } when the shot's camera, as it stands, loses the
 * subject's head on part of the shot or stands far off the distance its size wants (the motion moved the subject), else {}.
 */
export function reframeHint({ slug, shotId, rootDir }) {
	try {
		const state = load(slug, rootDir), shot = state.planned.get(shotId), at = state.where.get(shotId);
		if (!shot || !at || isFocusShot(shot)) return {};
		const r = frameShotCamera(at.scene, { shot, row: at.row });
		const before = startCamera(at.scene, at.row);
		if (!r.keys || !before?.pos) return {};
		const far = Math.hypot(r.ref[0] - before.pos.x, r.ref[1] - before.pos.y, r.ref[2] - before.pos.z) / cameraOf(r.keys, r.ref, at.scene.stage).distance;
		const stage = r.character, off = Math.hypot(r.ref[0] - num(stage.x), r.ref[2] - num(stage.z));
		if (r.before.head >= 1 && far > 0.8 && far < 1.25) return {};
		return { camera: `The subject now acts ${r2(off)} m from where the stage puts it (its head travels ${r2(r.travel)} m in the shot): ${shotId}'s camera keeps its head in the picture on ${pct(r.before.head)} of the shot, at ${Math.round(far * 100)} % of the distance its size wants. Call video_frame_shot { slug, shotId: "${shotId}" } to frame it again: it keeps the plan's size, view and move.` };
	} catch (error) {
		return { camera: `${shotId}'s camera not measured (${String(error?.message ?? error).slice(0, 80)}).` };
	}
}
