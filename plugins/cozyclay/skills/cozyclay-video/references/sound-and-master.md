# Voice (`:8005`), SFX (ElevenLabs), Mixcheck & `-14 LUFS` Master

## Environment (`.env`)
```env
COZYCLAY_VOICE_URL=http://127.0.0.1:8005
ELEVENLABS_API_KEY=...
COZYCLAY_SFX_DIR=/path/to/existing/sfx/library   # optional read-only reuse pool
```

## Voice (`:8005`)
- Voices: `hugo` (`3Tp5mYhT9wrfnry9pzvV`, male fr-FR) and `lea` (`KSyQzmsYhFbuOhqj1Xxv`, female fr-FR) on `eleven_v4`.
- Reuses existing `:8005` audio via `/api/videos/{id}/tts/check` unless `force: true`.
- Applies no speed by default; `tempo` (`normal` 1, `dynamique` 1.1, `rapide` 1.2, `tres-rapide` 1.3, or 0.7-2) or `targetWpm` only when the user asks, with `ffmpeg atempo` (pitch kept) on the original take (`audio/voice_raw.*`, words in `voice_raw_words.json`), so a new speed costs nothing and never stacks. An episode whose `episode.json` already holds `tempo: 1.3` keeps it. It realigns Deepgram timestamps back onto exact script spelling (stripping inline ElevenLabs tags like `[whispers]` or `[excited]`).

## Sound Design (`episode.json` `"sound"`)
```json
{
  "clips": {
    "boom_hit": ["deep cinematic sub-bass impact", 1.2],
    "amb_salon": ["quiet warm apartment room tone", 3.0]
  },
  "events": [
    { "at": "S2", "clip": "boom_hit", "gain": 0.25, "align": "peak" }
  ],
  "ambiences": {
    "salon": { "clip": "amb_salon", "gain": 0.06 }
  },
  "music": { "clip": "bed_warm", "gain": 0.08 }
}
```
- **Always check `video_sfx_library` first** and run `video_sfx { dry: true }` before generating new ElevenLabs clips. To reuse a listed clip, name it in `events`, `ambiences` or `music` and leave it out of `clips` (or give it an empty prompt): the cached file of that name is taken as it is. A clip given a prompt is generated anew unless that exact prompt and duration made it before.
- Every generated clip is cached permanently in `~/.cache/cozyclay/sfx/<name>-<hash>.mp3` and logged to `audio/sfx_cost.json`.
- Use `align: "peak"` for whooshes/impacts so the loudest hit lands on the exact cut frame; use `align: "onset"` for clicks, footsteps, and alarms.

## Mixcheck (`3 dB` Clearance) & Mastering
- `video_mixcheck` scans `voice.wav`, `sfx.wav`, and `music.wav` in 0.4 s windows (0.2 s hop). Any spoken window where SFX or music reaches within `3 dB` of voice is flagged with timestamp, shot ID, and `deltaDb`.
- Fix flagged moments by lowering the event or ambience `gain` in `episode.json`, re-running `video_sfx`, and verifying `ok: true`.
- `video_master` applies **two-pass EBU R128 loudness normalization** (`I=-14 LUFS`, `TP=-1.5 dBTP`, `LRA=11`), burns `out/subtitles.ass`, encodes H.264 `yuv420p` (`+faststart`) + AAC 192 kbps, and writes `out/report.json`.
