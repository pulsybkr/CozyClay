// What the objects of the set show, written into the project before the clips are drawn: for each screen overlay with `on`
// (screen-on.mjs), each frame of each shot it covers, in the frames of the shot's own scene, becomes an entry of the object's
// `screen` field (src/screen-feed/screen-record.js): [{ from, to, t0, dt, props }], one per run of consecutive scene frames.
// The Studio draws the overlay's picture on the object's face from it (screen-plate.jsx). The project file is what a cloud
// render receives, so the feed rides it with everything else; a feed no overlay asks for any more is taken off.
import { REF_FPS } from "./overlay-svg.mjs";

const MAX_ENTRIES = 40;
const localFrame = (seg, frame, fps) => { const k = Math.max(0, Math.min(seg.durationFrames - 1, frame - seg.startFrame)); return Math.round((seg.fromSec || 0) * fps) + (seg.reverse ? seg.durationFrames - 1 - k : k); };
const sceneOf = (scenes, set) => scenes.find((sc) => sc.id === `set-${set}` || sc.id === set) ?? scenes.find((sc) => String(sc.name).toLowerCase() === String(set).toLowerCase());

/** The feeds of a timeline: Map(scene -> Map(object id -> entries)), each entry a run of consecutive scene frames of one overlay. */
export function screenFeeds(project, timeline) {
	const scenes = project.scenes?.scenes ?? [], fps = Number(timeline.fps) || 24, k = REF_FPS / fps, feeds = new Map();
	for (const ov of (timeline.overlays ?? []).filter((o) => o.on && o.type === "screen")) {
		for (const seg of timeline.segments ?? []) {
			const from = Math.max(ov.startFrame, seg.startFrame), to = Math.min(ov.endFrame, seg.endFrame);
			const scene = from < to ? sceneOf(scenes, seg.set) : null, row = scene?.shotDocument?.shots?.find((r) => r.id === seg.shot);
			if (!row || !(scene.objects ?? []).some((o) => o.id === ov.on)) continue;
			const byFrame = new Map();
			for (let f = from; f < to; f += 1) {
				const sf = Math.min(row.endFrame, row.startFrame + localFrame(seg, f, fps));
				if (!byFrame.has(sf)) byFrame.set(sf, (f - ov.startFrame) * k);
			}
			const mine = feeds.get(scene) ?? feeds.set(scene, new Map()).get(scene), list = mine.get(ov.on) ?? mine.set(ov.on, []).get(ov.on);
			for (const sf of [...byFrame.keys()].sort((a, b) => a - b)) {
				const last = list.at(-1);
				if (last?.run === seg.id && last.to === sf - 1 && last.ov === ov.id) last.to = sf;
				else list.push({ run: seg.id, ov: ov.id, from: sf, to: sf, t0: byFrame.get(sf), dt: seg.reverse ? -k : k, props: ov.props });
			}
		}
	}
	return feeds;
}

/** Writes the feeds onto the project's scene objects (and takes off the ones no overlay asks for); true when anything changed. */
export function applyScreenFeeds(project, timeline) {
	const feeds = screenFeeds(project, timeline);
	let changed = false;
	for (const scene of project.scenes?.scenes ?? []) {
		for (const object of scene.objects ?? []) {
			const entries = (feeds.get(scene)?.get(object.id) ?? []).slice(0, MAX_ENTRIES).map(({ from, to, t0, dt, props }) => ({ from, to, t0: Number(t0.toFixed(4)), dt: Number(dt.toFixed(5)), props }));
			const next = entries.length ? entries : undefined;
			if (JSON.stringify(object.screen) === JSON.stringify(next)) continue;
			if (next) object.screen = next; else delete object.screen;
			changed = true;
		}
	}
	return changed;
}
