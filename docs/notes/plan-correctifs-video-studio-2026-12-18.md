# Plan des correctifs Video Studio — 18/12/2026

Palier : P2 (plusieurs couches, plus de 3 fichiers). Validé par Pulsy le 18/12 (« oui je suis
d'accord pour faire les 3 ») : les bugs, les deux améliorations, le push des notes.
Source : `docs/notes/ce-qu-il-faut-changer-ecriture-et-cozyclay-2026-12-18.md`, section 3.

## Lots (trois agents en parallèle, fichiers disjoints)

| Lot | Points | Zone |
|---|---|---|
| A | 3.1 (a) refus d'une spec identique à la précédente refusée ; (b) direction et distance pour `inside` ; (c) conseil `sit {on:id}` selon la posture | `bin/video-studio/motion-gate.mjs` et voisins du gate de mouvement, `mcp/video-studio-motion.mjs` |
| B | 3.2 `video_job_status` : `waitS` et `retryAfterS` ; 3.4 storyboard : paramètre `page`, « page 1/N » ; 3.5 texte des pages graphiques sur la vignette du storyboard | `mcp/video-studio-render.mjs` (job status), `mcp/video-studio.mjs` et `bin/agent/video-studio-tools.mjs` (storyboard), `bin/video-studio/board.mjs`, gestion des jobs |
| C | 3.3 gain par défaut des sons ponctuels ; 3.6 écran sans texte lisible refusé, texte d'écran qui ressemble à une consigne signalé, balises retirées des textes à l'écran ; 3.7 figurants en blocs dans `CHECKS_OPEN` ; 3.8 tenue sans haut ni robe refusée | `bin/video-studio/sfx*.mjs`, `overlay-cues.mjs`, barrière avant rendu, `cast.mjs` |
| Contrôleur | Section 4 (consignes) dans `video_manual` et le skill, après les lots ; revue des diffs ; tests ciblés ; commit | manuel, skill |

## Règles communes
- Pas de suite complète : tests choisis par `git diff --name-only | node tools/select-tests.mjs`, plus un test neuf par correctif (il échoue sans le correctif).
- `npm run lint` doit rester vert (knip, 250 lignes, eslint) ; jamais monter un baseline pour passer.
- Aucune commande git, aucun appel payant, aucun épisode réel modifié.

## Suivi (18/12, fin)

**Fait**
- Lot A : `bin/video-studio/motion-gate.mjs`, `motion-inside.mjs` (nouveau), `motion-refused.mjs`,
  `motion-shots.mjs`, `mcp/video-studio-motion.mjs` ; tests `test/verify-video-studio-p110.mjs`
  (nouveau), `p26` adapté (il renvoyait exactement une spec refusée, il attend maintenant
  `repeated: true`).
- Lot B : `bin/video-studio/jobs.mjs`, `board.mjs`, `board-text.mjs` (nouveau),
  `mcp/video-studio-render.mjs`, `mcp/video-studio.mjs`, `bin/agent/video-studio-tools.mjs` ; tests
  `p73` (cas ajoutés), `p111` (nouveau, renommé depuis `board-pages` pour que `run-tests` le classe).
- Lot C : `bin/video-studio/sfx-mix.mjs` (atténuation des sons ponctuels sous la voix : −3 → −6 dB),
  `overlay-cues.mjs`, `overlay-brands.mjs`, `overlay-advice.mjs` (nouveau), `plan.mjs`,
  `render-gate.mjs`, `gate-mannequins.mjs` (nouveau), `cast.mjs` ; tests `p15`, `p17`, `p54`, `p95`
  (cas ajoutés ; trois fixtures de `p54` ont reçu un texte : elles testaient le zoom).
- Contrôleur : consignes dans `bin/video-studio/manual.mjs` et
  `plugins/cozyclay/skills/cozyclay-video/SKILL.md` (refus, chaise, `video_plan` après cadrage,
  mannequins, objet clé, sons, `waitS`).

**Validation** (lancée par le contrôleur)
- Lint CI : `check-loc` 69/69, 0 violation ; `check-knip` 40/40, 0 nouveau ; `check-eslint` 294/294,
  0 régression.
- `select-tests` : 426 sur 898 choisis pour la CI ; ici les 103 du Video Studio : **95 passent**,
  dont p110, p111, p15, p17, p26, p54, p73, p95, `verify-vroid-cast`, `mcp/verify-tool-annotations`.
- 8 échecs, **tous reproduits à l'identique sur HEAD** (worktree temporaire, retiré) : p2, p3, p6,
  p69 (Pillow absent du poste), p5, p11 (ffmpeg sans libass), p55 (pas de Chrome), p50 (délai du
  verrou d'épisode).
- Mutation (faite par les agents, correctif retiré un par un) : chaque test neuf échoue sans son
  correctif.
- Non exécuté : `video_mixcheck` sur un vrai épisode (la marge de 6 dB est mesurée sur un mixage
  synthétique) ; un vrai épisode avec les nouveaux refus.

**À surveiller**
- Une spec refusée n'est plus recompilée à l'identique : si le moteur change entre deux essais, il faut
  modifier un peu la spec pour la relancer.
- `bin/video-studio/motion-shots.mjs` est à 249 lignes sur 250.
- La machine Linux doit récupérer la branche pour profiter des correctifs.

**Commit proposé** : `fix(video-studio): refus répétés et conseil de sortie pour video_animate_shot,
attente serveur de video_job_status, pages et textes du storyboard, mixage, écrans vides, figurants
en blocs et tenues sans haut`

## Ajout : consignes visuelles et fin par défaut (18/12, validé par Pulsy)
- `bin/video-studio/manual.mjs` (liste `faces`, règle « une phrase forte, un visage qui change »,
  premier plan, flash-back, un seul fx, plan tenu à la fin) et le skill ;
  `bin/video-studio/episode.mjs` : `DEFAULT_TAIL_SEC` 0,8 → 1,5 s (nouveaux épisodes seulement) ;
  `test/verify-video-studio-p1.mjs` adapté.
- Validation : 100 tests Video Studio choisis, 92 passent (dont p1) ; les 8 mêmes échecs d'environnement
  que plus haut. `check-loc` et `check-eslint` sans régression.
