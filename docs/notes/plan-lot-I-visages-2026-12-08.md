# Lot I — Visages : plan

**Palier** P2 (rendu visible, plusieurs couches : données du projet, Studio, MCP). **Validation Pulsy requise avant code.**
Date : 2026-12-08. Le lot H (rythme) est écarté par Pulsy ; du bloc 3 il ne reste que ce lot.

## But

Des visages vivants sur les plans rapprochés : ils clignent, la bouche bouge quand ils parlent, l'expression est en place dès la première image du plan, le regard va quelque part.

## Ce que j'ai vérifié dans le code

| Fait | Où |
|---|---|
| Une expression est toujours écrite avec un poids de 1 | `bin/video-studio/cast-skins.mjs:42` (`facesFor`) |
| À ce poids, la règle du fichier du personnage coupe le clignement (`block` → 0, `blend` → × (1 − poids) = 0) | `src/vrm-face.js`, `faceWeights` |
| La clé d'expression tombe sur la première image du plan et le fondu dure 6 images **après** : le visage change pendant le plan | `TRANSITION = 6`, même fonction |
| Les formes de bouche ne sont dans aucune liste et rien ne lit les mots | `FACES` de `cast-skins.mjs` ; `words.json` existe dans chaque épisode |
| Les expressions sont posées par `applyCastSkins`, appelé par le réalisateur **et** par l'outil MCP `video_cast` | `bin/agent/video-director-routes.mjs:67`, `mcp/video-studio-check.mjs:93` |
| Le visage est dessiné à un seul endroit | `src/vroid-skin.jsx:66` |

Conséquence utile : ce qui est écrit par `applyCastSkins` et dessiné par `vrm-face.js` vaut pour le réalisateur comme par MCP, sans double travail.

## Les quatre corrections

| # | Correction | Comment | Fichiers |
|---|---|---|---|
| I1 | **Le clignement revient** | Une expression ne retient le clignement que si elle ferme vraiment les yeux (elle agit sur les mêmes formes que le clignement) ; sinon le personnage cligne normalement, quel que soit le poids | `src/vrm-face.js` |
| I2 | **L'expression est en place à la coupe** | La première expression d'un plan est posée d'un coup à sa première image ; le fondu ne sert qu'aux changements à l'intérieur d'un plan | `bin/video-studio/cast-skins.mjs`, `src/vrm-face.js`, `src/character-skin.js` |
| I3 | **La bouche suit les mots** | `applyCastSkins` lit `words.json`, trouve qui parle dans chaque plan et écrit une piste de bouche (ouverture et forme par mot, bouche fermée dans les silences) ; `vrm-face.js` la dessine par-dessus l'expression | les trois fichiers ci-dessus, `src/vroid-skin.jsx` |
| I4 | **Le regard** | D'abord une étude : le fichier des personnages permet-il d'orienter les yeux, et sait-on vers qui ? Code seulement si la réponse est oui | à établir |

## Changement de plan après vérification (2026-12-08, avant tout code)

L'hypothèse « le plan dit qui parle » est **fausse**. Vérifié sur quatre épisodes (`nr8`, `ep-767`, `afno`, `vroid-e2e`) : la voix est un narrateur unique en voix off (`words.json` : un seul tableau de mots pour tout l'épisode) et aucun champ du plan ne nomme un locuteur. Faire bouger la bouche du personnage à l'écran sur ces mots lui ferait « dire » le texte du narrateur.

Donc :
- **Lancé** : I1 (clignement) et I2 (expression en place à la coupe), un sous-agent Opus.
- **Lancé, lecture seule** : étude du regard (I4) et de la bouche (I3) — ce que les fichiers des personnages permettent, et dans quels cas une bouche qui bouge serait juste.
- **I3 (bouche) n'est pas codé** tant que Pulsy n'a pas tranché : c'est une décision de produit.

## Découpage

- **Vague 1, un sous-agent Opus** : I1, I2, I3. Un seul agent, parce que les trois touchent `src/vrm-face.js`.
- **En parallèle, un sous-agent en lecture seule** : étude de I4 (rien n'est modifié). Je te fais signe avec sa conclusion avant tout code sur le regard.
- Moi : relecture des diffs, tests ciblés, mutations, lint. Pas de suite complète.

## Hypothèses

- Le plan (`timeline.json`) dit qui parle dans chaque plan, ou cela se déduit du texte. **À vérifier en premier par le sous-agent** ; sinon I3 s'arrête et je te le dis.
- Les personnages VRoid ont tous les cinq formes de bouche (`aa`, `ih`, `ou`, `ee`, `oh`). Vu dans l'audit sur un fichier, à confirmer.

## Choix assumés

- **Bouche approximative**, pas de synchronisation labiale : elle s'ouvre et se ferme sur chaque mot, avec une forme tirée des voyelles du mot.
- **Bouche activée par défaut**, avec un réglage par épisode pour la couper, au cas où elle gêne sur un très gros plan.
- **Épisodes existants** : rien ne change tant que `video_cast` ou le réalisateur ne repasse pas dessus ; ensuite il faut rendre les clips à nouveau pour voir le résultat.

## Risques

- Une bouche qui bouge mal se voit plus qu'une bouche fermée. D'où le réglage pour la couper, et une amplitude volontairement modeste.
- Une expression qui ouvre déjà la bouche (rire, surprise) plus la piste de bouche : l'ouverture est plafonnée.
- Le Studio valide les champs d'un personnage : un nouveau champ mal déclaré serait effacé à la sauvegarde. Un test doit prouver qu'il survit à un aller-retour.

## Preuves prévues

- Tests : clignement présent avec une expression à poids 1, absent seulement si l'expression ferme les yeux ; expression pleine à la première image du plan ; bouche ouverte pendant un mot, fermée dans un silence, absente chez celui qui ne parle pas ; le champ de bouche survit à la sauvegarde du Studio ; chaque test prouvé par mutation.
- Chiffres sur `nr8` : nombre de clignements par personnage sur l'épisode, avant et après ; part des images où la bouche est ouverte, comparée à la part de parole.
- **À l'œil, par toi** : c'est la seule vraie validation. Un nouveau rendu de deux ou trois plans rapprochés suffit.

## Questions

1. Je lance la vague 1 (I1, I2, I3) et l'étude du regard ?
2. Bouche activée par défaut, d'accord ?

## Vocabulaire

- **Poids d'une expression** : de 0 à 1, à quel point le visage la prend.
- **Forme de bouche** : déformation du visage prévue dans le fichier du personnage pour un son (`aa` = « a », `ou` = « ou »…).
- **Piste de bouche** : liste « à telle image, telle forme, telle ouverture », écrite dans le projet.

## Étude du regard et de la bouche (sous-agent en lecture seule, 2026-12-08)

Faits tirés de 4 fichiers de personnages (`claire`, `noe`, `seth`, `gardien`) et de 4 épisodes. Non recontrôlés par moi ligne à ligne, sauf mention.

### Regard — faisable

- Les personnages ont bien des os pour les yeux (`J_Adj_L_FaceEye`, `J_Adj_R_FaceEye`), et le fichier prévoit un regard par os, limité à 10° de rotation de l'œil.
- Ils n'ont pas d'expressions de regard (`lookLeft`…) : le regard ne peut pas passer par le mécanisme des expressions.
- Le rendu garde ces os et les remet au repos à chaque image. L'endroit où écrire le regard existe déjà : `src/vroid-skin.jsx`, entre le dessin du visage et la mise à jour des matrices (lignes 66-67).
- La tête, elle, tourne déjà : le moteur de mouvement a une notion de regard (`pose.look`). Dans `ep-767`, 21 clips sur 45 l'utilisent, toujours vers un point fixe, jamais vers un personnage.
- Rien dans le plan ne dit qui regarde quoi (le champ `look` d'un segment est un filtre de couleur, pas un regard).

**Proposition** : regard automatique vers l'autre personnage de la scène quand il y en a un, plafonné à 10° ; sinon rien de changé. Sans nouveau champ dans le plan. Taille : petite à moyenne (`src/vrm-face.js`, `src/vroid-skin.jsx`).

**Non établi** : le sens exact de l'axe des yeux (à régler sur un essai visuel) ; si la caméra est déjà placée au moment du calcul à l'export.

**Risques** : yeux qui louchent sur une cible proche ; effet discret (10°) ; ne jamais viser la caméra par défaut.

### Bouche — pas sur le texte du narrateur

- Confirmé : une seule voix par épisode, un narrateur ; aucune notion de locuteur dans le code ni dans le plan.
- Style des textes : `nr8` à la troisième personne, sans réplique ; `ep-767` et `afno` à la première personne (« je ») avec quelques répliques entre guillemets (10,6 % et 3,9 % du texte) ; `vroid-e2e` à la deuxième personne (5,2 %).
- Les cinq formes de bouche existent dans les 4 fichiers.
- La voix du narrateur n'est pas celle du personnage (dans `ep-767`, une voix féminine dit les répliques du père).

**Proposition** : une bouche qui bouge seulement pour un personnage à qui le plan attribue des mots (champ optionnel `says` rempli par l'agent à partir des guillemets). Taille : moyenne. **À faire plus tard, ou pas du tout** : décision de Pulsy.

**À ne pas faire** : bouger la bouche d'un personnage sur tout le texte du narrateur.

## Résultats — clignement et expression à la coupe (2026-12-08)

### Clignement (`src/vrm-face.js`)

- Le critère simple (une expression partage les formes du clignement) ne s'applique jamais : dans les 6 fichiers réels, aucune expression ne les partage. Le sous-agent mesure donc, sur la géométrie du visage, la part de la fermeture des paupières que chaque expression fait déjà (`lids`, calculée une fois par fichier dans `bindFace`, 54 à 136 ms).
- Règle finale dans `faceWeights` :
  - expression en `block` qui ferme vraiment les yeux (part ≥ 0,3 : `happy`, `laughing`, `cat_smile`, `star_eyes`, `relaxed`) → pas de clignement ;
  - toutes les autres → clignement réduit de ce que l'expression ferme déjà : `1 − part × poids`. `sad` cligne à 0,66, `angry` à 0,76, `surprised` à 1 ;
  - visage non mesuré → ancien comportement.
- Parts mesurées : `happy` 0,59 · `relaxed` 0,46 · `sad` 0,34 · `angry` 0,24 · `smug` 0,18 · `surprised` −0,23.

### Expression à la coupe (`cast-skins.mjs`, `character-skin.js`, `vrm-face.js`)

- La première expression d'un plan porte `cut: true` : elle est à plein poids dès la première image. Les étapes suivantes du même plan gardent le fondu de 6 images. Un projet ancien sans cette marque garde le fondu.
- **Défaut trouvé en plus** : un plan sans expression gardait celle du plan précédent (dans `nr8` : la tristesse de Seth sur S8 ; `excited` et `happy` sur S6). Il reçoit maintenant une clé `neutral` posée à la coupe.

### Clignements sur `nr8ztv7qdv8` (mesure du sous-agent, non refaite par moi)

| Personnage | Décor | Avant | Après | Maximum sans aucune expression |
|---|---|---|---|---|
| Seth | chambre | 0 | 1 | 1 |
| Seth | atelier | 1 | 3 | 3 |
| Créateur | atelier | 2 | 3 | 4 |
| Gardien | sanctuaire | 1 | 3 | 4 |

### Simulation reviewer

- « Deux expressions combinées peuvent dépasser un peu la fermeture complète » (`sad+determined` : 1,03) → connu, 3 % ; à juger à l'œil.
- « Un clignement sur `heart_eyes` ou `spiral_eyes` laisse les calques visibles » → connu, à juger à l'œil.
- « Les épisodes existants changent-ils ? » → le clignement change dès le prochain rendu ; la marque de coupe et le retour au neutre demandent que `video_cast` ou le réalisateur repasse sur l'épisode.

## Fin de tâche (partie clignement et coupe)

**Palier** P2.
**Fait** : `src/vrm-face.js`, `src/character-skin.js`, `bin/video-studio/cast-skins.mjs`, `test/verify-vroid-cast.mjs`.
**Commit proposé** (non fait) : `fix(video-studio): figures blink again under an expression, a shot's face is in place at the cut, no face left over from the shot before`
**Validation** (relancée par moi après le dernier retour) :
- 8 tests ciblés → 8 verts (`verify-vroid-cast`, `p13`, `p17`, `p18`, `p19`, `verify-video-director`, `verify-video-director-gates`, `mcp/verify-tool-annotations`).
- `check-loc` 69/69, 0 violation · `check-knip` 40, 0 nouveau · `check-eslint` 295 (référence 298), 0 régression.
- Mutations (sous-agent) : 9 sur 9 puis 8 sur 8 détectées.
- Assertions existantes modifiées : 1, dans `verify-vroid-cast.mjs` (les clés attendues portent maintenant `cut` et la clé `neutral`), en égalité stricte.
**Non exécuté** : suite complète ; aucun rendu réel — **rien n'a été vu**.
**À surveiller** : validation à l'œil par Pulsy sur des plans rapprochés (demi-clignement sur `sad` et `angry`, coupe sur S4 et S5, retour au neutre sur S6 et S8).
**En attente de décision** : regard automatique vers l'autre personnage ; bouche sur les seules répliques.

## Décisions de Pulsy (2026-12-08)

- **Commit** de la partie clignement et coupe : fait à sa demande.
- **Regard** : « pas besoin ». Écarté, à ne pas reproposer.
- **Bouche sur les répliques entre guillemets** : à faire, avec le prochain lot.

## Résultats — bouche sur les répliques (2026-12-08)

**Palier** P2. Décision de Pulsy : la bouche ne bouge que sur les répliques entre guillemets, jamais sur le texte du narrateur.

### Ce qui est en place

- **Champ `says` dans le plan** : `shots[].says = { "<nom>": "réplique" }` (ou un tableau de répliques). `bin/video-studio/plan.mjs` le conserve comme `faces`.
- **Recherche de la réplique** : uniquement dans les mots des segments du plan, sans tenir compte de la casse, des accents ni de la ponctuation.
- **Contrôle** `sayIssues` (`cast-skins.mjs`) : réplique introuvable dans les mots du plan, nom qui n'est pas un personnage du plan, réplique sur des images qu'un autre segment du même plan montre aussi. Branché à la porte du réalisateur ; par MCP, `video_cast` renvoie ces phrases dans `says`.
- **Piste de bouche** : `character.mouth = [{ frame, shape, weight }]`, écrite par `applyCastSkins`, donc par le réalisateur et par `video_cast`. `episode.json` avec `mouth: false` coupe toutes les bouches.
- **Formes** : première voyelle du mot, plus la dernière si elle diffère et si le mot dure au moins 4 images ; ouverture 0,65 ; bouche à moitié refermée entre deux mots collés, fermée dans un silence et à la fin de la réplique ; fondu de 2 images.
- **Dessin** : nouveau `src/vrm-mouth.js`, appelé par `faceWeights` ; la piste survit à une sauvegarde du Studio (`mouthOf`, `src/scenes.js`).
- **Ajouté par moi** : `src/App.jsx:4550`, la propriété `mouth={view.entry.mouth}` sur la ligne existante (le sous-agent n'avait pas ce fichier). Sans elle, rien ne bougeait à l'écran.

### Limite importante : une expression qui ouvre déjà la bouche la fige

Mesuré sur un vrai personnage : `happy`, `sad`, `excited`, `gloom`, `crying` ouvrent déjà la bouche autant qu'un « a », et `surprised`, `shocked`, `laughing` la tiennent par règle du fichier. Sous ces expressions, la bouche ne bouge pas. Elle bouge en entier sous `smug`, `shy`, `determined`, `thinking`, `relaxed`, et en partie sous `nervous`, `skeptical`, `angry`. La consigne dit donc à l'agent de préférer une expression bouche fermée sur un plan de réplique.

### Mesure sur `ep-767` (copie, deux répliques ajoutées à la main)

| Plan | Réplique | Bouche ouverte |
|---|---|---|
| S4 | 20 images | 19 images |
| S11 | 48 images | 49 images |

27 clés de bouche pour le personnage qui parle, aucune pour les autres.

### Validation (relancée par moi)

- 15 tests ciblés → 15 verts (`verify-vroid-cast`, `p1`, `p2`, `p3`, `p8`, `p9`, `p11`, `p13`, `p14`, `p15`, `p17`, `p21`, les trois `verify-video-director*`).
- Mutations (sous-agent) : 27 détectées sur 28 ; la 28e ne change aucun résultat.
- Non-régression chiffrée (sous-agent) : sans piste de bouche, 7 200 appels donnent exactement les mêmes poids qu'avant.
- Assertion existante modifiée : 1 jeu de données de `verify-vroid-cast.mjs` (un segment ajouté pour tester la porte).
- Lint complet : à relancer après la seconde vague du journal.
- **Non exécuté** : aucun rendu réel — **rien n'a été vu**.

### Reste à faire

- La phrase du manuel MCP (`bin/video-studio/manual.mjs`) : j'attends la fin du sous-agent qui modifie ce fichier.
