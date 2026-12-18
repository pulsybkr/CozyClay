// video_check_shots: the shots of the set open in the Studio, captured in the Studio itself (capture_framing_png at the
// frame video_stills would draw, ~1 s a shot instead of a headless Chrome start) and judged by Jev (judge.mjs). The
// captures go to out/stills with the hash video_stills checks, so the storyboard review finds them cached. The verdicts
// go to out/checks/<sceneId>.json, which the director's gate reads; the agent gets sentences, never the pictures.
// Every checked shot's brightness is measured too (exposure.mjs), and the acting character's face against the camera
// (face-view.mjs, on the project, no picture), and the action done where the camera sees it (action-view.mjs). Nothing
// passes unseen: a shot the judge gave no verdict for, or a set with no planned shot to check, is a fix, not a pass.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readProjectDocument } from "../../src/project.js";
import { readEpisode } from "../video-studio/episode.mjs";
import { checksFile, judgeStills, verdictIssues } from "../video-studio/judge.mjs";
import { SIZE_ORDER, checkFrames, figureLook, frameOf, judgedState, widestOf } from "../video-studio/check-stills.mjs";
import { normalizeSizeKey } from "../video-studio/framing.mjs";
import { declaredOpenAir, isOpenAir } from "../video-studio/open-air.mjs";
import { exposureIssues } from "../video-studio/exposure.mjs";
import { colorFadeIssues } from "../video-studio/color-fade.mjs";
import { faceViewIssues } from "../video-studio/face-view.mjs";
import { actionViewIssues } from "../video-studio/action-view.mjs";
import { propIssues } from "../video-studio/action-props.mjs";
import { axisIssues } from "../video-studio/axis-check.mjs";
import { presenceIssues } from "../video-studio/presence-check.mjs";
import { primitiveFocusIssues } from "../video-studio/primitive-focus.mjs";
import { feetIssues } from "../video-studio/feet-check.mjs";
import { staleShotIssues } from "../video-studio/stale-shots.mjs";
import { withDrawnParts } from "../video-studio/motion-shapes.mjs";
import { openHeadlessStudio } from "../video-studio/headless-studio.mjs";
import { measureViews, viewFillIssues } from "../video-studio/view-fill.mjs";
import { roomIssues } from "../video-studio/room-bounds.mjs";
import { horizonIssues } from "../video-studio/horizon-check.mjs";
import { isFocusShot } from "../video-studio/shot-kind.mjs";
import { stillOutput, stillTarget } from "../video-studio/stills.mjs";
import { saveEpisodeFromLiveStudio } from "./video-studio-live-bridge.mjs";

const CAPTURE_TIMEOUT_MS = 30_000;

function pngBytes(dataUrl) {
	const match = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl ?? ""));
	if (!match) throw new Error("The Studio answered the capture without a PNG.");
	return Buffer.from(match[1], "base64");
}

/** The capture at the still's size (the judge takes 280-1568 px a side; the storyboard expects the still's size). */
function toStillSize(png, { width, height }) {
	return execFileSync("ffmpeg", ["-loglevel", "error", "-f", "png_pipe", "-i", "-", "-vf", `scale=${width}:${height}`, "-f", "image2pipe", "-vcodec", "png", "-"], { input: png, maxBuffer: 64 * 1024 * 1024 });
}

/** The decor check: the set's widest shots captured, the wide ones judged for how furnished the place looks (build step); brightness on all of them. */
async function checkDecor({ scene, rows, planned, output, capture, paths, open, props, timeline }) {
	const frames = [];
	for (const row of widestOf(rows, (r) => planned.get(r.id)?.size)) frames.push(frameOf(planned.get(row.id), await capture(stillTarget({ scene, shotRow: row, shot: planned.get(row.id), output }).frame), timeline));
	const verdict = await checkFrames(frames, { decor: true, open, look: figureLook(scene) });
	const { judged, unjudged, verdicts, fix, notes } = verdict;
	fix.push(...props);
	writeRecord(paths, `${scene.id}.decor`, { at: new Date().toISOString(), sceneId: scene.id, shots: frames.map((f) => f.id), judged, unjudged, verdicts, fix, notes });
	return {
		ok: true, sceneId: scene.id, shots: frames.map((f) => f.id), judged, unjudged, issues: fix, notes,
		next: verdict.noWide && !fix.length ? "Décor non jugé : aucun plan large (très large, large ou moyen-large) dans ce décor ; ce n'est ni un défaut ni un succès. Ajoute un plan large si le lieu doit être contrôlé, sinon passe à la suite."
			: !verdict.available && !fix.length ? "Juge indisponible : vérifie le décor avec une capture." : fix.length ? "Enrichis (ou éclaire, s'il est trop sombre ou brûlé) le décor là où ces plans regardent, puis relance video_check_shots { decor: true } (un plan « non jugé » se relance tel quel)." : "Le décor paraît habité sur ses plans les plus larges.",
	};
}

/** No shot of the open set is in the timeline: nothing was checked, and the record says so (a fix, never a pass). */
function nothingToCheck({ scene, paths, decor }) {
	const fix = [`aucun plan de la timeline dans le décor « ${scene.name || scene.id} » : rien n'a été contrôlé ; vérifie que les plans de ce décor portent les ids de timeline.json (video_sync_scene, puis frame_shot) et que le bon décor est ouvert, puis relance video_check_shots${decor ? " { decor: true }" : ""}`];
	writeRecord(paths, decor ? `${scene.id}.decor` : scene.id, { at: new Date().toISOString(), sceneId: scene.id, shots: [], judged: false, unjudged: [], verdicts: {}, fix, notes: [] });
	return { ok: false, reason: "no_shots", sceneId: scene.id, shots: [], judged: false, issues: fix, notes: [], next: "Aucun plan contrôlé : ouvre le décor qui porte les plans de la timeline, puis relance video_check_shots." };
}

function writeRecord(paths, name, record) {
	mkdirSync(join(paths.outDir, "checks"), { recursive: true });
	writeFileSync(checksFile(paths, name), `${JSON.stringify(record, null, 2)}\n`, "utf8");
}

export function createVideoCheckTool({ fn, rootDir, live }) {
	return fn(
		"video_check_shots",
		"Check the set open in the Studio with a fast picture judge; saves the project first and returns issues as text. Default: captures each shot at its still frame (cached for video_stills) and flags foreground bodies hiding the view, subjects cut, too close or seen from behind, and empty frames (a kind broll or insert shot is judged on its focus: visible, not hidden, not lost or cut); the acting character's face is also measured on the 3D scene, judge or not (from behind, in profile, or head bowed under the camera), and so is its action on a scene shot (the hand far from the object it touches, the body inside a piece of furniture, the head out of the picture); two shots in a row that frame the same two characters from both sides of the line between them are a note (180-degree rule); a character framed in a scene shot when absent from shots[].present is a blocking fix (heuristic note when present is omitted; B-roll, inserts and sets.<id>.extras exempt); call it after framing a set's shots, fix what it reports with frame_shot, then call it again. decor: true (end of a set's build): judges how furnished the place looks on the set's widest shots.",
		{ slug: { type: "string" }, decor: { type: "boolean", description: "Judge the set's dressing on its widest shots instead of the shots' framing" } },
		["slug"],
		async ({ slug, decor }) => {
			if (!live.liveHub?.command || !live.workspaceHandle) return { ok: false, reason: "no_live_studio", note: "Aucun Studio ouvert : rien à capturer." };
			const saved = await saveEpisodeFromLiveStudio({ slug, rootDir, ...live });
			if (!saved.saved) return { ok: false, reason: saved.reason, note: saved.note };
			const { paths } = readEpisode(slug, { rootDir });
			const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
			if (!parsed.ok) throw new Error(`Projet invalide (${parsed.reason}).`);
			const doc = parsed.project.scenesDocument;
			const scene = doc.scenes.find((sc) => sc.id === (saved.activeSceneId ?? doc.activeSceneId)) ?? doc.scenes[0];
			const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
			const planned = new Map((timeline.shots ?? []).map((shot) => [shot.id, shot]));
			const output = stillOutput(timeline.aspect, 0.5);
			const rows = (scene.shotDocument?.shots ?? []).filter((row) => planned.has(row.id));
			const capture = async (frame) => toStillSize(pngBytes((await live.liveHub.command("capture_framing_png", { frame }, live.workspaceHandle, { timeoutMs: CAPTURE_TIMEOUT_MS }))?.dataUrl), output);
			if (!rows.length) return nothingToCheck({ scene, paths, decor: decor === true });
			// a prop an action takes or carries and that no object of the set is named after (action-props.mjs), said at both checks
			const props = propIssues(timeline, [scene], { set: String(scene.id).replace(/^set-/, "") });
			const open = isOpenAir(scene, { open: declaredOpenAir(timeline.sets?.[String(scene.id).replace(/^set-/, "")]) });
			const aspect = timeline?.aspect === "16:9" ? 16 / 9 : 9 / 16;
			// an open-air set: each wide shot's horizon, from its own camera (horizon-check.mjs); a closed one: cameras outside its walls
			const horizon = open ? horizonIssues(scene, rows.map((row) => ({ row, shot: planned.get(row.id) })), { aspect }) : { fix: [], notes: [] };
			const room = open ? horizon.fix : roomIssues(scene, rows, { open, aspect });
			if (decor === true) return checkDecor({ scene, rows, planned, output, capture, paths, props: [...props, ...room], open, timeline });

			const manifestPath = join(paths.stillsDir, "manifest.json");
			const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { shots: {} };
			mkdirSync(paths.stillsDir, { recursive: true });
			const frames = [];
			for (const row of rows) {
				const { frame, hash } = stillTarget({ scene, shotRow: row, shot: planned.get(row.id), output });
				const png = await capture(frame);
				writeFileSync(join(paths.stillsDir, `${row.id}.png`), png);
				manifest.shots[row.id] = { hash, frame, width: output.width, height: output.height, provider: "live-studio" };
				frames.push(frameOf(planned.get(row.id), png, timeline));
			}
			writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

			const judged = await judgeStills(frames, { look: figureLook(scene) });
			const state = judgedState(judged);
			const { fix, notes } = verdictIssues(judged.verdicts);
			fix.push(...exposureIssues(frames)); // every shot's brightness, measured (no judge needed)
			notes.push(...colorFadeIssues(frames)); // wide/medium colour fade check (noir/dread/flashback exempt)
		// the acting character's face against the camera at the captured frame, measured on the project (no judge needed)
		const face = faceViewIssues(scene, rows.map((row) => ({ shot: planned.get(row.id), row, frame: manifest.shots[row.id].frame })));
		// the action done where the camera sees it, measured on the project (no judge needed): hand on drawn shapes, furniture, head in the picture
		const shaped = { ...scene, objects: await withDrawnParts(scene.objects ?? [], parsed.project.assets) };
		const motionOf = (id) => { const f = join(paths.dir, "motions", `${id}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; };
		const shotItems = rows.map((row) => ({ shot: planned.get(row.id), row, motion: motionOf(row.id) }));
		const action = actionViewIssues(shaped, shotItems);
		const setId = String(scene.id).replace(/^set-/, "");
		const presence = presenceIssues(timeline, [scene], { set: setId });
		fix.push(...face.fix, ...action.fix, ...presence.fix, ...primitiveFocusIssues(timeline, [scene], { set: setId }).fix, ...props, ...room);
		// two shots in a row of this set filming the same two characters, or a shot / reverse shot, from both sides of the line between them (axis-check.mjs), presence (presence-check.mjs), foot contact (feet-check.mjs) and stale compiled shots (stale-shots.mjs): notes
		notes.push(
			...horizon.notes,
			...face.notes,
			...action.notes,
			...axisIssues(timeline, [scene], { set: setId }).notes,
			...presence.notes,
			...feetIssues(scene, shotItems).notes,
			...staleShotIssues(scene, shotItems).notes,
		);
			// what each camera really sees, measured on rays (no judge): the bare wall and the void, with where they are
			try {
				// a close shot (MCU and tighter) shows a plain wall behind a face: only the wide and medium ones are measured. A set with almost nothing in it is the dressing check's business (set-quality.mjs), not a view to measure
				const looked = (scene.objects ?? []).length < 5 ? [] : rows.filter((row) => !isFocusShot(planned.get(row.id)) && SIZE_ORDER.indexOf(normalizeSizeKey(planned.get(row.id)?.size)) <= SIZE_ORDER.indexOf("MS"));
				if (!looked.length) throw new Error("rien à mesurer");
				fix.push(...viewFillIssues(await measureViews({ projectRaw: readFileSync(paths.projectFile, "utf8"), sceneId: scene.id, rows: looked, openStudio: openHeadlessStudio })));
			} catch (error) {
				notes.push(`mesure du vide indisponible (${error.message})`);
			}
			writeRecord(paths, scene.id, { at: new Date().toISOString(), sceneId: scene.id, shots: frames.map((f) => f.id), ...state, model: judged.model ?? null, verdicts: judged.verdicts, fix, notes });
			const others = fix.length - state.unjudged.length;
			return {
				ok: true, sceneId: scene.id, shots: frames.map((f) => f.id), ...state, issues: fix, notes,
				next: others > 0 ? `Corrige ces plans (frame_shot pour le cadrage, la lumière du décor pour un plan trop sombre), puis relance video_check_shots${state.unjudged.length ? " (les plans « non jugé » seront jugés à nouveau)" : ""}.`
					: state.unjudged.length ? `Le juge n'a pas répondu pour ${state.unjudged.map((miss) => miss.id).join(", ")} : ces plans ne sont pas validés ; relance video_check_shots.`
						: !judged.available ? "Juge indisponible (pas de TYPESAFE_API_KEY) : vérifie les plans avec verify_result." : "Les plans de ce décor passent le contrôle.",
			};
		},
	);
}
