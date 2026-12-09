# Lot 8 — Écrans et écrits, lot 1 (2026-12-09)

Basé sur les sections **3, 4, 5 et 7** de `docs/notes/audit-ecrans-ecrits-2026-12-09.md`.

## 1. Ce qui est fait

- **Polices libres OFL 1.1 ajoutées et vérifiées dans `public/fonts/`** (aucune nouvelle dépendance npm) :
  - Manuscrite : `public/fonts/caveat-latin.woff2` (74 Ko) + `public/fonts/Caveat-OFL.txt`.
  - Émoji : `public/fonts/noto-emoji-faces.woff2` (155 Ko), `public/fonts/noto-emoji-symbols.woff2` (79 Ko) + `public/fonts/Noto-Emoji-OFL.txt`.
  - Table mise à jour dans `public/fonts/README.md`.
  - Intégrées hors ligne dans `bin/video-studio/overlay-render.mjs` (`CCHand`, `CCSerif`, `CCEmoji`) et `bin/video-studio/overlay-svg.mjs` (`FONT.hand`, `FONT.serif`, `FONT.emoji`).
  - **Vérification préalable dans Chrome sans écran** (contrôle non vide : `monospace` ≠ `serif` sur 8/8 glyphes) : **9/9** polices latines (`ibm-plex-sans` 400/500/600, `jetbrains-mono` 400/500, `inter`, `instrument-serif` normal/italique, `caveat`) couvrent `«`, `»`, `’`, `œ`, `Œ`, `é`, `à`, `ç` ; `CCEmoji` couvre `❤`, `♥`, `😂`, `🔥`.
- **Interfaces fictives & garde-fou marques** (`bin/video-studio/overlay-brands.mjs`, 122 LOC pures) :
  - `REFUSED_BRANDS`, `findRefusedBrand`, `assertNoRealBrands` : refuse les vraies marques (WhatsApp, iMessage, Facebook, Instagram, TikTok, Snapchat, Messenger, Telegram, Signal, Uber, YouTube, Netflix, Google, Apple, Safari, Chrome, Twitter, Discord, Twitch, Spotify, LinkedIn, Gmail, Outlook, Windows, macOS, iOS, Android, FaceTime, Tinder, Deliveroo, Uber Eats) sans faux positif sur les mots français usuels (`message`, `signalement`, `fenêtre`).
  - `safeSlice` (tranche par point de code Unicode : ne coupe jamais une paire UTF-16 d'émoji) ; `minReadDurationSec` = `max(1,5 ; 0,6 + caractères / 15)` ; `HEART_SVG`.
- **Élément `screen`** (`bin/video-studio/overlay-screen.mjs`, 175 LOC pures) :
  - Un style par appareil : `phone` (vertical : `lock`, `thread`, `call`, `photo`, `page`), `laptop` et `monitor` (16:10 : `game`, `email`, `doc`, `web`, `call`, `photo`), `tv` (16:9 : `news`, `match`, `show`, `game`, `static`, `off`), `tablet` (portrait/paysage).
  - HTML et CSS dans `<foreignObject>` pour les retours à la ligne français.
  - **Écran horizontal en vidéo 9:16** : zoom automatique sur la zone utile (`focus`, ex. HUD/score ou contenu) en plein cadre plutôt que l'écran entier rétréci.
  - **Double usage** : le même dessin sert au plein cadre (`full: true` ou plan graphique `kind: "screen"`, fond propre sans vignette), en carte sur insert 3D (`y = 0,12..0,75`, bas libre pour sous-titres ASS), et en texture 3D réutilisable via `screenSurfaceSvg`.
- **Élément `paper`** (`bin/video-studio/overlay-paper.mjs`, 124 LOC pures) :
  - Styles : `note` (mot), `letter` (lettre), `card` (carte), `sign` (pancarte), `grade` (copie notée), `poster` (affiche).
  - Police manuscrite `CCHand` (Caveat) + `<foreignObject>`, plein cadre sans vignette (`kind: "page"` / `full: true`), carte insert zone sûre, et `paperSurfaceSvg` pour texture 3D.
- **Chaîne calque 2D & correctifs demandés** :
  - `bin/video-studio/overlay-cues.mjs` (76 LOC pures) : ajout `screen`/`paper` dans `OVERLAY_TYPES`, `screen`/`page` dans `GRAPHIC_KINDS`, `safeSlice`, `assertNoRealBrands`, durée de lecture par défaut.
  - `bin/video-studio/overlay-frame.mjs` (41 LOC pures) : enregistrement `screen`/`paper`, couche 0 en plein cadre.
  - `bin/video-studio/overlay-marks.mjs` (87 LOC pures) : **`toast` agrandi** (`font-size="48"`, non réduit par `ctx.u`, retour à la ligne multi-ligne dans 940 px).
  - Suppression de la mention inexistante `video_overlays` dans `bin/video-studio/overlay-composite.mjs`, `bin/video-studio/overlay-episode.mjs` et `bin/video-studio/master.mjs`.
  - Consignes mises à jour côté MCP et Studio : `bin/video-studio/manual.mjs`, `mcp/video-studio.mjs` (description `video_plan`), et `plugins/cozyclay/skills/cozyclay-video/SKILL.md` (y compris correction de « texte 3D ASCII seulement » → relief ASCII seulement, plat via canvas).
- **Tests neufs** : `test/verify-video-studio-p54.mjs` (167 LOC pures) et `test/verify-video-studio-p55.mjs` (163 LOC pures).

## 2. Commandes lancées et résultats

- Lint ciblé :
  - `npx eslint bin/video-studio/overlay-brands.mjs bin/video-studio/overlay-screen.mjs bin/video-studio/overlay-paper.mjs bin/video-studio/overlay-svg.mjs bin/video-studio/overlay-render.mjs bin/video-studio/overlay-cues.mjs bin/video-studio/overlay-frame.mjs bin/video-studio/overlay-marks.mjs bin/video-studio/overlay-composite.mjs bin/video-studio/overlay-episode.mjs bin/video-studio/manual.mjs bin/video-studio/master.mjs mcp/video-studio.mjs test/verify-video-studio-p54.mjs test/verify-video-studio-p55.mjs` → **0 erreur, 0 avertissement**.
- `node tools/check-loc.mjs` → **0 violation** ; `node tools/check-knip.mjs` → **0 nouveau**.
- Tests ciblés :
  - `node test/verify-video-studio-p10.mjs` → **PASS**
  - `node test/verify-video-studio-p54.mjs` → **PASS**
  - `node test/verify-video-studio-p55.mjs` → **PASS**
- **Tests de mutation (`p54` et `p55`)** :
  1. `p54` — court-circuit du contrôle marque dans `overlay-brands.mjs` → **ÉCHOUE** (`must refuse brand "WhatsApp"`). Restauré → **PASS**.
  2. `p54` — désactivation du zoom 9:16 dans `overlay-screen.mjs` (`zoomIn = false`) → **ÉCHOUE** (`9:16 portrait zooms into useful zone`). Restauré → **PASS**.
  3. `p54` — retour de `toast` à 32 px dans `overlay-marks.mjs` → **ÉCHOUE** (`toast font-size must be >= 48 (got 32)`). Restauré → **PASS**.
  4. `p55` — injection d'un assombrissement de coin (vignette) dans `overlay-screen.mjs` → **ÉCHOUE** (`no vignette darkening at fullscreen corners (0.0 vs 27.6)`). Restauré → **PASS**.

## 3. Preuve avant/après sur épisodes réels (copies isolées)

Copies isolées dans le dossier scratch (`episodes/0jjs-00fzwo-v3`, `episodes/7708080951171026207` et `saves/` intacts). Rendus Chrome sans écran + composition `ffmpeg overlay` inspectés visuellement :

| Cas | Avant | Après plein cadre (1080×1920) | Après insert sur plan réel (540×960) | Texture 3D (`*SurfaceSvg`) |
|---|---|---|---|---|
| **0jjs-00fzwo-v3** écran de jeu (S1, S2, S3, S5, S6, S11, S13) | `0jjs-S2-before.png` : moniteur bleu-vert vide, aucun texte | `0jjs-after-fullscreen.png` : HUD `monitor/game` zoomé en 9:16 (`12 — 14`, `À GAUCHE · TIRE !`, Δ luma coins **0,13** = pas de vignette) | `0jjs-S2-after-composite.png` : carte insert `45,67 %` opaque dans `y = 0,12..0,75`, zone ASS basse alpha **0** | `0jjs-after-texture-16x10.png` (1600×1000) |
| **7708080951171026207** S24 message de Julie | `7708-S24-before.png` : écran uni illisible | `7708-after-fullscreen.png` : `phone/lock` fictif (`17:42`, `Julie` + cœur SVG rouge, texte 50 px, Δ luma coins **0,13** = pas de vignette) | `7708-S24-after-composite.png` : insert `50,04 %` opaque, zone ASS basse alpha **0** | Même `drawScreenCard` via `screenSurfaceSvg` |
| **Papier** (`grade` « 15 / 20 », `sign` « Invite-moi à sortir ») | cubes/voix seule | `paper-grade-15-20.png`, `paper-sign-invite.png` : Caveat OFL, Δ luma coins **0,25** (pas de vignette) | — | Même dessin via `paperSurfaceSvg` |

## 4. Limites et non vérifié

- Lot 1 uniquement (calque 2D + fonction pure de texture réutilisable) : l'application automatique de la texture sur un objet 3D dans le Studio (OTS/POV) relève des lots 2–3 de l'audit.
- Sur cette machine `ffmpeg` n'a pas `libass` : les preuves de composition utilisent le filtre `overlay` (identique au master hors sous-titres brûlés).
