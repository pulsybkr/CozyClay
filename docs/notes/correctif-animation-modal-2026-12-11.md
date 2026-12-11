# Correctif animation sur Modal par défaut (2026-12-11)

Palier P1. Défauts 3 et 6 de `audit-deux-projets-2026-12-11.md`.

## Fait
- `bin/video-studio/motion-shots.mjs:223` : défaut = `remoteRender(env)` (Modal CPU ; `COZYCLAY_RENDER=local` garde le local). Une erreur Modal est relancée telle quelle par `compileShotOnModal` (codes `MODAL_VERSION_STALE`, `MODAL_CALL_FAILED`, message clair, aucun repli local). `modal-strict` : `remoteRenderMode` le traite comme Modal, aucun traitement spécial pour l'animation.
- `bin/video-studio/journal.mjs` (`summarizeResult`) : garde aussi `provider`, `warm`, `totalS`, `compileS` (valeurs simples).
- `test/verify-video-studio-p72.mjs` (nouveau, faux Modal, sans réseau) : défaut = Modal (provider modal-cpu, warm, totalS) ; `local` = local, 0 appel ; erreur Modal = rejet MODAL_CALL_FAILED, 1 appel, pas de repli ; le journal garde provider/warm/totalS/compileS.
- Manuel / description d'outil : aucune phrase ne dit que l'animation est locale (`manual.mjs` ligne 77 dit déjà « l'animation (CPU, max 4) » sur Modal). Rien modifié.

## Constats
- Les appelants MCP (`mcp/video-studio-motion.mjs:87`) et agent (`bin/agent/video-studio-tools.mjs:238`) passent déjà `remote: remoteRender()`, donc modal par défaut chez eux. Le défaut local ne jouait que pour les appelants sans `remote` (tests, scripts). Si dd8f2 est resté en local, la cause est donc ailleurs ou `COZYCLAY_RENDER=local` était posé dans l'environnement du serveur MCP : à vérifier côté poste.
- `video_stills` ne renvoie PAS de `provider` dans sa réponse : il est seulement dans le manifeste (`stills.mjs:154-156`, `manifest.shots[id].provider`). Non modifié (consigne). Le journal ne peut donc pas le lire pour les stills.

## Vérifications
- p72 : PASS. Mutation (ancienne ligne 223 remise) : échec `AssertionError: no COZYCLAY_RENDER -> Modal`. Ligne restaurée.
- Avec `COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9` : p72, p62, p30, p57, smoke PASS (smoke : 22 tools).
- p50 (appelle `animateEpisodeShot` sans env) : timeout verrou d'épisode 60 s ; identique sur un worktree HEAD propre (pré-existant, indépendant de ce correctif). Non investigué.
- `node tools/check-loc.mjs` : 0 violation (69 = baseline). ESLint ciblé 3 fichiers : 0.
- `node tools/check-knip.mjs` : 1 nouveau, `bin/video-studio/mix-fingerprint.mjs#stemFingerprint` : fichier d'un autre agent, pas le mien.
- Non exécuté : suite complète, appel Modal réel.

## Commit proposé
```
fix(video-studio): animation on Modal CPU by default; journal keeps provider/warm/totalS

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
```
Fichiers : bin/video-studio/motion-shots.mjs, bin/video-studio/journal.mjs, test/verify-video-studio-p72.mjs.
