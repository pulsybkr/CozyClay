# Rapport Étape 2 — Parallélisme local, application Modal unifiée et banc mémoire (2026-12-10)

Branche : `feat/video-studio` (base locale de ce lot : `7fe19bae`, sans `git pull`, `merge`, `rebase`, `reset` ni `push` ; `public/sw.js` modifié et `saves/` non suivi préservés intacts).

---

## 1. Choix du pont Modal (JS SDK vs pont Python)

- **Vérification du client JavaScript officiel Modal :** le paquet npm officiel `modal` existe (`modal@0.12.0`, « Modal SDK for JavaScript/TypeScript », `https://modal.com/docs/guide/sdk-javascript-go`).
- **Décision retenue : petit pont Python (`bin/video-studio/modal_bridge.py`) appelé depuis Node (`bin/video-studio/modal-client.mjs`).**
  - `modal@0.12.0` est pré-1.0 et ajouterait une dépendance npm aux deux arbres (`package.json` et `mcp/runtime/package.json` + lockfiles).
  - L'application `bin/video-studio/modal_app.py` et la CLI `modal` (`1.6.4`, `/usr/bin/python3`) sont déjà présentes et requises pour `modal deploy`, `modal.Cls.from_name`, `modal.Function.from_name`, `with_options`, `update_autoscaler` et `modal.Volume.batch_upload`.
  - `resolveModalPython()` dans `bin/video-studio/modal-client.mjs` lit automatiquement le shebang de la CLI `modal` (`/home/azy/.local/bin/modal` → `/usr/bin/python3`) afin d'éviter un `ModuleNotFoundError: modal` lorsqu'un virtualenv Python sans `modal` est actif dans `PATH`.

---

## 2. Travaux par étape et commits

| Étape | Commit | Contenu principal | Test dédié + résultat mutation |
|---|---|---|---|
| Préalable — Test de fumée | `bba9e53c` | Constat de l'absence de `test/verify-video-studio-smoke.mjs` ; création d'un vrai test de fumée MCP stdio de bout en bout (`Client` + `StdioClientTransport`, faux VRoid loopback servant `buildUe5Glb()`, 22 outils `video_*`, mini-épisode complet avec B-roll + `video_cast` + `video_animate_shot` + `video_render_clips --mock` + `video_master`, vérif fichiers & journal) ; inscrit dans `tools/run-tests.mjs` et `ALWAYS_RUN` (`tools/select-tests.mjs`, 8/10). | `test/verify-video-studio-smoke.mjs` : PASS (22 outils, 8 artefacts, 9 appels journalisés, ~10–11,6 s). Mutation : suppression temporaire de `video_master` dans `VIDEO_RENDER_TOOL_ANNOTATIONS` → échec immédiat (`McpError -32000: Connection closed`). |
| Étape 1 — Rangement par slug, verrous, écritures atomiques, runtime versionné | `3b226d2a` | Nouveau `bin/video-studio/episode-io.mjs` (`slugTmpRoot`, `makeSlugTmpDir` sous `<tmp>/cozyclay/<slug>/`, `writeTextAtomic`, `writeJsonAtomic`, `withEpisodeLock` async + `withEpisodeLockSync` réentrants avec détection de verrous périmés par PID mort) ; câblé sur `episode.mjs`, `plan.mjs`, `sync-scene.mjs`, `dress-set.mjs`, `motion-shots.mjs`, `cast.mjs`, `cast-skins.mjs`, `focus.mjs`, `frame-shots.mjs`, `sfx.mjs`, `render-clips.mjs`, `stills.mjs`, `motiongrid.mjs`, `master.mjs`, `headless-studio.mjs`, `overlay-render.mjs`, `overlay-episode.mjs`, `render-remote.mjs`, `render-job.mjs` et `bin/live-endpoint.mjs`. Nouveau `mcp/live-lane.mjs` + couloir `/live/<slug>` dans `mcp/live-hub.mjs`. `bin/mcp-runtime.mjs` : installation dans un dossier immuable par version (`revisions/<depsHash12>-<payloadHash12>`) et bascule atomique du lien symbolique `current`, plus jamais de mise à jour sur place. | `test/verify-video-studio-p60.mjs` : PASS (2 épisodes en parallèle en 141 ms sans blocage, 2 appels concurrents même épisode sans perte, couloirs `/live/ep-a` et `/live/ep-b` isolés, runtime versionné immuable). Mutation : court-circuit de `withEpisodeLock` → échec immédiat (`actual: ['call-2']`, perte de `call-1`). |
| Étape 2 — Application Modal unique `cozyclay`, CLI déploiement manuel, GPU `render_share` + `stills` | `0f989e06` | `bin/video-studio/modal_app.py` (app `cozyclay`, volume `cozyclay-render` `/episodes/<slug>/<hash>/`, `@app.cls` + `@modal.enter` via `modal-gpu-daemon.mjs` gardant Chrome et le choix GPU chauds une fois par machine, `RenderShare` T4 max 3, `Stills` T4 max 3 pour `video_stills` et `video_motion_grid`, `scaledown_window=300`, `min_containers=0`, aucun secret dans l'image). `bin/video-studio/modal-version.mjs` (empreinte SHA-256 des fichiers envoyés, indépendante de git/docs). `bin/video-studio/modal_bridge.py` (`Cls.from_name`/`Function.from_name`, `with_options` pour `COZYCLAY_MODAL_GPU`/`CPU`/`MEMORY`, envoi incrémental via `.files.json`, arrêt clair `MODAL_VERSION_STALE` sans auto-déploiement ni repli local). `tools/modal-deploy.mjs` (déploiement manuel, `--check`, `--scale <fn> --max N --window S` à chaud via `update_autoscaler`, rappel qu'un redéploiement remet les valeurs du code). Consignes ajoutées côté MCP (`bin/video-studio/manual.mjs`, `mcp/video-studio-render.mjs`). | `test/verify-video-studio-p61.mjs` : PASS (version contenu, contrat `modal_app`/`modal_bridge`, sizing CPU/GPU, deploy/`--check`/`--scale`, blocage version périmée, erreur claire sans repli local, `COZYCLAY_RENDER=local`). Mutation : laisser passer `gpu` sur fonctions CPU-only → échec immédiat (`actual: { gpu: 'L4', ... }`). |
| Étape 3 — Fonction `animate` CPU seul | `fc4df286` | `bin/video-studio/modal-animate-job.mjs` + `@app.function` `animate` CPU seul (`cpu_image`, sans `gpu=`, `max_containers=4`, `scaledown_window=300`, `min_containers=0`) dans `modal_app.py` et `modal_bridge.py` ; câblage dans `motion-shots.mjs`, `mcp/video-studio-motion.mjs`, `cli.mjs`, `bin/agent/video-studio-tools.mjs`. Reconstruit `shotCameraFor` dans le conteneur pour rendre toutes les planches PNG (y compris `*-shot.png`). `COZYCLAY_RENDER=local` garde le calcul local. | `test/verify-video-studio-p62.mjs` : PASS (exécution réelle de `modal-animate-job.mjs`, `cpu`/`memory` sans `gpu`, version périmée, erreur sans repli silencieux, local override). Mutation : forcer `useRemote = false` dans `motion-shots.mjs` → échec immédiat (`actual: undefined, expected: 'modal-cpu'`). |
| Étape 4 — Fonction `master` CPU seul | `99ecc329` | `bin/video-studio/modal-master-job.mjs` + `bin/video-studio/modal-master.mjs` + `@app.function` `master` CPU seul (`cpu_image`, sans `gpu=`, `max_containers=2`, volume `/cache` monté) dans `modal_app.py` et `modal_bridge.py`. Réutilise les clips déjà présents sur le volume sous `/episodes/<slug>/<projectHash>/clips/` sans ré-upload ; seul le MP4 final (et `report.json`) revient. Câblé dans `mcp/video-studio-render.mjs`, `cli.mjs`, `video-studio-routes.mjs`, `video-studio-finish-tools.mjs`. | `test/verify-video-studio-p63.mjs` : PASS (exécution réelle de `modal-master-job.mjs`, réutilisation clips volume, `cpu`/`memory` sans `gpu`, version périmée, erreur sans repli silencieux, local override). Mutation : ajout d'un repli local silencieux dans `masterEpisodeAuto` → échec immédiat (`Missing expected rejection`). |
| Étape 5 — Délais maximaux `execFileSync` et nettoyage Chrome orphelins | `72d0af4e` | `execTimeoutMs()` ajouté dans `bin/video-studio/process-guard.mjs` et appliqué à **tous** les appels `execFileSync` de Video Studio (les 9 de `master.mjs`, plus `clip-frames.mjs`, `color-fade.mjs`, `sfx-mix.mjs`, `board.mjs`, `motiongrid.mjs`, `stills.mjs`, `render-clips.mjs`, `mixcheck.mjs`, `vroid.mjs`, `nouveau-voice.mjs`, `voice-chunks.mjs`, `overlay-episode.mjs`, `exposure-lift.mjs`, `exposure.mjs`, `master-luma.mjs`, `preflight.mjs`, `mcp/video-studio-check.mjs`). `writeChromeOwnerMarker()` + `sweepOrphanChromeProcesses()` dans `process-guard.mjs`, appelés au démarrage MCP (`mcp/server.mjs`) et avant lancement Chrome (`headless-studio.mjs`, `overlay-render.mjs`). `signal` câblé sur `video_motion_grid` (`mcp/video-studio-motion.mjs`). | `test/verify-video-studio-p64.mjs` : PASS (117 fichiers scannés, 9/9 `execFileSync` dans `master.mjs` bornés, 0 appel non borné, Chrome orphelin tué + profil supprimé, Chrome de parent vivant intact). Mutation : court-circuit de `sweepOrphanChromeProcesses` → échec immédiat (`actual: 0, expected: 1`). |
| Banc mémoire hors CI | `7f048b98` | `tools/bench-memory.mjs` : échantillonne PSS via `/proc/<pid>/smaps_rollup` sous Linux (RSS via `ps` ailleurs) par famille (`node_mcp`, `chrome`, `ffmpeg`, `python_modal`), pic et moyenne, 4 scénarios (`1ep`, `2ep`, `3ep`, `leak30`), sortie JSON. | Exécuté une fois sur `1ep` sans rejouer un épisode entier ni supprimer de données (chiffres §4). |
| Correctifs issus de l'essai réel Modal | `f7f3a315`, `791c958e` | 1) `batch.put_file(io.BytesIO(manifest_bytes), ...)` dans `modal_bridge.py` (`bytes` n'a pas `.seek()`). 2) Montage complet de `src/` (hors `demos`/`engine-m3`/`node_modules`) + `bin/agent/motion-files.mjs` dans `modal_app.py` et `modal-version.mjs` (imports transitifs de `src/lowvis/pi/compile-tool.mjs`). 3) Déplacement de `.env({ COZYCLAY_DEPLOYED_VERSION })` après `gpu_base_image` pour préserver le cache de la couche Chrome lors des redéploiements. | Déploiement + `--check` + appels réels froid/chaud `stills` et `animate` tous au vert (§3). |

---

## 3. Déploiement réel Modal, temps froid/chaud et coût estimé

### Vérification pré-déploiement (lecture seule)
- `modal profile current` : `pulsy-cb`
- `modal app list` : uniquement `vroid-exp-t4-service` (0 tâche) et `vroid-exp-cpu4` (0 tâche) ; aucune app `cozyclay` existante.
- `modal volume list` : `cozyclay-render` existant (créé `2026-12-06`) préservé intact (aucune écriture sous `/projects/`).
- `modal container list` : 0 conteneur actif avant déploiement.

### Déploiement et contrôle
- `node tools/modal-deploy.mjs` : `Déployé cozyclay version 971e04347af3a6c3 (1353 fichiers) en 32.24s.` (1er build initial complet avec apt/Node/Chrome/npm/pip : 97.22 s).
- `node tools/modal-deploy.mjs --check` : `Modal cozyclay à jour : version 971e04347af3a6c3 (déployée 2026-12-10T17:22:02.277282+00:00).` (code sortie `0`).

### Mesures réelles froid / chaud (sans attendre l'extinction)

| Fonction | Matériel testé (`with_options`) | Appel froid (mur) | Appel chaud (mur) | Gain chaud | Détails mesurés |
|---|---|---:|---:|---:|---|
| `stills` (`video_stills`, 1 plan 0,5×) | GPU T4 + 2,5 vCPU | **19,04 s** (19 040 ms) | **3,70 s** (3 702 ms) | **5,1×** | PNG 27 494 o (froid) / 29 924 o (chaud), Chrome + projet gardés chauds via `@modal.enter` |
| `animate` (`video_animate_shot`, 1 plan) | CPU seul (2,5 vCPU, sans GPU) | **7,30 s** (7 300 ms) | **2,62 s** (2 623 ms) | **2,8×** | `compileS` 0,52 s (froid, `warm=false`) / 0,54 s (chaud, `warm=true`), planche `*-shot.png` retournée |

### Coût Modal estimé par appel
Base tarifaire publique Modal (facturation à la seconde de conteneur actif, fenêtre `scaledown_window=300 s` incluse ; GPU T4 ≈ `0,000164 $/s` soit `0,59 $/h`, vCPU ≈ `0,0000131 $/vCPU·s`, RAM ≈ `0,00000222 $/GiB·s`) :
- **Un appel `stills` (GPU T4) :**
  - Calcul pur (appel chaud ~3,7 s) : **~0,0007 $** (< 0,1 centime).
  - Appel froid isolé (~19 s) : **~0,0035 $**.
  - Coût d'une fenêtre chaude complète de 300 s après le dernier appel : **~0,055 $** (amorti sur tous les appels `video_stills` / `video_motion_grid` qui se suivent pendant la session).
- **Un appel `animate` (CPU seul, 2 vCPU / 2 GiB par défaut) :**
  - Calcul pur (appel chaud ~2,6 s, `compileS` 0,54 s) : **~0,00008 $** (négligeable).
  - Appel froid isolé (~7,3 s) : **~0,00022 $**.
  - Fenêtre chaude de 300 s après le dernier appel : **~0,0092 $** (< 1 centime).
- **Un appel `render_share` (GPU T4, ex. 120 images ≈ 50 s) :** ~0,009 $ de calcul + part de fenêtre chaude.
- **Un appel `master` (CPU seul, ex. 30 s ffmpeg) :** ~0,001 $ de calcul + ~0,009 $ si fenêtre chaude isolée.

---

## 4. Banc mémoire `tools/bench-memory.mjs` (scénario `1ep`)

Commande : `node tools/bench-memory.mjs --scenario 1ep` (mini-épisode en dossier temporaire, 8 appels MCP, sans rejouer d'épisode existant ni toucher aux données utilisateur) :
- Plateforme : `linux`, métrique : **`PSS`** (`/proc/<pid>/smaps_rollup`), durée : `5 077 ms`, 10 échantillons.
- `node_mcp` : max 1 processus, **pic 91,64 MiB**, **moyenne 91,33 MiB** (`firstMb: 91.24`, `lastMb: 91.64`, `deltaMb: +0.40 MiB`).
- `chrome`, `ffmpeg`, `python_modal` : 0 échantillon actif durant ce mini-scénario court (appels synchrones très brefs < 150 ms et mode `mock: true` sans Chrome local).

---

## 5. Vérifications, lint et sélection `select-tests.mjs`

### Lints & ratchets
- `node tools/check-loc.mjs` : `69 files over 250 (baseline 69), 0 violations`
- `node tools/check-knip.mjs` : `40 findings, 0 new, 0 fixed (baseline 40)`
- `node tools/check-eslint.mjs` : `295 errors across 17 rules (baseline 298), 0 regressions`
- `/usr/bin/python3 -m py_compile bin/video-studio/modal_app.py bin/video-studio/modal_bridge.py` : exit `0`

### Sélection `select-tests.mjs` sur l'union des fichiers modifiés (`7fe19bae...HEAD`)
- `git diff --name-only 7fe19bae...HEAD | node tools/select-tests.mjs` : 67 fichiers modifiés → mode **`full` (833/833)** car `tools/run-tests.mjs` et `tools/select-tests.mjs` font partie des `FULL_TRIGGERS` (ajout du smoke test) et `tools/bench-memory.mjs` est hors CI.
- Sans ces 3 fichiers outils (`64` fichiers produit/test) : mode **`selected` (350/833)** dont `110` tests `alwaysRun`.

### Tests exécutés et réussis (17/17 — politique tests courts)
- Nouveaux tests du lot : `test/verify-video-studio-smoke.mjs`, `test/verify-video-studio-p60.mjs`, `test/verify-video-studio-p61.mjs`, `test/verify-video-studio-p62.mjs`, `test/verify-video-studio-p63.mjs`, `test/verify-video-studio-p64.mjs`.
- Tests de non-régression ciblés du domaine touché : `test/verify-mcp-modal-runtime.mjs`, `test/verify-video-studio-p22.mjs`, `test/verify-video-studio-p23.mjs`, `test/verify-video-studio-p26.mjs`, `test/verify-video-studio-p59.mjs`, `test/verify-select-tests.mjs`, `test/verify-package-agent-imports.mjs`, `mcp/verify-live-routing.mjs`, `mcp/verify-live-controller.mjs`, `mcp/verify-live-port.mjs`, `mcp/verify-tool-annotations.mjs`.

### Tests non exécutés localement (réservés à la CI de la PR)
- Les **816 autres tests** du jeu `full` (dont les 333 autres tests du sous-ensemble `selected 350/833` : suites `test/bus/*`, `test/motion3/*`, `test/lowvis/*`, `test/verify-video-studio-p1..p58` hors p22/p23/p26/p59, `test/process/verify-mcp-package-isolation.mjs`) n'ont **pas** été lancés localement conformément à la politique de tests courts ; aucun résultat n'est revendiqué à leur sujet.

---

## 6. Non vérifié

- **Appels réels Modal `render_share` et `master` :** vérifiés par contrat, worker local réel (`modal-master-job.mjs`) et faux pont (`p61`, `p63`), non invoqués sur le vrai Modal pendant ce lot (seuls `stills` et `animate` froid/chaud l'ont été, comme demandé).
- **Extinction automatique après `scaledown_window=300` s :** non attendue (interdit par la consigne).
- **Scénarios `2ep`, `3ep` et `leak30` de `tools/bench-memory.mjs`** (ainsi que mesure Chrome/ffmpeg/python_modal en charge réelle sur un vrai projet) : à lancer par Pulsy sur ses projets.
- **Repli RSS hors Linux dans `tools/bench-memory.mjs`** (branche `ps` macOS) : code écrit mais exécuté uniquement sous Linux (PSS).
- **Effet d'un redéploiement à chaud sur des conteneurs déjà actifs :** lors de nos essais, un conteneur chaud de la révision précédente (`v2`) a brièvement continué à répondre pendant le basculement de `v3`, et la garde `_check_version()` dans le conteneur a bien bloqué l'appel avec `MODAL_VERSION_STALE` jusqu'à utilisation de conteneurs `v3`. Le comportement complet de drainage Modal au-delà de 300 s n'a pas été attendu.
- **Suite complète CI (`833` tests) :** non exécutée localement (CI PR).

## Erratum (vérification du 2026-12-10)

- Le contrat du pont passé de `--job` à `--action … --spec …` (`0f989e06`) a cassé quatre tests que ce rapport ne mentionne pas : `p7`, `p52`, `verify-video-director-gates` (faux exécutants encore sur `--job`) et `p6` (l'export `mock` partait monter sur Modal, et le manuel citait des noms de fonctions Modal pris pour des outils). Les rapports des lots B et C les ont ensuite qualifiés de « préexistants ». Corrigés dans `11aaa09b` et `c38452b9`.
- `test/verify-mcp-modal-runtime.mjs` est listé ci-dessus comme non-régression au vert. Il échouait sous Python 3.12 : la fonction `_resolve_dist_dir`, extraite seule de `modal_render.py`, n'avait plus le nom `Mapping`. Corrigé dans `d8d649ed`.
- Les tests de ce rapport ont été lancés avec `COZYCLAY_RENDER=local`, ce qui masquait ces échecs. Le lanceur `tools/run-tests.mjs` impose désormais ce mode à chaque test, avec un serveur Modal injoignable (`68a73ead`, `05370afb`).
