# Audit — décors trop grands et vides (2026-12-09)

Palier : audit seul, aucun fichier suivi modifié. Pas de rendu. Mesures reprises d'un premier agent coupé avant son rapport (calcul par rayons sur les caméras réelles, sans image).

Plainte : « certains décors sont grands pour rien … ça paraît vide vu qu'on a du mal à les remplir … comme le couloir avec les casiers du lycée » ; « il manque quelque chose pour les rendre plus naturels ou plus vivants ».

## 1. Verdict

**Confirmé.** Deux familles de décors coexistent :

- les **grands intérieurs** (59 à 392 m²) : 0,36 objet par m² en moyenne, meubles sur 11 % du sol ;
- les **petits intérieurs** récents (6 à 16 m²) : 1,25 objet par m², meubles sur 32 % du sol.

Même nombre d'objets environ (15 à 50), surface 5 à 10 fois plus grande. Le grand décor paraît vide par simple dilution. Aucun contrôle ne dit « trop grand » pour un intérieur.

Le couloir aux casiers n'est pas « pas vu » : il est **vu et peu meublé**. Le couloir de la course, lui, est à moitié jamais vu.

## 2. Constats chiffrés

Définitions :
- **Enveloppe** : rectangle qui contient les personnages et toutes les caméras.
- **Sol vu** : part du sol touchée par au moins un rayon d'une caméra, sur tous les plans.
- **Densité** : accessoires (murs exclus) par m² de sol.
- **Plans < 10 % objets** : part du temps de la scène où les objets font moins de 10 % de l'image.
- **Haut de mur nu** : part de l'image où l'on voit un mur au-dessus de 1,80 m. **Objets hauts** : part de l'image où l'on voit un objet au-dessus de 1,80 m.

### Exemple : « Couloir principal des casiers » (ep-7707761003336895775 / couloir_entree)

| Mesure | Valeur |
|---|---|
| Taille | 5,8 × 12,6 m = **73,1 m²**, h 3,4 m |
| Zone des personnages | 2,4 × 3,2 m (5 personnages) |
| Enveloppe action + caméras | 28,3 m² (**39 %** du sol) |
| Sol vu | 53,8 m² (74 %) ; murs vus 48 % (mur gauche 20 %) |
| Accessoires | 36, dont 11 modèles distincts ; **5× le même casier** |
| Densité | **0,49 /m²** ; meubles sur 13 % du sol |
| Visibles (≥ 1 % d'une image) | 26/36 ; 5 jamais vus |
| Temps d'écran | personnages 54 %, objets 17 %, mur + sol + plafond 29 % |
| Plans < 10 % objets | 3/15, 21 % du temps |
| Haut de mur nu / objets hauts | 14 % / **3 %** ; meuble le plus haut 2,1 m sous 3,4 m |

Voisins :
- « Couloir des classes (course) » : 4,8 × **16,4 m** pour 4 plans et 8,1 s. Sol vu 53 %. Mur avant vu 0 %. 6 m de couloir derrière les caméras, jamais filmés. 10 accessoires sur 32 jamais touchés.
- « Couloir du lycée » (h99) : 85,7 m², 8× le même bloc de casiers, 30/49 accessoires visibles.

### Intérieurs grands (≥ 55 m²)

| Décor | Sol m² | Enveloppe | Sol vu | Murs vus | Accessoires (visibles) | Densité /m² | Meubles au sol | Plans < 10 % objets |
|---|---|---|---|---|---|---|---|---|
| ep77 couloir_course | 78,7 | 50 % | 53 % | 34 % | 32 (16) | 0,41 | 12 % | 0 % |
| ep77 couloir_entree | 73,1 | 39 % | 74 % | 48 % | 36 (26) | 0,49 | 13 % | 21 % |
| ep77 impasse | 68,4 | 26 % | 51 % | 49 % | 29 (14) | 0,42 | 14 % | **72 %** |
| h99 cafeteria | 93,6 | 55 % | 29 % | 34 % | 36 (26) | 0,38 | 22 % | 0 % |
| h99 couloir | 85,7 | 65 % | 64 % | 51 % | 49 (30) | 0,57 | 12 % | 5 % |
| h99 salon | 67,1 | 32 % | 27 % | 35 % | 25 (20) | 0,37 | 15 % | 12 % |
| fbi classe | 80,6 | 88 % | 10 % | 19 % | 37 (10) | 0,46 | 9 % | 47 % |
| fbi classe_lev | 80,6 | 98 % | 17 % | 16 % | 37 (8) | 0,46 | 4 % | 0 % |
| fbi classe2 | 87,8 | 86 % | 65 % | 64 % | 38 (23) | 0,43 | 7 % | 39 % |
| fbi ecole2 | **181,4** | 29 % | 20 % | 17 % | 17 (**1**) | **0,09** | 3 % | **100 %** |
| ep76 bureau | 59,0 | 26 % | 32 % | 38 % | 14 (7) | 0,24 | 15 % | 64 % |
| ep76 classe | 68,6 | 43 % | 23 % | 32 % | 17 (11) | 0,25 | 8 % | 26 % |
| ep76 salon | 65,4 | 59 % | 57 % | 67 % | 19 (17) | 0,29 | 9 % | 35 % |
| kwo gymnase | **392** | 55 % | 30 % | 21 % | 50 (16) | 0,13 | 15 % | 12 % |

Les trois classes « fbi » partagent la même coquille (37 éléments identiques, déjà signalé par `assessSet`). Leur enveloppe est large parce que 10 personnages y sont placés.

### Intérieurs moyens et petits

| Décor | Sol m² | Enveloppe | Sol vu | Accessoires (visibles) | Densité /m² | Meubles au sol | Caméras hors des murs |
|---|---|---|---|---|---|---|---|
| h99 reserve | 37,2 | 30 % | 24 % | 27 (12) | 0,73 | 16 % | 0 |
| 7708 appartement | 37,4 | — | 23 % | 29 (15) | 0,78 | 22 % | 1 (S2) |
| 7708 hopital | 33,3 | 8 % | 27 % | 8 (2) | 0,24 | 9 % | 0 |
| kwo couloir | 24,6 | 83 % | 64 % | 15 (9) | 0,61 | 15 % | 2 |
| 0jjs chambre_noe | 14,4 | 62 % | 19 % | 15 (11) | 1,04 | 36 % | 0 |
| 0jjs chambre_lucas | 15,9 | 19 % | 6 % | 15 (5) | 0,94 | 26 % | 0 |
| custom entree | 6,7 | — | 15 % | 10 (8) | 1,49 | 21 % | 2 |
| custom salon | 15,1 | 81 % | 45 % | 16 (12) | 1,06 | 33 % | 2 |
| custom eau | 6,0 | 10 % | 4 % | 12 (6) | 2,00 | 32 % | 1 |
| custom cuisine | 15,1 | 54 % | 3 % | 15 (4) | 0,99 | 42 % | 2 |

Fait clé : **dans les petits décors, les caméras sortent des murs** (au moins 10 plans sur 6 décors de 6 à 37 m²). Une caméra n'est pas contrainte par les murs. Construire grand est donc la façon « sûre » d'éviter le vide derrière un mur.

### Extérieurs

| Décor | Sol | Enveloppe | Accessoires jamais touchés |
|---|---|---|---|
| 7708 rue | 100 × 100 m | 54 m² | 18/24 sous 1 % d'image |
| ep76 parking | 110 × 110 m | 105 m² | 15/22 sous 1 % |
| ep76 voiture (habitacle) | 90 × 90 m | 22 m² | 10/24 jamais |
| kwo entree | 90 × 90 m | 62 m² | **20/23 jamais** |
| fbi cour | 110 × 70 m | 37 m² | 21/34 sous 1 % |

Le grand sol est voulu (horizon). Le défaut est ailleurs : les accessoires sont posés sur le lieu, pas dans l'axe des caméras.

## 3. Causes

### A. Personne ne fixe la taille d'après les plans

- `bin/video-studio/director-messages.mjs:53` : le plan demande la « taille » du lieu dans `environment`, sans règle. Les épisodes récents écrivent « 4 × 3,5 m » et sortent petits ; les anciens n'écrivaient rien et sortaient à 60-180 m².
- `bin/video-studio/director-messages.mjs:70-77` (`buildMessage`) : la liste des plans est donnée, mais la consigne est « décide la disposition », jamais « dimensionne d'après ce que voient les plans ».
- `bin/video-studio/director-messages.mjs:86` : « N'anime rien et ne cadre rien dans ce tour ». Le décor est construit avant que les caméras existent.
- `bin/video-studio/director-kinds.mjs:22` (`CLOSED_BUILD`) et `bin/video-studio/manual.mjs:15` (`DECOR`, côté MCP) : « aucun vide dans l'angle d'un des plans », « walls on every side a camera sees ». Sans caméra connue, la réponse sûre est de reculer les murs.

### B. La richesse est un compte, pas une densité

- `bin/video-studio/set-quality.mjs:9` : `MIN_SET_OBJECTS = 15`, test `:102` sur `objects.length`. 15 objets passent dans 6 m² comme dans 181 m² (ecole2 : 29 objets, murs compris, aucune alerte).
- `bin/video-studio/director-messages.mjs:53` (« 8 à 12 meubles et objets ») et `:79` (« Au moins 15 objets, dont 6 à 10 accessoires ») : mêmes chiffres fixes, quelle que soit la surface.
- `bin/video-studio/manual.mjs:15` : « At least 15 objects a set » côté MCP.

### C. Le contrôle « trop grand » ne se déclenche jamais en intérieur, et pas côté MCP

- `bin/video-studio/room-bounds.mjs:42-43` : alerte seulement si surface > 4 × (étendue + 3 m)². Couloir des casiers : enveloppe 4,9 × 5,7 → seuil 275 m², décor 73 m². Mesuré sur 29 décors : il n'a sonné que sur les sols extérieurs de 90 à 110 m.
- `bin/video-studio/director-gate.mjs:172` est le seul appelant de `roomIssues`. `video_check_shots` (`bin/agent/video-check-tool.mjs:24`, `:125`) n'importe que `viewFillIssues`. Côté MCP, rien ne signale un intérieur trop grand.
- `bin/video-studio/view-fill.mjs:63-72` : signale un plan à plus de 60 % de coque ou de vide. Il voit un mur nu, pas un décor surdimensionné.

### D. Rien ne guide où mettre les objets

- Aucun contrôle ne relie les objets aux zones vues. Effort perdu : 10/32 accessoires jamais vus dans le couloir de la course, 20/23 à l'entrée kwo, 27/37 sous 1 % dans la classe fbi.
- Le juge de richesse (`bin/video-studio/judge.mjs:186-215`) ne regarde que « les plans les plus larges » (`director-messages.mjs:85`). Un plan serré sur un fond nu n'est pas jugé.

## 4. Pourquoi c'est vide et peu vivant

1. **Dilution** : 0,36 objet/m² dans les grands intérieurs contre 1,25 dans les petits. Meubles sur 11 % du sol contre 32 %.
2. **Répétition** : 5× le même casier, 5× la même porte (ep77), 8× le même bloc (h99). 11 modèles distincts pour 36 accessoires. Les classes fbi n'ont aucun modèle de la bibliothèque (que des primitives).
3. **Hauteur vide** : meuble le plus haut 2,0 à 2,3 m sous des plafonds de 3,1 à 3,8 m. Haut de mur nu 8 à 28 % de l'image, objets hauts 1 à 8 %. Pas d'affiche haute, de panneau, d'horloge, de gaine, de luminaire dans l'image.
4. **Objets posés hors champ** : voir 3.D.
5. **Pas de traces de vie** : les décors sont rangés. Les accessoires listés sont des meubles et des plantes ; peu d'objets laissés (sac, gobelet, papiers, veste). Non mesuré finement.

## 5. Pistes, par gain/coût

### 1. Taille dictée par les plans — gain fort, coût faible

- **Palier P1** (texte de consigne, deux surfaces).
- Règle : un intérieur fait la zone jouée plus ce que voit le plan le plus large, plus 1,5 à 2,5 m de fond. Ordre de grandeur donné : couloir 8 à 10 m de long, salon 4 × 5 m, classe 7 × 7 m. Le plan large et le B-roll restent permis : la taille se calcule sur le plan le plus large, jamais sur les personnages seuls.
- Fichiers : `bin/video-studio/director-messages.mjs` (`:53`, `buildMessage` `:70-86`), `bin/video-studio/manual.mjs:15` (`DECOR`, MCP), `bin/video-studio/director-kinds.mjs:22`.
- Preuve : `test/verify-video-studio-p42.mjs` vérifie que la règle figure dans les deux manuels et dans `buildMessage`. Mesure : relancer `measure2.mjs` sur le prochain épisode ; enveloppe ≥ 50 % du sol, densité ≥ 0,6/m².
- Risque : caméras hors des murs, déjà vu sur 6 petits décors. À coupler avec la piste 5.

### 2. Densité au lieu d'un compte — gain fort, coût faible

- **Palier P1** (un fichier + test).
- `assessSet` ajoute : un intérieur de plus de 30 m² sous environ 0,4 objet/m² reçoit « décor de N m² pour M objets : resserre les murs sur l'action, ou meuble là où regardent les plans ». Resserrer d'abord, remplir ensuite.
- Fichiers : `bin/video-studio/set-quality.mjs` (`:95-116`, 116 lignes, place disponible). Côté MCP par `video_dress_set` (`bin/video-studio/dress-set.mjs:190`). Aligner les chiffres de `director-messages.mjs:53` et `:79`.
- Preuve : `test/verify-video-studio-p43.mjs` sur scènes factices (180 m² × 17 objets alerte ; 15 m² × 15 non). Sur les 29 mesures, le seuil 0,4 vise ecole2, gymnase, bureau, classe ep76, salon ep76, hopital ; aucun petit décor.
- Risque : remplissage par du bric-à-brac répété. Le seuil est à calibrer (les murs et lumières comptent dans `objects`).

### 3. Hauteur et traces de vie — gain moyen, coût très faible

- **Palier P0/P1** (texte).
- Consigne : 2 à 4 éléments au-dessus de 1,80 m sur les murs vus (affiche, panneau, horloge, néon, étagère haute) ; 3 à 5 objets laissés là par quelqu'un (sac, gobelet, veste, papiers). Pas de modèle identique plus de 3 fois côte à côte.
- Fichiers : `bin/video-studio/director-messages.mjs:79`, `bin/video-studio/manual.mjs:15`.
- Preuve : test de texte dans `p42`. Mesure `hi.propHigh` de `measure2.mjs` : de 1-8 % vers 10 % ou plus.
- Risque : faible. Ne pas encombrer les plans de coupe.

### 4. Rapport par mur vu et objets hors champ — gain moyen, coût moyen

- **Palier P2** (mesure + sortie d'outil, deux surfaces).
- `video_check_shots { decor: true }` ajoute par mur : part vue, objets posés devant. Puis : « mur avant vu 0 %, 8 objets ; mur droit vu 64 %, 3 objets : déplace ». Liste les objets jamais vus.
- Fichiers : `bin/video-studio/view-fill.mjs` (déjà par rayons), `bin/agent/video-check-tool.mjs:125`, `mcp/video-studio-check.mjs` (non lu).
- Preuve : `test/verify-video-studio-p44.mjs` sur une scène factice (un mur caché meublé, un mur vu nu). Mesure : `propsBig/props` monte.
- Risque : coût de calcul des rayons sur les longs épisodes. Ne pas pousser vers des plans tous centrés : la phrase propose de déplacer les objets, pas les caméras.

### 5. Contrôle « trop grand » réaliste et exposé côté MCP — gain moyen, coût moyen

- **Palier P2**.
- Mesurer sur le sol vu plutôt que sur l'étendue + 3 m. Exemple : intérieur > 40 m², sol vu < 35 % et caméra à plus de 4 m du mur derrière elle → alerte. Garder la règle « caméra hors des murs ».
- Fichiers : `bin/video-studio/room-bounds.mjs:42-43`, appel ajouté dans `bin/agent/video-check-tool.mjs` (MCP) en plus de `director-gate.mjs:172`.
- Preuve : `test/verify-video-studio-p45.mjs`. Sur les 29 mesures, « sol vu < 35 % » vise cafeteria, reserve, salon h99, classes fbi, ecole2, bureau, classe ep76, gymnase, hopital.
- Risque : ne voit pas le couloir des casiers (sol vu 74 %) : ce cas relève des pistes 2 et 3. Fausses alertes sur un décor exprès vaste (gymnase en plan d'ensemble).

**Recommandées d'abord : 1, 2, 3** (consignes et un contrôle simple, deux surfaces, peu de code).

## 6. Non vérifié

- Le juge de richesse n'a pas tourné. Un seul plan rendu par variante (voir complément) : pas de jugement sur un plan serré ni sur un épisode entier.
- Le fichier A de l'essai diffère un peu de `out-all.txt` (caméras ré-ensemencées : enveloppe du couloir de la course 35,3 contre 39,1 m²). Les tableaux suivent `out-all.txt` / `measures2.json`.
- `mcp/video-studio-check.mjs` non lu. Non vérifié comment `video_dress_set` signale une « caméra derrière un mur » (le manuel l'annonce, `roomIssues` n'y est pas importé).
- Figurants et mouvements de décor : non mesurés.
- Seuils proposés (0,4 objet/m², 35 % de sol vu) : calibrés sur 29 décors de 7 épisodes seulement.

## Complément (2026-12-09, suite)

Palier : audit seul. Copies dans `/private/tmp/claude-502/s/394124409802/scratchpad/audit-decors/ab/{A,B}/` (rien dans `episodes/` du dépôt). Script `ab.mjs` relancé tel quel : B resserre les murs autour de la zone jouée avec 1,2 m de marge sur la largeur et 2,5 m sur la longueur, plafond à 2,8 m, objets gardés et recalés, caméras ré-ensemencées par `syncEpisodeScene` dans A comme dans B.

### A contre B (couloir_entree, ep77)

| Mesure | A (construit) | B (murs resserrés) |
|---|---|---|
| Taille | 5,8 × 12,6 × 3,4 = 73,1 m² | 4,9 × 8,3 × 2,7 = 40,6 m² |
| Accessoires | 36 | 36 (même liste) |
| Densité (accessoires / m² de sol) | 0,49 | **0,89** |
| Meubles sur le sol | 13 % | 23 % |
| Sol vu | 48,5 m² (66 %) | 22,3 m² (55 %) |
| Accessoires vus par m² de sol vu | 31 / 48,5 = 0,64 | 26 / 22,3 = **1,17** |
| Visibles (>= 1 % d'image) | 26/36 | 25/36 |
| Jamais vus | 5 | **10** (+ banc, extincteur, panneau de sortie, 2 lambris d'angle) |
| Temps d'écran : objets / personnages | 27 % / 33 % | **34 %** / 32 % |
| Temps d'écran : mur + sol + plafond | 40 % | 33 % |
| Plans < 10 % d'objets | 3/15 (23 % du temps) | 1/15 (6 %) |
| Haut de mur nu / objets hauts | 18 % / 5 % | 13 % / 7 % |
| Mur avant vu | 68 % | 86 % |

Même lecture sur les deux autres décors du même épisode (B contre A) : impasse 68 -> 35 m², objets à l'image 10 -> 34 %, plans < 10 % d'objets 67 -> 25 % du temps ; couloir de la course 79 -> 60 m², objets 50 -> 51 % (déjà plein, peu de gain).

Réserves : la caméra n'est pas la même dans A et B (ré-ensemencée sur la pièce, FOV du plan S11 47,8 contre 42,6 et S10 80 contre 78). B perd 5 accessoires de vue (banc, extincteur, panneau, lambris) : le recalage les a collés derrière les personnages ou hors axe. Il faudrait les replacer, pas seulement resserrer.

### Images fixes (plan S02, plan large B-roll, image à 0,8 s du clip, rendu local 540 × 960)

- A : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-decors/couloir-S02-A.png`
- B : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-decors/couloir-S02-B.png`

Jugement à l'oeil : B est un peu mieux, pas transformé. Le plafond plus bas et les casiers plus proches remplissent le haut et le fond ; la plante, la porte, l'horloge et les casiers occupent mieux l'image. Mais le sol beige reste le plus gros aplat à gauche, et l'affiche rose a disparu du cadre. A garde un fond clair, vaste et un peu vide ; B se lit plus serré, avec un personnage au premier plan qui masque une partie des casiers (effet de la caméra ré-ensemencée, pas des murs). Gain réel mais modeste sur le décor ; la vie vient surtout de ce qu'on ajoute (voir densité cible et pistes).

### Densité cible

Cible 0,8 objet/m² :
- sur le sol entier : A 58 objets (+22) ; B 32 (déjà 36, rien à ajouter) ;
- sur le sol vu : A 39 (+8) ; B 18 (rien à ajouter).
B dépasse donc 0,8 sans rien ajouter. Pour viser 1,2 sur le sol vu de B : 27 objets vus, soit +1 à +2 seulement. Le manque de richesse tient plus à la taille (resserrer vaut +22 objets) qu'au nombre.

### Pistes ajustées

- Piste 1 (taille dictée par les plans) : gagne le plus. Resserrer de 73 à 41 m² donne l'équivalent de 22 objets ajoutés, sans rien meubler, et fait passer les plans pauvres en objets de 23 % à 6 % du temps. Ajouter : garder la marge de 1,1 m de longueur derrière les caméras, sinon les accessoires de fond sortent du cadre.
- Piste 2 (densité) : seuil 0,4 objet/m² correct (A 0,49 est juste au-dessus, donc ne sonne pas sur le couloir des casiers). Pour le couloir, viser plutôt 0,6 ou combiner avec la part de sol vu. Resserrer d'abord, meubler ensuite.
- Nouvelle piste, après resserrage : replacer les accessoires qui sortent de l'axe des caméras (10 jamais vus dans B contre 5), donc la piste 4 passe de « moyen » à utile même après la piste 1.
- Le plan large reste permis : B garde S02 et S10 en large (FOV 80), la taille se calcule sur le plan le plus large.

Sources : `/private/tmp/claude-502/s/394124409802/scratchpad/audit-decors/out-all.txt`, `measures2.json`, `ab-ep-7707761003336895775-A.json`, scripts `measure2.mjs`, `ab.mjs`.
