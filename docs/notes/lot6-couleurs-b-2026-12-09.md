# Lot 6 — Couleurs B (2026-12-09)

Basé sur `docs/notes/audit-couleurs-2026-12-09.md` (§ 2, § 3.6–3.8, § 5 Pistes 1–4, § C.2, § C.5) et le lot 6 de `docs/notes/synthese-audits-2026-12-09.md`.

## 1. Ce qui est fait

- **Contrôle « image fade » sur les plans larges et moyens** :
  - Neuf `bin/video-studio/color-fade.mjs` (159 LOC pures) : calcule la chroma CIELAB `C*` par pixel (sRGB → XYZ D65 → CIELAB), la part neutre (`C* < 10`) et l'histogramme de teinte pondéré par la chroma en 12 secteurs (`dominantHueShare`).
  - Seuils calibrés d'après § C.5 : `C* moyen < 22`, part neutre `> 30 %`, ou teinte dominante **uniquement au-delà de `90 %`**.
  - Portée : plans larges et moyens uniquement (`EWS`, `WS`, `MWS`, `MS`) ; les plans rapprochés (`MCU`, `CU`, `ECU`) sont exemptés.
  - Exemption explicite des looks `noir`, `dread` et `flashback` (`FADE_EXEMPT_LOOKS`).
  - Branché en note non bloquante dans `bin/video-studio/check-stills.mjs` (`checkFrames`), `mcp/video-studio-check.mjs`, `bin/agent/video-check-tool.mjs`, et sur la vidéo finale dans `bin/video-studio/master-luma.mjs` (`finalLight` → `finalColor` + `colorWarning`, avec correction au passage du vieux libellé « ambient 0,7 à 0,9 » → « ambient 0,4 à 0,5 »).
- **Étalonnage de base au master** :
  - `bin/video-studio/fx-spec.mjs` : `FINISH_DEFAULT = { grain: 0.5, grade: 1 }` ; `compileFinish` accepte `grade: 0..1 | false` (`finish: false` coupe grain et étalonnage de base ; aucune vignette ajoutée).
  - `bin/video-studio/fx-grades.mjs` : `baseGradeFilter(strength)` (`eq=saturation=1.22:contrast=1.06` à force 1, sans vignette) ; désaturation excessive adoucie sur `dread` (`0,4 → 0,58`) et `power` (`0,55 → 0,68`).
  - `bin/video-studio/master-fx.mjs` : `buildSegmentFilters` applique l'étalonnage de base uniquement aux segments 3D non graphiques sans `grade` ni `seg.look` explicite (aucun double étalonnage).
- **Matrice et étiquette BT.709 à l'encodage** :
  - Neuf `bin/video-studio/bt709.mjs` (7 LOC pures) : `BT709_VF` (`scale=out_color_matrix=bt709:out_range=tv,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv`) et `BT709_ENCODE_ARGS` (`-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv`).
  - Appliqué sur les 4 chaînes d'encodage : `bin/video-studio/clip-frames.mjs` (constantes inlinées pour garder l'autonomie Modal de `modal_render.py`), `bin/video-studio/render-clips.mjs` (`renderMockClip`), `bin/video-studio/master.mjs` (segments), et `bin/video-studio/master-fx.mjs` (`joinPass`).
- **Occlusion dans une option propre à Video Studio, sans changer le look `toon` pour tous** :
  - `src/stage-finish.js` (215 LOC pures) : `FINISH_LOOKS.toon` reste **strictement inchangé** (`occlusion: false`) ; ajout de `FINISH_LOOKS.toonVideo` identique avec `occlusion: true`.
  - Option opt-in `occlusion: true` (par défaut `false`) sur `renderEpisodeClips`, `renderEpisodeStills`, `episode.occlusion`, `COZYCLAY_VIDEO_OCCLUSION=1`, `mcp/video-studio.mjs` (`video_stills`), `mcp/video-studio-render.mjs` (`video_render_clips`), `render-remote.mjs` et `render-job.mjs` : bascule le Studio headless via `window.__cozyFinish("toonVideo")` et entre dans `clipHash` / `stillTarget`.
- **Consignes** : mises à jour dans `bin/video-studio/manual.mjs`, `mcp/video-studio.mjs`, `mcp/video-studio-render.mjs` et `plugins/cozyclay/skills/cozyclay-video/SKILL.md`.
- **Tests neufs** : `test/verify-video-studio-p51.mjs` (142 LOC pures) et `test/verify-video-studio-p52.mjs` (163 LOC pures). Ajustements mineurs de 3 tests existants (`p10` décodage BT.709 explicite, `p11` et `p23` pour `grade: 1` dans `FINISH_DEFAULT`).

## 2. Commandes lancées et résultats

- Lint ciblé (tous les fichiers créés/modifiés du lot) : **0 erreur, 0 avertissement**.
- `node tools/check-loc.mjs` → **0 violation** ; `node tools/check-knip.mjs` → **0 nouveau**.
- Tests ciblés : `p51`, `p52`, `p6`, `p9`, `p10`, `p11`, `p12`, `p14`, `p17`, `p23`, `p24`, `p42`, `test/bus/verify-object-look.mjs` → **tous PASS**.
- **Tests de mutation (`p51` et `p52`)** :
  1. `p51` — retrait du filtre `FADE_SIZES` dans `color-fade.mjs` → **ÉCHOUE** (`p51.mjs:61`, plans serrés signalés à tort). Restauré → **PASS**.
  2. `p51` — `isFadeExempt` forcé à `false` → **ÉCHOUE** (`p51.mjs:79`, `noir`/`dread`/`flashback` non exemptés). Restauré → **PASS**.
  3. `p51` — seuil `maxDominantHue` abaissé `0.90 → 0.80` → **ÉCHOUE** (`p51.mjs:34`). Restauré → **PASS**.
  4. `p52` — `baseGradeFilter` forcé à `null` dans `fx-grades.mjs` → **ÉCHOUE** (`p52.mjs:59`). Restauré → **PASS**.
  5. `p52` — retrait de `BT709_VF` dans `clip-frames.mjs` → **ÉCHOUE** (`p52.mjs:117`, dérive RGB > 3/255). Restauré → **PASS**.
  6. `p52` — `FINISH_LOOKS.toonVideo.occlusion` mis à `false` dans `src/stage-finish.js` → **ÉCHOUE** (`p52.mjs:121`). Restauré → **PASS**.

## 3. Preuve mesurée avant/après sur épisode réel (`episodes/h99oryz_7_g`, copie isolée)

Épisode original et `saves/` intacts ; toutes les preuves et images dans le dossier scratch.

### A. Contrôle « image fade » + étalonnage de base (`eq=saturation=1.22:contrast=1.06`, 42 stills de `h99`)
- Alertes fade sur les 42 plans : **8 avant** (`S3, S14, S18, S19, S23, S29, S40, S42` ; `S24` MCU correctement ignoré) → **1 après** (`S23` réserve).

| Plan | Taille | C\* moy (avant → après) | Part neutre (avant → après) | Teinte dom. (avant → après) |
|---|---|---:|---:|---:|
| S3 (couloir) | `WS` | 19,3 → **24,6** | 37,6 % → **11,3 %** | 87,0 % → 77,8 % |
| S18 (cafétéria) | `WS` | 18,1 → **23,3** | 26,6 % → **6,3 %** | 93,2 % → **83,6 %** |
| S29 (cafétéria) | `MS` | 21,1 → **26,6** | 11,8 % → **7,1 %** | 82,4 % → 83,8 % |
| S24 (réserve, exempté) | `MCU` | 9,0 → 11,8 | 70,9 % → 66,7 % | — (exempté par taille) |

### B. Matrice et étiquette BT.709 (`ffprobe` + dérive RGB sur les 4 aplats de l'audit § 3.6)
- `h99` S3 encodé en MP4 :
  - **Avant** : `color_space=unknown`, `color_primaries=unknown`, `color_transfer=unknown`, `color_range=unknown`.
  - **Après** : **`color_space=bt709`, `color_primaries=bt709`, `color_transfer=bt709`, `color_range=tv`**.
- Écart RGB max après lecture en BT.709 : `#d93644` **15 → 1**, `#7fd9a8` **14 → 2**, `#4f9d34` **14 → 2**, `#f76c9a` **15 → 2**.

### C. Occlusion Video Studio (`toon` vs `toonVideo`, rendu headless réel `540×960` sur copie isolée `h99`)
Images `S3-toon.png` vs `S3-toonVideo.png` et `S18-toon.png` vs `S18-toonVideo.png` vérifiées visuellement (ombres de contact nettes sous les pieds, chaises, tables et coins des murs ; look `toon` par défaut intact) :

| Plan | Look | Luma moy | Écart (P95−P5) | C\* moy | Diff moy / max vs `toon` |
|---|---|---:|---:|---:|---:|
| S3 | `toon` (`occlusion: false`) | 164,2 | 153 | 19,36 | — |
| S3 | `toonVideo` (`occlusion: true`) | 158,9 | **169 (+16)** | 18,77 | 5,30 / 223 |
| S18 | `toon` (`occlusion: false`) | 181,6 | 154 | 18,05 | — |
| S18 | `toonVideo` (`occlusion: true`) | 178,3 | **163 (+9)** | 17,71 | 3,14 / 208 |

## 4. Limites et non vérifié

- L'occlusion `toonVideo` sur rendu GPU distant Modal suit le même chemin `render-job.mjs` (`job.occlusion === true`), non rejoué sur Modal ici (prouvé sur Studio headless local).
- Les anciens clips déjà en cache sur disque avant ce lot conservent leur ancien encodage tant qu'ils ne sont pas rendus à nouveau.
