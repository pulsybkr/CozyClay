# Directing 3D Shorts & Episodes in CozyClay

## Pacing & Cut Grammar
- **Shorts (`9:16`)**: Target **1.5–3.5 s** per shot (**≥ 24 cuts/min** in the first 15 s). Cut 2 frames *before* the impact word (`lead: 2` default) so the visual lands right on the syllable.
- **Anti-monotony**: Never chain two consecutive cuts with the same `set + size + view`. Alternate sizes (`WS → CU → MS → high`) and angles (`front → front34R → low → sideL`).
- **Cue syntax** (`episode.edit[].at`, `episode.fx[].at`, `episode.sound.events[].at`):
  - `"start"` — frame 0
  - `"mot"` / `"mot#2"` / `"mot+6"` — accent-insensitive match on `words.json` (1-based occurrence + optional frame offset)
  - `"w:12"` / `"w:12-2"` — exact word index in `words.json`
  - `"+24"` — relative frames after previous cut
  - `"s:3.5"` / `"f:84"` — absolute seconds or frame
  - `"S2"` / `"S3+4"` — start of shot `S2` / `S3` + offset (for `fx` and `sound`)

## Camera Vocabulary (`sync-scene.mjs`)
- **Sizes**: `EWS`, `WS`, `MWS`, `MS`, `MCU`, `CU`, `ECU` (portrait `9:16` automatically pulls back slightly so full bodies fit the narrower vertical gate; `CU`/`ECU` aim at head height for proper headroom).
- **Views**: `front`, `front34L`, `front34R`, `sideL`, `sideR`, `back`, `back34L`, `back34R`, `low`, `high`, `overhead`.
- **Moves**: `static`, `push`, `pull`, `orbitL`, `orbitR`, `panL`, `panR`, `tiltUp`, `tiltDown`, `handheld`.
- **Manual tweaks preserved**: Re-running `video_sync_scene` preserves all existing 3D objects, cast, lighting, and custom `cameraKeys` unless `resetCameras: true` is passed.

## Per-Shot `lowvis` Animation Recipes
Each shot compiles independently over its own short frame budget (`info.frameCount`, typically 36–84 frames) and stitches cleanly into `project.cclayproject`:
- Walk forward: `[ [0, "walk", { to: [0, 0.9] }], [F - 1, "stand", {}] ]`
- Turn & surprised hands up: `[ [0, "turn", { to: 25 }], [10, "pose", { R: [0.4, 1.7, 0.3], L: [-0.4, 1.7, 0.3], lean: -6 }], [F - 1, "stand", {}] ]`
- Look & lean in: `[ [0, "pose", { look: [0, 1.5, 2], lean: 10 }], [F - 1, "stand", {}] ]`
- Always inspect `video_motion_grid` (6 frames) before final clip rendering.

## Post-FX & Looks (`episode.fx`, `episode.edit[].look`)
- `fx.type`: `"flash"` (2f white impact pop), `"shake"` (`durationFrames: 6, strength: 14`), `"zoom_punch"`, `"freeze"`.
- `edit[].reverse: true`: reverses the shot clip (great for rewind gags or gravity-drop callbacks).
- `edit[].look`: `"flash_warm"`, `"noir"`, `"cool_tint"`, `"vignette"`.
