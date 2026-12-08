// What frame_shot (studio-agent-commands.js frameDraft) needs before it measures: the character and a mounted
// shot camera. Each refusal says what is wrong and what to send instead (#1042): an object id is the wrong kind
// (INVALID_ARGUMENT, with its field for studio:refused), an id not in the scene is STALE_TARGET, a hidden
// character or a camera still loading is TARGET_NOT_READY, with what to do next.
import { StudioProtocolError } from './studio-agent-protocol.js';
import { CAMERA_PRESETS, cameraPresetFraming } from './camera-move.js';
import { createShotSubjectSampler } from './camera-direction.js';
import { subjectsCenter } from './shot-subjects.js';
import { shotAtFrame } from './cuts.js';
import { SUBJECT_HEIGHT_M } from './shot.js';
import { bodyScale } from './lowvis/studio/figure.js';

const fail = (code, message, details) => { throw new StudioProtocolError(code, message, details); };

export const frameSubjectsAt = (raw, shots, fps) => createShotSubjectSampler({ characters: raw.characters, objects: raw.objects, shots, frameCount: raw.frameCount, fps, activeId: raw.activeCharacterId, clipOf: entry => raw.targets.get(entry.id)?.motion ?? null });

/** Expand an editor preset using the shot's subjects, preserving hidden references. */
export function presetFrameArgs(presetId, raw, shots, fps) {
  const preset = CAMERA_PRESETS[presetId];
  if (!preset) fail('INVALID_ARGUMENT', 'Unknown camera preset');
  const shot = shotAtFrame(shots, raw.view.frame) ?? shots.find(shot => shot.id === raw.selectedShotId);
  const members = frameSubjectsAt(raw, shots, fps)(shot, raw.view.frame), subject = subjectsCenter(members);
  if (!subject) fail('TARGET_NOT_READY', 'No named visible character is available to frame.');
  const height = SUBJECT_HEIGHT_M * bodyScale(members[0]), framing = cameraPresetFraming(presetId, { ...subject, height }, raw.filmback);
  return { namedSubjectIds: shot?.subjectIds, args: { subjectIds: members.map(member => member.id), framing: members.length > 1
    ? { intent: { size: preset.subjectFraction >= 0.5 ? 'medium-wide shot' : 'wide shot', level: 'high', view: 'front three-quarter', side: 'left', focalMm: preset.focalMm } }
    : { exact: { position: { ...framing.pos, y: framing.pos.y + subject.y }, lookAt: { x: subject.x, y: subject.y + height * 0.52, z: subject.z }, focalMm: framing.focalMm } } } };
}

/** The visible character `subjectId` names in `state`, once the shot camera and filmback are there. */
export function frameSubject(subjectId, state, sensorFormats) {
  const subject = state.characters.find(e => e.id === subjectId);
  if (!subject || subject.hidden) {
    const visible = state.characters.filter(e => !e.hidden).map(e => e.id);
    const list = visible.length ? `Visible character ids: ${visible.slice(0, 12).join(', ')}.` : 'No character is visible; add or show one first.';
    if (subject) fail('TARGET_NOT_READY', `${subjectId} is hidden, so it cannot be framed; show it (arrange_characters update hidden: false) or frame another character. ${list}`);
    if (state.objects?.some(o => o.id === subjectId)) fail('INVALID_ARGUMENT', `$.args.subjectIds[0]: ${subjectId} is an object; frame_shot frames a character. ${list}`, { path: '$.args.subjectIds[]', rule: 'check' });
    fail('STALE_TARGET', `$.args.subjectIds[0]: no character ${subjectId} in this scene. ${list}`);
  }
  if (!state.camera || !sensorFormats[state.filmback?.sensorId] || !(state.filmback.aspectRatio > 0)) fail('TARGET_NOT_READY', 'The shot camera is not mounted yet (the editor is still loading); wait a moment and send the same frame_shot again.', { transient: true });
  return subject;
}

const ENVELOPE_SAMPLES = 9;

/** Subject geometry envelope over `[shot.startFrame, shot.endFrame]` when framing a whole shot with `ports.sampleStateAt`,
 *  else the single-frame `boxes`. Returns `{ points, spanned }` where `spanned` is true when multiple subjects or horizontal
 *  motion/deformation across the shot changes the horizontal footprint beyond the single frame. */
export function shotEnvelope(subjects, boxes, shot, state, ports, geometry, aabb) {
  const single = boxes.flat(), multi = subjects.length > 1;
  if (!single.length || typeof ports?.sampleStateAt !== 'function' || !shot || !(shot.endFrame > shot.startFrame)) return { points: single, spanned: multi };
  const start = Math.max(0, Math.round(shot.startFrame)), end = Math.min(state.frameCount - 1, Math.round(shot.endFrame));
  if (!(end > start)) return { points: single, spanned: multi };
  const count = Math.min(ENVELOPE_SAMPLES, end - start + 1);
  const frames = [...new Set(Array.from({ length: count }, (_, i) => Math.round(start + ((end - start) * i) / Math.max(1, count - 1))))];
  const ids = subjects.map(s => s.id), all = [...single];
  let horizChanged = false, vertChanged = false;
  const base = aabb(single);
  for (const f of frames) {
    const sampled = ports.sampleStateAt(f, state);
    if (!sampled?.characters) continue;
    const found = ids.map(id => sampled.characters.find(c => c.id === id && !c.hidden));
    if (found.some(c => !c)) continue;
    const pts = found.flatMap(entry => geometry(entry, sampled, ports));
    if (!pts.length) continue;
    const b = aabb(pts);
    if (Math.hypot(b.x.min - base.x.min, b.z.min - base.z.min) > 0.05 || Math.hypot(b.x.max - base.x.max, b.z.max - base.z.max) > 0.05) horizChanged = true;
    if (Math.max(Math.abs(b.y.min - base.y.min), Math.abs(b.y.max - base.y.max)) > 0.05) vertChanged = true;
    all.push(...pts);
  }
  return horizChanged ? { points: all, spanned: true }
    : vertChanged ? { points: all, spanned: multi }
      : { points: single, spanned: multi };
}
