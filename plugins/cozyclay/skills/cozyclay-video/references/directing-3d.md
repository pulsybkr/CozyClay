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
- **Views are relative to the subject**: `front` looks at the subject's face (its yaw, or the cast's mean yaw), `back` at its back. A wall (`isWallLike` in `set-quality.mjs`) between the subject and the seeded camera pulls the camera in front of it and widens the lens to keep the size. These are seeds: re-frame each shot with the native `frame_shot` after the motion.
- **Manual tweaks preserved**: Re-running `video_sync_scene` preserves all existing 3D objects, cast, lighting, and custom `cameraKeys` unless `resetCameras: true` is passed.

## Zero-Void Set Dressing & Atmosphere (Interior & Exterior)
- **Interiors**: floor (`wood`/`stone`/`ceramic`), back wall + left/right walls covering every camera yaw, **ceiling** whenever any shot is `low` or `WS`, backed doors/windows (never leave empty void behind a doorway), **6–10 props** (hero furniture + rugs, lamps, plants, frames, shelves, story props), mood preset (`interior`/`golden`/`dusk`), plus 1–2 practical `point-light`/`spot-light` and `glow` on lamps/windows.
- **Set quality gate** (`video_dress_set` result `quality`, and the director after each build turn): at least 15 objects, a shell not copied from another set, characters at least 0.5 m apart and not all at the origin, practical lights in a closed room, not mostly plain clay primitives; the director also names a light whose `range` is under 1.5× its distance to its target (use that or `0`). The light settings are never capped: keep `exposure` 1.2–1.4, `ambient` 0.7–0.9 and a soft front light (`range: 0`) where the cast plays; `video_check_shots` measures every shot's picture and flags any under a mean luma of 80.
- **Exteriors (street, alley, park, courtyard)**: real sky & horizon (`day`/`golden`/`dusk`/`night`/`overcast` with `sky`, `skyTop`, `fog` — never plain white `"studio"`), textured road/sidewalk/ground (`concrete`/`stone`/`foliage`), and full background buildings, trees, fences, benches, vehicles, and streetlamps filling the frame edge-to-edge.

## Per-Shot `lowvis` Animation Recipes
Each shot compiles independently over its own short frame budget (`info.frameCount`, typically 36–84 frames) and stitches cleanly into `project.cclayproject`. Never repeat a plain `turn` across shots — match the physical action of the beat:
- An action on an object: place the character within arm's reach of it (under 0.5 m from shoulder to object), face and acting hand toward the shot's camera, and aim at the object itself (`R: { on: "<object id>" }`, `sit { on }`, `hold`, `carry`, `place`; `motion_manual` has the forms), never at a body-frame point. An object in a hand is held (`hold { prop, hand }`, `release` to let go), never `ride` on a hand joint (refused: it floats off the hand). A `ride` on the body (a backpack, a sign on the back) must touch it: more than 50 mm off the body it floats (refused); a pile held in front of the chest is `carry` or `hold { prop, hand: "both" }`. Key the contact in the first third of the shot and hold it to the end. The engine bends the torso for a target out of reach when the character cannot auto-step on clear floor: place the character within reach instead. Hand poses are `relaxed`, `open`, `fist`, or `point` (via `hand: { L|R }` on `pose`): no fine finger manipulation (typing, pinching).
- Walk forward / enter: `[ [0, "walk", { to: [0, 0.9] }], [F - 1, "stand", {}] ]`
- Expressive open-hand gesture + lean (no object): `[ [0, "turn", { to: 20 }], [10, "pose", { R: [0.38, 1.48, 0.35], L: [-0.28, 1.25, 0.25], lean: 8, look: [-0.6, 1.5, 0.2] }], [F - 1, "stand", {}] ]`
- Surprised / reactive hands up: `[ [0, "pose", { R: [0.42, 1.72, 0.3], L: [-0.42, 1.72, 0.3], lean: -7 }], [F - 1, "stand", {}] ]`
- Nod / polite agreement: `[ [0, "pose", { look: [0, 1.45, 1.5], nod: true, lean: 5 }], [F - 1, "stand", {}] ]`
- Always inspect `video_motion_grid` (6 frames) of each action shot before passing it: fix the spec when the action does not read or the character leaves the frame.

## Post-FX & Looks (`episode.fx`, `episode.edit[].look`)
- `fx.type`: `"flash"` (2f white impact pop), `"shake"` (`durationFrames: 6, strength: 14`), `"zoom_punch"`, `"freeze"`.
- `edit[].reverse: true`: reverses the shot clip (great for rewind gags or gravity-drop callbacks).
- `edit[].look`: `"flash_warm"`, `"noir"`, `"cool_tint"`.
