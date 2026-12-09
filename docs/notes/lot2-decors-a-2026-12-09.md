# Lot 2 — Décors A (2026-12-09)

Basé sur `docs/notes/audit-decors-2026-12-09.md` (et son complément) et le lot 2 de `docs/notes/synthese-audits-2026-12-09.md`.

## 1. Ce qui est fait

- **Taille du décor calculée sur le plan le plus large (Studio + MCP + Skill)** :
  - `bin/video-studio/director-kinds.mjs` (45 lignes) et `bin/video-studio/director-messages.mjs` (161 lignes) : règle explicite « zone jouée + ce que voit le plan le plus large + 1,5 à 2,5 m de fond (marge ~1,1 m derrière les caméras) », ordres de grandeur (couloir 8–10 m, salon 4×5 m, classe 7×7 m), habillage en hauteur (2–4 éléments > 1,80 m sur les murs vus), 3–5 traces de vie, max 3 modèles identiques côte à côte. Les plans larges et le B-roll restent explicitement permis ; la taille n'est jamais calculée sur les personnages seuls.
  - `bin/video-studio/manual.mjs` (section distincte `SET_SIZE`, injectée dans l'étape `e)` des deux surfaces `agent` et `mcp`) et `plugins/cozyclay/skills/cozyclay-video/SKILL.md` : même règle exposée côté MCP et Studio.
- **Densité minimale ~0,8 objet/m² vu dans `assessSet`** (`bin/video-studio/set-quality.mjs`, 167 lignes) :
  - Exporte `MIN_SET_DENSITY = 0.8`.
  - Compte les objets hors structure (murs, dalles de sol/plafond, coquilles sculptées et lampes exclus), reconnaît les intérieurs fermés à ≥ 3 murs (sans HDR extérieur) et les coquilles sculptées, calcule la densité sur le sol vu quand des caméras existent (`seenArea >= 4 m²` et `area > 30 m²`) avec repli sur la surface totale sans caméra (`area > 40 m²`).
  - Émet la consigne **« resserre d'abord, meuble ensuite »** avec surface, nombre d'objets et densité chiffrée. Extérieurs exemptés.
- **Seuil de `room-bounds.mjs` corrigé et exposé au MCP** (`bin/video-studio/room-bounds.mjs`, 160 lignes) :
  - Support des coquilles sculptées dans `roomBox`, ajout de `cameraFrustums` et `seenFloor`, exemption explicite des extérieurs (`open === true`, `< 2` murs ou `isOpenAir`).
  - Remplacement du seuil inatteignable `area > 4 * (span + 3)^2` par trois critères calibrés pour les intérieurs > 40 m² (`used.length >= 4`) : sol vu < 45 % avec `maxBack > 3,5 m`, enveloppe < 40 % avec marge excédentaire > 2,5 m, ou bande morte > 5 m sur > 60 m². Le contrôle « caméra hors des murs » est conservé.
  - Exposé côté MCP et Studio dans `bin/video-studio/dress-set.mjs` (`quality.issues`, avec `area`, `propCount`, `density`, `seenDensity`), `mcp/video-studio-check.mjs` et `bin/agent/video-check-tool.mjs`.
- **Tests neufs** : `test/verify-video-studio-p43.mjs` (139 lignes) et `test/verify-video-studio-p44.mjs` (183 lignes).

## 2. Commandes lancées et résultats

- Lint ciblé :
  - `npx eslint bin/video-studio/director-kinds.mjs bin/video-studio/director-messages.mjs bin/video-studio/set-quality.mjs bin/video-studio/room-bounds.mjs bin/video-studio/manual.mjs bin/video-studio/dress-set.mjs mcp/video-studio-check.mjs bin/agent/video-check-tool.mjs test/verify-video-studio-p43.mjs test/verify-video-studio-p44.mjs` → **0 erreur, 0 avertissement**.
- Tests ciblés :
  - `node test/verify-video-studio-p43.mjs` → **PASS**
  - `node test/verify-video-studio-p44.mjs` → **PASS**
  - `node test/verify-video-studio-p42.mjs`, `p14`, `p17`, `p6`, `p9`, `p12`, `p38`, `verify-video-director.mjs` → **PASS**.
- **Tests de mutation (`p43` et `p44`)** :
  - Mutation `p43` : court-circuit de `densityCheck` dans `bin/video-studio/set-quality.mjs` (`if (true || !interior)`) → `node test/verify-video-studio-p43.mjs` **ÉCHOUE** (`AssertionError: sparse 73 m² hallway A must trigger density check`, ligne 83, exit 1).
  - Mutation `p44` : court-circuit du seuil `roomIssues` dans `bin/video-studio/room-bounds.mjs` (`if (false && ...)`) → `node test/verify-video-studio-p44.mjs` **ÉCHOUE** (`AssertionError: oversized 73 m² hallway triggers`, `0 !== 1`, ligne 42, exit 1).
  - Après restauration : `p43` et `p44` → **PASS**.

## 3. Preuve sur épisodes réels (29 décors de l'audit + copie isolée A/B)

Mesure en lecture seule sur les 29 décors (8 épisodes dans `episodes/`), plus copie isolée A/B de `ep-7707761003336895775 / set-couloir_entree` dans le dossier scratch (`episodes/` et `saves/` intacts) :

### Couloir A (construit) vs B (resserré sur copie isolée)
- **A (5,8 × 12,6 = 73,1 m², 39 objets, 0,53/m² tot · 0,52/m² vu)** : `assessSet` **ALERTE** (« 37 objets vus sur 71 m² vus = 0,52 objet/m² vu, cible ≥ 0,8 : resserre d'abord, meuble ensuite ») ; `roomIssues` **ALERTE** (73 m², enveloppe 39 %).
- **B (4,9 × 8,3 = 40,9 m², 39 objets, 0,95/m² tot · 0,93/m² vu, plans larges conservés)** : `assessSet` **PASS (`[]`)** ; `roomIssues` **PASS (`[]`)**.

### Tableau des 29 décors

| Décor | Int | Sol m² | Props | Dens tot | Dens vue | `assessSet` (densité) | `roomIssues` (taille) | Cam hors mur |
|---|---|---:|---:|---:|---:|---|---|---|
| ep-7707761003336895775/couloir_course | oui | 78,7 | 33 | 0,42 | 0,43 | **ALERTE** | **ALERTE** | 0 |
| ep-7707761003336895775/couloir_entree | oui | 73,1 | 39 | 0,53 | 0,52 | **ALERTE** | **ALERTE** | 0 |
| ep-7707761003336895775/impasse | oui | 68,4 | 33 | 0,48 | 0,39 | **ALERTE** | **ALERTE** | 0 |
| h99oryz_7_g/cafeteria | oui | 93,6 | 36 | 0,38 | 0,52 | **ALERTE** | ok | 0 |
| h99oryz_7_g/couloir | oui | 85,7 | 52 | 0,61 | 0,73 | **ALERTE** | ok | 0 |
| h99oryz_7_g/reserve | oui | 37,2 | 29 | 0,78 | 1,16 | ok | ok | 0 |
| h99oryz_7_g/salon | oui | 67,1 | 26 | 0,39 | 0,60 | **ALERTE** | **ALERTE** | 0 |
| fbi-found-me/classe | oui | 82,6 | 37 | 0,45 | 0,76 | **ALERTE** | **ALERTE** | 0 |
| fbi-found-me/classe_lev | oui | 82,6 | 37 | 0,45 | 0,62 | **ALERTE** | **ALERTE** | 0 |
| fbi-found-me/classe2 | oui | 90,3 | 38 | 0,42 | 0,43 | **ALERTE** | ok | 0 |
| fbi-found-me/ecole2 | oui | 181,4 | 17 | 0,09 | 0,09 | **ALERTE** | **ALERTE** | 0 |
| fbi-found-me/cour | ext | — | 0 | — | — | ok | ok | 0 |
| ep-7607928841037712671/bureau | oui | 59,0 | 14 | 0,24 | 0,22 | **ALERTE** | **ALERTE** | 0 |
| ep-7607928841037712671/classe | oui | 68,6 | 17 | 0,25 | 0,39 | **ALERTE** | **ALERTE** | 0 |
| ep-7607928841037712671/salon | oui | 65,4 | 18 | 0,28 | 0,31 | **ALERTE** | ok | 0 |
| ep-7607928841037712671/parking | ext | — | 0 | — | — | ok | ok | 0 |
| ep-7607928841037712671/voiture | ext | — | 0 | — | — | ok | ok | 0 |
| kwo-nz66ynq/gymnase | oui | 392,0 | 51 | 0,13 | 0,17 | **ALERTE** | **ALERTE** | 0 |
| kwo-nz66ynq/couloir | ext | — | 0 | — | — | ok | ok | 0 |
| kwo-nz66ynq/entree | ext | — | 0 | — | — | ok | ok | 0 |
| 7708080951171026207/appartement | oui | 37,4 | 30 | 0,80 | 0,82 | ok | ok | 1 cam |
| 7708080951171026207/hopital | oui | 34,6 | 9 | 0,26 | 0,29 | **ALERTE** | ok | 0 |
| 7708080951171026207/rue | ext | — | 0 | — | — | ok | ok | 0 |
| 0jjs-00fzwo-v3/chambre_noe | oui | 14,4 | 15 | 1,04 | 1,12 | ok | ok | 0 |
| 0jjs-00fzwo-v3/chambre_lucas | oui | 15,9 | 15 | 0,95 | 1,10 | ok | ok | 0 |
| custom-1796494248-ff7ad5dc-v8/entree | oui | 7,0 | 9 | 1,28 | 1,34 | ok | ok | 3 cam |
| custom-1796494248-ff7ad5dc-v8/salon | oui | 15,5 | 17 | 1,10 | 1,20 | ok | ok | 3 cam |
| custom-1796494248-ff7ad5dc-v8/eau | oui | 6,1 | 11 | 1,80 | 1,07 | ok | ok | 1 cam |
| custom-1796494248-ff7ad5dc-v8/cuisine | oui | 15,3 | 16 | 1,04 | 1,91 | ok | ok | 2 cam |

Bilan : **15/15** intérieurs clairsemés signalés en densité (tous les 14 grands intérieurs + `7708/hopital`), **0/8** intérieurs moyens/petits denses en faux positif, **0/5** extérieurs en faux positif, **10** intérieurs surdimensionnés signalés par `roomIssues`, **5** décors avec caméras hors murs détectés.

## 4. Non vérifié

- Effet sur la construction d'un épisode complet généré de zéro par un agent MCP ou Studio avec les nouvelles consignes.
- `kwo-nz66ynq/couloir` porte `declaredOpenAir === true` dans les métadonnées de sa timeline (mention d'extérieur/cour) et est donc traité comme extérieur quand `open` vient de la timeline.
- Aucun nouveau rendu vidéo du couloir resserré B (les mesures ci-dessus sont géométriques sur frustums/caméras réelles ; les rendus visuels A/B sont déjà documentés dans `audit-decors-2026-12-09.md`).
