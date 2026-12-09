# Plan 2D (vue de dessus) côté MCP — proposition (2026-12-09)

Palier : P2 (nouvel outil MCP, listes d'outils figées dans les tests). Rien n'est codé : décision de Pulsy attendue.

## Ce qui existe déjà

- **`src/plan-diagram.js`** (186 lignes, déjà testé par `test/verify-plan-diagram.mjs`) : la vue de dessus du Studio.
  Code **pur** (pas de rendu 3D, pas de navigateur). Il calcule :
  - l'emprise au sol de chaque meuble ou objet, avec son nom ;
  - chaque personnage (position, direction du regard) ;
  - la caméra de chaque plan avec son champ de vision (S1, S2…) ;
  - la **ligne d'action** entre deux personnages et le côté où se trouve la caméra (règle des 180°) ;
  - les obstacles entre la caméra et le sujet.
- Le Studio l'envoie en image (`capture_plan_png`) à son agent sur les demandes de mise en place, une fois par scène.
  D'après `bin/agent/studio-review.mjs`, l'image seule n'a mené à **aucune correction en 12 tours** : un modèle regarde une
  image mais corrige rarement d'après elle.
- **Côté MCP : rien.** L'agent MCP place tout par coordonnées, à l'aveugle. Il n'a que les images de contrôle
  (`video_stills`) et les messages de refus.

## Ce que les 4 épisodes montrent

| Problème vu | Un plan 2D aurait aidé ? |
|---|---|
| Plan S17 : 10 essais de caméra bloqués par un mur, un bouquet, un tableau | oui : on voit la caméra, le mur, l'objet. Le lot C (recherche automatique d'une vue dégagée) règle déjà l'essentiel |
| Personnages laissés au centre de la pièce (0jjs) | oui, d'un coup d'œil |
| Corps dans un meuble (S01, S15, S18) | un peu : l'emprise des meubles se voit. Le moteur le mesure déjà mieux |
| Objets qui flottent loin de la main | **non** : trop petit à l'échelle d'une pièce. Les lots A et B s'en occupent |
| Règle des 180° (caméra qui passe de l'autre côté de la ligne entre deux personnages qui se parlent) | **oui, et rien ne le contrôle aujourd'hui côté MCP** |

## Proposition, par ordre d'intérêt

### 1. Contrôle des 180° dans `video_check_shots` (le plus rentable)
Réutiliser `sideOfAxis` / `axisSubjects` (`src/studio-geometry-facts.js`) : pour deux plans qui se suivent dans le même
décor avec les mêmes deux personnages, si la caméra change de côté de la ligne d'action → **note** (pas un blocage :
franchir la ligne peut être voulu). Le texte dit quel plan, quel côté, et comment revenir du bon côté.
Ne force jamais le même angle : la variété des plans reste la règle (on change de taille, de vue, de hauteur, du même côté).
Coût : petit, 1 nouveau fichier + test. Aucun nouvel outil.

### 2. Outil `video_set_plan { slug, set, shot? }` : le plan en texte + image
- **Texte** (ce que l'agent utilise vraiment) : liste courte des éléments avec position et distances utiles
  (« Théo à 0,4 m du casier, regarde vers la porte »), caméras par plan avec côté de la ligne, obstacles.
- **Image** : la vue de dessus de `plan-diagram.js`, dessinée sans navigateur. Il faut un petit dessinateur (traits, polygones,
  cercles, numéros) qui écrit un PNG ; le PNG est déjà écrit par `src/lowvis/pi/render.mjs`. Les noms longs passent dans une
  légende texte, l'image porte des numéros.
- Il faut un adaptateur : passer de `project.cclayproject` à l'état que `planDiagramLayout` attend.
- Coût : moyen (environ 300 lignes + tests). Nouvel outil MCP : listes d'outils figées à mettre à jour (`p6`,
  `verify-live`, `verify-tool-annotations`, `verify-tool-handlers`, `turn-telemetry.mjs`), consigne d'usage dans
  `manual.mjs` et `SKILL.md`.

### 3. Faits de placement dans les réponses existantes (sans nouvel outil)
Ajouter 2-3 lignes de faits du plan dans les réponses de `video_dress_set` et `video_shot_scene` : personnage à l'origine,
personnage à moins de 30 cm d'un meuble, caméra derrière un mur. Coût : petit.

## Recommandation
Faire **1 et 3** maintenant (petits, mesurables, ils corrigent des défauts réels). Faire **2** seulement si, après un nouvel
épisode, les erreurs de placement restent fréquentes : l'expérience du Studio montre que l'image seule change peu de chose,
le texte et les contrôles changent davantage.
