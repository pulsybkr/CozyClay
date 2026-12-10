# Rapport Lot B — Écrans et écrits (2026-12-10)

Branche : `feat/video-studio` (sans `pull`, `merge`, `rebase`, `reset` ni `push`).
Baseline avant démarrage : `2e9304ad912a6cdf8aada4297a04863c39067f18`.
Préservés intacts : commits préexistants, `public/sw.js` modifié, `saves/` non suivi, et tous les dossiers `episodes/*` (lecture seule uniquement sur `episodes/xnlyioidv-e/`).

---

## 1. Travaux réalisés (1 commit par point)

| Point | Commit | Contenu | Fichiers |
|---|---|---|---|
| 1 — Marques & styles reconnaissables | `beedceb0` | Suppression de `assertNoRealBrands`, `findRefusedBrand`, `REFUSED_BRANDS` dans `overlay-brands.mjs` et de l'appel `overlay-cues.mjs:55`. Retrait de la consigne « interfaces fictives / no real brands » dans `manual.mjs` (agent + MCP), `mcp/video-studio.mjs` (`video_plan`) et `SKILL.md`. Ajout de 6 styles reconnaissables dans `overlay-screen-styles.mjs` (`messaging`, `video-feed`, `profile`, `game-page`, `search`, `email`), résolus via `style`, `view` ou `app`, sans vignette et localisés `fr`/`en`. Test `p65` (+ mise à jour de `p54`). | `bin/video-studio/overlay-brands.mjs`, `overlay-cues.mjs`, `overlay-screen.mjs`, `overlay-screen-styles.mjs` (nouveau), `manual.mjs`, `mcp/video-studio.mjs`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`, `test/verify-video-studio-p54.mjs`, `test/verify-video-studio-p65.mjs` |
| 2 — Temps de lecture minimal | `0e483cea` | `countReadableWords` + `minReadDurationSec` à `max(1.5, mots / 3)` (3 mots/s, plancher 1,5 s) dans `overlay-brands.mjs`. Refus bloquant dans `overlay-cues.mjs` pour `screen` et `paper` quand la durée résolue (via `dur`, `until`, plan graphique `kind: "screen"|"page"`, ou troncature `totalFrames`) est inférieure au minimum, avec durée minimale exacte en secondes et images dans l'erreur. Consignes mises à jour côté MCP (`manual.mjs`, `mcp/video-studio.mjs`) et `SKILL.md`. Cas réel `xnlyioidv-e` `ov02` (34 images / 1,42 s pour 18 mots → refusé, minimum 6,00 s / 144 images) rejoué en fixture dans `p66` (+ ajustement `dur` dans `p54`/`p55`). | `bin/video-studio/overlay-brands.mjs`, `overlay-cues.mjs`, `manual.mjs`, `mcp/video-studio.mjs`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`, `test/verify-video-studio-p54.mjs`, `test/verify-video-studio-p55.mjs`, `test/verify-video-studio-p65.mjs`, `test/verify-video-studio-p66.mjs` |
| 3 — Mise en page téléphone & écran de jeu 0jjs | `113cb524` | Téléphone plein cadre (`overlay-screen.mjs`, `overlay-screen-styles.mjs`) : cadrage compact sur la zone utile (`680×1000` dans `900×1320`, zoom `1,32×` quand peu d'éléments ; `760×1116` si plusieurs), police agrandie (corps 54 px natif → ~71 px effectifs en 1080), centrage vertical + barre basse réaliste (`lock`) / pilule date + barre de saisie (`messaging`), bas du téléphone ≤ y 1536 (hors zone sous-titres). Écran de jeu `0jjs` (`gameSurface`) : 3 bandes strictement disjointes — HUD haut (`y 0..216`), scène de jeu clippée (`y 220..630`, bâtiments/couloir/viseur inclus), bandeau messages dédié (`y 640..984`, `x 410..1190` inclus dans le recadrage 9:16 `368..1232`). Test SVG `p67` sans vidéo. | `bin/video-studio/overlay-screen.mjs`, `bin/video-studio/overlay-screen-styles.mjs`, `test/verify-video-studio-p67.mjs` |
| 4 — Feuille (`overlay-paper.mjs`) & passage au montage | `057931be` | Suppression de la note inventée `"15 / 20"` (`overlay-paper.mjs` : aucun badge si `score`/`grade` absent). Table `PAPER_UI` (`fr`/`en`) pour `grade` (« Devoir surveillé » / « Exam paper »), `card` (« CARTE » / « CARD ») et `poster` (« ANNONCE » / « NOTICE ») + localisation `teamA`/`teamB` dans `overlay-screen.mjs`. Propagation automatique de `episode.lang` dans `plan.mjs:252` → `overlay-cues.mjs`. Test `p68` couvrant la feuille + le passage effectif du calque 2D au montage final en local (`COZYCLAY_RENDER=local`) et via le faux Modal (`modal-master-job.mjs`). | `bin/video-studio/overlay-paper.mjs`, `bin/video-studio/overlay-cues.mjs`, `bin/video-studio/overlay-screen.mjs`, `bin/video-studio/plan.mjs`, `test/verify-video-studio-p68.mjs` |

### Tailles de fichiers (règle ≤ 250 lignes)

| Fichier | Lignes brutes | Statut |
|---|---:|---|
| `bin/video-studio/overlay-brands.mjs` | 74 | ≤ 250 |
| `bin/video-studio/overlay-cues.mjs` | 96 | ≤ 250 |
| `bin/video-studio/overlay-paper.mjs` | 147 | ≤ 250 |
| `bin/video-studio/overlay-screen-styles.mjs` (nouveau) | 163 | ≤ 250 |
| `bin/video-studio/overlay-screen.mjs` | 225 | ≤ 250 |
| `bin/video-studio/manual.mjs` | 87 | ≤ 250 |
| `bin/video-studio/plan.mjs` | 269 | inchangé (0 ligne ajoutée) |
| `mcp/video-studio.mjs` | 257 | inchangé (0 ligne ajoutée) |
| `test/verify-video-studio-p65.mjs` … `p68.mjs` | 83 / 118 / 148 / 151 | tous ≤ 250 |

---

## 2. Commandes et résultats chiffrés

### 2.1 Mutations (1 mutation par test neuf)

| Test | Fichier muté | Mutation appliquée | Résultat muté | Après restauration |
|---|---|---|---|---|
| `p65` | `bin/video-studio/overlay-screen-styles.mjs:64` | `resolveScreenStyle` retourne `null` | **exit 1** (`null !== 'messaging'`) | **exit 0** |
| `p66` | `bin/video-studio/overlay-cues.mjs:71` | `if (false && durFrames < minFrames)` | **exit 1** (`Missing expected exception: xnlyioidv-e ov02 (34 frames)`) | **exit 0** |
| `p67` | `bin/video-studio/overlay-screen.mjs:129` | `comms` placé à `sceneBottom - 100` (y 530) | **exit 1** (`comms top (530) must stay below game scene bottom (630)`) | **exit 0** |
| `p68` | `bin/video-studio/overlay-paper.mjs:38` | `p.score ?? p.grade ?? "15 / 20"` | **exit 1** (`must never invent 15/20 when score/grade is absent`) | **exit 0** |

### 2.2 Lint, LOC, Knip

Commandes :
```bash
node tools/check-loc.mjs
node tools/check-knip.mjs
npx eslint bin/video-studio/manual.mjs bin/video-studio/overlay-brands.mjs \
  bin/video-studio/overlay-cues.mjs bin/video-studio/overlay-paper.mjs \
  bin/video-studio/overlay-screen-styles.mjs bin/video-studio/overlay-screen.mjs \
  bin/video-studio/plan.mjs mcp/video-studio.mjs \
  test/verify-video-studio-p54.mjs test/verify-video-studio-p55.mjs \
  test/verify-video-studio-p65.mjs test/verify-video-studio-p66.mjs \
  test/verify-video-studio-p67.mjs test/verify-video-studio-p68.mjs
```

Résultats :
- `check-loc.mjs` : **exit 0** — `69 files over 250 (baseline 69), 0 violations`
- `check-knip.mjs` : **exit 0** — `40 findings, 0 new, 0 fixed (baseline 40)`
- `eslint` ciblé (14 fichiers `.mjs`) : **exit 0** — `0 errors, 0 warnings`

### 2.3 Sélection des tests sur l'union des commits du lot

Commande :
```bash
git diff --name-only 2e9304ad912a6cdf8aada4297a04863c39067f18..HEAD | node tools/select-tests.mjs
```

- Union des fichiers modifiés : **15 fichiers** (`manual.mjs`, `overlay-brands.mjs`, `overlay-cues.mjs`, `overlay-paper.mjs`, `overlay-screen-styles.mjs`, `overlay-screen.mjs`, `plan.mjs`, `mcp/video-studio.mjs`, `SKILL.md`, `p54`, `p55`, `p65`–`p68`).
- Résultat du sélecteur : **`mode: "selected"`, 209 / 837 tests** (`alwaysRun: 111`, tests atteignant le graphe des fichiers modifiés : `171` — dont la majorité par dépendance transitive sur `mcp/video-studio.mjs` / `manual.mjs` via `mcp/server.mjs` et `bin/agent/`).

### 2.4 Tests exécutés (23 tests courts : fumée, p65–p68, calques/écrans/plan/MCP/Modal)

| Test | Statut | Durée | Remarque |
|---|---|---:|---|
| `test/verify-video-studio-smoke.mjs` | **PASS** | 23,1 s | 22 outils `video_*`, 8 artefacts, 9 appels journalisés |
| `test/verify-video-studio-p65.mjs` | **PASS** | 1,0 s | 7 cas vraies marques, 6 styles reconnaissables, 4 consignes |
| `test/verify-video-studio-p66.mjs` | **PASS** | 0,6 s | `xnlyioidv-e ov02` 34 f refusé → min 6,00 s / 144 f ; `dur`/`until`/troncature/plancher |
| `test/verify-video-studio-p67.mjs` | **PASS** | 0,8 s | Téléphone plein cadre (zoom, densité, zone sous-titres) + jeu 0jjs 0 débordement (9:16 et 16:9) |
| `test/verify-video-studio-p68.mjs` | **PASS** | 45,5 s | Feuille `fr`/`en`, sans `15/20`, calque vérifié au master **local** et **faux Modal** (`modal-master-job.mjs`) |
| `test/verify-video-studio-p10.mjs` | **PASS** | 37,6 s | Chaîne calque 2D existante + composite master |
| `test/verify-video-studio-p54.mjs` | **PASS** | 0,3 s | Contrat écrans/feuilles SVG (Lot 8 mis à jour) |
| `test/verify-video-studio-p55.mjs` | **PASS** | 10,0 s | Rendu Chrome sans écran, 0 vignette, zone sous-titres libre, glyphes `« » ’ œ` + Noto Emoji |
| `test/verify-video-studio-p58.mjs` | **PASS** | 0,8 s | Repères par mot dans `plan.mjs` |
| `test/verify-video-studio-p63.mjs` | **PASS** | 19,5 s | Master CPU sur faux Modal (`modal-master-job.mjs`) |
| `test/verify-video-studio-p1.mjs` | **PASS** | 1,2 s | `video_plan`, CLI, MCP |
| `test/verify-video-studio-p11.mjs` | **PASS** | 87,2 s | FX, transitions, étalonnages, master mock |
| `test/verify-video-studio-p21.mjs` | **PASS** | 0,6 s | Contrat Video Studio |
| `test/verify-video-studio-p22.mjs` | **PASS** | 35,7 s | Outils agent Studio, phases master |
| `test/verify-video-studio-p30.mjs` | **PASS** | 1,8 s | Caméras / `animateEpisodeShot` |
| `test/verify-video-studio-p32.mjs` | **PASS** | 1,8 s | Raccords / plans |
| `test/verify-video-studio-p39.mjs` | **PASS** | 1,6 s | Objets tenus |
| `test/verify-video-studio-p41.mjs` | **PASS** | 4,5 s | Garde de pose |
| `test/verify-mcp-invariants.mjs` | **PASS** | 0,5 s | Invariants MCP |
| `mcp/verify-tool-annotations.mjs` | **PASS** | 1,4 s | 57 outils, ordre déterministe |
| `mcp/verify.mjs` | **PASS** | 1,7 s | Serveur MCP |
| `test/verify-video-director.mjs` | **PASS** | 1,6 s | Directeur vidéo |
| `test/verify-video-director-gates.mjs` | **FAIL (préexistant)** | 1,2 s | `ENOENT: open '--action'` à `verify-video-director-gates.mjs:72` : le test cherche `--job` dans les arguments de `callModalBridge`, remplacé par `--action ... --spec ...` dans l'étape 2 (`0f989e06`). Hors périmètre du lot B, non modifié. |

Bilan local : **22 / 23 exécutés au vert**, **1 échec préexistant** (`verify-video-director-gates.mjs`, hors lot B), **186 / 209 tests sélectionnés non exécutés** (voir § 3).

---

## 3. Ce qui n'a pas été vérifié (critères complets CI non déclarés)

En accord avec la politique de tests courts (jamais la suite complète en local), **186 tests sur les 209 sélectionnés par `tools/select-tests.mjs` n'ont pas été exécutés localement** :
- Tests MCP live / proxy / caméra / sculpt (12) : `mcp/verify-http-origin.mjs`, `verify-import-mesh.mjs`, `verify-live*.mjs` (8), `verify-project-camera.mjs`, `verify-protocol-version.mjs`, `verify-sculpt-object.mjs`.
- Tests `test/bus/*` (12), `test/lowvis/*` (45), `test/motion3/verify-motion3-rig-studio.mjs`, `test/poser/verify-poser-goldens.mjs`, `test/process/verify-package-telemetry.mjs`, `test/v4/*` (3).
- Tests agent / UI / studio / package / PWA / telemetry (`test/verify-agent-*.mjs`, `verify-studio-*.mjs`, `verify-update-*.mjs`, `verify-pwa.mjs`, etc. : 74).
- Autres tests `test/verify-video-studio-p*.mjs` hors calques/plan/master (`p2`–`p9`, `p12`, `p14`, `p15`, `p17`–`p20`, `p23`–`p29`, `p31`, `p34`, `p35`, `p42`–`p45`, `p47`, `p49`–`p52`, `p57`, `p59`–`p62`, `p64`) ainsi que `verify-video-adapters.mjs`, `verify-video-director-lanes.mjs`, `verify-video-route.mjs`, `verify-vroid-cast.mjs` (38).

En conséquence, les critères complets de la sélection CI (`209/209`) ne sont **pas** validés localement (186 non lancés + 1 échec préexistant `verify-video-director-gates.mjs`) : ils devront passer dans la CI de la PR (après correction de `verify-video-director-gates.mjs` si souhaité).

Également non vérifié ici :
- Rendu vidéo complet et rendu visuel sur les vrais projets `episodes/*` (interdit hors lecture).
- Déploiement ou exécution réelle sur Modal cloud (seul le faux Modal exécutant `bin/video-studio/modal-master-job.mjs` a été vérifié dans `p68` et `p63`).

---

## 4. Liste des images à faire et valider à l'œil par l'utilisateur

Sur vos projets réels (sans que ce lot n'ait touché aux fichiers d'épisodes) :

| # | Projet / cas | Image avant / après à produire | Ce qu'il faut juger à l'œil |
|---|---|---|---|
| 1 | `7708080951171026207` — S24 (message de Julie, écran verrouillé plein cadre `phone/lock`) | Avant (`l8-7708-julie-plein.png`) vs nouveau rendu `phone/lock` plein cadre 9:16 | Le téléphone n'est plus vide aux deux tiers ; taille du texte, centrage de la carte, présence de la barre basse, zone sous-titres libre en bas. |
| 2 | `0jjs-00fzwo-v3` — S2 (écran de jeu `monitor/game` en 9:16 plein cadre et insert) | Avant (`l8-0jjs-game-plein.png` et `l8-0jjs-S2-apres.png`) vs nouveau rendu `monitor/game` | Les messages de Lucas et Noé restent dans le bandeau inférieur dédié et ne débordent plus sur le dessin du jeu ni sur le viseur ; rien n'est coupé sur les côtés en 9:16. |
| 3 | `xnlyioidv-e` — S8 (`ov02`, post viral 40 000 votes) | Avant (écran « Forum Communauté » 1,42 s) vs nouvel écran avec vraie marque (`app: "Facebook"`, `style: "profile"`, ou `style: "game-page"` `app: "Fortnite"`) et durée ≥ 6 s | Interface immédiatement reconnaissable, lisibilité confortable pendant toute la durée du plan. |
| 4 | 6 styles reconnaissables (`phone` 9:16 et `laptop` 16:9 / 9:16) | 1 image par style : `messaging` (WhatsApp vert + bulles `✓✓` + barre de saisie), `video-feed` (TikTok/YouTube Shorts), `profile` (Facebook/Instagram), `game-page` (boutique Fortnite), `search` (Google), `email` (Gmail) | Reconnaissance immédiate sans logo externe, contraste, alignement, absence totale de vignette. |
| 5 | Feuille `paper` (`grade`, `card`, `poster`) en `fr` et `en` | Copie `grade` **sans** `score` en `fr` et en `en` ; `card` et `poster` sans `header` en `en` | Aucune note inventée (« 15 / 20 » disparu) ; libellés par défaut dans la langue de l'épisode (« Exam paper », « CARD », « NOTICE » en anglais). |
