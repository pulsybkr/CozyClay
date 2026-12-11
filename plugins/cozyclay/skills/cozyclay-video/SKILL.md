---
name: cozyclay-video
description: "End-to-end 3D animated video production studio inside CozyClay (9:16 vertical Shorts or 16:9 episodes, French or English): imports scripts & voices from local :8005 (ElevenLabs v4 Hugo/Léa + Deepgram word alignment), plans word-cued cuts, builds 3D sets with Polyfork/Poly Pizza, generates captioned storyboards, animates short 1.5-3.5s lowvis clips per shot, designs ElevenLabs SFX with 3 dB mixcheck, renders GPU-accelerated 3D Toon clips, burns word-synced ASS captions, and masters -14 LUFS H.264/AAC MP4."
---

# CozyClay 3D Video Studio

Produce complete, publish-ready 3D animated videos (`9:16` Shorts `1080×1920` or `16:9` `1920×1080`, `24 fps`) directly inside CozyClay — via **MCP**, the **WebUI Studio Agent**, the **WebUI Video Studio panel**, or the **CLI** (`node bin/video-studio/cli.mjs`).

Read the detailed references when directing or mixing:
- [references/directing-3d.md](references/directing-3d.md) — pacing, word-cued cuts, 3D sets, camera grammar, and short per-shot `lowvis` specs.
- [references/sound-and-master.md](references/sound-and-master.md) — `:8005` voice synthesis, SFX cache/ElevenLabs, `mixcheck`, ASS captions, and `-14 LUFS` mastering.

## Requirements

- `python3` with `numpy` and `Pillow` (`python3 -m pip install numpy Pillow`): storyboard, motion grid, mock stills, SFX mix, mixcheck.
- `ffmpeg` and `ffprobe` on the `PATH`, with `libass` (the `ass` filter) to burn the captions. A missing tool stops the step with a short message naming what to install.

## Whole video on request: `video_direct` (WebUI Studio Agent)

When the user asks for a complete video ("fais la vidéo 1234", "réalise une vidéo sur …"), call
`video_direct { videoId }` or `video_direct { idea }` once and **end your turn**. The video director then sends you one
focused request per turn, each headed `[Réalisateur · …]`, in this order:

1. **préparation**: create, voice, plan (one set per place the story really visits; the same room seen from another
   angle stays one set), `video_sync_scene`.
2. For each set, in the order the edit first visits it, in a **new conversation**: **construction** (the set only, one
   verification pass at the end) → **animation et caméras** (one `motion` call over the whole set, `frame_shot` per
   shot, then `video_check_shots`).
3. **revue du storyboard** (one correction pass), then **finitions** (sound, mixcheck, clips, subtitles, master) when MP4 is on.

Long form: `video_direct { idea, targetSec: 360 }` (or `format: "long"`; over 120 s counts as long) makes a 5-15 minute video.
The script is written in acts on the seven-beat What If formula (about 2.7 words/s), `video_plan { merge: true, acts: [{ id,
title, beat, fromShot }], sets, shots, edit }` is called act by act, a place revisited in a later act is the same set, the
voice is synthesized in chunks, and the pace audit scales (opening 27+ cuts/min, median ~2.7 s, holds up to 12 s).

Do exactly the step you are given and finish with `video_save_project`. Never call `video_dress_set`,
`video_sync_scene` or `video_animate_shot` inside a step: they reopen the project under you (every later command answers
`STALE_SCENE`). After each turn the director measures the saved project (≥ 15 objects, a shell not copied from another
set, characters spread out, practical lights in a closed room, each light's `range` 0 or at least 1.5× its distance to
what it lights, walls painted in the bible's palette rather than the default grey, each character's `character.tint`,
every character animated, every shot framed and different from the previous one, the last `video_check_shots` verdicts,
every shot's picture bright enough) and sends at most one
`[Réalisateur · correction]`; when a set's turn ran on a cheaper worker model and its correction fell short, the chef's
model takes the same correction once (`· reprise par le chef`). The review starts from what the checks still flag. In
the finish step, call `video_render_clips`, `video_subtitles` and `video_master` directly, one at a time, never inside
`script` (it stops after 2 minutes); the step is done only when the final MP4 exists. An action the engine cannot play
is said before animating, with the nearest one it can play (an open hand or a point, not fine finger manipulation); a line
`Non réalisé : …` is only for a gesture that failed anyway: the director keeps it for the user.

`video_check_shots { slug }` captures the open set's shots in the Studio itself at their still frame (cached for
`video_stills`) and, with `TYPESAFE_API_KEY` set (`COZYCLAY_JUDGE=off` turns it off), has TypeSafe's Jev judge each one
(foreground body hiding the view, subject cut or too close, seen from behind, empty frame) in about half a second.
The acting character's face must be visible: `video_check_shots` also measures it on the 3D scene, judge or not (seen
from behind, in profile, or head bowed under the camera), and says whether to move the camera or raise the head.
It measures each scene shot's action too, never a cutaway or an insert, at the shot's own size and view: a hand more than
15 cm from the object it touches, a body inside a piece of furniture or the head out of the picture is a fix (move the
character within reach, aim at the object by name, move the furniture, or move the camera keeping the planned size, view
and move); a late contact or a chest bent past 45° is a note.
Two shots in a row of one set that frame the same two characters, or a shot / reverse shot of two who answer or look at
each other, from both sides of the line between them (180-degree rule) are a note, never a fix (crossing can be meant):
stay on one side by varying size, view or height, or change sides through an insert, a wide shot or a camera on the line.
Per-shot presence (`shots[].present: ["Name1", "Name2"]`, inherited from the previous shot of the same set; `[]` for none; `sets.<id>.extras` for background extras always visible) automatically hides absent characters via a character `vis` track at sync/stitch time (VRM skins and Studio rigs follow it) and bounds held-prop carry; `shots[].appears` / `shots[].gone` write `vis` tracks for props across all shots (inserts included). When `shots[].present` is given, an unmasked absent character framed in a scene shot is a blocking fix in `video_check_shots` (heuristic note when `present` is omitted; B-roll, inserts and `sets.<id>.extras` are always exempt; never tighten the shot to hide someone). Object visibility (`hide` / `show`) carries over to following shots of the same set (inserts included) until another shot names or shows the object.
`video_check_shots` also reports non-blocking notes when a character's feet sink more than 2 cm under the floor, when a standing character floats more than 3 cm above the floor, or when a compiled shot is stale because a supporting prop/rug changed height or disappeared since compilation (recompile with `video_animate_shot`).
Over MCP, `video_check_shots { slug, set?, decor? }` checks the stills `video_stills` drew instead (no Studio open; a missing or stale still is an issue: run `video_stills` and check again until it passes).
The user can also start the director from **Video Studio → Réaliser toute la vidéo** (an idea or a `:8005` ID), and
pause/resume it; a page reloaded during a step resumes it by itself. A `:8005` ID the server does not know is refused
at once. **2 décors en parallèle** opens a second Studio tab that builds and animates sets from the end while the first
tab goes from the start; each tab reopens the saved project before a set and saves only its open scene.
State: `episodes/<slug>/director.json`.

## Production Pipeline (8 Steps)

Always work in order. Every stage persists cleanly under `episodes/<slug>/` and caches unchanged work by content hash.

**First call `video_manual`** (Studio agent and MCP): it returns the current rules for your surface (who drives, step order, light, sound levels, checks). This file is the long reference.

### 1. Create Episode (`video_create_episode`)
- From a local `:8005` `videoId` (imports selected translation/script, title, and language automatically):
  `video_create_episode { slug, videoId, aspect: "9:16", voice: "hugo" }`
- Or from a fresh script:
  `video_create_episode { slug, title, lang: "fr", aspect: "9:16", script: ["Beat 1...", "Beat 2..."] }`

### 2. Voiceover & Word Timestamps (`video_voice`)
- Synthesizes `audio/voice.wav` + exact script-aligned `words.json` via `:8005` (ElevenLabs `eleven_v4` Hugo/Léa + Deepgram ASR + `ffmpeg atempo` default `1.3`).
- Returns `indexedWords` (`[0@0.00s/f0] Et [1@0.18s/f4] si ...`) for exact cut placement.
- Pass `mock: true` for offline dry-runs without spending TTS credits.

### 3. Direct Word-Cued Timeline (`video_plan`)
- Define `sets`, `shots` (`size`, `view`, `move`, `subject`, `action`), `edit` cues (`"start"`, `"mot"`, `"mot#2"`, `"mot+6"`, `"w:12"`, `"+18"`, `"s:4.2"`, `"f:96"`, `reverse`, `look`), and `fx` (see 3a: flash, impact, shake, zoom_punch, crash_zoom, push_in, handheld, slowmo, speed_ramp, freeze, glitch, vhs on `"S2"`, `"S3+4"`), `transitions`, `grades` and `finish`.
- **Actions that read without sound**: one action per scene shot, written as what the eye sees in silhouette ("holds his phone in front of him, sitting on the sofa", not "checks his messages"). An object it touches is named as in the set; a character sits only on a seat of the set, named. `shots[].props: ["phone"]` lists the props the hand takes or carries (short names); the set must hold an object of that name. The hand has four poses: relaxed, open, fist (on what it holds), or point (index finger extended, via `pose` `hand: { L|R: "open"|"relaxed"|"fist"|"point" }`); no fine finger manipulation (typing, pinching, leafing through pages), show with an open hand or point instead. On clear floor a standing idle character auto-steps toward a target that would bend the trunk past 30°; otherwise the engine bends the torso.
- Writes `timeline.json` and `out/shotlist.md` with pace & anti-monotony audit:
  - Target **≥ 24 cuts/min** in the opening 15 s (shots **1.5–3.5 s**).
  - Never place two consecutive segments with the exact same `set + size + view`.
- **B-roll and inserts** (`shots[].kind`): `"scene"` (default) is a cast member doing a visible `action`. `"broll"` frames a place or an ambience with no character as the point (a building exterior, a street, the sky, an empty room, a cutaway, a transition between two places); `"insert"` is a big close-up of an object (a phone screen, a cup, a door handle). Both take `focus` (a few words naming an object or place of the set; or `focusAt: { x, y, z }` and `focusSize` in metres) instead of `subject`, need no `faces`, are not animated, and `video_sync_scene` / the director aim their camera on the focus (distance scales with the focus's size). Use them for rhythm, breathing room, the place before the action and transitions: about one shot in three or four. A set may hold only B-roll (no cast), such as a street or a roof. `video_check_shots` judges them on their focus (visible, not hidden, not lost, not cut), not on a character.
- Each shot may carry `faces: { "<cast name>": "nervous > shy+blush" }`: the figure's expressions across the shot (`>` steps through them, `+` mixes two). Names: `neutral happy angry sad relaxed surprised excited shocked smug shy determined skeptical thinking nervous laughing cat_smile star_eyes blush sweat_drop anger_vein sparkle gloom crying heart_eyes spiral_eyes`. Blinks come by themselves.
- The voice is one off-screen narrator: no mouth moves on its text. When the script holds a quoted line said by a character visible in the shot, write it in that shot's `says: { "<cast name>": "the words of the line said during this shot" }` (an array for several; a line cut between two shots goes half in each), copied as the voice says it; never the narrator's text. The figure's mouth moves on those words only (episode.json `mouth: false` keeps every mouth shut). A face that already opens or holds the mouth (`happy excited sad surprised shocked laughing`) keeps it still: prefer a closed-mouth face on a line's shot.
- `episode.json` `springs: false` keeps every figure's hair and loose clothes stiff (they follow the body in a block); `video_cast` applies it.

### 3a. On-screen elements (`overlays` in `video_plan`)
A 2D layer over the picture (French accents, « » ’ œ, Caveat handwriting and Noto Emoji work offline; in 3D, extruded text is ASCII-only while flat text uses canvas). Use it sparingly, as the genre does: never a title card at the opening (the first 2 s are a visual hook: the strongest image of the story, tight and moving, an impact or crash_zoom on the first word; a title card, if any, comes after it, not before 3 s), a chip naming a power while it runs, a readout, a schematic for the science beat, or a readable screen/paper insert. No dialogue speech bubbles, no captions of the voice (the ASS captions already do that; a phone message card or paper insert is not a speech bubble).
- `overlays: [{ type, at, until?, dur?, position?, ...props }]`. `at` and `until` are the edit cues (`"mot"`, `"mot#2"`, `"w:12"`, `"s:4.2"`, `"f:96"`, `"S3"`, `"S3+4"`; `until: "+24"` is 24 frames after `at`); `dur` is seconds; without either each type has its own length. `position` is a name (`top-left top top-right left center right bottom-left bottom bottom-right`) or `{ x, y }` as fractions of the frame; the bottom fifth of a 9:16 frame belongs to the captions. Props can sit beside `type` or inside `props`.
- Types and props: `title` { line1 (small), line2 (big, capitals), accent (one word of line2 that pulses) } · `chip` { label, icon: rewind pause play fast skip copy bolt snow dot } · `dial` { mode: stopwatch|countdown|battery, from, to, format: "number", suffix } · `gauge` { label, from, to (0..1 or 0..100), danger, low } · `tag` { text, mark: "x"|"check", markAt } (a value with a cross or a tick drawn on) · `float` { text, color } ("+1", "x10" rising and fading) · `marquee` { w, h, label, color } (selection box with marching ants; sizes up to 1 are fractions of the frame) · `toast` { text } (48 px, auto-wrapped) · `rings` { color, r } (pop-in rings and a glint).
- `screen` { device: phone|laptop|monitor|tv|tablet, view: lock|thread|call|photo|page|game|email|doc|web|news|match|show|static|off|feed|profile|game-page|search, style?: messaging|video-feed|profile|game-page|search|email, app?, full?, focus?, orientation?, clock?, items?, lines?, text?, heart?, score?, alert?, lang? } · `paper` { style: note|letter|card|sign|grade|poster, full?, title?, text?, lines?, score?, note?, subject?, date?, time?, stamp?, from?, lang? }. Horizontal screens (`laptop`/`monitor`/`tv`/landscape `tablet`) automatically zoom on the useful zone (`focus`) in 9:16. Real brand names (WhatsApp, TikTok, YouTube, Instagram, Facebook, Fortnite, Google, Gmail, Uber, etc.) and recognizable styles (`messaging`, `video-feed`, `profile`, `game-page`, `search`, `email`) are allowed. Default and minimum duration for `screen`/`paper` is reading-time (`max(1.5, words / 3)` s, 3 words/s; shorter durations are refused at `video_plan`); fullscreen uses a clean backdrop with no vignette.
- `schematic` { title, items }: a full-frame blueprint (dark grid) for explaining a fact. Items are placed as fractions of the frame and timed in seconds from the schematic's start (`at`): `{ k: "label", x, y, text, sub, accent }`, `{ k: "count", x, y, from, to, suffix, decimals, dur }` (a number counting up), `{ k: "arrow", from: [x, y], to: [x, y] }`, `{ k: "line", pts: [[x, y], ...], closed }`, `{ k: "box", x, y, w, h }`, `{ k: "circle", x, y, r }`, `{ k: "bar", x, y (bottom), w, h }`, `{ k: "icon", icon: wind|solar|dam|factory|tower|bolt|drop|sun, x, y, on (seconds: it lights up) }`.
- A pure-graphics shot (no 3D clip, no set to build): give it `kind: "schematic"`, `"title"`, `"screen"`, or `"page"` in `shots` (or in its `edit` entry) and cue the overlay to it: `edit: [..., { at: "Voici", shot: "G1" }]`, `overlays: [{ type: "schematic", at: "G1", items: [...] }]` (it lasts as long as the shot). The master gives such a shot a plain base; nothing is built or rendered for it in the Studio.
- The frames are drawn by headless Chrome (`CHROME_PATH`) from a pure function of the frame number, at the clips' resolution, by `video_render_clips` (into `out/overlays/`, cached); `video_master` lays them over the cut, under the captions. Change an overlay and re-run `video_render_clips` before `video_master` (a stale layer is refused).

### 3b. Energy: fx, transitions, grades, finish, particles, camera moves
All of it is optional, deterministic and sized from the frame (1080p, 2k and 4k look the same); no effect changes a shot's length, so the voice stays on its words. Cues use the same syntax as `edit.at` (`"S3+2"`, a word, `"w:12"`, `"f:96"`).
- **`fx`** `[{ at, type, durationFrames?, strength?, rate?, color? }]`: `flash` (impact flash, white or `color`), `impact` (the impact frame: flash + shake + zoom punch), `shake`, `zoom_punch`, `crash_zoom`, `push_in` (slow digital push, to the end of the shot when `durationFrames` is absent), `handheld` (micro-shake, same default), `slowmo` and `speed_ramp` (`rate` 0.1-0.9: the lowest speed), `freeze` (holds the frame at `at`), `glitch` (RGB split), `vhs` (tape lines). `kind` is accepted for `type`; an unknown type is an error.
- **`transitions`** `[{ at: "S4", kind, frames?, dir?, color? }]` on the start of a shot (also `edit[i].transition: "whip"`): `hard_cut` (default), `whip` (blurred slide, `dir` left|right|up|down), `dip_black`, `dip_white`, `flash`, `smash_zoom`, `glitch`, `vhs`. They are made of the tail of the shot before and the head of the shot after (a few frames each), never an overlap. More than 40 % of the cuts is warned in `timeline.pace.warnings`.
- **`grades`** `[{ look, shots: ["S5"] | from, to | act, strength? }]`: `power` (cold, hard, shivering — desaturates), `turn` (red / teal), `night` (desaturates), `flashback` (sepia — desaturates; the only look that darkens the edges, lightly), `dread` (desaturates), `warm`, `cold` (slightly desaturates), `noir` (monochrome), `neon` (lifts saturation). `act` reads `episode.acts` (`id` with `startFrame`/`endFrame` or an `at` cue).
- **`finish`**: a fine grain that changes on twos plus a light default base grade on ungraded 3D shots (`eq` saturation 1.22, contrast 1.06, no vignette): `{ grain: 0.5, grade: 1 }` by default; `finish: false` or `{ grain: 0..1, grade: 0..1 | false }`. All clips and masters encode with BT.709 matrix and tags. `video_check_shots` and `video_master` report non-blocking colour-fade notes on wide/medium shots (`EWS`/`WS`/`MWS`/`MS`: mean `C* < 22`, neutral `> 30 %`, or dominant hue `> 90 %`; `noir`, `dread`, `flashback` and close-ups exempt). Optional Video Studio contact occlusion (`toonVideo` look, leaving default Studio `toon` unchanged): pass `occlusion: true` to `video_stills` / `video_render_clips` or set `episode.occlusion: true`.
- **Particles**: `shots[].effects` `[{ preset, at, durationFrames?, target?, pos? }]` (`at` = frames into the shot) or an `fx` entry `{ type: "particles", shot, at, preset }`. Presets are the Studio's emitters: smoke, exhale, steam, fire, sparks, dust, rain, snow, plus `magic`, `confetti`, `burst` (a few frames), `embers`. They land in `timeline.particles` and the shoot step tells the agent to place them (`object.add kind "effect"`) and name them in the `motion` call with their frames.
- **Camera `move`** (in addition to static, push, pull, orbitl/r, panl/r, tiltup/down): `handheld` (noise baked into keys), `crash_zoom`, `push_fast`, `creep`, `whip_pan`, `swing_l`, `swing_r`.
- The director is told to use them on purpose: energy in the first 5 s, an impact on every hit, a transition only at a change of place or time, a grade for a power, particles where the story has them, never on every cut.

### 3c. Anime cast (`video_cast`, VRoid on `:8787`)
- After `video_plan`, `video_cast { slug, browse: ["hairSets","tops","bottoms","shoes"], gender }` lists catalogue ids, then `video_cast { slug, characters: [{ name, recipe }] }` makes one `.vrm` figure per bible character (~45 s each, 2 at a time) into `episodes/<slug>/cast/`, and returns portraits to compare with the bible (make a name again to fix it). Over MCP the same `video_cast` exists, on files; `video_cast { slug, apply: true }` puts the made figures on the project's characters named with their cast name.
- Name each Studio character with its cast name (`character.subject`, and the same name in `motion`): between steps the director dresses every named character in its figure (a *skin*: the X Bot still carries the motion, the figure follows its bones) and writes its `faces` keys. The renders wait for the figures to load.
- `COZYCLAY_VROID=off` (or the service down) keeps the Studio's figures; the setup gate then skips the cast checks.

### 4. Sync Multi-Scene Project & Author Live in Studio (`video_sync_scene` → Native Studio Tools)
- `video_sync_scene { slug }` builds `episodes/<slug>/project.cclayproject` (`9:16` or `16:9`) with one CozyClay scene per set (`set-<id>`) AND opens the multi-scene project directly in the live WebUI Studio viewport.
- Build **one set per place the story really visits** (usually 2–4 in a short, 8–20 in a long video), switching between them live with `run_action { action: "scene.switch", args: { sceneId: "set-<id>" } }`:
  - **Dress & texture live**: use `asset_library_search({ preview: true })` (always inspect thumbnails before importing!), `asset_library_import`, `arrange_objects`, `patch_elements`. Ensure **zero empty void** (closed shells + ceiling on upward angles + backed doors/windows indoors; sky/fog + horizon buildings/trees/lamps outdoors), **at least 15 objects per set** (furniture, props and lived-in details), and mixed materials (`wood`, `brick`, `stone`, `concrete`, `fabric`, `metal`, `glass`, `ceramic`, `foliage`, `plastic/gloss` — never all-flat `clay`). Keep every floor slab's top at `y = 0..0.5 cm` (`≤ 1 cm`, since the motion engine places feet at `y = 0`; `video_dress_set` reports `floorTopY` and recalibrates raised slabs automatically).
  - **Set size from the widest shot & density**: size every interior from the played zone + what the widest shot sees + 1.5–2.5 m of backdrop (keeping ~1.1 m behind cameras so backdrop props stay in frame; ballpark: hallway 8–10 m long, living room 4×5 m, classroom 7×7 m). Wide shots and B-roll stay allowed — compute room size from the widest shot, never from characters alone. Target at least **0.8 non-structural objects/m² seen** (excluding walls, floor, ceiling and lights) — **resserre d'abord, meuble ensuite** (tighten the room first, furnish second). Add 2–4 vertical items above 1.80 m on seen walls (poster, sign, clock, neon, high shelf), 3–5 lived-in details (bag, cup, jacket, papers), and never place more than 3 identical models side by side. `video_dress_set` and `video_check_shots` flag sparse or oversized interiors and cameras outside walls (open-air exteriors exempt).
  - **Exteriors are fine** (street, rooftop, park, beach, city at night): write "extérieur" in the set's `environment`. No walls or ceiling are needed; what counts is a sky (`stage.applyLighting { preset }` first, then `stage.set { lighting: { hdr: "builtin:overcast-field" | "builtin:night-street", hdrBackground: true, fog } }`; applying a look erases an HDR set before it; `builtin:studio-softbox` is not a sky), a ground that runs far past every camera (90 x 50 m or more, `stage.set { floor: false }` when you replace the Studio floor, coloured and textured for the place), a closed horizon (fog 0.15-0.3, buildings/trees/hills 20-70 m behind the shots) and lamps after dusk. `assessSet` / `video_dress_set` judge open-air sets on exactly that. Keep every exterior its own place; there is no fixed kit.
  - **Colourful, readable lighting and distinct-hue palette**: use `stage.applyLighting` + `stage.set` (or `video_dress_set` `lighting`). Keep neutral ambient: `exposure` `1.2–1.4` (target `1.3`), `ambient` `0.4–0.5`, `hemiSky` warm white (`#fff6ea`), `hemiGround` light (`#d9ccb8`) so ceilings stay light instead of grey. Give large surfaces distinct hues (walls, floor, furniture) at saturation `0.25–0.50`, value `0.60–0.88`, with a light non-white ceiling; avoid very pale blue or grey (`S < 0.2`, `V > 0.8`) which renders neutral grey. **Shadow rule**: `shadow: true` is reserved for `spot-light`; `point-light` is always `shadow: false` (auto-corrected in `video_dress_set`). Indoors, place one key `spot-light` (`shadow: true`, near a window/source, `0.4–0.6 m` below ceiling, `aim` on the floor where characters play, `angle: 45–50`, `intensity: 80–120`, `range: 0`) and other practicals as `point-light` (`shadow: false`, `intensity: 1.5–2`, `> 1 m` below ceiling) + `glow` surfaces (`range: 0` or at least 1.5× distance to target). Optional master grade `neon` `0.3` lifts colour without vignette; keep full shot variety (wide shots included). Every shot's capture should read at a mean luma of 110–160 (`video_check_shots` flags under 80). Hair and loose clothes sway in a light breath of air: `video_dress_set` `lighting: { wind }` (0..1, default 0.3; 0 for a closed room without air).
  - **Mandatory 2D plan + frame self-check**: run `verify_result({ targets, checks: ["placement"], visual: "plan" })` (2D top-down map!) AND `verify_result({ targets, checks: ["framing", "lighting"], visual: "frame" })` and fix any out-of-frame furniture, floating prop, void, or flat lighting immediately.
  - **Natural staging & native `motion`**: never line characters up statically in the center of the room! Place them naturally in the set and call CozyClay's native **`motion`** tool (`motion` + `motion_result`) for that set's sequence duration (`frameCount / 24` s) so the Motion Writer sub-model runs automatic contact/collision QA and contact-sheet review.
  - **Action staging**: put each character within arm's reach of its action's object (under 0.5 m from shoulder to object), face and acting hand toward the shot's camera; move the chair that takes that place, or seat the character on it. Aim at the object by its name (the target on the object), never at a point set from the body. The key moment (hand on the object, object in hand, seated) comes in the first third of the shot and holds to its end. Never make up for a distance by bending the torso: move the character. Look at each action shot's `video_motion_grid` before passing it; fix it when the action does not read or the character leaves the frame.
  - **Camera on the whole shot**: after `video_animate_shot` moves a character, or when `video_check_shots` says a head leaves the picture, call `video_frame_shot { slug, shotId }`. It keeps the plan's size, view and move and moves the camera; vary shots with `view`, `size`, `height`, `offset`, never by centring every shot. A cutaway is only re-aimed with `focus`.
  - **Real shot variety**: refine each shot camera (`frame_shot` / `shot.set` + `verify_result visual: "frame"`) so cuts vary angle, focal length, and subject focus. `video_sync_scene` seeds cameras relative to the subject's facing and pulls them in front of walls, but always re-frame with the native `frame_shot` once the characters are placed and animated.
  - **Order per set**: decor → character placement → motion → cameras. Cameras framed before the motion miss the action.

### 5. Save & Storyboard Review Gate (`video_save_project` → `video_stills` → `video_storyboard`)
- Call `video_save_project { slug }` to save the live multi-scene Studio project to `episodes/<slug>/project.cclayproject` (also auto-saved by `video_stills`, `video_motion_grid`, and `video_render_clips`).
- Render per-shot 3D keyframes (`out/stills/<shotId>.png`, hash-cached) and compose `out/storyboard.jpg`.
- Inspect `storyboard.jpg` across all cuts: check framing, headroom on `CU`/`ECU`, prop collisions, lighting contrast, and caption timing before rendering clips.
*(Offline/MCP fallback when no live Studio is connected: use `video_dress_set`, `video_shot_scene`, `video_animate_shot`, and `video_motion_grid`.)*

### 7. Sound Design & Mixcheck (`video_sfx_library` → `video_sfx` → `video_mixcheck`)
- Check `video_sfx_library` first to reuse cached/local SFX (`~/.cache/cozyclay/sfx` and `COZYCLAY_SFX_DIR`).
- Run `video_sfx { slug, sound, dry: true }` first to verify cost before calling ElevenLabs Sound Generation (`ELEVENLABS_API_KEY`).
- Always run `video_mixcheck { slug, marginDb: 3 }`: if any spoken window is flagged, lower the offending event/ambience gain in `episode.json` and re-run `video_sfx` until `ok: true`.
- Levels (clips are normalised to their peak): one music track, gain 0.05–0.08; one ambience bed per set, 0.03–0.1; sound effects on the visible actions, 15–20 a minute, 0.1–0.25 each. The mixer lowers them under the voice.

### 8. Render 3D Clips, Subtitles & `-14 LUFS` Master (`video_render_clips` → `video_subtitles` → `video_master`)
- Final resolution (clips only; stills, storyboard and motion grid keep theirs): `video_render_clips { resolution: "1080p" | "2k" | "4k" }`, default `COZYCLAY_FINAL_RESOLUTION` or 1080p (2k = 1440×2560, 4k = 2160×3840 in 9:16). The master keeps the clips' resolution; the ASS captions scale with it. 4k costs ~3× a 1080p frame: send it to the cloud GPUs.
- Cloud GPUs: the clips render on Modal by default (`COZYCLAY_RENDER=local` draws them on this machine; at most 10 GPUs at once, `COZYCLAY_MODAL_MAX_GPUS`) (`bin/video-studio/modal_render.py`, `npm run build` first): one GPU (`COZYCLAY_MODAL_GPU`, default `T4`) per share of a scene's shots (`COZYCLAY_MODAL_FRAMES`, default 240 frames), in parallel; the project uploads once (by hash) into the `cozyclay-render` volume; a container whose WebGL is software is refused; shots Modal could not make render locally. Same clips as a local render.
- Render hash-cached per-shot 3D Toon MP4 clips (`video_render_clips { slug, scale: 1.0 }`).
- Over MCP, `video_render_clips` and `video_master` run as background jobs and answer at once with `job`: render all the shots in one call (Modal spreads them over several GPUs; never small batches), then call `video_job_status { slug }` about every 30 s until `done` (`job.result`) or `failed` (`job.error`); start `video_master` once the render's job is done. `wait: true` keeps a call synchronous. The Studio agent's tools wait for the end as before.
- Generate word-synced yellow-highlight ASS captions (`video_subtitles { slug }`).
- Assemble cuts, FX, burned captions, and two-pass EBU R128 `-14 LUFS` audio master (`video_master { slug }`) → `episodes/<slug>/out/<slug>-final.mp4` + `out/report.json`.
- In the WebUI, the user can also click **Video Studio → 6. Exporter MP4** and **Télécharger MP4** at any time.
