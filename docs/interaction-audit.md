# Contacts après changement de personnage

Référence locale sur `feat/video-studio` à partir de `8b37ad0d`. Depuis le worktree voisin du dépôt qui contient les épisodes, exécuter avec Node 24

```sh
node tools/lowvis/interaction-audit.mjs ../CozyClay/episodes/fbi-found-me/cast/cast.json Lina 'Agent Reyes'
```

Le script lit uniquement les squelettes adaptés du casting. Chaque scène de 100 images est compilée une fois puis rejouée avec les deux distributions. Le premier nom désigne le donneur dans l’échange. Les deux acteurs partagent le même repère de scène. Les données de casting restent locales.

## Résultats

Profondeur maximale estimée des doigts en mm pendant la prise. Le signe négatif indique un espace. La référence est le squelette X Bot de la piste Studio, même si la prévisualisation masque les doigts.

| Scène | X Bot | Lina | Agent Reyes | Image du pic VRM |
| --- | ---: | ---: | ---: | ---: |
| Tasse par l’anse, montée vers le visage et repose | −0,5 | 0,7 | 2,1 | 36 |
| Bouteille | 29,5 | 33,0 | 38,2 | 23 |
| Téléphone | 14,8 | 12,3 | 12,9 | 24 |
| Carton à deux mains | 45,2 | 32,8 | 36,9 | 58 |
| Échange, maximum sur les deux personnes | 39,8 | 38,8 | 40,0 | 49 |

La bouteille reste en intersection de 26,9 et 31,4 mm au pic des images 35 à 48. Décaler la fermeture de quelques images ne suffirait donc pas. Sur l’échange, inspecter les images 40 à 49 où les deux mains de personnages différents tiennent l’objet. La plus forte variation de vitesse du centre arrive ensuite, à l’image 59.

## Lecture des mesures

Chaque valeur se lit `maximum@image` avec une première image numérotée 0.

- `baseDepth`, `depth` et `midDepth` mesurent les intersections avant adaptation, après adaptation et après adaptation sur les images 35 à 48. Les deux segments entre les trois articulations de chaque doigt utilisent le rayon de Motion3 (9 mm ajustés à la main). La bouteille est cylindrique, la tasse est composée de quatre boîtes et les autres objets sont des boîtes. Les extrémités des doigts, le maillage et les lèvres ne sont pas évalués. Une faible intersection ne prouve pas une bonne prise.
- `raw` mesure la distance entre les paumes source et adaptées après IK. `residual` applique aussi la correction rigide de l’objet au point de référence. `shared` limite cette dernière mesure aux images communes. Ces distances restent sous 0,1 mm ici. Elles ne mesurent pas la distance à la surface.
- `baseFoot` et `vrmFoot` mesurent le déplacement 3D maximal des chevilles depuis la première image. Les chevilles source restent fixes. Les VRM bougent de 13,6 à 15,7 mm. Vérifier séparément talon et avant-pied avant de conclure à un glissement.
- `baseAccel` et `vrmAccel` donnent la norme maximale de la différence seconde de la position de l’objet en mm/image². Les deux valeurs coïncident à 0,1 près dans chaque scène. La tasse atteint 14,7 et l’échange 23,2. Ces pics servent à choisir les images à revoir.

## Suite proposée

1. Conserver les cibles par partie déjà acceptées par Lowvis (`hold.at.part`). Contrôler d’abord la position et l’orientation du poignet par rapport à la surface. Dans `figure-hands.js`, respecter les poses explicites et adapter la fermeture par défaut aux dimensions réelles. Tester `closeOnShape` de Motion3 après conversion des parties vers son repère à pivot bas. La mesure réutilise déjà `capsuleDepth` du même moteur.
2. Examiner la phase partagée dans `figure-hand-frames.js`. L’attachement exige un porteur unique et la prise à deux mains moyenne les translations. Ajouter un cas de bras trop courts avant de décider si une contrainte commune est nécessaire.
3. Stabiliser les appuis pendant la flexion et lisser les transitions d’approche et de retrait. Préserver les contacts lors du lissage. Réserver les micro-mouvements aux articulations libres.
4. Comparer les gros plans rendus avant et après correction. Vérifier le pouce, l’espace dans l’anse, le bord de tasse au niveau des lèvres et la repose sur la table. Ces contrôles visuels restent à faire.

## Première correction sur le VRM

Les nouvelles pistes Lowvis conservent les formes des objets relativement au poignet de référence dans le champ facultatif `grasps`. Les prises explicites de la main via `pose.hand` gardent leur pose. Après les corrections de bras et de jambes, chaque doigt teste neuf courbures entre la pose demandée et la main ouverte. Le rendu conserve la plus fermée sans intersection ou celle qui réduit le plus la pénétration. Aucun calcul ne dépend de l’ordre de lecture des images.

Sur les mêmes squelettes et scènes, les maxima après correction sont les suivants, en mm. Les valeurs négatives indiquent un espace. La bouteille utilise le volume cylindrique de Studio, la tasse les parties de la scène source. La colonne « base » mesure les capsules réduites au premier point de chaque doigt, qui reste fixe quand les doigts se plient.

| Scène | Lina | Agent Reyes | Base Lina | Base Agent Reyes |
| --- | ---: | ---: | ---: | ---: |
| Tasse | 0,0 | −0,1 | −19,1 | −21,1 |
| Bouteille | −0,1 | 0,1 | −4,3 | −2,8 |
| Téléphone | 10,9 | 10,2 | 0,9 | 0,9 |
| Carton | 16,8 | 19,7 | 16,5 | 19,5 |
| Échange | 32,8 | 29,4 | 32,8 | 29,4 |

Sur le carton et l’échange, corriger la position du poignet en priorité. Sur le téléphone, tester des flexions indépendantes par phalange et l’opposition du pouce. Inspecter le relâchement et les changements de courbure en gros plan. Le calcul actuel échantillonne des courbures discrètes.

Les anciennes pistes sans géométrie continuent à utiliser les poses prédéfinies. Réinstaller le mouvement depuis sa scène source pour recalculer la géométrie, y compris après un changement de dimensions ou de trajectoire de l’objet. Le remplacement du VRM seul réévalue automatiquement les courbures sur la nouvelle piste. Le test autonome `node test/lowvis/verify-adaptive-grasp.mjs` fonctionne sans casting local.

## Correction des poignets et transfert de prise

Les deux mains utilisent chacune un repère de prise sur les nouvelles pistes. Les deux acteurs reçoivent leurs cibles pendant le transfert. L’objet garde les points d’attache calculés avant correction des poignets pour éviter que le déplacement d’une main entraîne l’objet avec elle.

Le solveur évalue les intersections dans la pose de référence de chaque VRM. Il oriente la correction vers la face approchée par la paume pour les boîtes. Le déplacement demandé au poignet reste sous 45 mm et la rotation supplémentaire sous 0,21 radian. La résolution du bras respecte la longueur des os. Une fenêtre symétrique de neuf images lisse la correction dans le repère du poignet, avec quatre images de transition de chaque côté de la prise.

Mesures sur les mêmes scènes, en mm. Les colonnes de profondeur indiquent le maximum après correction. La dernière colonne donne le maximum de la variation du vecteur de correction de la paume entre images consécutives, sur les deux distributions.

| Scène | Lina | Agent Reyes | Variation maximale |
| --- | ---: | ---: | ---: |
| Tasse | 0,0 | −0,1 | 0,0 |
| Bouteille | −0,1 | 0,1 | 0,0 |
| Téléphone | 0,0 | −0,8 | 9,5 |
| Carton | 3,2 | 3,7 | 3,7 |
| Échange | 1,0 | 1,0 | 6,9 |

Dans le rapport, `step` mesure cette variation et `gap` le plus grand écart entre les doigts et l’objet pendant la prise, en retenant le doigt le plus proche à chaque image. La tasse atteint encore 8,6 mm à l’image 21. Les champs `raw`, `residual` et `shared` incluent désormais le déplacement volontaire de la paume. Le pic d’accélération de l’objet reste identique dans les dix lectures. Les tests de lecture inversée, de longueur des os et de conservation des points d’attache sont dans `test/lowvis/verify-grasp-wrists.mjs` et `test/lowvis/verify-adaptive-grasp.mjs`.

Le test utilise des volumes approchés. Il reste à examiner sur le rendu les doigts autour de l’anse au premier contact, le carton près de la repose et la rotation du poignet avec le téléphone. La synchronisation suit les périodes de prise prévues dans la scène. Un échange sans chevauchement explicite conserve son minutage.

## Appuis et préparation du geste

Les nouvelles pistes de prise automatique sur place conservent une série facultative `grasps.body`. Chaque image décrit le déplacement du bassin, le mouvement du torse et la direction de la tête dans le repère du bassin. Studio rééchantillonne ces valeurs lors des changements de vitesse. Réinstaller depuis la scène source pour en faire bénéficier une ancienne piste.

- Le regard se prépare jusqu’à 16 images avant le contact et suit la position de l’objet avec une avance de quatre images. Une consigne de regard ou de mouvement de tête conserve la priorité. Seule la tête tourne, les yeux du VRM ne sont pas animés séparément.
- Le bassin descend avant la prise. La hauteur de levage et les déplacements récents de l’objet guident le contrepoids et le léger retard du torse. Si une masse est donnée, Lowvis conserve la responsabilité du contrepoids. Les amplitudes ajoutées sont des choix d’animation. Une pose explicite du bassin ou du torse désactive ces ajouts pour la piste.
- Après changement de squelette, les deux jambes suivent les coordonnées horizontales des chevilles source. Le solveur conserve la hauteur de semelle et les longueurs des segments. Le torse compense sa rotation au niveau des mains en contact avant la résolution des bras.
- Cette passe est limitée aux prises sur place avec les pieds source fixes sur toute la piste. La marche, le saut et les changements de posture conservent le traitement antérieur.

Sur les cinq scènes et les deux distributions, le déplacement horizontal maximal du talon, de l’avant-pied et de la pointe par rapport à la première image passe de 15,7 mm à moins de 0,1 mm pour chacun des trois points. Les pics de pénétration (3,7 mm), d’écart (8,6 mm sur la tasse) et d’accélération de l’objet restent inchangés à la précision du rapport. Les mesures portent sur les squelettes et les volumes simplifiés. Le rendu des chaussures et le naturel du regard restent à examiner en vidéo.

Le test `node test/lowvis/verify-grasp-body.mjs` couvre les appuis sur Y Bot, les consignes explicites, la masse, les pistes avec déplacement des pieds, la sauvegarde, le changement de vitesse et la lecture hors séquence.

## Revue vidéo comparative

Les deux vues comparent la même piste Lowvis et le même avatar. À gauche, la lecture conserve les poses de main prédéfinies et les corrections initiales des bras et des jambes, avec l’option `grasps` désactivée. À droite, les corrections de prise, de poignet et de posture fonctionnent ensemble. Cette méthode isole l’effet des changements à la lecture. Elle ne relance pas une ancienne version de Studio.

Les deux MP4 utilisent les VRM texturés, les os importés et les fonctions de lecture de Studio dans une scène Three.js dédiée. Les objets sont des volumes de test simplifiés, le cadrage est fixe en plan large et suit le centre de l’objet en gros plan. Le plan large joue 600 images à 24 images/s. Le ralenti montre les mêmes images à 12 images/s. Le test ne couvre ni les expressions, ni la simulation des cheveux, ni les effets du rendu final de Studio.

### Reproduire localement

Depuis le worktree voisin du dépôt qui contient les épisodes, avec Node 24, Chrome et FFmpeg installés, choisir un dossier de sortie dédié. Les fichiers de même nom seront remplacés.

```sh
cast=../CozyClay/episodes/fbi-found-me/cast
node tools/lowvis/interaction-reel.mjs "$cast" artifacts/prises Lina 'Agent Reyes'
node tools/lowvis/interaction-motion.mjs "$cast/cast.json" Lina 'Agent Reyes'
node tools/lowvis/interaction-audit.mjs "$cast/cast.json" Lina 'Agent Reyes'
```

Ouvrir `artifacts/prises/index.html` à côté de `wide.mp4` et `detail.mp4`. Pour une vérification des cadrages, préfixer la première commande Node par `PREVIEW=1`. La variable `CHROME` permet d’indiquer le chemin de l’exécutable. Les VRM sont lus localement et restent hors du dépôt.

### Constats sur Lina et Agent Reyes

Les numéros d’image repartent de 0 à chaque scène. Le script de mesure indique pour chaque personnage la plus grande rotation de tête en degrés, le plus grand déplacement du poignet en mm et la plus grande variation d’angle local d’une phalange en degrés entre deux images consécutives. Les valeurs sont calculées sur le squelette adapté avant l’application des rotations aux os du fichier. Pour les deux échanges, le tableau retient la plus grande variation des deux protagonistes.

| Scène | Pic avant | Pic après | Image | Point à examiner |
| --- | ---: | ---: | ---: | --- |
| Tasse | 15,8° | 15,8° | 48 | La tasse monte au front dans les deux vues. La trajectoire vise un point fixe dans le repère du corps. Le bord ne vise pas la bouche du VRM. |
| Bouteille | 15,8° | 83,8° | 82 | Les doigts restent visibles sur le cylindre pendant la prise, puis se referment brièvement au lâcher. |
| Téléphone | 15,8° | 73,8° | 24 | L’index se replie brusquement sous le bord. La nouvelle position dégage l’écran, mais l’objet reste incliné à l’écart du regard. |
| Carton | 15,8° | 83,3° | 82 | Les doigts s’étalent davantage sur la paroi. L’annulaire se replie à la repose. |
| Échange sur table | 15,8° | 61,3° | 50 | Les deux prises se chevauchent sur les images 40 à 49. Le fond de la boîte reste à environ 1 mm de la table. À l’image 21, Lina se penche très bas, jambes presque tendues. |
| Échange en l’air | 15,8° | 61,3° | 58 | Les deux prises se chevauchent sur les images 46 à 57. Le fond de la boîte est à environ 39,5 cm au-dessus de la table. |

Pour les gros plans, je recommande de conserver la dernière courbure adaptée au passage vers la main libre et limiter les variations par phalange à la prise. La pose libre est aujourd’hui interpolée à partir du poing théorique, alors que le dernier contact peut avoir exigé des doigts presque ouverts. Contrôler à la fois la vitesse angulaire et la pénétration après modification. Pour la tasse, définir une cible relative aux lèvres sur le personnage final et tester la trajectoire du bord sur plusieurs morphologies.

Pour reprendre un rendu interrompu, définir `FRAME_DIR` dès le premier lancement et réutiliser ce dossier avec les mêmes scènes, acteurs et paramètres. Le script réutilise les paires de JPEG déjà présentes. Changer de dossier après une modification du moteur, du casting ou des cadrages pour éviter de mélanger deux versions.

Sur une machine Linux compatible Vulkan, `REEL_GPU=1` utilise le GPU pour le rendu de Chrome. Essayer d’abord `PREVIEW=1 REEL_GPU=1` pour vérifier la création du contexte WebGL et les cadrages. Sans ce paramètre, Chrome utilise SwiftShader.

À l’image 52 de l’échange en l’air, les deux têtes sont orientées vers la boîte dans la vue corrigée. À l’image 46, le doigt visible au milieu de la face avant dans la vue initiale a disparu de cette face. La pose de Lina reste peu enveloppante. La pénétration maximale estimée de 0,1 mm pour cette distribution coexiste avec un écart de 6,8 mm au moment de la réception. Examiner les deux mesures ensemble.
