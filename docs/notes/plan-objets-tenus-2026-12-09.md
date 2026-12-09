# Plan — objets tenus et cadrage bloqué (2026-12-09)

Palier : **P2** (plusieurs couches, comportement des refus et du cadrage). Accord de Pulsy : 2026-12-09 (« va s'y »).
Source : `docs/notes/analyse-nouveaux-episodes-2026-12-09.md`.
Le plan 2D côté MCP (point 5) n'est **pas** dans ce lot : Pulsy n'a pas encore répondu.

## Lots (sous-agents, fichiers disjoints)

| Lot | Agent | Fichiers | But |
|---|---|---|---|
| A — continuité | Opus | `bin/video-studio/motion-objects.mjs` (+ nouveau fichier si besoin), nouveau test | un objet tenu à la fin d'un plan reste dans la main dans les plans suivants du même décor, jusqu'au lâcher |
| B — refus et distance | Opus | `src/lowvis/pi/inside.mjs` (ou nouveau fichier voisin), `bin/video-studio/motion-gate.mjs`, `bin/video-studio/action-view.mjs`, nouveaux tests | 1) buste du porteur dispensé contre l'objet qu'il tient ; 2) `ride` sur une main refusé avec la consigne `hold` ; 3) distance objet-main mesurée sur tout le plan |
| C — cadrage | Sonnet | `bin/video-studio/frame-shots.mjs`, `bin/video-studio/shot-camera.mjs`, nouveau test | plan bloqué : l'outil essaie les vues voisines et écrit la première dégagée |

## Règles communes

- Test qui échoue avant, passe après ; mutation notée.
- Tests ciblés seulement ; ESLint ciblé ; aucun fichier > 250 lignes qui grandit (`inside.mjs` en a déjà 264 : nouvelle logique dans un fichier à part).
- Variété des plans : ne jamais forcer la même vue que le plan voisin ; garder taille et mouvement prévus.
- Pas de commit (Pulsy décide).

## Avancement

Commits (non poussés), chacun vérifié par moi (tests du lot relancés, ESLint, check-loc, check-knip, run-tests --list) :

| Commit | Lot | Preuve |
|---|---|---|
| `7a437905` | A, objet tenu suit la main à la couture | p33 : 117,44 cm → 0,00 cm ; mutation rouge |
| `d1c0a26a` | C, vue dégagée trouvée par l'outil | p34 ; p29 adapté ; mutations rouges |
| `a7d57101` | B1, buste du porteur dispensé (≤ 200 mm) | verify-inside-held ; mutations rouges |
| `c7554d4c` | B2, ride sur une main refusé | p35 ; mutation rouge |
| `ca726bbb` | B3, distance objet–paume sur tout le plan | p36 ; 4 mutations rouges |
| `3255ca74` | 2D-2, faits de placement dans video_dress_set | p38 ; 9 mutations ; 1 fait juste sur 9 décors réels |
| `dc929db1` | 2D-1, note des 180° dans video_check_shots | p37 ; 4 mutations ; 0 note sur 3 épisodes, cas injecté détecté |
| `316cce9a` | report de la prise en main au plan suivant + message utile | p39 ; 7 mutations ; cas réel S01+S02 : refusés → installés |

Rendu final (copie de ep-7707…, S01 hold + pose, S02 sans les bouquets) : bouquets dans les mains, plus de tiges dans le
visage ni d'objet en l'air. Reste vu : la pile de livres de Lina collée à la poitrine (`ride` Spine2 à 28 cm devant) flotte
devant elle sans les bras. `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-objets-tenus/apres-*`.

En attente de Pulsy : étendre les 180° au champ-contrechamp (A seul → B seul) ; contrôle d'un ride sur le corps éloigné du corps.
Non lancé : suite complète, `npm run lint` complet (p3 et p6 échouent sur ce poste faute de Pillow).
