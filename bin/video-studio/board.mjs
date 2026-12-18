// Captioned storyboard contact-sheet composer (out/storyboard.jpg) via Python Pillow.
import { execFileSync } from "node:child_process";
import { execTimeoutMs } from "./process-guard.mjs";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { isGraphicSegment } from "./overlay-composite.mjs";
import { requirePython } from "./preflight.mjs";
import { graphicText } from "./board-text.mjs";

const PAGE_TILES = 40;
const STORYBOARD_PY = `
import json, math, os, sys, textwrap
from PIL import Image, ImageDraw, ImageFont

cfg = json.loads(sys.stdin.read())
tiles = cfg["tiles"]
aspect = cfg["aspect"]
cols = cfg["cols"]
tile_w, tile_h = cfg["tileW"], cfg["tileH"]
footer_h = cfg["footerH"]
pad = 16
header_h = 84
rows = max(1, math.ceil(len(tiles) / cols))
sheet_w = pad + cols * (tile_w + pad)
sheet_h = header_h + pad + rows * (tile_h + footer_h + pad)

def load_font(size):
    for p in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ):
        if os.path.exists(p):
            try: return ImageFont.truetype(p, size)
            except Exception: pass
    return ImageFont.load_default()

f_title = load_font(22)
f_meta = load_font(14)
f_badge = load_font(13)
f_cap = load_font(13)

sheet = Image.new("RGB", (sheet_w, sheet_h), (16, 18, 24))
draw = ImageDraw.Draw(sheet)

# Header bar
draw.rectangle([0, 0, sheet_w, header_h], fill=(24, 28, 38))
draw.text((pad, 14), f"{cfg['title']}  ({cfg['slug']})", fill=(245, 248, 255), font=f_title)
draw.text((pad, 48), cfg["summary"], fill=(165, 182, 210), font=f_meta)
if cfg["warningCount"] > 0:
    wtxt = f"WARN: {cfg['warningCount']} pace/framing note(s)"
    draw.rectangle([sheet_w - 270, 22, sheet_w - pad, 56], fill=(120, 62, 24), outline=(235, 155, 65))
    draw.text((sheet_w - 258, 31), wtxt, fill=(255, 238, 210), font=f_badge)

for idx, t in enumerate(tiles):
    r, c = divmod(idx, cols)
    x0 = pad + c * (tile_w + pad)
    y0 = header_h + pad + r * (tile_h + footer_h + pad)

    # Card frame
    draw.rectangle([x0 - 1, y0 - 1, x0 + tile_w + 1, y0 + tile_h + footer_h + 1], fill=(28, 32, 44), outline=(56, 66, 88))
    img_path = t.get("stillPath")
    if img_path and os.path.exists(img_path):
        im = Image.open(img_path).convert("RGB").resize((tile_w, tile_h), Image.Resampling.LANCZOS)
        sheet.paste(im, (x0, y0))
    elif t.get("graphic"):
        draw.rectangle([x0, y0, x0 + tile_w, y0 + tile_h], fill=(30, 36, 52))
        draw.text((x0 + 16, y0 + 44), t["graphic"], fill=(170, 200, 255), font=f_meta)
        gw = max(12, (tile_w - 32) // 8)
        for li, line in enumerate(textwrap.wrap(t.get("graphicText") or "", width=gw)[:9]):
            draw.text((x0 + 16, y0 + 70 + li * 20), line, fill=(238, 242, 248), font=f_cap)
    else:
        draw.rectangle([x0, y0, x0 + tile_w, y0 + tile_h], fill=(42, 30, 34))
        draw.text((x0 + 16, y0 + tile_h // 2 - 10), f"MISSING STILL: {t['shot']}", fill=(255, 150, 150), font=f_meta)

    # Top badges
    left_label = t["leftBadge"]
    draw.rectangle([x0 + 8, y0 + 8, x0 + 16 + len(left_label) * 8, y0 + 30], fill=(15, 20, 30))
    draw.text((x0 + 13, y0 + 12), left_label, fill=(245, 248, 255), font=f_badge)

    right_label = t["rightBadge"]
    rw = 14 + len(right_label) * 8
    draw.rectangle([x0 + tile_w - rw - 8, y0 + 8, x0 + tile_w - 8, y0 + 30], fill=(15, 20, 30))
    draw.text((x0 + tile_w - rw - 2, y0 + 12), right_label, fill=(175, 225, 255), font=f_badge)

    # Footer captions
    fy = y0 + tile_h + 8
    draw.text((x0 + 10, fy), t["metaLine"][:42], fill=(160, 195, 245), font=f_badge)
    draw.text((x0 + 10, fy + 20), t["cueLine"][:42], fill=(185, 195, 212), font=f_cap)
    wrap_w = max(24, tile_w // 8)
    spoken_lines = textwrap.wrap(t["spoken"] or "(silent)", width=wrap_w)[:3]
    for li, line in enumerate(spoken_lines):
        draw.text((x0 + 10, fy + 42 + li * 17), line, fill=(238, 242, 248), font=f_cap)

sheet.save(cfg["outPath"], "JPEG", quality=90)
print(json.dumps({"width": sheet_w, "height": sheet_h, "tiles": len(tiles), "rows": rows, "cols": cols}))
`;

export function buildEpisodeStoryboard({ slug, rootDir, mode = "segments", cols = null, page = 1 } = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) {
		throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	}
	const timeline = JSON.parse(readFileSync(paths.timelineFile, "utf8"));
	const isPortrait = timeline.aspect === "9:16";
	const resolvedCols = Number.isInteger(Number(cols)) && Number(cols) >= 1 ? Number(cols) : (isPortrait ? 5 : 3);
	const tileW = isPortrait ? 270 : 480;
	const tileH = isPortrait ? 480 : 270;
	const footerH = 104;

	const fxByFrame = timeline.fx ?? [];
	const tiles = mode === "shots"
		? (timeline.shots ?? []).map((shot) => ({
			shot: shot.id,
			stillPath: join(paths.stillsDir, `${shot.id}.png`),
			leftBadge: `${shot.id} · ${shot.set}`,
			rightBadge: `${shot.neededSec.toFixed(2)}s`,
			metaLine: [shot.size, shot.view, shot.move].filter(Boolean).join(" · ") || "default framing",
			cueLine: `segments: ${(shot.segmentIds ?? []).join(", ")}`,
			spoken: shot.action || shot.subject || shot.focus || "",
		}))
		: (timeline.segments ?? []).map((seg) => {
			const hitFx = fxByFrame.filter((f) => f.frame >= seg.startFrame && f.frame < seg.endFrame).map((f) => f.type.toUpperCase());
			const flags = [seg.reverse ? "REV" : null, ...hitFx].filter(Boolean).join("+");
			// a pure-graphics shot (screen, schematic, title, page) has no 3D still: its overlay is drawn by video_render_clips
			const graphic = isGraphicSegment(seg);
			return {
				shot: seg.shot,
				...(graphic ? { graphic: `GRAPHIQUE · ${seg.kind}`, graphicText: graphicText(seg, timeline.overlays) } : {}),
				stillPath: join(paths.stillsDir, `${seg.shot}.png`),
				leftBadge: `${seg.id} · ${seg.shot}${flags ? ` [${flags}]` : ""}`,
				rightBadge: `${seg.startSec.toFixed(1)}–${seg.endSec.toFixed(1)}s`,
				metaLine: graphic ? `[graphique] ${seg.kind} · overlay de video_render_clips` : `[${seg.set}] ${[seg.size, seg.view, seg.move].filter(Boolean).join(" · ") || "default"}`,
				cueLine: `cue: ${seg.cue} (${seg.durationSec.toFixed(2)}s)`,
				spoken: seg.subtitleText || "",
			};
		});

	if (!tiles.length) throw new Error(`Timeline for "${paths.slug}" has no ${mode} to lay out.`);
	const missingStills = [...new Set(tiles.filter((t) => !t.graphic && !existsSync(t.stillPath)).map((t) => t.shot))];
	const summary = `${timeline.aspect} @ ${timeline.fps}fps · ${timeline.durationSec.toFixed(2)}s · ${timeline.segments.length} segs / ${timeline.shots.length} shots · ${timeline.pace?.cutsPerMin ?? 0} cuts/min`;

	// a long episode's sheet is cut into pages of PAGE_TILES tiles (300 tiles in one image would be 30000 px tall, unreadable)
	const pageFile = (n) => (n === 0 ? paths.storyboardFile : paths.storyboardFile.replace(/\.jpg$/, `-p${n + 1}.jpg`));
	const pageCount = Math.ceil(tiles.length / PAGE_TILES);
	const pageNo = Number.isInteger(Number(page)) && Number(page) >= 1 ? Number(page) : 1;
	if (pageNo > pageCount) throw new Error(`Storyboard page ${pageNo} does not exist: "${paths.slug}" has ${pageCount} page(s) of ${PAGE_TILES} tiles.`);
	requirePython(["Pillow"], { step: "storyboard" });
	const sheets = Array.from({ length: pageCount }, (_, n) => execFileSync("python3", ["-c", STORYBOARD_PY], {
		input: JSON.stringify({
			title: pageCount > 1 ? `${timeline.title} — page ${n + 1}/${pageCount}` : timeline.title,
			slug: timeline.slug,
			aspect: timeline.aspect,
			summary,
			warningCount: timeline.pace?.warnings?.length ?? 0,
			cols: resolvedCols,
			tileW,
			tileH,
			footerH,
			tiles: tiles.slice(n * PAGE_TILES, (n + 1) * PAGE_TILES),
			outPath: pageFile(n),
		}),
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
		timeout: execTimeoutMs(120_000),
	}));
	const dims = JSON.parse(sheets[0].trim());
	return {
		ok: true,
		slug: paths.slug,
		storyboardFile: paths.storyboardFile,
		page: pageNo,
		pageCount,
		pageFile: pageFile(pageNo - 1),
		pageNote: `page ${pageNo}/${pageCount}${pageCount > 1 && pageNo < pageCount ? ` (call again with page: ${pageNo + 1} to see the next ${PAGE_TILES} tiles)` : ""}`,
		...(pageCount > 1 ? { pages: Array.from({ length: pageCount }, (_, n) => pageFile(n)) } : {}),
		mode,
		...dims,
		missingStills,
	};
}
