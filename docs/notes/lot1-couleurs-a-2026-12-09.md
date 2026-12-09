# Lot 1 — Couleurs A (2026-12-09)

Basé sur la section **C.5** de `docs/notes/audit-couleurs-2026-12-09.md` et le lot 1 de `docs/notes/synthese-audits-2026-12-09.md`.

## 1. Ce qui est fait

- **Garde-fou `point-light` côté MCP / Video Studio** (`bin/video-studio/light-guard.mjs`, 24 lignes ; branché dans `bin/video-studio/dress-set.mjs`) :
  - `guardPracticalLight(light, { id, name })` force `shadow: false` sur toute `point-light` demandant `shadow: true` et retourne un avertissement structuré `POINT_LIGHT_SHADOW` dans la réponse de `video_dress_set` (et `shadow` dans `addedLights`).
  - Les `spot-light` et `directional-light` gardent `shadow: true` intact.
  - Décision d'architecture : `src/scene-lights.jsx` et `src/object-look.js` n'ont pas été modifiés parce que les ombres de `PointLight` fonctionnent sur Modal NVIDIA T4 et Linux Mesa (voir § 4) et que les tests éditeur (`test/bus/verify-light-blocked.mjs`, `test/qa-light-enclosure-browser.mjs`) vérifient ce comportement. `mcp/tool-handlers.mjs` (`place_object`, `update_object`) n'accepte pas de champ `light`/`shadow` (`createSceneObject("point-light")` met déjà `shadow: false`).
- **Consignes alignées C.5 (Studio + MCP + Skill)** :
  - `bin/video-studio/director-light.mjs` (29 lignes) : `exposure 1,2 à 1,4`, `ambient 0,4 à 0,5`, `hemiSky #fff6ea`, `hemiGround #d9ccb8`, palette à teintes distinctes (saturation `0,25 à 0,50`, valeur `0,60 à 0,88`, avertissement sur les bleus/gris très pâles `S < 0,2, V > 0,8`), clé intérieure `spot-light` (`shadow: true`, côté fenêtre, 0,4–0,6 m sous le plafond, `aim` au sol, angle 45–50°, intensité 80–120), autres lampes `point-light` (`shadow: false`, intensité 1,5–2, > 1 m sous le plafond), grade `neon 0,3` optionnel sans vignette, variété des plans préservée.
  - `bin/video-studio/exposure.mjs` (32 lignes) : retrait de « ambient (0,7 à 0,9) », « ne descends pas ambient sous 0,7 » et « éclaircis les murs » comme remède unique ; messages alignés sur C.5.
  - `bin/video-studio/manual.mjs` (section `LIGHT`, servie aux deux surfaces `agent` et `mcp`) et `plugins/cozyclay/skills/cozyclay-video/SKILL.md` : même règle complète côté MCP et Studio, ajout de `hemiSky` et `hemiGround` dans les signatures documentées.
- **Tests** :
  - Neuf : `test/verify-video-studio-p42.mjs` (139 lignes).
  - Mis à jour (1 ligne chacun pour la suppression de « 0,7 » dans `exposure.mjs`) : `test/verify-video-studio-p14.mjs:191`, `test/verify-video-studio-p17.mjs:177`.

## 2. Commandes lancées et résultats

- Lint ciblé :
  - `npx eslint bin/video-studio/light-guard.mjs bin/video-studio/director-light.mjs bin/video-studio/exposure.mjs bin/video-studio/dress-set.mjs bin/video-studio/manual.mjs test/verify-video-studio-p42.mjs test/verify-video-studio-p14.mjs test/verify-video-studio-p17.mjs` → **0 erreur, 0 avertissement**.
- Tests ciblés :
  - `node test/verify-video-studio-p42.mjs` → **PASS**
  - `node test/verify-video-studio-p12.mjs` → **PASS**
  - `node test/verify-video-studio-p14.mjs` → **PASS**
  - `node test/verify-video-studio-p17.mjs` → **PASS**
  - `node test/verify-video-studio-p6.mjs` → **PASS**
  - `node test/verify-video-director.mjs`, `node test/bus/verify-object-look.mjs`, `node test/bus/verify-light-blocked.mjs`, `node test/verify-video-studio-p27.mjs` → **PASS**
- **Test de mutation (`p42`)** :
  - Mutation : court-circuit de la garde dans `bin/video-studio/light-guard.mjs` (`if (true || ...)`) → `node test/verify-video-studio-p42.mjs` **ÉCHOUE** (`AssertionError: point-light shadow: true is auto-corrected to false`, `true !== false` ligne 26).
  - Après restauration : `node test/verify-video-studio-p42.mjs` → **PASS**.

## 3. Preuve sur épisode réel (`episodes/h99oryz_7_g`, copie isolée)

Copie isolée dans le dossier scratch (épisode original et `saves/` intacts), rendu court Modal NVIDIA T4 en `540×960` (10 images/plan), mesure CIELAB `C*` et part neutre (`C* < 10`) identique à l'audit § 2. Sur la copie, `guardPracticalLight` a automatiquement corrigé `key_couloir_1` et `key_cafe_center` (`POINT_LIGHT_SHADOW` → `shadow: false`) tout en conservant `key_window_spot` (`shadow: true`).

| Plan | Variante | C\* moy | Part neutre (`C* < 10`) | Vif (`C* > 40`) | Luma moy | Écart (P95−P5) | Colorful |
|---|---|---:|---:|---:|---:|---:|---:|
| S3 (couloir) | Avant (base) | 19,2 | 38,6 % | 0,7 % | 160 | 160 | 53,3 |
| S3 (couloir) | Après (Couleurs A) | **27,4** | **9,0 %** | 16,7 % | 135 | 134 | 67,2 |
| S3 (couloir) | Après + `neon` 0,3 | **32,4** | **8,4 %** | 44,3 % | 135 | 136 | 77,5 |
| S18 (cafétéria) | Avant (base) | 18,3 | 26,7 % | 1,0 % | 179 | 162 | 37,0 |
| S18 (cafétéria) | Après (Couleurs A) | **34,2** | **6,1 %** | 58,3 % | 147 | 132 | 66,8 |
| S18 (cafétéria) | Après + `neon` 0,3 | **40,0** | **5,3 %** | 60,4 % | 147 | 135 | 77,9 |

## 4. Vérification de la panne `point-light` sur GPU distant (Modal)

Sonde isolée sur 4 variantes du décor `set-couloir` (`off`, `point-light` 14 `shadow: true`, `point-light` 14 `shadow: false`, `spot-light` 60 `shadow: true`) rendues sur **Modal NVIDIA Tesla T4 (`ANGLE NVIDIA Vulkan 1.4.357`)** et comparées au rendu **Linux local (`ANGLE Mesa Intel HD Graphics 630 OpenGL ES 3.2`)** :

| Variante | Modal T4 luma moy | Modal T4 sol (8 bandes) | Diff vs `off` (Modal) | Linux Mesa luma moy |
|---|---:|---|---:|---:|
| `off` (intensité 0) | 161,61 | `[186 190 194 194 194 196 197 199]` | — | 163,94 |
| `pt-shadow` (14, `shadow: true`) | **170,20** | `[193 198 201 202 202 204 205 207]` | meanDiff 10,14 · maxDiff 51 · 78,4 % px | **172,56** |
| `pt-noshadow` (14, `shadow: false`) | 170,68 | `[193 198 201 202 202 204 205 207]` | — (vs `pt-shadow` maxDiff 56 : ombre du néon au plafond) | 172,56+ |
| `spot-shadow` (60, `shadow: true`) | 164,48 | `[190 195 198 199 200 202 203 204]` | maxDiff 63 (flaque directionnelle nette au sol) | — |

**Conclusion GPU distant** : la panne « zéro photon » constatée dans l'audit C.1 est **spécifique à macOS Intel ANGLE Metal** et ne se reproduit pas sur Modal NVIDIA T4 (Vulkan) ni sur Linux Mesa (GLES 3.2). Cependant, autoriser `point-light` + `shadow: true` crée une divergence silencieuse entre aperçus locaux macOS et rendus finaux Modal, et n'apporte pas de flaque directionnelle au sol (ombres projetées vers le plafond par les luminaires). Interdire `shadow: true` sur `point-light` côté Video Studio / MCP garantit la parité local/Modal et la qualité d'éclairage sur tous les backends.

## 5. Non vérifié

- Rendu complet du master avec le grade `neon 0,3` via `video_master` (émulé par le filtre ffmpeg exact de `fx-grades.mjs` dans le tableau § 3).
- Chaînes secondaires restantes hors périmètre direct du lot (`bin/video-studio/master-luma.mjs:42`, `bin/video-studio/open-air.mjs:100`, `bin/video-studio/set-quality.mjs:70`, `bin/video-studio/director-kinds.mjs:20`) contenant encore d'anciens libellés d'exemple.
- Validation à l'œil par l'utilisateur des planches avant/après.
