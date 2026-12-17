# Lot de rattrapage après les deux épisodes d'essai

**Palier** P2. Accord de Pulsy le 2026-12-08 (« oui » à la proposition de `mesures-nouveaux-episodes-2026-12-08.md`, §5).
**Méthode** : sous-agents pour coder, je contrôle. Tests ciblés courts. Aucun commit sans demande.

| # | Correction | Sous-agent | Fichiers |
|---|---|---|---|
| R1 | Un rail quasi immobile compte comme une caméra fixe : le mouvement prévu lui est redonné au rendu. Chercher aussi pourquoi l'agent pose des rails de quelques centimètres | Opus | `bin/video-studio/move-restore.mjs`, `framing.mjs`, `director-messages.mjs` (consigne de cadrage), nouveau `test/verify-video-studio-p19.mjs` |
| R2 | Le contrôle « décor nu » ne juge que des plans larges ; seuil « trop clair » | Sonnet | `bin/agent/video-check-tool.mjs`, `bin/video-studio/check-stills.mjs`, `exposure.mjs`, `test/verify-video-studio-p14.mjs`, `p17.mjs` |
| R3 | 2 tours de correction pour le décor | Sonnet | `bin/video-studio/director.mjs`, `test/verify-video-director.mjs`, `verify-video-director-lanes.mjs`, `verify-video-director-gates.mjs` |

Hors lot : le soupçon sur la description donnée au juge (il faut de vraies images et la clé).

## Choix assumés
- R2, « trop clair » : seuil volontairement haut, pour ne signaler qu'une image nettement brûlée. Je ne veux pas recréer un contrôle qui pénalise les décors lumineux.
- R2, décor sans plan large : le décor n'est pas jugé et le contrôle le dit dans une note ; ce n'est ni un défaut ni un succès silencieux.
- R3 : un tour de plus par décor allonge la fabrication. Réglable en une ligne (`FIX_TURNS`).

## Résultats

### R1 — rails quasi immobiles (Opus, puis complété par moi)

- `bin/video-studio/move-restore.mjs` : un rail dont le tracé au sol fait moins de 10 cm (`STILL_RAIL_M = 0.1`) compte comme une caméra fixe. Son cadrage réel est recalculé (premier repère, hauteur de grue, visée, focale) puis le mouvement prévu est construit comme pour un plan en clés, en mémoire seulement.
- Restent tels quels, avec leur raison dans `skipped` : rail de 10 cm ou plus, caméra en suivi, grue qui varie, personnage visé qui se déplace de plus de 25 cm pendant le plan.
- `bin/video-studio/framing.mjs` : option `slope` (la caméra avance le long de sa ligne de visée), utile pour un insert vu du dessus. `lookAngles` exportée.
- **Cause des rails courts : une consigne du réalisateur**, pas un défaut du Studio. Trois phrases demandaient un rail :
  - `director-kinds.mjs` (`brollCameras`) : « corrige avec shot.setCameraRail { points: deux marques proches … } » ;
  - `director-kinds.mjs` (`BROLL_REVIEW`) : « recadre-le avec shot.setCameraRail » ;
  - `video-cues.mjs` (`cameraMovesMessage`) : « un seul rail par plan ».
  Les trois sont corrigées (les deux fichiers par moi, hors liste du sous-agent) : deux clés qui font le mouvement prévu, un rail seulement pour un travelling de plus d'un mètre. `director-messages.mjs` porte la nouvelle consigne `PLANNED_MOVES`.
- Vérifié par moi sur `nr8ztv7qdv8` (script hors dépôt) : redonnés S3, S4, S5, S6, S9 ; laissés S2 (rail de 12 cm, et son personnage marche 0,51 m), S1 (bouge déjà), S7 (rail de 1,94 m) ; projet d'entrée intact.

| Plan | Trajet redonné | Champ |
|---|---|---|
| S3 (`push`, plan large) | 0,71 m | 73,7° → 71,1° |
| S6 (`creep`, insert vu du dessus) | 0,07 m | 43,6° → 42,6° |

- Sur `ep-7670745188280601886` : aucun plan redonné, les caméras bougent déjà.

### R2 — contrôle du décor et image trop claire (Sonnet)

- `bin/video-studio/check-stills.mjs` : seuls les plans `EWS`, `WS`, `MWS` vont au juge de décor (2 plus larges parmi eux). Sans plan large : aucun appel au juge, `judged: false`, note « décor non jugé : aucun plan large dans ce décor (…) ».
- `bin/agent/video-check-tool.mjs` importe maintenant cette logique : plus de copie entre l'outil agent et l'outil MCP. `mcp/video-studio-check.mjs` : 3 lignes.
- `bin/video-studio/exposure.mjs` : `BURNT_LUMA = 205` (luminosité moyenne sur 255). La consigne : baisser d'abord les lampes les plus fortes, puis `exposure` vers 1,2, sans descendre `ambient` sous 0,7.
- Écart assumé : sans plan large, la luminosité reste mesurée sur les 2 plans les plus larges du décor, même serrés.

### R3 — deux tours de correction pour le décor (Sonnet)

- `bin/video-studio/director.mjs` : `FIX_TURNS = { build: 2, shoot: 2, finish: 2 }`.
- Tests adaptés en égalité stricte (un `build:*+fix` de plus par décor) ; nouveau cas 4b dans `verify-video-director-gates.mjs`.

## Simulation reviewer

- « S2 reste fixe » → vrai, volontaire : viser le point de départ d'un personnage qui marche donnerait un cadrage faux. La nouvelle consigne évite que ce rail soit posé à l'avenir.
- « Le prompt du Studio dit encore "Any other move is one shot.setCameraRail" » (`bin/agent/studio-guides.mjs:16`) → vrai, non modifié : `test/verify-camera-rail-words.mjs` fige ce texte et il sert hors vidéo. La consigne du réalisateur arrive dans le message du tour et prime. À revoir si l'agent pose encore des rails courts.
- « Par MCP, la consigne des deux clés n'existe pas » → le manuel (`video_manual`) ne parle pas de rail ; le rattrapage au rendu, lui, vaut par MCP (`render-clips.mjs`).
- « Le seuil 205 est-il le bon ? » → choix prudent, à régler sur une vraie image du sanctuaire.

## Fin de tâche

**Palier** P2.
**Fait** : `bin/video-studio/move-restore.mjs`, `framing.mjs`, `director-messages.mjs`, `director-kinds.mjs`, `video-cues.mjs`, `director.mjs`, `exposure.mjs`, `check-stills.mjs`, `bin/agent/video-check-tool.mjs`, `mcp/video-studio-check.mjs`, `test/verify-video-studio-p14.mjs`, `p17.mjs`, `p19.mjs` (nouveau), `test/verify-video-director.mjs`, `verify-video-director-lanes.mjs`, `verify-video-director-gates.mjs`.
**Commit proposé** (non fait) : `fix(video-studio): still rails get their planned move back, decor judged on wide shots only, burnt-out pictures flagged, two fix turns for the build`
**Validation** (relancée par moi après les trois retours) :
- 16 tests ciblés → 16 verts (`p7`, `p9`, `p11` à `p19`, les trois `verify-video-director*`, `verify-camera-rail-words`, `mcp/verify-tool-annotations`).
- `check-loc` : 69 fichiers au-dessus de 250 (référence 69), 0 violation. `check-knip` : 40, 0 nouveau. `check-eslint` : 295 (référence 298), 0 régression.
- Mutations : R1 16 sur 16 détectées (sous-agent) + 1 par moi (ancienne consigne des plans de coupe remise → `p19` rouge) ; R2 6 sur 6 ; R3 les trois tests rouges sans `build`.
- Assertions existantes retirées : 2, dans `verify-video-director-lanes.mjs`, remplacées par leur version à jour en égalité stricte.
**Non exécuté** : suite complète (774 tests) ; aucune vraie fabrication de vidéo, aucun appel au juge réel.
**À surveiller** : S3 et S6 après un vrai rendu ; le seuil « trop clair » ; un tour de plus par décor allonge la fabrication ; `git worktree prune` lancé pour retirer la référence à ma copie temporaire de `main`, disparue du disque.

## Vocabulaire

- **Rail** : mode de caméra du Studio où la caméra suit un trajet tracé au sol.
- **Clés de caméra** : positions enregistrées de la caméra à des images données ; le Studio passe de l'une à l'autre.
- **Plan de coupe / insert** : plan sans personnage, sur un lieu ou un objet.
- **Mutation** : casser volontairement la correction pour vérifier que le test échoue.
