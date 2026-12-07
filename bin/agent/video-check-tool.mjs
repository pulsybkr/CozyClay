// video_check_shots: the shots of the set open in the Studio, captured in the Studio itself (capture_framing_png at the
// frame video_stills would draw, ~1 s a shot instead of a headless Chrome start) and judged by Jev (judge.mjs). The
// captures go to out/stills with the hash video_stills checks, so the storyboard review finds them cached. The verdicts
// go to out/checks/<sceneId>.json, which the director's gate reads; the agent gets sentences, never the pictures.
// Every checked shot's brightness is measured too (exposure.mjs). Nothing passes unseen: a shot the judge gave no
// verdict for, or a set with no planned shot to check, is a fix, not a pass.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readProjectDocument } from "../../src/project.js";
import { readEpisode } from "../video-studio/episode.mjs";
import { checksFile, judgeRichness, judgeStills, richnessIssues, unjudged, verdictIssues } from "../video-studio/judge.mjs";
import { normalizeSizeKey } from "../video-studio/framing.mjs";
import { declaredOpenAir, isOpenAir } from "../video-studio/open-air.mjs";
import { exposureIssues } from "../video-studio/exposure.mjs";
import { openHeadlessStudio } from "../video-studio/headless-studio.mjs";
import { measureViews, viewFillIssues } from "../video-studio/view-fill.mjs";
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

const SIZE_ORDER = ["EWS", "WS", "MWS", "MS", "MCU", "CU", "ECU"];
const DECOR_SHOTS = 2; // the set's widest shots, the ones that show the most of the place

/** What the characters are drawn as in the pictures (judge.mjs style): the cast's anime figures once dressed in them (a skin, cast-skins.mjs), the box mannequins otherwise; null when mixed or unknown. */
function figureLook(scene) {
	const shown = (scene.stage?.characters ?? []).filter((c) => !c.hidden);
	if (!shown.length) return null;
	const skinned = shown.filter((c) => c.skin).length;
	if (skinned === shown.length) return "anime";
	return skinned || shown.some((c) => c.rigImport) ? null : "mannequin";
}

/** judged: true, "partiel" (some shots without a verdict), or false (no judge, or no verdict at all), with the shots left unjudged. */
function judgedState(judged) {
	const missing = judged.available ? unjudged(judged.verdicts) : [];
	const total = Object.keys(judged.verdicts ?? {}).length;
	return { judged: judged.available && (!missing.length ? true : missing.length < total ? "partiel" : false), unjudged: missing };
}

/** The decor check: the set's widest shots judged for how furnished the place looks (build step). */
async function checkDecor({ scene, rows, planned, output, capture, paths, open }) {
	const widest = [...rows].sort((a, b) => SIZE_ORDER.indexOf(normalizeSizeKey(planned.get(a.id)?.size)) - SIZE_ORDER.indexOf(normalizeSizeKey(planned.get(b.id)?.size))).slice(0, DECOR_SHOTS);
	const frames = [];
	for (const row of widest) frames.push({ id: row.id, png: await capture(stillTarget({ scene, shotRow: row, shot: planned.get(row.id), output }).frame) });
	const judged = await judgeRichness(frames, { open, look: figureLook(scene) });
	const state = judgedState(judged);
	const fix = [...richnessIssues(judged.verdicts, { open }), ...exposureIssues(frames)];
	writeRecord(paths, `${scene.id}.decor`, { at: new Date().toISOString(), sceneId: scene.id, shots: frames.map((f) => f.id), ...state, verdicts: judged.verdicts, fix, notes: [] });
	return {
		ok: true, sceneId: scene.id, shots: frames.map((f) => f.id), ...state, issues: fix,
		next: !judged.available && !fix.length ? "Juge indisponible : vérifie le décor avec une capture." : fix.length ? "Enrichis (ou éclaire, s'il est trop sombre) le décor là où ces plans regardent, puis relance video_check_shots { decor: true } (un plan « non jugé » se relance tel quel)." : "Le décor paraît habité sur ses plans les plus larges.",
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
		"Check the set open in the Studio with a fast picture judge; saves the project first and returns issues as text. Default: captures each shot at its still frame (cached for video_stills) and flags foreground bodies hiding the view, subjects cut, too close or seen from behind, and empty frames (a kind broll or insert shot is judged on its focus: visible, not hidden, not lost or cut); call it after framing a set's shots, fix what it reports with frame_shot, then call it again. decor: true (end of a set's build): judges how furnished the place looks on the set's widest shots.",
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
			if (decor === true) return checkDecor({ scene, rows, planned, output, capture, paths, open: isOpenAir(scene, { open: declaredOpenAir(timeline.sets?.[String(scene.id).replace(/^set-/, "")]) }) });

			const manifestPath = join(paths.stillsDir, "manifest.json");
			const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { shots: {} };
			mkdirSync(paths.stillsDir, { recursive: true });
			const frames = [];
			for (const row of rows) {
				const { frame, hash } = stillTarget({ scene, shotRow: row, shot: planned.get(row.id), output });
				const png = await capture(frame);
				writeFileSync(join(paths.stillsDir, `${row.id}.png`), png);
				manifest.shots[row.id] = { hash, frame, width: output.width, height: output.height, provider: "live-studio" };
				frames.push({ id: row.id, png, ...(isFocusShot(planned.get(row.id)) ? { focus: planned.get(row.id).focus || "the place" } : {}) });
			}
			writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

			const judged = await judgeStills(frames, { look: figureLook(scene) });
			const state = judgedState(judged);
			const { fix, notes } = verdictIssues(judged.verdicts);
			fix.push(...exposureIssues(frames)); // every shot's brightness, measured (no judge needed)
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
