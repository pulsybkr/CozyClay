# Audit parallélisme, mémoire, blocages — Video Studio (2026-12-10)

Lecture seule, branche `feat/video-studio`, après `aa5973e5`. Aucun processus lancé, aucun rendu.
Les lignes citées sont celles du dépôt à cette date.

Vocabulaire :
- **stdio** : le client (Claude Code, Codex…) lance son propre processus serveur MCP et lui parle par l'entrée/sortie standard.
- **boucle d'événements** : le fil unique de Node. Un appel `execFileSync` ou un calcul long la fige : plus de progression, plus d'annulation.
- **écriture atomique** : écrire dans un fichier temporaire puis le renommer. Un lecteur voit l'ancien ou le nouveau fichier, jamais un fichier à moitié écrit.

## Fait structurant

**Chaque agent a son propre serveur MCP.** Le mode par défaut est stdio (`mcp/server.mjs:185-194`).
Le mode `--http` crée aussi un processus enfant stdio par session (`mcp/server.mjs:205-242`).
Conséquences :
- pas d'état en mémoire partagé entre agents : pas de « épisode courant » commun ;
- un appel bloquant ne fige que le serveur de cet agent ;
- en revanche, la mémoire est **multipliée** par le nombre d'agents, et les vraies collisions passent par le **disque**, les **ports** et les **services locaux**.

## 1. Ce que `aa5973e5` règle déjà

| Sujet | Réglé | Où |
|---|---|---|
| Chrome orphelin après annulation ou fin propre | Oui. Chrome lancé en groupe de processus, suivi, tué (SIGTERM puis SIGKILL), profil supprimé | `bin/video-studio/process-guard.mjs:32-79`, `headless-studio.mjs:116-121` |
| Nettoyage à SIGINT, SIGTERM, fin de stdin | Oui | `mcp/server.mjs:64-66`, `:194` |
| Appel CDP qui ne répond plus | Oui. Délai par appel (120 s par défaut), échec immédiat si la connexion tombe | `process-guard.mjs:82-117` |
| Annulation d'un appel `video_stills` / `video_render_clips` | Oui, `signal` transmis | `mcp/video-studio.mjs:208`, `mcp/video-studio-render.mjs:52` |
| Worker Modal orphelin | Oui, `modal run` suivi et tué à l'annulation | `bin/video-studio/render-remote.mjs:2`, `:74` |
| Installation du runtime MCP à moitié faite | Oui pour une **installation complète** : dossier de staging, `npm ci`, renommage, sauvegarde | `bin/mcp-runtime.mjs:120-178` |
| Manifeste du runtime | Écrit de façon atomique | `bin/mcp-runtime.mjs:115-117` |
| Épisode créé dans le cache du runtime | Refusé | `bin/video-studio/episode.mjs:194` |

**Pas réglé par ce commit :**
- la **mise à jour sur place** du runtime (`copyPayload`) quand un autre serveur l'utilise (voir §2) ;
- un `kill -9` ou un plantage du serveur MCP : Chrome est lancé `detached` (`headless-studio.mjs:116`), il **survit** au parent. Le crochet `exit` ne tourne pas dans ce cas ;
- `video_motion_grid` ouvre Chrome **sans** `signal` (`motiongrid.mjs:115`) : il ne s'annule pas ;
- aucun `execFileSync` (ffmpeg, python) n'a de délai maximal.

## 2. Ressources partagées entre deux épisodes simultanés

| Ressource | Risque | Protégé ? | fichier:ligne |
|---|---|---|---|
| Port 5180 (Studio de dev) | Seulement en repli, s'il n'y a pas de `dist/`. Partagé en lecture, sans collision. Il produit l'erreur « No CozyClay Studio built… » quand le dev n'est pas lancé | Pas de collision. Le repli est fragile | `bin/video-studio/headless-studio.mjs:88-98` |
| Port du serveur `dist/` local | Port libre choisi par le système (`listen(0)`) | **Oui** | `headless-studio.mjs:67` |
| Port 5184 (live hub) | Le premier serveur MCP le prend. Les suivants reçoivent `null` (EADDRINUSE) et n'ont pas de hub. Le fichier d'adresse du hub est réécrit par chacun, sans écriture atomique | Pas de plantage. Les outils live du 2e agent passent par le hub du 1er, ou n'en ont aucun | `mcp/server.mjs:166-170`, `:187-190` ; `mcp/live-hub.mjs:598` ; `bin/live-endpoint.mjs:17`, `:31` |
| Chrome sans écran | Une instance par appel, port de débogage 0, profil `mkdtemp` propre | **Oui**, pas de profil commun | `headless-studio.mjs:108-120` |
| Cache `~/.cache/cozyclay/mcp-runtime/<version>` : mise à jour sur place | `copyPayload` renomme `dist/`, `src/`, `bin/` et `mcp/` un par un. Entre les deux renommages, `dist/app/index.html` **n'existe pas**. Un autre serveur qui ouvre le Studio à cet instant retombe sur 5180, puis échoue. **C'est l'explication la plus probable de l'échec relevé.** Le code déjà chargé par un serveur en cours se mélange aussi avec les fichiers neufs lus en import dynamique | **Non** (pas de verrou entre processus) | `bin/mcp-runtime.mjs:93-114`, `:196-204` ; repli dans `headless-studio.mjs:74-98` |
| Cache runtime : deux démarrages en même temps | Les deux lancent `copyPayload`. Le second renommage sur un dossier non vide échoue sur macOS, puis on retombe sur un `npm ci` complet (plusieurs minutes) | Partiel (pas de corruption, mais lenteur) | `bin/mcp-runtime.mjs:103-110`, `:205-210` |
| Runtime construit sans `dist/` | Si le paquet source n'a pas de build, `hasDist=false` : le runtime n'a pas de Studio et dépend de 5180 | Non | `bin/mcp-runtime.mjs:64-71`, `:94` |
| Dossiers temporaires | Noms uniques (`mkdtemp`, slug + `Date.now()`) | **Oui** | `render-clips.mjs:223`, `motiongrid.mjs:110`, `render-remote.mjs:39` |
| `project.cclayproject` | Lecture-modification-écriture sans verrou ni écriture atomique dans 8 fichiers. Même épisode et deux appels concurrents (un agent qui lance deux `video_animate_shot` en parallèle, ou un rendu qui réécrit le projet pendant qu'on anime) : **mise à jour perdue** ou fichier tronqué lu à mi-écriture | **Non** | `motion-shots.mjs:117`, `:185` ; `dress-set.mjs:194` ; `sync-scene.mjs:186` ; `cast-skins.mjs:192` ; `render-clips.mjs:119` ; `focus.mjs:111` ; `frame-shots.mjs:136` |
| `timeline.json`, `episode.json`, `cast.json` | Même cas | **Non** | `plan.mjs:271`, `sfx.mjs:214`, `frame-shots.mjs:137`, `episode.mjs:235`, `:249`, `cast.mjs:33`, `:100` |
| Épisodes **différents** | Fichiers séparés par slug | Pas de collision | `episode.mjs:98-100` |
| Journal | Ajout en fin de fichier (`appendFileSync`), rotation par renommage | Acceptable | `journal.mjs:135` |
| Service VRoid `127.0.0.1:8787` | Service local unique. Deux `video_cast` se mettent en file sur lui (~45 s par figure) | Délais présents, pas de file côté CozyClay | `vroid.mjs:8`, `:63-71` |
| Modal | `modal run` crée une app éphémère par appel. Volume `cozyclay-render` commun, mais la clé est propre à chaque projet. `max_containers` s'applique par app, alors que le quota GPU du compte est commun : deux épisodes peuvent attendre l'un l'autre | Pas de corruption. Quota non géré | `modal_render.py:59-60`, `:124`, `:135`, `:160-162` |

## 3. Mémoire

Rien n'a été mesuré : aucun processus CozyClay ne tournait au moment de l'audit. Les ordres de grandeur sont des estimations, à confirmer.

| Processus | Combien | Ce qui reste chargé | Estimation |
|---|---|---|---|
| Serveur MCP (node) | **1 par agent** | three, moteur lowvis, `GLTFLoader` en Node. Deux caches sans limite pour toute la vie du processus : `graphs` (graphe de scène analysé de chaque objet de décor) et `measured` | 200 à 600 Mo par agent, et ça monte avec le nombre de décors vus |
| Chrome sans écran | **1 par appel** de `video_stills`, `video_render_clips` (rendu local) et `video_motion_grid`. Il est fermé en fin d'appel | Navigateur, GPU et processus de rendu, scène WebGL et VRM | 0,5 à 1,5 Go par instance |
| ffmpeg | 1 par encodage, en synchrone | Images lues depuis le disque | Faible, mais occupe le processeur |
| Images d'un plan | Une PNG par image, écrite sur disque tout de suite | **Pas** gardées en mémoire | — |
| `vroid.mjs` `shrinkGlb` | Fichier VRM entier en mémoire, plus un tampon ffmpeg jusqu'à 256 Mo par texture | Libéré après l'appel | Pic de quelques centaines de Mo |
| Planches lowvis | Images RGBA calculées dans le serveur MCP, puis encodées en base64 dans la réponse | Libérées après l'appel | Pic modéré |

Scénario « 3 agents, chacun lance `video_stills` » : 3 serveurs node et 3 Chrome, soit **~3 à 6 Go**.
S'il y a des plantages durs, des Chrome orphelins s'ajoutent (groupe détaché, voir §1).

## 4. Lenteurs et blocages

**`video_animate_shot` (3 à 19 min)** — `motion-shots.mjs:197-253` :
- la compilation lowvis **et** le dessin des planches (vue d'ensemble, gros plan, caméra du plan, `look`, `worst`) se font en logiciel, **dans le fil du serveur MCP** (`src/lowvis/pi/compile-tool.mjs:206-229`, `encodePng` synchrone) ;
- un refus (main loin de sa cible, corps dans un objet, buste trop penché) fait relancer tout l'appel : c'est la boucle d'essais qui coûte le plus, et elle explique la majorité des échecs ;
- `stitchSceneMotions` relit et réécrit tout le projet à chaque plan.

**`video_cast` (2 à 8 min)** :
- chaque figure VRoid prend ~45 s (`vroid.mjs:63`), une par une ;
- `shrinkGlb` lance un ffmpeg synchrone par texture (`vroid.mjs:74`) ;
- les portraits passent aussi par un ffmpeg synchrone (`mcp/video-studio-check.mjs:107`).

**Appels qui figent la boucle d'événements, sans délai maximal** :
- `master.mjs` : 9 `execFileSync` (lignes 34, 38, 48, 53, 68, 169, 183, 198, 207) ;
- `clip-frames.mjs:105` (encodage de chaque plan) ;
- `sfx-mix.mjs:183`, `board.mjs:137`, `color-fade.mjs:65`, `:78`, `motiongrid.mjs:145`, `stills.mjs:77` ;
- `preflight.mjs:8` (rapide, mis en cache).

Ils ne bloquent pas les **autres** agents, car chacun a son processus. Ils bloquent l'agent lui-même : pas de progression, pas d'annulation. Un ffmpeg coincé fige le serveur sans fin. Le client finit par abandonner l'appel, ce qui peut expliquer des épisodes « bloqués ».

**Délais absents** : tous les `execFileSync` ; aucun délai global par outil côté MCP. Chrome a 45 s au démarrage, 120 s par appel CDP et 15 s pour la scène. Modal a 900 et 3600 s.

## 5. Plan pour le parallélisme (classé par gain/coût)

| # | Action | Gain | Coût | Palier | Fichiers |
|---|---|---|---|---|---|
| 1 | **Ne jamais mettre à jour sur place un runtime utilisé** : publier un nouveau dossier (hash du contenu) et changer un lien, ou prendre un verrou fichier inter-processus (`mkdir` d'un `.lock` avec PID et âge) pendant `copyPayload`. Toujours exiger `dist/` dans le runtime | Supprime l'échec « No CozyClay Studio built » et les `npm ci` en double | Faible | P2 | `bin/mcp-runtime.mjs` (93-114, 184-210), `bin/video-studio/headless-studio.mjs` (74-98 : message plus clair) |
| 2 | **Écriture atomique + verrou par épisode** : un helper `writeJsonAtomic` (fichier temporaire + rename) et `withEpisodeLock(slug)` (fichier `.lock` dans le dossier de l'épisode, avec délai et nettoyage des verrous périmés) autour de chaque lecture-modification-écriture | Supprime les pertes de mises à jour et les fichiers tronqués | Faible à moyen (~10 points d'écriture) | P2 | nouveau `bin/video-studio/episode-io.mjs` ; `motion-shots.mjs`, `dress-set.mjs`, `sync-scene.mjs`, `cast-skins.mjs`, `render-clips.mjs`, `focus.mjs`, `frame-shots.mjs`, `plan.mjs`, `sfx.mjs`, `cast.mjs`, `episode.mjs` |
| 3 | **Limite globale de Chrome sur la machine** : sémaphore par fichiers dans `~/.cache/cozyclay/slots/` (N = 2 par défaut, `COZYCLAY_MAX_CHROME`), pris dans `openHeadlessStudio`. Il attend au lieu de saturer la mémoire | Plafonne la mémoire (~1 Go par slot) | Faible | P2 | `bin/video-studio/headless-studio.mjs` (102-121), `process-guard.mjs` |
| 4 | **Délais sur les sous-processus** : `timeout` sur chaque `execFileSync` ; passer ffmpeg du master et des clips en `spawn` asynchrone suivi par `trackChildProcess` | Plus de serveur figé sans fin, annulation possible | Moyen | P1 (délais) / P2 (async) | `master.mjs`, `clip-frames.mjs`, `sfx-mix.mjs`, `board.mjs`, `vroid.mjs`, `mcp/video-studio-check.mjs`, `color-fade.mjs`, `motiongrid.mjs` |
| 5 | **Rattrapage des orphelins** : fichier PID dans le profil Chrome et au démarrage du serveur, tuer les groupes `cozyclay-video-chrome-*` dont le parent est mort ; `signal` dans `motiongrid` | Récupère la mémoire après un plantage dur | Faible | P1 | `headless-studio.mjs`, `process-guard.mjs`, `motiongrid.mjs:115`, `mcp/server.mjs:64` |
| 6 | **Compilation lowvis dans un `worker_thread`** (ou processus enfant) avec délai | `video_animate_shot` annulable, progression visible ; ouvre la porte aux essais en parallèle | Moyen | P2 | `bin/video-studio/motion-shots.mjs`, `src/lowvis/pi/compile-tool.mjs` (point d'entrée seulement) |
| 7 | **Bornes sur les caches** : LRU sur `graphs` et `measured`, ou vidage en fin d'outil | Mémoire stable sur les longues sessions | Faible | P1 | `bin/video-studio/motion-shapes.mjs:14-15` |
| 8 | **Hub live par agent** : port libre ou `COZYCLAY_LIVE_PORT` propre à chacun, fichier d'adresse écrit de façon atomique et par port | Les outils live ne se croisent plus | Faible | P2 | `mcp/server.mjs:166-190`, `bin/live-endpoint.mjs:31` |
| 9 | **File locale pour VRoid et quota Modal** : sémaphore fichier (1 génération VRoid à la fois, N rendus Modal) | Évite les délais en cascade | Faible | P1 | `bin/video-studio/vroid.mjs`, `render-remote.mjs` |
| 10 | Serveur MCP partagé avec file | Mémoire divisée par N | **Élevé**, et le modèle stdio par agent l'empêche | P3 — **à ne pas faire** | — |

Ordre conseillé : 1, 2, 3, puis 4 et 5. Le serveur unique (10) n'est pas nécessaire : avec 3 et 7, garder un serveur par agent suffit.

## 6. Non vérifié

- Aucune mesure réelle de mémoire : pas de processus actif, pas de rendu. Les chiffres du §3 sont des estimations.
- Le lien entre l'échec « No CozyClay Studio built » et la mise à jour concurrente du runtime est **déduit du code**, pas reproduit. L'autre cause possible : un runtime construit sans `dist/`.
- L'atomicité de `stitchSceneMotions` dans un seul processus (y a-t-il un `await` entre la lecture et l'écriture ?) n'a pas été lue ligne à ligne.
- Le projet sans appel d'outil dans son journal : pas analysé. Hypothèse : un `rootDir` différent, donc un journal écrit ailleurs.
- Les durées internes de lowvis (`buildMs` / `renderMs`) dans les journaux : non lues.
- `src/lowvis/` n'a été lu que partiellement pour les caches de module.
- Le quota Modal réel du compte et le comportement de `max_containers` entre deux apps éphémères : non vérifiés.
- Le comportement des clients (Claude Code, Codex) face à un appel MCP long, et leur délai d'abandon : non vérifié.
