---
name: cozyclay-video
description: "End-to-end 3D animated video production studio inside CozyClay (9:16 vertical Shorts or 16:9 episodes, French or English): imports scripts & voices from local :8005 (ElevenLabs v4 Hugo/Léa + Deepgram word alignment), plans word-cued cuts, builds 3D sets with Polyfork/Poly Pizza, generates captioned storyboards, animates short 1.5-3.5s lowvis clips per shot, designs ElevenLabs SFX with 3 dB mixcheck, renders GPU-accelerated 3D Toon clips, burns word-synced ASS captions, and masters -14 LUFS H.264/AAC MP4."
---

# CozyClay 3D Video Studio

Produce complete, publish-ready 3D animated videos (`9:16` Shorts `1080×1920` or `16:9` `1920×1080`, `24 fps`) directly inside CozyClay — via **MCP**, the **WebUI Studio Agent**, the **WebUI Video Studio panel**, or the **CLI** (`node bin/video-studio/cli.mjs`).

Read the detailed references when directing or mixing:
- [references/directing-3d.md](references/directing-3d.md) — pacing, word-cued cuts, 3D sets, camera grammar, and short per-shot `lowvis` specs.
- [references/sound-and-master.md](references/sound-and-master.md) — `:8005` voice synthesis, SFX cache/ElevenLabs, `mixcheck`, ASS captions, and `-14 LUFS` mastering.

## Production Pipeline (8 Steps)

Always work in order. Every stage persists cleanly under `episodes/<slug>/` and caches unchanged work by content hash.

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
- Define `sets`, `shots` (`size`, `view`, `move`, `subject`, `action`), `edit` cues (`"start"`, `"mot"`, `"mot#2"`, `"mot+6"`, `"w:12"`, `"+18"`, `"s:4.2"`, `"f:96"`, `reverse`, `look`), and `fx` (`flash`, `shake`, `zoom_punch`, `freeze` on `"S2"`, `"S3+4"`).
- Writes `timeline.json` and `out/shotlist.md` with pace & anti-monotony audit:
  - Target **≥ 24 cuts/min** in the opening 15 s (shots **1.5–3.5 s**).
  - Never place two consecutive segments with the exact same `set + size + view`.

### 4. Sync 3D Sets & Build Full, Zero-Void Scenery (`video_sync_scene` → `video_dress_set`)
- Syncs `timeline.json` into `episodes/<slug>/project.cclayproject` (`9:16` or `16:9`) and streams live updates straight into the WebUI Studio viewport (switching automatically to whichever set you are building).
- Dress every set organically for the story (interior **or** exterior) using `asset_library_search` / `asset_library_kit` (Polyfork first, Poly Pizza fallback, `clay: false`) + `video_dress_set { slug, set, lighting, lights, characters, primitives, libraryAssets }`:
  - **Zero empty void**: enclose interiors with textured floors, back + side walls, **ceilings** whenever a shot angles upward, and backed doors/windows; fill exteriors with sky/horizon lighting (`day`/`golden`/`dusk`/`night`, never white `"studio"`), textured roads/ground, and background buildings, trees, fences, or streetlamps across the full horizon.
  - **Textures, practical lights & rich set dressing**: assign real materials (`wood`, `brick`, `stone`, `concrete`, `fabric`, `metal`, `glass`, `ceramic`, `foliage`, `paper`) + `finish`, add mood lighting + practical `lights` (`point-light`/`spot-light`) and `glow` on lamps/windows, and populate **6–10 cohesive props/accessories per set** so rooms and streets feel lived-in rather than sparse.
  - **Story-specific cast staging**: place characters differently in each set to match the action (never copy-paste the same coordinates into every room).

### 5. Storyboard Review Gate (`video_stills` → `video_storyboard`)
- Render per-shot 3D keyframes (`out/stills/<shotId>.png`, hash-cached) and compose `out/storyboard.jpg`.
- Call `video_storyboard { slug, attachImage: true }` and **inspect the image**: check framing, headroom on `CU`/`ECU`, prop collisions, lighting, and caption timing before animating.

### 6. Per-Shot 3D Animation & Flipbook QC (`video_shot_scene` → `video_animate_shot` → `video_motion_grid`)
- **Rule**: Keep each `lowvis` clip short (1 shot = 1.5–3.5 s). Never try to solve a 20-second multi-shot sequence in one compile.
- Read exact character/prop IDs and frame budget with `video_shot_scene { slug, shotId }`.
- Compile and stitch into `project.cclayproject` with `video_animate_shot { slug, shotId, spec }`.
- Visually verify movement with `video_motion_grid { slug, shots: [shotId], count: 6, attachImage: true }`.

### 7. Sound Design & Mixcheck (`video_sfx_library` → `video_sfx` → `video_mixcheck`)
- Check `video_sfx_library` first to reuse cached/local SFX (`~/.cache/cozyclay/sfx` and `COZYCLAY_SFX_DIR`).
- Run `video_sfx { slug, sound, dry: true }` first to verify cost before calling ElevenLabs Sound Generation (`ELEVENLABS_API_KEY`).
- Always run `video_mixcheck { slug, marginDb: 3 }`: if any spoken window is flagged, lower the offending event/ambience gain in `episode.json` and re-run `video_sfx` until `ok: true`.

### 8. Render 3D Clips, Subtitles & `-14 LUFS` Master (`video_render_clips` → `video_subtitles` → `video_master`)
- Render hash-cached per-shot 3D Toon MP4 clips (`video_render_clips { slug, scale: 1.0 }`).
- Generate word-synced yellow-highlight ASS captions (`video_subtitles { slug }`).
- Assemble cuts, FX, burned captions, and two-pass EBU R128 `-14 LUFS` audio master (`video_master { slug }`) → `episodes/<slug>/out/<slug>-final.mp4` + `out/report.json`.
- In the WebUI, the user can also click **Video Studio → 6. Exporter MP4** and **Télécharger MP4** at any time.
