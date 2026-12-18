// CozyClay 3D Video Studio MCP tools: the picture check on the episode's stills (video_check_shots) and the anime cast
// (video_cast). Both work on the episode's files, no Studio open. The check reads the stills video_stills drew
// (out/stills, its manifest's hash says whether a still is still the shot as the project stands) and writes the same
// record as the Studio agent's check (out/checks/<sceneId>[.decor].json); the client gets sentences and paths, never the
// pictures. The acting character's face against the camera, and whether the action is done where the camera sees it
// (the hand on its object, the body out of the furniture, the head in the picture), are measured on the project itself
// (face-view.mjs, action-view.mjs). The cast makes the figures through cast.mjs and puts them on the project's characters (cast-skins.mjs).
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "../bin/video-studio/process-guard.mjs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { readProjectDocument } from "../src/project.js";
import { readEpisode } from "../bin/video-studio/episode.mjs";
import { checksFile } from "../bin/video-studio/judge.mjs";
import { checkFrames, figureLook, frameOf, nextStep, setsToCheck, stillLines, stillState } from "../bin/video-studio/check-stills.mjs";
import { faceViewIssues } from "../bin/video-studio/face-view.mjs";
import { actionViewIssues } from "../bin/video-studio/action-view.mjs";
import { propIssues } from "../bin/video-studio/action-props.mjs";
import { axisIssues } from "../bin/video-studio/axis-check.mjs";
import { presenceIssues } from "../bin/video-studio/presence-check.mjs";
import { primitiveFocusIssues } from "../bin/video-studio/primitive-focus.mjs";
import { feetIssues } from "../bin/video-studio/feet-check.mjs";
import { staleShotIssues } from "../bin/video-studio/stale-shots.mjs";
import { roomIssues } from "../bin/video-studio/room-bounds.mjs";
import { horizonIssues } from "../bin/video-studio/horizon-check.mjs";
import { withDrawnParts } from "../bin/video-studio/motion-shapes.mjs";
import { generateCast, markCastUnavailable, plannedNames, readCast } from "../bin/video-studio/cast.mjs";
import { applyCastSkins } from "../bin/video-studio/cast-skins.mjs";
import { catalogLines, vroidAvailable, vroidUrl } from "../bin/video-studio/vroid.mjs";

export const VIDEO_CHECK_TOOL_ANNOTATIONS = Object.freeze({
	video_check_shots: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
	video_cast: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
});

const errResult = (name, error) => ({ content: [{ type: "text", text: `${name} failed: ${error.message}` }], isError: true });
const json = (text, body) => text(JSON.stringify(body, null, 2));

// The same catalogue categories and recipe help as the Studio agent's video_cast (bin/agent/video-cast-tool.mjs).
const CATEGORIES = ["hairSets", "tops", "bottoms", "onepiece", "shoes", "faceSets", "glasses", "hat", "neck", "clothingSets"];
const RECIPE_HELP = "recipe (VRoid schema v2): { schemaVersion: 2, gender: 'male'|'female', skin: { tint }, hair: { hairSet, color }, face: { eyeTint }, outfit: { tops, bottoms, shoes, onepiece?, glasses?, hat? }, makeup?: { preset } }. ids from browse. skin.tint MULTIPLIES the base skin: light skin #ffffff to #f7e3d6, tan #d9a07a, brown #a86644, dark #6b4330 (a pinkish tint on light skin turns it tan). Colours are hex. The height comes from the Studio (proportions.heightScale is forced to 100).";

const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback);

/** One set's stills checked and its record written: what the response says of that set. */
async function checkSet({ entry, paths, manifest, slug, decor, timeline, assets }) {
	const states = {}, frames = [];
	for (const { shot, row } of entry.shots) {
		const file = join(paths.stillsDir, `${shot.id}.png`);
		states[shot.id] = stillState({ scene: entry.scene, row, shot, entry: manifest.shots?.[shot.id], exists: existsSync(file) });
		if (states[shot.id] === "fresh") frames.push(frameOf(shot, readFileSync(file), timeline));
	}
	const stills = stillLines({ slug, scene: entry.scene, states });
	const verdict = await checkFrames(frames, { decor, open: entry.open, look: figureLook(entry.scene) });
	// the acting character's face against the camera, measured on the project (no still, no judge needed); the still's frame when it is fresh
	const face = decor ? { fix: [], notes: [] } : faceViewIssues(entry.scene, entry.shots.map(({ shot, row }) => ({ shot, row, frame: states[shot.id] === "fresh" ? manifest.shots[shot.id].frame : null })));
	// the action done where the camera sees it (action-view.mjs): drawn parts of objects + MCP motions/<shot>.json target
	const shaped = decor ? entry.scene : { ...entry.scene, objects: await withDrawnParts(entry.scene.objects ?? [], assets) };
	const shotItems = decor ? [] : entry.shots.map((it) => ({ ...it, motion: readJson(join(paths.dir, "motions", `${it.shot.id}.json`), null) }));
	const action = decor ? { fix: [], notes: [] } : actionViewIssues(shaped, shotItems);
	// a prop an action takes or carries and that no object of the set is named after (action-props.mjs), said at both checks
	// two shots in a row of this set filming the same two characters, or a shot / reverse shot, from both sides of the line between them (axis-check.mjs): a note
	const aspect = timeline?.aspect === "16:9" ? 16 / 9 : 9 / 16;
	// an open-air set: each wide shot's horizon, from its own camera (horizon-check.mjs); a closed one: cameras outside its walls
	const horizon = entry.open ? horizonIssues(entry.scene, entry.shots, { aspect }) : { fix: [], notes: [] };
	const room = entry.open ? horizon.fix : roomIssues(entry.scene, entry.scene.shotDocument?.shots ?? [], { open: entry.open, aspect });
	const axis = decor ? { notes: [] } : axisIssues(timeline, [entry.scene], { set: entry.setId });
	const presence = decor ? { fix: [], notes: [] } : presenceIssues(timeline, [entry.scene], { set: entry.setId });
	const feet = decor ? { notes: [] } : feetIssues(entry.scene, shotItems);
	const stale = decor ? { notes: [] } : staleShotIssues(entry.scene, shotItems);
	const fix = [...verdict.fix, ...face.fix, ...action.fix, ...presence.fix, ...(decor ? [] : primitiveFocusIssues(timeline, [entry.scene], { set: entry.setId }).fix), ...propIssues(timeline, [entry.scene], { set: entry.setId }), ...room, ...stills];
	const notes = [...verdict.notes, ...horizon.notes, ...face.notes, ...action.notes, ...axis.notes, ...presence.notes, ...feet.notes, ...stale.notes];
	const file = checksFile(paths, decor ? `${entry.scene.id}.decor` : entry.scene.id);
	const record = { at: new Date().toISOString(), sceneId: entry.scene.id, shots: frames.map((f) => f.id), judged: verdict.judged, unjudged: verdict.unjudged, ...(decor ? {} : { model: verdict.model }), verdicts: verdict.verdicts, fix, notes };
	mkdirSync(join(paths.outDir, "checks"), { recursive: true });
	writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, "utf8");
	return { sceneId: entry.scene.id, set: entry.setId, shots: record.shots, judged: verdict.judged, unjudged: verdict.unjudged, issues: fix, notes, checksFile: file, stillFix: stills.length, available: verdict.available, noWide: verdict.noWide };
}

/** true when every set was judged in full, false when none was, "partiel" otherwise. */
const overall = (states) => (states.every((s) => s === true) ? true : states.every((s) => s === false) ? false : "partiel");

async function checkShots({ slug, set, decor, rootDir }) {
	const { paths } = readEpisode(slug, { rootDir });
	if (!existsSync(paths.timelineFile)) return { ok: false, reason: "no_timeline", issues: ["pas de timeline : rien n'a été contrôlé"], next: "Lance video_plan, video_sync_scene et video_stills, puis video_check_shots." };
	if (!existsSync(paths.projectFile)) return { ok: false, reason: "no_project", issues: ["pas de project.cclayproject : rien n'a été contrôlé"], next: "Lance video_sync_scene puis video_stills, puis video_check_shots." };
	const parsed = readProjectDocument(readFileSync(paths.projectFile, "utf8"));
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}): ${paths.projectFile}`);
	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const sets = setsToCheck({ timeline, scenes: parsed.project.scenesDocument.scenes ?? [], set: set ?? null, decor });
	if (!sets.length) {
		const issue = `aucun plan de la timeline${set ? ` dans le décor « ${set} »` : ""} : rien n'a été contrôlé ; vérifie le nom du décor (id de timeline.json, set-<id> ou nom) et que video_plan a des plans`;
		return { ok: false, reason: "no_shots", shots: [], judged: false, issues: [issue], next: `Aucun plan contrôlé : corrige le décor demandé, puis relance video_check_shots${decor ? " { decor: true }" : ""}.` };
	}
	const manifest = readJson(join(paths.stillsDir, "manifest.json"), { shots: {} });
	const results = [];
	for (const entry of sets) results.push(await checkSet({ entry, paths, manifest, slug: paths.slug, decor, timeline, assets: parsed.project.assets }));
	const issues = results.flatMap((r) => r.issues), unjudgedShots = results.flatMap((r) => r.unjudged);
	const checked = results.reduce((n, r) => n + r.shots.length, 0);
	return {
		ok: checked > 0, ...(checked ? {} : { reason: "no_stills" }), slug: paths.slug, decor,
		shots: results.flatMap((r) => r.shots), judged: overall(results.map((r) => r.judged)), unjudged: unjudgedShots, issues, notes: results.flatMap((r) => r.notes),
		sets: results.map(({ stillFix: _s, available: _a, noWide: _n, ...r }) => r),
		next: nextStep({ decor, fixCount: issues.length, unjudgedIds: unjudgedShots.map((m) => m.id), stillFix: results.reduce((n, r) => n + r.stillFix, 0), available: results.some((r) => r.available), noWide: results.every((r) => r.noWide) }),
	};
}

/** A portrait, small, as an MCP image (the client compares it with the bible). */
function portraitImage(file) {
	try {
		const small = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "png_pipe", "-i", "-", "-frames:v", "1", "-vf", "scale=-2:320", "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "4", "-"], { input: readFileSync(file), maxBuffer: 16 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"], timeout: execTimeoutMs(30_000) });
		return { type: "image", data: small.toString("base64"), mimeType: "image/jpeg" };
	} catch { return null; }
}

async function castEpisode({ slug, browse, gender, characters, apply, attachPortraits, rootDir }, text) {
	const { paths } = readEpisode(slug, { rootDir });
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run video_plan first.`);
	const planned = plannedNames(JSON.parse(readFileSync(paths.timelineFile, "utf8")));
	const made = () => Object.keys(readCast(slug, rootDir).members);
	const missing = () => planned.filter((name) => !made().includes(name));
	if (apply === true && !browse?.length && !characters?.length) {
		const applied = applyCastSkins({ slug, rootDir });
		return json(text, { ok: true, planned, made: made(), missing: missing(), applied, next: applied.unmatched.length ? `Sans figure : ${applied.unmatched.join(", ")} ; donne-leur un subject du cast (video_dress_set characters), puis relance video_cast { apply: true }.` : "Les figures sont posées sur les personnages du projet." });
	}
	if (!(await vroidAvailable())) {
		markCastUnavailable(slug, rootDir);
		return json(text, { ok: false, reason: "vroid_unavailable", note: `Le service VRoid ne répond pas ou refuse sa clé (${vroidUrl()} ; COZYCLAY_VROID_URL, ou VROID_MODAL_API_URL et VROID_MODAL_API_KEY, sinon http://127.0.0.1:8787) : les personnages restent les figures du Studio. Continue sans video_cast, ou démarre le service et relance.` });
	}
	if (browse?.length) {
		const catalogue = {};
		for (const category of browse) catalogue[category] = await catalogLines(category, { gender: gender ?? null });
		return json(text, { ok: true, planned, made: made(), catalogue, recipe: RECIPE_HELP });
	}
	if (!characters?.length) return json(text, { ok: true, planned, made: made(), missing: missing(), recipe: RECIPE_HELP });
	const result = await generateCast({ slug, rootDir, characters });
	const applied = existsSync(paths.projectFile) ? applyCastSkins({ slug, rootDir }) : null;
	const body = {
		ok: result.members.every((m) => m.ok), members: result.members, missing: missing(), applied,
		next: "Compare chaque portrait (dans l'ordre de members) à la bible : coiffure, couleur des cheveux, peau, tenue. Refais un nom qui ne ressemble pas, avec une recette corrigée. Une fois les personnages placés (video_dress_set characters avec subject = le nom du cast), video_cast { apply: true } leur met leur figure.",
	};
	const images = attachPortraits === false ? [] : result.members.filter((m) => m.portrait).map((m) => portraitImage(m.portrait)).filter(Boolean);
	return { content: [{ type: "text", text: JSON.stringify(body, null, 2) }, ...images] };
}

export function videoCheckTools({ tool, text }) {
	return [
		tool(
			"video_check_shots",
			{
				title: "Check the episode's shot stills (brightness and picture judge)",
				description:
					"Check the stills video_stills drew (out/stills) with a fast picture judge and a brightness measure; returns issues as text (never the pictures) and writes out/checks/<sceneId>.json. Default: each timeline shot is judged on its framing (foreground bodies hiding the view, subjects cut, too close or seen from behind, empty frames; a broll or insert shot on its focus), and the acting character's face is measured on the 3D project, judge or not (seen from behind, in profile, or head bowed under the camera: the face must be visible), and so is its action on a scene shot (the hand far from the object it touches, the body inside a piece of furniture, the head out of the picture; a late contact and a deeply bent chest are notes; cutaways and inserts are never measured); two shots in a row of a set that frame the same two characters from both sides of the line between them are a note (180-degree rule); an object of a changed state (broken, spilled, puddle, open, lit...) seen before the shot that causes it, or a shots[].changes name the built set lacks, draws a line saying to write changes (or gone then appears) on the causing shot (advice, the unknown name is a fix); a character framed in a scene shot when absent from shots[].present is a blocking fix (heuristic note when present is omitted; B-roll, inserts and sets.<id>.extras exempt); room bounds are checked on closed interiors (cameras outside walls or rooms far larger than what the shots use); foot-to-floor contact (feet > 2 cm under the floor or standing > 3 cm floating) and shots compiled on a modified set are also reported as notes; decor: true judges how furnished each set looks on its widest shots. A missing or stale still, or a shot the judge did not answer for, is an issue, never a pass. Without TYPESAFE_API_KEY only the brightness is measured. Call it after a set's decor (decor: true) and after its cameras, fix what it reports (video_dress_set for light and decor, video_sync_scene { resetCameras: true } or frame_shot for framing), run video_stills again and check again until it passes.",
				inputSchema: {
					slug: z.string().min(1).max(64),
					set: z.string().optional().describe("Check one set only (its timeline id, set-<id> or name)"),
					decor: z.boolean().optional().describe("Judge the sets' dressing on their widest shots instead of each shot's framing"),
					rootDir: z.string().optional(),
				},
			},
			async ({ slug, set, decor, rootDir }) => {
				try { return json(text, await checkShots({ slug, set, decor: decor === true, rootDir })); } catch (error) { return errResult("video_check_shots", error); }
			},
		),
		tool(
			"video_cast",
			{
				title: "Make the episode's characters as anime figures (VRoid)",
				description:
					`Make the episode's cast as anime figures with the local VRoid service, once, after video_plan. 1) browse: ["hairSets","tops","bottoms","shoes"] (and gender) lists catalogue ids. 2) characters: [{ name (exactly as in the sets' cast), recipe }] makes each figure (~45 s each, 2 at a time) into episodes/<slug>/cast/ and returns their portraits: check each against the bible and make a name again to fix it. ${RECIPE_HELP} apply: true puts the made figures on project.cclayproject's characters whose subject (or lowvis-<name> id) is a cast name; it runs after characters too when the project exists. The motion still animates them as before.`,
				inputSchema: {
					slug: z.string().min(1).max(64),
					browse: z.array(z.enum(CATEGORIES)).optional(),
					gender: z.enum(["male", "female"]).optional(),
					characters: z.array(z.object({ name: z.string().min(1), recipe: z.record(z.string(), z.unknown()) })).optional(),
					apply: z.boolean().optional().describe("Put the made figures on the project's cast characters (no VRoid call)"),
					attachPortraits: z.boolean().optional().describe("Default true: the new figures' portraits come back as small JPEG images"),
					rootDir: z.string().optional(),
				},
			},
			async (args) => {
				try { return await castEpisode(args, text); } catch (error) { return errResult("video_cast", error); }
			},
		),
	];
}
