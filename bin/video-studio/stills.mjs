// Per-shot keyframe still capture (headless CozyClay 3D Toon or offline PIL mock) with content-hash caching.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readProjectDocument } from "../../src/project.js";
import { aspectDimensions, ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { openHeadlessStudio } from "./headless-studio.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";

const MOCK_STILL_PY = `
import json, sys
from PIL import Image, ImageDraw
cfg = json.loads(sys.stdin.read())
w, h = cfg["width"], cfg["height"]
img = Image.new("RGB", (w, h), (22, 26, 36))
d = ImageDraw.Draw(img)
step = max(32, min(w, h) // 10)
for x in range(0, w, step): d.line([(x, 0), (x, h)], fill=(34, 40, 56), width=1)
for y in range(0, h, step): d.line([(0, y), (w, y)], fill=(34, 40, 56), width=1)
cx, cy = w // 2, h // 2
r = min(w, h) // 5
d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(64, 92, 138), outline=(145, 195, 255), width=3)
d.rectangle([16, 16, w - 16, h - 16], outline=(90, 110, 145), width=2)
d.text((32, 32), f"{cfg['shotId']}  [{cfg['set']}]", fill=(240, 245, 255))
d.text((32, 60), cfg["framingLabel"], fill=(170, 195, 235))
if cfg.get("action"): d.text((32, h - 56), cfg["action"][:64], fill=(220, 228, 242))
img.save(cfg["outPath"], "PNG")
`;

function lerp(a, b, t) { return a + (b - a) * t; }

function sampleShotFraming(shotRow, frame) {
	const keys = Array.isArray(shotRow?.cameraKeys) ? shotRow.cameraKeys : [];
	if (!keys.length) return { pos: { x: 0, y: 1.5, z: 3.2 }, yaw: 0, pitch: -0.06, fovDeg: 42 };
	if (keys.length === 1 || frame <= keys[0].frame) return keys[0].framing;
	const last = keys[keys.length - 1];
	if (frame >= last.frame) return last.framing;
	for (let i = 1; i < keys.length; i += 1) {
		const a = keys[i - 1], b = keys[i];
		if (frame <= b.frame) {
			const span = Math.max(1, b.frame - a.frame);
			const t = (frame - a.frame) / span;
			return {
				pos: { x: lerp(a.framing.pos.x, b.framing.pos.x, t), y: lerp(a.framing.pos.y, b.framing.pos.y, t), z: lerp(a.framing.pos.z, b.framing.pos.z, t) },
				yaw: lerp(a.framing.yaw, b.framing.yaw, t),
				pitch: lerp(a.framing.pitch, b.framing.pitch, t),
				rollDeg: lerp(a.framing.rollDeg ?? 0, b.framing.rollDeg ?? 0, t),
				fovDeg: lerp(a.framing.fovDeg, b.framing.fovDeg, t),
			};
		}
	}
	return last.framing;
}

/** The size a still is drawn at for this aspect and scale (0.25-1 of the delivery size). */
export function stillOutput(aspect, scale = 0.5) {
	const full = aspectDimensions(aspect || "9:16");
	const k = Math.max(0.25, Math.min(1, Number(scale) || 0.5));
	return { width: Math.round(full.width * k), height: Math.round(full.height * k) };
}

/** A shot's still: the frame `sample` of the way into the shot and the hash that keeps it cached (live captures reuse it). */
export function stillTarget({ scene, shotRow, shot = null, output, sample = 0.35, mock = false }) {
	const startF = shotRow?.startFrame ?? 0;
	const endF = shotRow?.endFrame ?? Math.max(0, (shot?.neededFrames || 24) - 1);
	const frame = Math.round(startF + (endF - startF) * sample);
	return { frame, hash: shotHash(scene, shotRow, output, frame, mock) };
}

function shotHash(scene, shotRow, output, frame, mock) {
	return createHash("sha256").update(JSON.stringify({
		objects: scene.objects ?? [],
		stage: scene.stage ?? {},
		cameraKeys: shotRow?.cameraKeys ?? [],
		frame,
		output,
		mock,
	})).digest("hex").slice(0, 16);
}

function renderMockStill({ outPath, width, height, shot }) {
	const framingLabel = [shot.size, shot.view, shot.move].filter(Boolean).join(" / ") || "default";
	execFileSync("python3", ["-c", MOCK_STILL_PY], {
		input: JSON.stringify({ outPath, width, height, shotId: shot.id, set: shot.set, framingLabel, action: shot.action || "" }),
		stdio: ["pipe", "pipe", "pipe"],
	});
}

export async function renderEpisodeStills({
	slug,
	rootDir,
	shots = null,
	scale = 0.5,
	sample = 0.35,
	force = false,
	mock = false,
	studioUrl = null,
} = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	if (!existsSync(paths.projectFile)) syncEpisodeScene({ slug, rootDir });

	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const projectRaw = readFileSync(paths.projectFile, "utf8");
	const parsed = readProjectDocument(projectRaw);
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}): ${paths.projectFile}`);

	const output = stillOutput(timeline.aspect, scale);
	const sampleT = Math.max(0, Math.min(1, sample != null && Number.isFinite(Number(sample)) ? Number(sample) : 0.35));

	const manifestPath = join(paths.stillsDir, "manifest.json");
	const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { shots: {} };
	const wanted = Array.isArray(shots) && shots.length ? new Set(shots.map(String)) : null;

	const scenes = parsed.project.scenesDocument.scenes ?? [];
	const sceneBySet = new Map();
	for (const sc of scenes) {
		sceneBySet.set(sc.id, sc);
		if (sc.id.startsWith("set-")) sceneBySet.set(sc.id.slice(4), sc);
		if (sc.name) sceneBySet.set(sc.name.toLowerCase(), sc);
	}

	const tasks = [];
	for (const shot of timeline.shots ?? []) {
		if (wanted && !wanted.has(shot.id)) continue;
		const scene = sceneBySet.get(shot.set) ?? sceneBySet.get(`set-${shot.set}`) ?? sceneBySet.get(String(shot.set).toLowerCase()) ?? scenes[0];
		if (!scene) throw new Error(`No CozyClay scene found for set "${shot.set}" (shot ${shot.id}).`);
		const shotRow = (scene.shotDocument?.shots ?? []).find((s) => s.id === shot.id) ?? null;
		const { frame, hash } = stillTarget({ scene, shotRow, shot, output, sample: sampleT, mock });
		const outPath = join(paths.stillsDir, `${shot.id}.png`);
		const cached = !force && existsSync(outPath) && manifest.shots?.[shot.id]?.hash === hash;
		tasks.push({ shot, scene, shotRow, frame, hash, outPath, cached });
	}

	const toRender = tasks.filter((t) => !t.cached);
	if (toRender.length && mock) {
		for (const task of toRender) {
			renderMockStill({ outPath: task.outPath, width: output.width, height: output.height, shot: task.shot });
			manifest.shots[task.shot.id] = { hash: task.hash, frame: task.frame, width: output.width, height: output.height, provider: "mock" };
		}
	} else if (toRender.length) {
		const studio = await openHeadlessStudio({ studioUrl });
		try {
			await studio.openProject(projectRaw);
			let activeSceneId = null;
			for (const task of toRender) {
				if (activeSceneId !== task.scene.id) {
					await studio.switchScene(task.scene.id);
					activeSceneId = task.scene.id;
				}
				await studio.scrub(task.frame);
				const framing = sampleShotFraming(task.shotRow, task.frame);
				const png = await studio.captureFraming(framing, output);
				writeFileSync(task.outPath, png);
				manifest.shots[task.shot.id] = { hash: task.hash, frame: task.frame, width: output.width, height: output.height, provider: "cozyclay-headless" };
			}
		} finally {
			await studio.close();
		}
	}

	writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
	return {
		ok: true,
		slug: paths.slug,
		stillsDir: paths.stillsDir,
		width: output.width,
		height: output.height,
		rendered: toRender.length,
		cached: tasks.length - toRender.length,
		stills: tasks.map((t) => ({ shot: t.shot.id, set: t.shot.set, frame: t.frame, path: t.outPath, cached: t.cached })),
	};
}
