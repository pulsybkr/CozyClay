// Foot-to-floor contact check for video_check_shots (non-blocking French notes).
// Measures each visible character's lowest foot sole point (using the VRM adaptedRig skin when present, matching
// src/character-playback.js carryState, else the motion rig's FK sole via src/motion3/qa/geometry.js solePoints) against
// the visible floor height directly under that foot (floor-height.mjs floorSampler).
// Flags two cases as notes (never blocking, since stairs, platforms or jumps can legitimately differ):
// - feet sunk below the floor by more than UNDER_FLOOR_M (2 cm);
// - standing character floating above the floor by more than FLOAT_M (3 cm), excluding running/jumping airborne phases.
import { shotPoseCheck, poseNote } from "./pose-check.mjs";
import { characterTakeShown } from "../../src/character-playback.js";
import { add, apply, ry, scale } from "../../src/motion3/compiler/math.js";
import { footSolePoints } from "../../src/figure-leg-ik.js";
import { TIMELINE_FPS } from "../../src/timeline-defaults.js";
import { floorSampler } from "./floor-height.mjs";
import { normalizeKind } from "./shot-kind.mjs";
import { bodyOf, num } from "./shot-body.mjs";

export const UNDER_FLOOR_M = 0.02; // 2 cm under the floor
export const FLOAT_M = 0.03; // 3 cm floating while standing
const RUN_SPEED_MPS = 1.8; // horizontal speed above which airborne stride frames are ignored for floating
const JUMP_VY_MPS = 0.8; // vertical hip speed above which airborne jump frames are ignored for floating
const STAND_LEG_RATIO = 0.7; // hips-to-sole vertical span vs rest hips height: separates standing from seated/kneeling/lying
const round1 = (v) => Math.round(v * 10) / 10;
const round4 = (v) => Math.round(v * 10000) / 10000;
const cm1 = (m) => round1(m * 100);
const labelOf = (c) => c.subject || c.name || c.id;

function readFrame(take, B, frame) {
	const cf = Math.max(0, Math.min(take.frameCount - 1, frame));
	const quats = Array.from({ length: B }, (_, b) => {
		const off = (cf * B + b) * 4;
		return [take.rot[off], take.rot[off + 1], take.rot[off + 2], take.rot[off + 3]];
	});
	const ho = cf * 3;
	return { quats, hips: [take.hips[ho], take.hips[ho + 1], take.hips[ho + 2]] };
}

/** Measure one character over one shot's frames against `floorAt(x, z)`. */
function measureCharacterShot(character, body, row, floorAt) {
	const take = body.placed, from = body.sk, size = body.size, B = from.names.length;
	const fps = num(take.fps, TIMELINE_FPS);
	const { sk, poseAt, issues } = shotPoseCheck(from, character.skin?.adaptedRig, take, size);
	const rotY = ry(take.placement?.yaw ?? 0), pos = take.placement?.position ?? [0, 0, 0];
	const start = Math.max(0, Math.round(num(row.startFrame))), end = Math.max(start, Math.round(num(row.endFrame, start)));
	const under = [], floating = [];
	let total = 0, underFrame, floatFrame;
	const toWorld = (pt) => add(pos, apply(rotY, scale(pt, size)));

	let underCount = 0, worstUnder = 0;
	let floatCount = 0, worstFloat = 0;
	const hipsWorldAt = (f) => {
		const cf = Math.max(0, Math.min(take.frameCount - 1, f)), o = cf * 3;
		return toWorld([take.hips[o], take.hips[o + 1], take.hips[o + 2]]);
	};

	for (let frame = start; frame <= end; frame++) {
		if (!characterTakeShown(take, frame)) continue;
		total++;
		const { quats, hips } = readFrame(take, B, frame);
		const pose = poseAt(frame, quats, hips);
		const restHipsY = sk.restWorldPos[sk.index.Hips][1];
		const localPts = ["Left", "Right"].flatMap((side) => {
			const sp = footSolePoints(sk, pose, side);
			return [sp.heel, sp.ball, sp.tip];
		});
		const lowLocalY = Math.min(...localPts.map((pt) => pt[1]));
		const clearances = localPts.map((pt) => {
			const w = toWorld(pt);
			return w[1] - floorAt(w[0], w[2]);
		});
		const low = Math.min(...clearances);

		if (low < -UNDER_FLOOR_M) {
			underCount += 1;
			under.push(frame);
			if (low < worstUnder) { worstUnder = low; underFrame = frame; }
		}

		// Central-difference hip speed (world m/s) to skip running & jumping airborne phases, including on frame 0.
		const a = Math.max(0, frame - 1), b = Math.min(take.frameCount - 1, frame + 1);
		let hSpeed = 0, vSpeed = 0;
		if (b > a) {
			const ha = hipsWorldAt(a), hb = hipsWorldAt(b), dt = (b - a) / fps;
			hSpeed = Math.hypot(hb[0] - ha[0], hb[2] - ha[2]) / dt;
			vSpeed = Math.abs(hb[1] - ha[1]) / dt;
		}

		const hipsLocalY = pose.P[sk.index.Hips][1];
		const standing = (hipsLocalY - lowLocalY) >= STAND_LEG_RATIO * restHipsY;
		if (standing && hSpeed <= RUN_SPEED_MPS && vSpeed <= JUMP_VY_MPS && low > FLOAT_M) {
			floatCount += 1;
			floating.push(frame);
			if (low > worstFloat) { worstFloat = low; floatFrame = frame; }
		}
	}

	return { total, under, floating, underFrame, floatFrame, issues, underCount, worstUnder: round4(worstUnder), floatCount, worstFloat: round4(worstFloat) };
}

/**
 * feetIssues(scene, items?) -> { notes: string[], findings: object[] }
 * items: [{ shot?, row }] (defaults to all shots in scene.shotDocument.shots).
 * Always returns non-blocking French notes suitable for video_check_shots.
 */
export function feetIssues(scene, items = null) {
	const notes = [], findings = [];
	const rows = Array.isArray(items) ? items : (scene?.shotDocument?.shots ?? []).map((row) => ({ row }));
	const characters = (scene?.stage?.characters ?? []).filter((c) => c && !c.hidden);
	if (!rows.length || !characters.length) return { notes, findings };

	const floorAt = floorSampler(scene);
	const withBody = characters.map((c) => ({ character: c, body: bodyOf(c) })).filter((entry) => Boolean(entry.body));
	if (!withBody.length) return { notes, findings };

	for (const item of rows) {
		const row = item?.row, shot = item?.shot;
		const kind = shot ? normalizeKind(shot.kind) : "scene";
		if (!row || (kind !== "scene" && kind !== "broll")) continue;
		const shotId = shot?.id ?? row.id ?? "?";
		for (const { character, body } of withBody) {
			try {
				const m = measureCharacterShot(character, body, row, floorAt);
				const who = labelOf(character);
				for (const issue of m.issues.values()) {
					findings.push({ shotId, characterId: character.id, character: who, ...issue, frameIndices: issue.frames, frames: issue.frames.length, totalFrames: m.total });
					notes.push(poseNote(shotId, who, issue));
				}
				if (m.underCount > 0) {
					const worstCm = cm1(m.worstUnder);
					findings.push({ shotId, characterId: character.id, character: who, kind: "under_floor", worstM: m.worstUnder, worstCm, frames: m.underCount, frameIndices: m.under, worstFrame: m.underFrame, totalFrames: m.total });
					notes.push(`${shotId} : pieds de ${who} sous le sol (${worstCm} cm au pire à l’image ${m.underFrame}, ${m.underCount}/${m.total} images) : vérifie la hauteur du sol (≤ 1 cm) et la pose du personnage`);
				}
				if (m.floatCount > 0) {
					const worstCm = cm1(m.worstFloat);
					findings.push({ shotId, characterId: character.id, character: who, kind: "floating", worstM: m.worstFloat, worstCm, frames: m.floatCount, frameIndices: m.floating, worstFrame: m.floatFrame, totalFrames: m.total });
					notes.push(`${shotId} : ${who} flotte au-dessus du sol (+${worstCm} cm au pire à l’image ${m.floatFrame}, ${m.floatCount}/${m.total} images) : vérifie si le décor a changé depuis la compilation (recompile avec video_animate_shot)`);
				}
			} catch (error) {
				notes.push(`${shotId} : pose de ${labelOf(character)} non mesurée (${String(error?.message ?? error).slice(0, 80)})`);
			}
		}
	}
	return { notes, findings };
}

// Run once per uncached shot, after the final cast has been installed.
export function renderPoseWarnings(tasks, report, findings = []) {
	const warnings = [];
	for (const { scene, shot, shotRow, startF, endF } of tasks) {
		try {
			const row = { ...shotRow, startFrame: startF, endFrame: endF };
			const { notes, findings: measured } = feetIssues(scene, [{ shot, row }]);
			findings.push(...measured);
			warnings.push(...notes);
		} catch (error) {
			warnings.push(`${shot.id} · contrôle de pose incomplet (${error.message})`);
		}
	}
	for (const note of warnings) report(note);
	return warnings;
}
