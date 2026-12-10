// 6-9 frame motion flipbook contact-sheet generator per shot (out/grids/<shotId>.jpg).
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeSlugTmpDir } from "./episode-io.mjs";
import { requirePython } from "./preflight.mjs";
import { readProjectDocument } from "../../src/project.js";
import { aspectDimensions, ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { openHeadlessStudio } from "./headless-studio.mjs";
import { shotFraming } from "./clip-frames.mjs";
import { syncEpisodeScene } from "./sync-scene.mjs";
import { remoteRender } from "./render-remote.mjs";
import { renderMotionGridOnModal } from "./modal-client.mjs";

const GRID_PY = `
import json, math, os, sys
from PIL import Image, ImageDraw, ImageFont

cfg = json.loads(sys.stdin.read())
frames = cfg["frames"]
cols = cfg["cols"]
tile_w, tile_h = cfg["tileW"], cfg["tileH"]
pad = 12
header_h = 66
rows = max(1, math.ceil(len(frames) / cols))
sheet_w = pad + cols * (tile_w + pad)
sheet_h = header_h + pad + rows * (tile_h + 28 + pad)

def load_font(size):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        if os.path.exists(p):
            try: return ImageFont.truetype(p, size)
            except Exception: pass
    return ImageFont.load_default()

f_title = load_font(19)
f_meta = load_font(13)
sheet = Image.new("RGB", (sheet_w, sheet_h), (16, 18, 24))
draw = ImageDraw.Draw(sheet)
draw.rectangle([0, 0, sheet_w, header_h], fill=(24, 28, 38))
draw.text((pad, 12), cfg["title"], fill=(245, 248, 255), font=f_title)
draw.text((pad, 40), cfg["subtitle"], fill=(165, 185, 215), font=f_meta)

for idx, fr in enumerate(frames):
    r, c = divmod(idx, cols)
    x0 = pad + c * (tile_w + pad)
    y0 = header_h + pad + r * (tile_h + 28 + pad)
    draw.rectangle([x0 - 1, y0 - 1, x0 + tile_w + 1, y0 + tile_h + 29], fill=(28, 32, 44), outline=(56, 66, 88))
    if fr.get("imagePath") and os.path.exists(fr["imagePath"]):
        im = Image.open(fr["imagePath"]).convert("RGB").resize((tile_w, tile_h), Image.Resampling.LANCZOS)
        sheet.paste(im, (x0, y0))
    else:
        draw.rectangle([x0, y0, x0 + tile_w, y0 + tile_h], fill=(26, 32, 46))
        t = fr["t"]
        bx = x0 + int(24 + t * max(1, tile_w - 64))
        by = y0 + int(tile_h * 0.55 - math.sin(t * math.pi) * (tile_h * 0.16))
        draw.ellipse([bx - 18, by - 18, bx + 18, by + 18], fill=(80, 140, 220), outline=(200, 230, 255), width=2)
        draw.line([(x0 + 20, y0 + int(tile_h * 0.7)), (x0 + tile_w - 20, y0 + int(tile_h * 0.7))], fill=(70, 82, 108), width=2)
    draw.text((x0 + 8, y0 + tile_h + 6), fr["label"], fill=(225, 235, 248), font=f_meta)

sheet.save(cfg["outPath"], "JPEG", quality=90)
print(json.dumps({"width": sheet_w, "height": sheet_h, "frames": len(frames), "rows": rows, "cols": cols}))
`;

export function pickGridFrames(startFrame, endFrame, count = 6) {
	const n = Math.max(2, Math.min(12, Math.round(count)));
	const s = Math.max(0, Math.round(startFrame));
	const e = Math.max(s, Math.round(endFrame));
	const out = [];
	for (let i = 0; i < n; i += 1) {
		const t = n === 1 ? 0 : i / (n - 1);
		out.push({ index: i, t, frame: Math.round(s + (e - s) * t) });
	}
	return out;
}

export async function renderMotionGrid({
	slug,
	shots = null,
	count = 6,
	mock = false,
	studioUrl = null,
	rootDir,
	signal = null,
	env = process.env,
	onModal = renderMotionGridOnModal,
	openStudio = openHeadlessStudio,
} = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	if (!existsSync(paths.projectFile)) syncEpisodeScene({ slug, rootDir });

	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const projectRaw = readFileSync(paths.projectFile, "utf8");
	const parsed = readProjectDocument(projectRaw);
	if (!parsed.ok) throw new Error(`Invalid project file (${parsed.reason}).`);

	const isPortrait = timeline.aspect === "9:16";
	const full = aspectDimensions(timeline.aspect || "9:16");
	const captureOut = { width: Math.round(full.width * 0.35), height: Math.round(full.height * 0.35) };
	const tileW = isPortrait ? 240 : 400;
	const tileH = isPortrait ? 426 : 225;
	const cols = count >= 8 ? 3 : (isPortrait ? 3 : 3);
	const fps = Number(timeline.fps || 24);

	const scenes = parsed.project.scenesDocument.scenes ?? [];
	const wanted = Array.isArray(shots) && shots.length ? new Set(shots.map(String)) : null;
	const targets = (timeline.shots ?? []).filter((s) => !wanted || wanted.has(s.id)).map((shot) => {
		const scene = scenes.find((sc) => sc.id === `set-${shot.set}` || sc.id === shot.set || sc.name?.toLowerCase() === String(shot.set).toLowerCase()) ?? scenes[0];
		const shotRow = (scene?.shotDocument?.shots ?? []).find((r) => r.id === shot.id) ?? { startFrame: 0, endFrame: Math.max(1, (shot.neededFrames || 24) - 1), cameraKeys: [] };
		return { shot, scene, shotRow, samples: pickGridFrames(shotRow.startFrame, shotRow.endFrame, count) };
	});
	if (!targets.length) throw new Error(`No matching shots to build motion grid for "${paths.slug}".`);

	if (!mock && !studioUrl && remoteRender(env)) {
		const files = {};
		const modalTargets = targets.map((item) => {
			const outPath = join(paths.gridsDir, `${item.shot.id}.jpg`);
			files[item.shot.id] = outPath;
			const durSec = ((item.shotRow.endFrame - item.shotRow.startFrame + 1) / fps).toFixed(2);
			return {
				id: item.shot.id,
				sceneId: item.scene.id,
				shotRow: { cameraKeys: item.shotRow?.cameraKeys ?? [], ...(item.shotRow?.camera ? { camera: item.shotRow.camera } : {}) },
				samples: item.samples.map((smp) => {
					const localF = smp.frame - item.shotRow.startFrame;
					return { index: smp.index, frame: smp.frame, label: `+${localF}f (f${smp.frame} · ${(localF / fps).toFixed(2)}s)` };
				}),
				gridMeta: {
					title: `Motion Grid — ${item.shot.id} [${item.shot.set}] (${durSec}s)`,
					subtitle: `${[item.shot.size, item.shot.view, item.shot.move].filter(Boolean).join(" · ") || "default"}${item.shot.action ? ` — ${item.shot.action}` : ""}`,
					cols, tileW, tileH,
				},
			};
		});
		const remote = await onModal({ slug: paths.slug, projectFile: paths.projectFile, targets: modalTargets, captureOut, files, env, signal });
		const grids = targets.map((item) => ({ shot: item.shot.id, set: item.shot.set, gridFile: files[item.shot.id], ...(remote.grids?.[item.shot.id] ?? {}) }));
		return { ok: true, slug: paths.slug, provider: `modal-${env.COZYCLAY_MODAL_GPU || "T4"}`, warm: Boolean(remote.warm), grids };
	}

	const scratchDir = makeSlugTmpDir(paths.slug, "mgrid-");
	let studio = null;
	try {
		if (!mock) {
			studio = await openStudio({ studioUrl, signal, slug: paths.slug });
			await studio.openProject(projectRaw);
		}
		let activeSceneId = null;
		const grids = [];
		for (const item of targets) {
			if (!mock && activeSceneId !== item.scene.id) {
				await studio.switchScene(item.scene.id);
				activeSceneId = item.scene.id;
			}
			const frameSpecs = [];
			for (const smp of item.samples) {
				let imagePath = null;
				if (!mock) {
					await studio.scrub(smp.frame);
					const png = await studio.captureFraming(await shotFraming(studio, item.shotRow, smp.frame), captureOut);
					imagePath = join(scratchDir, `${item.shot.id}_${smp.index}.png`);
					writeFileSync(imagePath, png);
				}
				const localF = smp.frame - item.shotRow.startFrame;
				frameSpecs.push({
					imagePath,
					t: smp.t,
					label: `+${localF}f (f${smp.frame} · ${(localF / fps).toFixed(2)}s)`,
				});
			}

			const outPath = join(paths.gridsDir, `${item.shot.id}.jpg`);
			const durSec = ((item.shotRow.endFrame - item.shotRow.startFrame + 1) / fps).toFixed(2);
			requirePython(["Pillow"], { step: "motion grid" });
			const stdout = execFileSync("python3", ["-c", GRID_PY], {
				input: JSON.stringify({
					title: `Motion Grid — ${item.shot.id} [${item.shot.set}] (${durSec}s)`,
					subtitle: `${[item.shot.size, item.shot.view, item.shot.move].filter(Boolean).join(" · ") || "default"}${item.shot.action ? ` — ${item.shot.action}` : ""}`,
					cols,
					tileW,
					tileH,
					frames: frameSpecs,
					outPath,
				}),
				encoding: "utf8",
				stdio: ["pipe", "pipe", "pipe"],
				timeout: execTimeoutMs(120_000),
			});
			grids.push({ shot: item.shot.id, set: item.shot.set, gridFile: outPath, ...JSON.parse(stdout.trim()) });
		}
		return { ok: true, slug: paths.slug, grids };
	} finally {
		if (studio) await studio.close();
		rmSync(scratchDir, { recursive: true, force: true });
	}
}
