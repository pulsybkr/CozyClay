# Lot 5 — Présence B (complet, 2026-12-09)

Basé sur `docs/notes/audit-presence-2026-12-09.md` (§ 6 Pistes 3, 5, 6 et § 9) et le lot 5 de `docs/notes/synthese-audits-2026-12-09.md`.

## 1. Décisions validées par l'utilisateur (Pulsy)

1. **Forme du champ** : Option A — **`shots[].present`** par plan (`["Nom1", "Nom2"]`, héritage du plan précédent du même décor ; `[]` pour aucun personnage hors figurants ; compatibilité totale sur les anciens plans sans `present`, qui restent sur `sets.<id>.cast` en notes heuristiques). Objets : `shots[].appears` / `shots[].gone`. Figurants voulus (Piste 5) : `sets.<id>.extras`.
2. **Masquage d'un personnage absent** : Option 3b — **piste `vis` de personnage** dans le format brut (`codec.js`), lue par le Studio (`character-playback.js`, `VroidSkin`, `LowvisSkin`).

## 2. Ce qui est fait

- **Piste `vis` de personnage — Format et rendu Studio (Option 3b)** :
  - `src/motion-v4/track/codec.js` (107 LOC pures) : encode/décode `raw.vis` (`Uint8Array(F)` de `0`/`1`, omis quand toutes les images valent `1` pour compatibilité bit-à-bit avec les prises existantes ; validation stricte `RAW_TRACK_INVALID`).
  - `src/motion-v4/track/literal.js` (78 LOC pures) : `placedTake` propage `vis`.
  - `src/character-playback.js` (124 LOC pures) : exporte `characterTakeShown(take, frame)` ; `playTakeFrame` règle `rig.visible = characterTakeShown(take, frame)` (X Bot et rigs importés).
  - `src/vroid-skin.jsx` (103 LOC pures) : `followBody` synchronise `holder.visible` sur `clip.vis` / `rig.visible` (prouvé visuellement sur rendu headless réel : la peau VRoid disparaît sur `vis = 0` et réapparaît proprement sur `vis = 1` sans explosion de ressorts).
  - `src/lowvis/studio/skin-pose.js` (58 LOC pures) et `src/lowvis/studio/skin.jsx` (29 LOC pures) : `LowvisSkin` suit `rig.visible`.
  - `bin/video-studio/shot-body.mjs` (58 LOC pures) : exporte `characterShownAt(character, frame)`.
  - `bin/video-studio/render-clips.mjs` : `CLIP_RENDER_VERSION` incrémenté `6 → 7`.
- **Résolution `shots[].present`, `appears`/`gone` et `sets.<id>.extras` (Option A + Piste 5)** :
  - Neuf `bin/video-studio/presence.mjs` (167 LOC pures) : `planPresence`, `characterInSet`, `resolveSetPresence`, `expectedPresentFor`, `presenceSummary`, `characterVisTrack`, `objectPresenceVis`. Suit l'ordre du montage (`timeline.segments`), gère l'héritage (y compris B-roll/inserts), les changements de décor et revisites, les entrées/sorties (`entering`, `leaving`), les noms normalisés (accents, casse, préfixe `lowvis-`), et les figurants `sets.<id>.extras` toujours présents et jamais masqués.
  - Neuf `bin/video-studio/presence-vis.mjs` (103 LOC pures) : `restTrack`, `applyObjectPresenceTracks`, `applyScenePresenceVis`.
  - `bin/video-studio/presence-extras.mjs` (39 LOC pures) : `normalizeExtras`, `extraKeysForSet`, `isExtraCharacter`.
- **Intégration planification, synchronisation, couture, portage et contrôle** :
  - `bin/video-studio/plan.mjs` (248 LOC pures ≤ 250) : propage `present`, `appears`, `gone` via `planPresence(def)`.
  - `bin/video-studio/sync-scene.mjs` (166 LOC pures) : appelle `applyScenePresenceVis(timeline, scene)` dès la synchronisation (masque les absents même avant animation).
  - `bin/video-studio/motion-shots.mjs` (222 LOC pures) : `video_shot_scene` renvoie `present`, `absent`, `entering`, `leaving`, `presenceText` (« Présents dans ce plan : … ; absents : … ; entre ici : … ») ; `stitchSceneMotions` écrit les pistes `vis` personnage (y compris pour un personnage absent sans aucun plan compilé) et les pistes `vis` objet (`appears`/`gone`, y compris sur les plans sans spec).
  - `bin/video-studio/motion-carry.mjs` (62 LOC pures, Piste 6) et `bin/video-studio/motion-objects.mjs` (182 LOC pures) : borne le report d'objet tenu (ne reporte pas si le porteur est absent du plan ou si l'objet est marqué `gone` / `vis = 0`).
  - `bin/video-studio/presence-check.mjs` (220 LOC pures) : `measureShot` ignore les images masquées (`!characterShownAt`) ; lit automatiquement `expectedPresentFor(timeline, visit.set)` → défaut bloquant (`fix`) quand `shots[].present` est donné et qu'un absent reste visible, note heuristique sinon (compatibilité anciens plans), B-roll/inserts/`extras` toujours exemptés.
- **Consignes Studio + MCP + Skill** :
  - `bin/video-studio/manual.mjs`, `mcp/video-studio.mjs`, `bin/agent/video-studio-tools.mjs`, `bin/video-studio/director-messages.mjs`, `mcp/video-studio-check.mjs`, `bin/agent/video-check-tool.mjs`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`.
- **Tests réels RED → GREEN** : `test/verify-video-studio-p49.mjs` et `test/verify-video-studio-p50.mjs` (échouent avant implémentation `exit=1`, passent après `exit=0`).

## 3. Commandes lancées, tests et mutations

- **RED (avant implémentation)** : `node test/verify-video-studio-p49.mjs` (`exit=1`), `node test/verify-video-studio-p50.mjs` (`exit=1`).
- **GREEN (après implémentation)** :
  - `node test/verify-video-studio-p49.mjs` → **PASS**
  - `node test/verify-video-studio-p50.mjs` → **PASS**
  - Régression ciblée : `p45`, `p46`, `p33`, `p40`, `p26`, `p41`, `p24`, `p52`, `verify-video-director.mjs`, `test/v4/verify-v4-track.mjs`, `test/lowvis/verify-gesture-held-hand.mjs` → **tous PASS**.
- **Lint / LOC / Knip** :
  - ESLint ciblé sur tous les fichiers touchés → **0 erreur, 0 avertissement**.
  - `node tools/check-loc.mjs` → **0 violation** (69/69 baseline).
  - `node tools/check-knip.mjs` → **0 nouveau** (40/40 baseline).
  - `npm run build` → **PASS**.
- **Tests de mutation (6/6 tués puis restaurés → PASS)** :
  1. `M1` (`src/motion-v4/track/codec.js` : omission de `vis` à l'encodage) → `p49` **ÉCHOUE** (`character vis with 0s is encoded as base64`).
  2. `M2` (`src/character-playback.js` : `rig.visible` désactivé) → `p49` **ÉCHOUE** (`playTakeFrame hides rig on vis 0 frame`).
  3. `M3` (`bin/video-studio/presence.mjs` : héritage `inherited` désactivé) → `p49` **ÉCHOUE** (`S2 insert inherits S1 presence`).
  4. `M4` (`bin/video-studio/presence-check.mjs` : `characterShownAt` désactivé) → `p50` **ÉCHOUE** (`vis-masked characters produce 0 fix and 0 notes`).
  5. `M5` (`bin/video-studio/presence-check.mjs` : lecture auto de `expectedPresentFor` retirée) → `p50` **ÉCHOUE** (`Jacob S3 caught as blocking fix from shots[].present`).
  6. `M6` (`bin/video-studio/motion-carry.mjs` : bornage `holderPresent && !propGone` retiré) → `p50` **ÉCHOUE** (`Piste 6: held prop is NOT carried into S4`).

## 4. Preuve mesurée et visuelle avant/après sur épisodes réels (copies isolées)

Copies isolées dans le dossier scratch (`lot5-final/`) ; `episodes/` et `saves/` strictement intacts.

| Épisode | Mode | `fix` (bloquants) | `notes` | Détail |
|---|---|---:|---:|---|
| **`h99oryz_7_g`** | Avant (sans `present`, compatibilité) | 0 | 8 | Heuristique seule ; **Jacob S3 manqué** |
| **`h99oryz_7_g`** (couloir) | `shots[].present` posé, **avant** piste `vis` | **8** | 0 | **Jacob S3** + Alice S1/S2/S3/S30/S38/S40/S42 en défauts bloquants |
| **`h99oryz_7_g`** (couloir) | **Après** `syncEpisodeScene` (pistes `vis`) | **0** | **0** | 8/8 défauts éliminés |
| **`h99oryz_7_g`** (entier + `cafeteria.extras: ["Alice"]`) | **Après** `vis` + `extras` | **0** | 1 | Seule la note heuristique `salon S25` (laissé sans `present` pour vérifier la compatibilité) reste |
| **`ep-7707761003336895775`** | Avant (sans `present`) | 0 | 6 | 6 cas scène en notes |
| **`ep-7707761003336895775`** | `shots[].present` posé, **avant** piste `vis` | **6** | 0 | `S03 noah`, `S20 chloe/theo/lucas/noah`, `S22 chloe` en défauts bloquants |
| **`ep-7707761003336895775`** | **Après** `syncEpisodeScene` (pistes `vis`) | **0** | **0** | 6/6 défauts éliminés |

### Preuves visuelles réelles (Studio headless `540×960` avec peaux VRoid `VroidSkin`, inspectées à l'œil)
- **`h99` S3** (`h99-S3-before.png` → `h99-S3-after.png`) : Alice (à gauche) et Jacob (à droite) disparaissent intégralement sur `vis = 0`, seule Katie reste visible.
- **`h99` S4** (`h99-S4-after.png`) : Alice réapparaît proprement sur le plan suivant (`vis = 1`), sans défaut de pose ni de cheveux.
- **`ep-77` S03** (`ep77-S03-before.png` → `ep77-S03-after.png`) : Noah disparaît intégralement derrière Théo à genoux sur `vis = 0`.

## 5. Limites et non vérifié

- Le rendu GPU distant Modal (`modal_render.py`) embarque `dist/` (donc `codec.js`, `character-playback.js`, `vroid-skin.jsx`) après `npm run build`, mais n'a pas été exécuté sur Modal dans cette session (prouvé sur Studio headless local avec vrais modèles `.vrm`).
- Sur `ep-77` S03, `bouquet_noah` est un objet distinct du personnage Noah : pour le masquer avant S10, il faut le déclarer dans `S10.appears: ["bouquet_noah"]` (mécanisme `appears`/`gone` testé dans `p49`/`p50`).
- Occultation d'un personnage par un autre corps humain non mesurée dans `presence-check.mjs` (murs et gros meubles uniquement).
