# CozyClay — c'est quoi

Sources lues : `README.md` (début), `package.json`, `CLAUDE.md`, liste de `src/` et `docs/`, 5 derniers commits. Le reste n'a pas été lu.

## En une phrase

Logiciel de **prévisualisation 3D (previs)** open source, dans le navigateur : on bloque une scène en 3D (personnages, poses, caméra, coupes), puis on exporte une référence qu'un modèle de vidéo IA (ex. Seedance) suit pour générer le plan.

## Pourquoi

Une prise vidéo IA coûte de l'argent et un prompt texte ne décrit pas une scène entière. On fixe donc le cadrage, les mouvements et le montage en 3D **avant** de payer la génération.

## Fiche

| | |
|---|---|
| Paquet | `cozyclay` v3.3.7 (npm), licence AGPL-3.0 |
| Dépôt amont | `HaD0Yun/CozyClay` — site cozyclay.org |
| Stack | React (JSX) + Vite, 3D WebGL, Node ≥ 22.19, un module Rust → WASM (`native/pose-rs`) |
| Trunk | `main` ; branche courante : `feat/video-studio` |
| Règles du dépôt | `CLAUDE.md` rédigé en coréen (PR vers `main`, tests, lint à cliquet) |

## Ce qu'il contient

- **Éditeur 3D** (`src/`) : scène, objets, personnages et rigs, poses, caméras (rail, dolly, grue), plans et coupes, timeline, storyboard, éclairage/HDR, sculpture de formes (`sculpt-*`).
- **Agent Studio** (`src/studio-agent-*`) : on décrit la scène en texte, l'agent la construit.
- **Mouvement** : outil `motion` — un second modèle écrit la spec, un moteur déterministe (`src/lowvis/`) produit le clip. Ancien compilateur : `src/motion3/`.
- **Export** : pack de référence pour modèle vidéo (`ai-reference-*`), MP4, OTIO, caméra USD.
- **Serveur MCP** (`mcp/`) et CLI (`bin/`, `cclay live`) : pilotage par des agents externes.
- **Qualité** : `npm test` (build + `tools/run-tests.mjs`), `npm run lint` (knip, plafond 250 lignes par fichier, ESLint) avec lignes de base dans `tools/*-baseline.json`.

## Branche courante `feat/video-studio`

D'après les messages de commit : un « video studio » qui rend des clips par plan — rendu par défaut sur Modal (GPU distants, 10 max ; `COZYCLAY_RENDER=local` pour rendre sur ce poste), contrôle de ce que voit chaque caméra (murs, vide), luminosité de l'image, sortie 2k/4k. Code de la branche non lu.

## Écart avec le projet de base (mesuré le 2026-12-07)

Oui. Ce dépôt est un **fork** (`origin` = `pulsybkr/CozyClay`, pas de remote vers l'amont `HaD0Yun/CozyClay`). Comparaison `main` → `feat/video-studio` :

- **35 commits** d'avance, 0 de retard (auteur `azy`, du 2026-12-04 au 2026-12-06).
- **157 fichiers, +14 683 / −71 lignes** : presque uniquement de l'ajout, l'existant est très peu modifié.
- Répartition des fichiers touchés : `bin/video-studio/` 43 %, `src/` 19 %, `test/` 11 %, `bin/agent/` 8 % (+ 5 % `asset-library/`), `mcp/` 7 %.

Ce qui a été ajouté, d'après les messages de commit (code non lu) :

1. **Moteur lowvis pour les clients MCP** (manuel, scène, compilation, installation).
2. **Bibliothèques d'assets 3D** pour l'agent : Polyfork, Poly Pizza, vignettes, import de kits.
3. **Video Studio** — le gros morceau : une chaîne qui fabrique une **vidéo complète** (épisode), plus seulement une référence de plan :
   - contrat d'épisode, planification calée sur les mots de la voix (client voix sur `:8005`), formats 9:16 / 16:9, vidéos longues 5-15 min découpées en actes ;
   - décors multi-scènes, plans B-roll/inserts, décors en plein air, personnages VRoid/VRM avec expressions et clignements ;
   - rendu 3D des clips sur GPU, en local ou sur **Modal** (défaut), sortie 2k/4k ;
   - son : bibliothèque SFX, génération SFX ElevenLabs, ambiances, master à −14 LUFS, sous-titres ASS ;
   - habillage : éléments à l'écran (titres, jauges…), transitions, étalonnage, particules ;
   - « réalisateur » avec étapes à valider et contrôles (cadrage, lumière, montage) ;
   - panneau WebUI épisode/MP4, outils pour l'agent Studio, routes HTTP, skill `cozyclay-video`.

Non vérifié : si le `main` local est lui-même identique à l'amont `HaD0Yun/CozyClay` (aucun remote amont configuré). Autres branches du fork non comparées : `feat/mcp-lowvis-motion`, `feat/studio-3d-assets`, `feat/vrm-studio`.

## Vocabulaire

- **Previs** : maquette 3D d'un plan avant tournage ou génération.
- **Bloquer (blocking)** : placer acteurs et caméra dans l'espace.
- **MCP** : protocole qui expose des outils à un agent IA.
- **Cliquet (ratchet)** : le lint interdit d'augmenter le nombre de défauts existants.

## À noter

- Pas de `docs/context-state.md` ni de mémoire projet ici : rien à charger au démarrage.
- Ce fichier est non suivi par git (`docs/notes/` n'est pas ignoré dans ce dépôt) : ne pas le commiter.
