# Vérification — feuille de route du 2026-12-10 (lot 8, lot A, étape 2, lot B, lot C)

Vérification faite par Claude le 2026-12-10, branche `feat/video-studio`, `HEAD = a3dc2498`. Rien n'a été corrigé, commité ni poussé. Pas de `reset`, `rebase`, `merge` ni `stash`.

Méthode et conditions :
- Tous les tests ont tourné **comme en CI** : sans `COZYCLAY_RENDER`, car `.github/workflows/` ne le définit nulle part (`grep -rn COZYCLAY_RENDER .github/workflows/` : 0 résultat).
- Garde-fou contre tout appel Modal réel : `MODAL_SERVER_URL=http://127.0.0.1:9`, `MODAL_TOKEN_ID` et `MODAL_TOKEN_SECRET` factices sur chaque test. Aucun appel Modal réel n'est parti.
- `dist/` datait de 11:59, avant la plupart des commits. Il a été reconstruit avec `npm run build` (exit 0, 14,6 s). `dist/` est ignoré par git.
- Durées : temps mur arrondi à la seconde inférieure (« 0 s » veut dire moins d'une seconde).
- Arbre de travail en fin de vérification : `git status --short` donne seulement ` M public/sw.js` (modifié à 13:05, avant cette session) et `?? saves/`. `git stash list` : 0.

---

## 0. Constat préalable : `git pull --ff-only` impossible

| Commande | Résultat |
|---|---|
| `git pull --ff-only` | `fatal: Pas possible d'avancer rapidement, abandon.` |
| `git rev-list --left-right --count HEAD...@{u}` | `34	2` : 34 commits seulement en local, 2 seulement sur le distant |
| commits seulement distants | `7899f8e8` (le commit de base de la mission) et `95d4d7c3` |
| `diff <(git show 7899f8e8) <(git show e7d94f15)` et `95d4d7c3` / `7fe19bae` | patchs identiques (diff vide) |
| `git reflog` | `e7d94f15` et `7fe19bae` sont des `cherry-pick` (17:14 et 17:40) posés après le lot 8, et non un rebase |

Conséquences :
- `7899f8e8` n'est **pas** un ancêtre de `HEAD`. La plage `7899f8e8..HEAD` contient donc aussi les deux copies cherry-pickées (des notes seulement). `git diff 7899f8e8..HEAD` (comparaison d'arbres) reste valide : 130 fichiers, +6 550 / −849.
- Pour pousser, il faudra soit une fusion, soit un push forcé. Les règles interdisent les deux sans ton accord : **c'est à toi de décider**.

---

## 1. Lot 8 — CI au vert

Commits : `78b0281f`, `1af57628`, `e149fd8b`. **Pas de rapport de lot 8** dans `docs/notes/` (le fichier `lot8-ecrans-ecrits-2026-12-09.md` est l'ancien lot 8 « écrans »).

| Exigence | Statut | Preuve (commande → résultat) |
|---|---|---|
| `verify-motion3-repair` : trouver la lenteur par profilage, sans élargir le seuil | **fait** (marge mince) | Seuil de 10 s inchangé. La mesure passe au temps CPU du thread (`test/motion3/verify-motion3-repair.mjs:33-35`, raison écrite en commentaire et dans `1af57628`). Les boucles chaudes de 11 fichiers `src/motion3/` sont optimisées. `node test/motion3/verify-motion3-repair.mjs` → exit 0, mais **8 952 ms CPU** pour « exit car, hips sunk » (le commit annonçait 7 300 à 7 770 ms), et 298 s de temps mur sous charge |
| La sortie de pose ne change pas | fait | `node test/motion3/verify-motion3-pose-wasm.mjs` → exit 0 (18 s) |
| `verify-objects-metrics` et `verify-parity-matrix` : origine de `wind` trouvée, décision écrite | fait | `git log -S"wind" -- src/stage-lighting.js` → `8ee804d3`. La décision (le test avait tort) est écrite dans `78b0281f`. Correctif : `test/verify-studio-agent-binding.mjs:89`. `verify-objects-metrics` → exit 0 (29 s) ; `verify-parity-matrix` → exit 0 (21 s) ; `verify-studio-agent-binding` → exit 0 (36 s) |
| Créer le test de fumée de bout en bout | **partiel** | Il n'a pas été créé au lot 8 : le rapport du lot A le dit absent. Il a été créé à l'étape 2 (`bba9e53c`). Il force `COZYCLAY_RENDER: "local"` (`test/verify-video-studio-smoke.mjs:65`), donc **la voie distante n'est pas exercée avec un remplaçant de Modal**, contrairement à ce que demande la feuille de route. Résultat : `node test/verify-video-studio-smoke.mjs` → `PASS (22 tools, 8 artifacts, 9 journaled calls, 20798 ms)`. Il fait bien partie des tests toujours lancés : `tools/select-tests.mjs:34` |
| Correctif hors liste : bridges Studio chargés depuis le runtime MCP | fait | `e149fd8b`. `node test/verify-package-agent-imports.mjs` → exit 0 |

---

## 2. Lot A — temps perdu par épisode

| Exigence | Statut | Preuve |
|---|---|---|
| 1. Petit objet : conseiller de déplacer, écarter ou tenir ; « To sit on it » réservé aux sièges | fait | `bin/video-studio/motion-gate.mjs:183-190` (`isSeatProp` en `:29`, conseils `hold` et `video_dress_set` en `:190`) |
| 1. Dispense contact main ou avant-bras ≤ 60 mm sur un objet posé | fait | `motion-gate.mjs:19` (`HAND_TOUCH_MM = 60`), `:22`, `:32`, `:177`. Consigne côté MCP : `mcp/video-studio-motion.mjs:6` |
| 1. p57 avec 3 fixtures réelles ; un vrai défaut reste refusé | fait | `test/video-studio/fixtures/p57-*.json` (3 fichiers). `node test/verify-video-studio-p57.mjs` → exit 0 (1 s) |
| 2. Repère par mot : l'occurrence qui suit le plan précédent ; refus qui cite les occurrences | fait | `bin/video-studio/plan-words.mjs:30,50`, `plan.mjs:55-56,173`. `p58` → exit 0 (1 s) |
| 3. Cause des journaux manquants trouvée | fait (enquête) | Le rapport donne `e3re6gma6ky` construit avant `18dad419` et 5 voies non journalisées pour `euhkkl4uvoa`. **Non revérifié sur les épisodes** (lecture des projets hors mission) |
| 3. Journaliser toutes les voies | fait, avec une réserve | `mcp/server.mjs:119-121,133` ; `bin/agent/agent-routes.mjs:222-226` ; surface `cli` en `bin/video-studio/journal.mjs:18`. Réserve : `agent-routes.mjs:192` retombe **silencieusement** sur un journal vide (`wrap: (_n, fn) => fn`) si les deux imports de `journal-hook.mjs` échouent |
| 3. Le minutage signale un journal sans construction | fait | `bin/video-studio/timing.mjs:54-58,75-80`. `p59` → exit 0 (1 s) |

---

## 3. Étape 2 — parallélisme local et Modal

### 3.1 Exigences

| Exigence | Statut | Preuve |
|---|---|---|
| tmp et profils Chrome sous `<tmp>/cozyclay/<slug>/` | fait | `bin/video-studio/episode-io.mjs:36` (`makeSlugTmpDir`), utilisé dans 9 fichiers. `grep mkdtempSync(join(tmpdir()` dans `bin/video-studio` : 0 hors `episode-io` |
| Verrou par épisode | fait | `episode-io.mjs:130,152`. Appelants (ast-grep) : `withEpisodeLock` 8 appels dans 5 fichiers, `withEpisodeLockSync` 11 dans 10 |
| Écriture atomique de `timeline.json`, `project.cclayproject` et `cast.json` | fait | `episode-io.mjs:47` (renommage), `:55`. Seule écriture non atomique restante : `bin/video-studio/modal-master-job.mjs:24`, dans le dossier de travail du conteneur, sans risque de concurrence |
| Couloir `/live/<slug>` | fait | `mcp/live-lane.mjs:4-12`. `mcp/verify-live-routing.mjs` → exit 0 ; `mcp/verify-live.mjs` → exit 0 (23 s) |
| Runtime MCP par version, puis bascule | fait | `bin/mcp-runtime.mjs:38-40,104`. `p60` → exit 0 (« parallel locks 144ms ») |
| Une seule application Modal ; chaque fonction GPU ou processeur seul | fait | voir 3.2. `p61` → exit 0 (1 s) |
| `animate` en processeur seul | fait | `modal_app.py:325-329`. `p62` → exit 0 (2 s) |
| `master` en processeur seul, réutilise les clips du volume | fait | `modal_app.py:372-376,394`. `p63` → exit 0 (30 s) |
| Délais sur `execFileSync`, nettoyage des Chrome orphelins | fait | `bin/video-studio/process-guard.mjs:77,88,103` ; `mcp/server.mjs:64`. `p64` → `118 files scanned, 9 master.mjs execFileSync timed, 0 untimed` |
| Erreur Modal claire, jamais de repli local silencieux | fait | `modal-client.mjs:83-88`, `modal_bridge.py:77,84` |
| `COZYCLAY_RENDER=local` garde tout en local | fait | `render-remote.mjs:9-12` |
| Banc de mémoire : 4 scénarios, par famille, JSON | **partiel** | `tools/bench-memory.mjs` existe avec les 4 scénarios et les 4 familles, et suit les processus descendants. Mais il **ne peut pas mesurer Chrome, ffmpeg ni Python Modal** : `COZYCLAY_RENDER: "local"` est écrit en dur (`:176`) et les étapes lourdes sont en `mock: true` (`:209,211`). Avec `--slug <projet>`, il ne fait que 3 appels en lecture seule (`:191-195`). `2ep` et `3ep` ignorent `--slug` (`:229-233`). `leak30` appelle 30 fois `video_manual` (`:240`). Le rapport l'admet pour `1ep` : « chrome, ffmpeg, python_modal : 0 échantillon » |
| Test de fumée vert à chaque étape | fait | Le test passe sur `HEAD` (voir lot 8) |

### 3.2 Relecture de `bin/video-studio/modal_app.py`

| Point | Constat | Ligne |
|---|---|---|
| Une seule application | `modal.App("cozyclay")`, volume `cozyclay-render` | `:26-27,108-109` |
| `render_share` | `@app.cls`, `gpu="T4"`, `max_containers=MAX_RENDER_SHARE` (3) | `:232-234` |
| `stills` | `@app.cls`, `gpu="T4"`, max 3 | `:272-274` |
| `animate` | `@app.function`, `cpu_image`, sans `gpu=`, max 4 | `:325-327` |
| `master` | `@app.function`, `cpu_image`, sans `gpu=`, max 2, volume `/cache` | `:372-374` |
| Fenêtre chaude | `SCALEDOWN_WINDOW = 300`, `MIN_CONTAINERS = 0` | `:29-30` |
| Chrome lancé une fois par machine | `@modal.enter()`, `@modal.exit()` | `:183,220` |
| Aucun secret dans l'image | aucun `modal.Secret`. `.env()` ne porte que `COZYCLAY_DEPLOYED_VERSION`, `COZYCLAY_DIST_DIR` et `NVIDIA_DRIVER_CAPABILITIES` (`:64,103`). Les dossiers envoyés (`src/`, `bin/video-studio/`, `public/fonts`) ne contiennent aucun fichier caché, `.env`, `.pem`, `.key` ou `.toml`, et aucune chaîne de type clé (`find` et `grep` : 0) | `:63-79` |
| Version figée | Node figé (`v24.14.0`). Chrome téléchargé en `google-chrome-stable_current` : non figé, donc une reconstruction peut changer de version de Chrome | `:28,100` |
| Taille | **389 lignes pures** (sans lignes vides ni commentaires `#`) ; `modal_bridge.py` : 301. `check-loc` ne lit que `.js`, `.jsx` et `.mjs` (`tools/check-loc.mjs:10`) : ces fichiers échappent au cliquet | — |
| Ancien `modal run` | plus aucun appel. `modal_render.py` reste dans le dépôt sans appelant (cité en commentaire et par 2 tests) | — |

### 3.3 Temps à froid et à chaud (tirés du rapport, **non remesurés** : pas d'appel Modal réel)

| Fonction | Froid | Chaud | Gain annoncé |
|---|---:|---:|---:|
| `stills` (T4) | 19,04 s | 3,70 s | 5,1× |
| `animate` (CPU) | 7,30 s | 2,62 s | 2,8× |

Ces chiffres sont cohérents avec l'architecture relue (Chrome gardé chaud par `@modal.enter`, `scaledown_window=300`). `render_share` et `master` n'ont jamais été appelés sur le vrai Modal. Les coûts viennent du tarif public et ne sont pas vérifiés.

---

## 4. Lot B — écrans

| Exigence | Statut | Preuve |
|---|---|---|
| 1. Supprimer `assertNoRealBrands`, sa liste et son appel | fait | `grep -rnE "assertNoRealBrands\|REFUSED_BRANDS\|findRefusedBrand" bin mcp plugins src` → 0 |
| 1. Retirer « interfaces fictives » du manuel, de `video_plan` et de `SKILL.md` | fait | `grep -i "fictiv\|fictional\|no real brand"` → 0. La consigne inverse est présente : `manual.mjs:22`, `mcp/video-studio.mjs:121`, `SKILL.md:104` |
| 1. Six styles reconnaissables | fait | `bin/video-studio/overlay-screen-styles.mjs:6-14`. `p65` → exit 0 (« 7 real-brand cases, 6 recognizable styles ») |
| 2. Au moins 3 mots/s, plancher compris, refus avec la durée minimale | fait | `overlay-brands.mjs:4-5,66-67` ; `overlay-cues.mjs:64-72`. `p66` → exit 0 (« ov02 34f refused -> min 6s/144f ») |
| 3. Téléphone plein cadre, débordement 0jjs | fait (SVG) | `p67` → exit 0. **Le rendu à l'œil reste à faire** (section 10) |
| 4. Feuille dans la langue de l'épisode, pas de « 15/20 » inventé | fait | `overlay-paper.mjs:7-11` ; `plan.mjs:252`. `p68` → exit 0 (46 s) |
| Pas de vignette | fait | `grep "radial-gradient\|vignet\|box-shadow: inset"` sur les 3 fichiers de calque → seulement les commentaires « no vignette » |

---

## 5. Lot C — écarts restés ouverts

| Exigence | Statut | Preuve |
|---|---|---|
| 1. Lampes ponctuelles à ombre posées en direct dans le Studio | fait | `light-guard.mjs:46,57`, branché dans `video-studio-live-bridge.mjs:140`, `video-studio-routes.mjs:186`, `stills.mjs:112`, `render-clips.mjs:119`. `p69` → exit 0 |
| 1 bis. Fixture `p14` alignée | fait | `7c7aec72`. `p14` → exit 0 (8 s) |
| 2. Pieds côté Studio, chiffres du rapport du lot 4 | fait | `src/floor-slab.js` (nouveau) ; `src/studio-support-gap.js:114-128` ; `src/scene-objects.js:528`. `p70` → exit 0 ; `verify-studio-agent-geometry` → exit 0 |
| 3. Reformuler « no void in any shot » | fait | `grep -rn "no void" bin mcp plugins` → 0. Nouvelle phrase en `manual.mjs:15` (« keep walls snug »). `p43` → exit 0 |
| 4. Occlusion exposée à l'agent Studio | fait, **sans test** | `bin/agent/video-studio-tools.mjs:203-207`, `video-studio-finish-tools.mjs:47-51`, `video-studio-routes.mjs:207-215`. La mutation M6 survit (section 8) |
| 5. `aspect` passé à `roomIssues` dans `director-gate` | fait, **sans test** | `director-gate.mjs:162-163,173`. La mutation M5 survit sur les 5 tests qui importent ce fichier |
| 6. `video_mixcheck` à `ok: false` dit quoi corriger | fait | `mixcheck.mjs:20-24,30,98`. `p71` → exit 0 (5 s) |
| 7. Baseline ESLint mise à jour avec une baisse | fait | `a83b875c` : 298 → 294, la baisse est dans le même commit (`mcp/verify-live-scene-parity.mjs:30`) |
| Test p72 | absent | numéro réservé, non utilisé (les points 3, 4 et 5 n'ont pas de test dédié) |

---

## 6. Cliquets

| Contrôle | Résultat |
|---|---|
| `npm run lint` | exit 0 : `knip: 40 findings, 0 new, 0 fixed (baseline 40)` ; `loc: 69 files over 250 (baseline 69), 0 violations` ; `eslint: 294 errors across 16 rules (baseline 294), 0 regressions` |
| `node tools/check-loc.mjs` | `69 files over 250 (baseline 69), 0 violations`, exit 0 |
| `node tools/check-knip.mjs` | `40 findings, 0 new, 0 fixed`, exit 0 |
| Aucune baseline relevée (`git show 7899f8e8:<f>` comparé à `HEAD:<f>`, clé par clé) | `eslint-baseline.json` : 0 hausse, 0 ajout, 2 baisses, 1 retrait. `loc-baseline.json` : 0 hausse, 0 ajout, 25 baisses. `knip-baseline.json` : inchangé. Seul commit qui les touche : `a83b875c` |

---

## 7. Règles transverses

| Règle | Statut | Preuve |
|---|---|---|
| Toute consigne existe côté MCP | fait | `manual.mjs:83-86` sert `agent` et `mcp`. Présence comparée agent / MCP : repère monotone 1/1, occlusion 7/7, mixcheck 1/1, 3 mots/s 1/2, marques 1/2, `COZYCLAY_RENDER=local` 1/1. 60 mm : MCP par la constante (`mcp/video-studio-motion.mjs:6`) |
| Variété des plans préservée | fait | `manual.mjs:22` (« Vary sizes… ») inchangé ; la nouvelle consigne de décor ne touche pas aux plans larges. `p43` → exit 0 |
| Pas de vignette | fait | section 4 |
| Aucune image commitée | fait | `git diff --name-only --diff-filter=A 7899f8e8..HEAD \| grep -iE '\.(png\|jpe?g\|webp\|gif\|mp4\|wav\|mp3\|npz\|svg)$'` → 0. `git diff --numstat` : 0 binaire |
| 250 lignes au plus par fichier | **partiel** | Pour le JS, le cliquet est vert, et tous les fichiers touchés sont à 250 lignes pures ou moins, ou à leur baseline. Exemples : `cli.mjs` 248 pures (272 brutes, contre 249 avant), `video-studio-tools.mjs` 248 pures, `bench-memory.mjs` 239 pures. **Python hors règle** : `modal_app.py` 389 pures, `modal_bridge.py` 301 pures |
| Tests courts uniquement | respecté ici | Ni suite complète, ni rejeu, ni attente de l'extinction |

---

## 8. Tests lancés

### 8.1 Fumée et p57 à p71 : 16 sur 16 au vert
`smoke` (20,8 s), `p57`, `p58`, `p59`, `p60`, `p61`, `p62`, `p63` (30 s), `p64`, `p65`, `p66`, `p67`, `p68` (46 s), `p69`, `p70`, `p71` (5 s) → tous en exit 0.

### 8.2 Tests cités dans les rapports et tests du domaine : 55 sur 59 au vert, sans `COZYCLAY_RENDER`
Sélection `git diff --name-only 7899f8e8..HEAD | node tools/select-tests.mjs` → `mode: full, 840/840` (déclenché par `tools/eslint-baseline.json`). La suite complète n'a donc pas été lancée (c'est le rôle de la CI). Les 59 tests choisis sont ceux cités dans les rapports, plus les tests du lot 8.

Au vert (55) : `motion3-repair`, `motion3-pose-wasm`, `bus/objects-metrics`, `bus/parity-matrix`, `studio-agent-binding`, `package-agent-imports`, p1, p4, p10, p11 (100 s), p14, p17, p20, p21, p22 (42 s), p23, p26, p27, p30, p31, p32, p35, p39, p41, p42, p43, p44, p47, p48, p53, p54, p55, p56, `video-route`, `agent-routes`, `agent-live-runtime`, `mcp-invariants`, `mcp/verify`, `mcp/verify-tool-annotations`, `mcp/verify-live`, `mcp/verify-live-controller`, `mcp/verify-live-routing`, `mcp/verify-live-port`, `mcp/verify-live-scene-parity`, `studio-agent-tools`, `tool-handlers`, `live-cli`, `select-tests`, `video-director`, `video-director-lanes`, `bus/light-blocked`, `bus/object-look`, `studio-agent-geometry`, `scene-objects`, `agent-text`.

En échec (4), plus un hors liste :

| Test | Erreur | Cause | Origine |
|---|---|---|---|
| `p6` | `export_mp4 failed: Application Modal cozyclay non déployée` | `video_master` part vers Modal par défaut | **étape 2** (`99ecc329`) |
| `p52` | `ENOENT: open '--action'` (`p52.mjs:142`) | le faux pont lit encore `--job` | **étape 2** (`0f989e06`) |
| `verify-video-director-gates` | `ENOENT: open '--action'` (`:72`) | même cause | **étape 2** (`0f989e06`) |
| `p7` (lancé à part) | `ENOENT: open '--action'` | même cause ; **absent des rapports** | **étape 2** (`0f989e06`) |
| `verify-mcp-modal-runtime` | `NameError: name 'Mapping' is not defined` (`modal_render.py:35`, contrôlé à `:184`) | l'annotation n'est pas évaluable sous Python 3.12 quand le test exécute la fonction seule | **préexistant** (`aa5973e5`, avant la base) ; pourtant déclaré « PASS » dans le rapport de l'étape 2 |

### 8.3 Mutations : chaque fichier restauré par `git checkout --`, `git diff` vide vérifié, test relancé au vert

| Id | Lot | Mutation | Test | Muté | Restauré |
|---|---|---|---|---|---|
| M1 | 8 | retirer `wind:0.3` de `verify-studio-agent-binding.mjs:89` | `bus/verify-parity-matrix` | exit 1 (`deep-equal`) | exit 0 |
| M2 | A | `HAND_TOUCH_MM = 40` | `p57` | exit 1, mais attrapée par une assertion sur la valeur de la constante (preuve faible) | exit 0 |
| M2b | A | avant-bras retiré de `HAND_PARTS` (`motion-gate.mjs:22`) | `p57` | exit 1 (`52 mm RightForeArm on placed lettre is accepted`) | exit 0 |
| M3 | 2 | mode par défaut `"modal"` → `"local"` (`render-remote.mjs:9`) | `p60`, `p61`, `p62`, `p63` | **exit 0 partout : survit** | exit 0 |
| M3c / M3d | 2 | `MAX_ANIMATE = 40`, `SCALEDOWN_WINDOW = 3000` | `p61`, `p62` | **survit** : les regex de `p61.mjs:57-62` n'ont pas d'ancre de fin | exit 0 |
| M3e | 2 | `MAX_ANIMATE = 9` | `p61` | exit 1 | exit 0 |
| M3f | 2 | `max_containers=50` sur `animate` | `p62` | exit 1 (`animate uses MAX_ANIMATE (4)`) ; `p61` survit | exit 0 |
| M4 | B | `READ_WORDS_PER_SEC = 4` | `p66` | exit 1 | exit 0 |
| M5 | C | `aspect` retiré de `roomIssues` (`director-gate.mjs:173`) | `video-director`, p8, p9, p25, p28 | **exit 0 partout : survit** | exit 0 |
| M6 | C | occlusion forcée à `null` (`video-studio-finish-tools.mjs:51`) | p22, `studio-agent-tools` | **exit 0 partout : survit** | exit 0 |
| M7 | C | `suggestedGain` égal au gain actuel (`mixcheck.mjs:22`) | `p71` | exit 1 (`suggestedGain":0.8`) | exit 0 |

---

## 9. Régressions : appelants des fonctions modifiées (ast-grep 0.51.3, via `npx -p @ast-grep/cli`)

Commande : `ast-grep run -l js -p '<fn>($$$)' bin mcp src tools test`.

| Fonction | Appels / fichiers | Remarque |
|---|---|---|
| `callModalBridge` | 6 appels : `modal-client.mjs:146-188`, `modal-master.mjs:77`, `render-remote.mjs:73`, `tools/modal-deploy.mjs:49` | Le contrat est passé de `--job` à `--action … --spec …`. **3 tests** simulent encore l'ancien contrat (`p7`, `p52`, `verify-video-director-gates`) → échecs de la section 8.2 |
| `resolveCue` | 18 / 6 | tests de plan au vert (p1, p58) |
| `renderEpisodeStills` / `renderEpisodeClips` | 12 / 8 ; 26 / 13 | `p22`, `p69` au vert |
| `masterEpisode` / `masterEpisodeAuto` | 13 / 8 ; 11 / 6 | `p6` en échec (bascule par défaut vers Modal) |
| `animateEpisodeShot` | 41 / 13 | `p30`, `p62` au vert |
| `roomIssues` / `assessSet` / `lightIssues` | 14 / 6 ; 18 / 6 ; 5 / 5 | au vert, mais `aspect` n'est pas testé (M5) |
| `createJournalHook` | 6 / 6 | `p59` au vert |
| `resolveOverlays` / `paperSurfaceSvg` / `minReadDurationSec` | 16 / 7 ; 10 / 2 ; 8 / 3 | `p54`, `p55`, `p65`–`p68` au vert |
| `remoteRender` | 12 / 9 | la valeur par défaut n'est verrouillée par aucun test neuf (M3) |
| `withEpisodeLock` / `withEpisodeLockSync` | 8 / 5 ; 11 / 10 | `p60` au vert |
| `describeMixFailures` / `liftOffDeck` | 4 / 2 ; 2 / 2 | `p71`, `p70` au vert |

---

## 10. Écarts classés par gravité

### Haute
1. **Quatre tests cassés par l'étape 2 : la CI de la PR sera rouge.** `p7`, `p52` et `verify-video-director-gates` simulent encore `--job` ; `p6` passe par Modal par défaut. La sélection sera `full` (840 tests), donc ces quatre tests tourneront. Les rapports des lots B et C appellent `p6`, `p52` et `director-gates` « préexistants » alors qu'ils viennent de `0f989e06` et `99ecc329`. `p7` n'est mentionné nulle part.
2. **Des tests peuvent appeler le vrai Modal.** Par défaut, le mode est `modal` (`render-remote.mjs:9`). Sur une machine avec un jeton Modal, `p6` (et tout test qui monte jusqu'à `video_master` sans `COZYCLAY_RENDER=local`) contacte le service réel. Le rapport du lot C le confirme (« échoue sur version Modal périmée »). Ici, c'est le garde-fou réseau qui l'a empêché.
3. **Branche non poussable sans fusion ni push forcé** (section 0). Les deux sont interdits sans ton accord.

### Moyenne
4. **Le banc de mémoire ne mesure pas les processus lourds** (Chrome, ffmpeg, Python Modal) : `mock`, mode `local` en dur, 3 appels en lecture seule avec `--slug`. Les scénarios `2ep`, `3ep` et `leak30` ne peuvent pas être lancés tels quels sur tes vrais projets pour répondre à la question posée.
5. **Lot C, points 4 et 5 sans test** : M5 et M6 survivent. Le numéro p72 est resté libre.
6. **La valeur par défaut Modal n'est pas testée** dans p60 à p63 (M3 survit). C'est pourtant une décision de la section 5 du plan.
7. **Fichiers Python de plus de 250 lignes** : `modal_app.py` (389 pures), `modal_bridge.py` (301). `check-loc` ne lit pas le Python.
8. **Marge mince sur `verify-motion3-repair`** : 8 952 ms CPU pour un seuil de 10 s (le commit annonçait au plus 7 770 ms). Risque d'échec intermittent en CI.
9. **Le rapport de l'étape 2 déclare `verify-mcp-modal-runtime` au vert** alors qu'il échoue ici sous Python 3.12. L'échec est préexistant, mais il fera aussi tomber la CI si son Python est en 3.12.
10. **Test de fumée** : créé à l'étape 2 et non au lot 8, sans remplaçant de Modal (`COZYCLAY_RENDER=local` en dur). **Pas de rapport de lot 8.**

### Faible
11. Regex sans ancre de fin dans `p61.mjs:57-62` (`MAX_ANIMATE = 40` passe).
12. `agent-routes.mjs:192` : repli silencieux sur un journal vide.
13. `modal_render.py` reste dans le dépôt sans appelant ; c'est lui qui fait échouer `verify-mcp-modal-runtime`.
14. Image GPU : Chrome `stable_current` non figé, donc une reconstruction n'est pas reproductible.
15. Mutation du lot A (`HAND_TOUCH_MM`) attrapée seulement par une assertion de constante ; la mutation de comportement M2b est bien attrapée.

---

## 11. Ce qui n'a pas pu être vérifié
- Appels Modal réels (froid et chaud, `render_share`, `master`), extinction après 300 s, coûts : interdits par la mission. Seuls le code et les chiffres du rapport ont été relus.
- `node tools/modal-deploy.mjs --check` et `--scale` réels : non lancés, car ils appellent Modal.
- Suite complète (840 tests) : réservée à la CI. Environ 765 tests sélectionnés n'ont pas été lancés.
- L'enquête du lot A sur les journaux de `e3re6gma6ky` et `euhkkl4uvoa`, et les chiffres de pieds du lot C sur `7708080951171026207` : reposent sur le rapport, épisodes non relus.
- Le rendu visuel des écrans (lot B) et des pieds (lot C) : aucune image produite.
- Le comportement en CI réelle (version de Python, temps CPU de `motion3-repair` sur le runner).
- Le banc de mémoire n'a pas été relancé (« pas de banc en boucle ») ; sa limite a été établie par lecture du code.

---

## 12. À tester sur tes vrais projets

**Images des écrans (lot B)**
1. `7708080951171026207` S24 : `phone/lock` en plein cadre 9:16. Le téléphone n'est plus vide aux deux tiers, le texte est lisible, la zone des sous-titres reste libre.
2. `0jjs-00fzwo-v3` S2 : `monitor/game` en plein cadre et en insert. Les messages restent dans le bandeau du bas et rien n'est coupé en 9:16.
3. `xnlyioidv-e` S8 `ov02` : vraie marque (`app: "Facebook"` ou `"Fortnite"`), durée d'au moins 6 s. On doit reconnaître l'interface et pouvoir lire.
4. Une image par style : `messaging`, `video-feed`, `profile`, `game-page`, `search`, `email`. Pas de vignette.
5. Feuille `grade` sans `score`, en fr et en en (pas de « 15 / 20 ») ; `card` et `poster` en anglais.

**Pieds et lumières (lot C)**
6. Une lampe `point-light` posée à la main dans le Studio avec ombre, puis enregistrer et rendre : elle doit revenir à `shadow: false`, avec l'avertissement `POINT_LIGHT_SHADOW`.
7. Hôpital et Rue de `7708080951171026207` : les pieds sont posés (0 cm d'enfoncement).

**Banc de mémoire**
8. Avant de lancer `2ep` et `3ep`, sache que le banc tel qu'il est ne lance ni Chrome ni ffmpeg ni Modal (écart 4). Les chiffres refléteront seulement le serveur MCP Node. Pour mesurer ces familles, il faudra une variante sans `mock` et sans `local` forcé, à décider.
9. `leak30` : il répète `video_manual` ; il ne dira rien d'une fuite pendant les rendus.

**Modal**
10. `node tools/modal-deploy.mjs --check`, puis un appel `video_stills` à froid et un à chaud, pour confirmer 19 s puis 3,7 s.
11. Un `video_render_clips` et un `video_master` réels (jamais faits) : vérifier que seul le MP4 revient.
12. Extinction : `modal container list` plus de 5 minutes après le dernier appel doit donner 0 conteneur.
13. `--scale animate --max 2 --window 120`, puis vérifier qu'un redéploiement remet 4 et 300.

**CI**
14. Ouvrir la PR seulement après avoir réglé les écarts 1 et 3 : les quatre tests de l'écart 1 la rendront rouge.

## 13. Corrections apportées après la vérification (2026-12-10, avec l'accord de Pulsy)

| Écart | Correction | Commit | Preuve |
|---|---|---|---|
| `p7`, `p52`, `verify-video-director-gates` sur l'ancien contrat `--job` | faux exécutants sur `--action … --spec …`, version fixée (`v-test`), `resources.gpu` | `11aaa09b` | les trois passent |
| `p6` : l'export `mock` montait sur Modal | `video-studio-routes.mjs` : un export `mock` monte en local ; le manuel nomme les fonctions Modal en mots simples | `c38452b9` | `p6` passe, ainsi que les 10 tests qui lisent le manuel |
| Des tests pouvaient appeler le vrai Modal | `tools/run-tests.mjs` donne à chaque test `COZYCLAY_RENDER=local` et `MODAL_SERVER_URL=http://127.0.0.1:9` (`COZYCLAY_TEST_REAL_MODAL=1` lève le second) | `68a73ead`, `05370afb` | 9 tests Modal lancés par le lanceur sans variable externe : `PASS 9 Node verification files` |
| `verify-mcp-modal-runtime` (`NameError: Mapping`) | la cause est le test : la fonction extraite seule n'a plus les imports du module ; le test lui donne `Mapping` | `d8d649ed` | passe |
| M3 (mode Modal par défaut) | déjà couvert par `p7` (« Modal is the default »), qui était cassé | — | M3 rejouée : `p7` rc=1 |
| M5 (`aspect` dans `director-gate`) | nouveau cas 2b dans `verify-video-director-gates` : une même caméra, pièce trop grande en 9:16, pas en 16:9 | `6414eff3` | M5 rejouée : rc=1 |
| M6 (occlusion côté agent) | `p52` appelle l'outil agent `video_render_clips` avec et sans `occlusion` | `859c7ee2` | M6 rejouée : rc=1 |
| Regex de `p61` sans ancre | `\b` en fin de motif | `5efc1da4` | `MAX_ANIMATE = 40` rejouée : rc=1 |
| Banc mémoire aveugle à Chrome, ffmpeg et Modal | `--real` (images fixes et clips dans Chrome, sous-titres et montage dans ffmpeg) et `--render local\|modal` | `7b52d900` | `--real --render local` : 61 s ; Chrome 13 processus, 677 Mo au pic ; ffmpeg 599 Mo au pic |

Non corrigés :
- `modal_app.py` (389 lignes) et `modal_bridge.py` (301 lignes) : les découper change le contenu de l'image déployée, ce qui demande un vrai déploiement Modal pour être vérifié. C'est à faire après le premier essai réel.
- `motion3-repair` : ce n'est pas un écart. En CI, le budget est multiplié par 5 (`test/motion3/fixtures/time-budget.mjs`), soit 50 s.

Cliquets après corrections : `npm run lint` → exit 0, avec knip 40/40, loc 69/69 et eslint 294/294.
