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
