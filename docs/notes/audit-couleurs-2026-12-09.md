# Audit couleurs — « impression de gris permanent » (2026-12-09)

Palier : audit seul, aucun code modifié. Arrêté plus tôt que prévu (budget d'usage) : 6 rendus sur 8, la partie « non vérifié » en fin de note dit ce qui manque.

Outils de mesure (hors dépôt) : `/private/tmp/claude-502/s/394124409802/scratchpad/audit-couleurs/` (`mesure.mjs`, `projet.mjs`, `budget.mjs`, `grades.mjs`, `matrice.mjs`, `variante.mjs`, `rendu.sh`).
Images et clips de preuve : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/`.

## 1. Conclusion en six phrases

1. La plainte est fondée et se mesure : sur les plans larges, 27 à 67 % de l'image est sans couleur perceptible, et 84 à 96 % de la couleur restante est d'une seule teinte (orange-beige).
2. **Cause 1, la palette.** Les agents peignent murs, sols et plafonds en presque blanc : saturation 0,04 à 0,17 sur les trois épisodes. La consigne le demande (« tons moyens à clairs », « éclaircis les murs »), et rien ne parle de saturation.
3. **Cause 2, la lumière des intérieurs n'a ni direction ni ombre.** Dans une pièce fermée, la lumière clé (directionnelle) est arrêtée par les murs et le plafond. 100 % de la lumière qui reste vient de sources sans ombre (environnement 53 à 72 %, ambiante, fill). Aucune ombre portée au sol, aucune ombre de contact (l'occlusion est coupée par le look toon).
4. **Cause 3, la lumière qui reste est teintée, sans balance des blancs.** Préréglage `day` en intérieur : lumière bleue, un mur beige sort gris pur (`#e5d9c3` → `#b0b5b5`, mesuré et recalculé). Préréglage `interior` : lumière orange, tout sort beige-orangé, un plafond blanc sort gris (`#faf6ee` → `#a59c90`).
5. Le moteur de rendu ne détruit pas la couleur : une palette plus saturée passe telle quelle à l'image (C* 19,5 → 30,7). Tone mapping, espace colorimétrique et encodage ne sont pas la cause du gris (un défaut d'encodage existe, il décale les teintes sans les ternir).
6. Le master n'aide pas : aucun étalonnage par défaut, 55 % des images étalonnées le sont par un look qui retire de la couleur, et aucun contrôle ne mesure la couleur (seule la luminosité l'est).

## 2. Mesures sur images réelles

Méthode : ffmpeg décode en rgb24 96×170, calcul en node. Indicateurs :
- **C\*** : chroma CIELAB, la « quantité de couleur » perçue. C\* < 10 = neutre (gris, blanc cassé). C\* > 40 = couleur vive.
- **neutre** : part de pixels à C\* < 10. **vif** : part à C\* > 40.
- **S** : saturation HSV (trompeuse sur le sombre : un blazer bleu nuit fait S = 0,7).
- **écart** : luma 95e centile − 5e centile (contraste).
- **colorful** : indice de Hasler-Süsstrunk (échelle publiée : < 33 peu coloré, 33-45 modéré, 45-59 moyen, 59-82 assez coloré, > 82 très coloré).

Repères : l'échelle Hasler est publiée. Les seuils que je propose pour un plan large toon coloré (C\* moyen ≥ 28, neutre ≤ 15 %, au moins 2 teintes au-dessus de 20 % de la couleur) sont **indicatifs** : je n'ai mesuré aucune image d'anime de référence (non vérifié).

### 2.1 Clips déjà rendus (540×960)

| Clip | C\* moy | neutre | vif | luma | écart | colorful | couleur moyenne | teintes dominantes |
|---|---|---|---|---|---|---|---|---|
| objets-tenus/h99-S24 (réserve) | 10,6 | 66 % | 4 % | 198 | 134 | 38,8 | `#d0c4b9` | orange 58 % |
| nr8/nr8-S2 | 15,9 | 67 % | 13 % | 156 | 212 | 61,4 | `#989da1` | azur 70 % |
| objets-tenus/apres-S02 | 12,6 | 46 % | 1 % | 164 | 167 | 37,6 | `#a9a496` | orange 73 % |
| nr8/nr8-S8 | 17,9 | 45 % | 14 % | 146 | 201 | 62,9 | `#8e9394` | azur 46 % |
| objets-tenus/ep77-S03 | 18,4 | 24 % | 7 % | 106 | 170 | 59,5 | `#626b74` | azur 34 %, cyan 34 % |
| objets-tenus/ep77-S01 | 18,9 | 21 % | 3 % | 80 | 174 | 44,6 | `#4c4f5b` | azur 67 % |
| objets-tenus/h99-S29 | 21,2 | 11 % | 4 % | 175 | 141 | 46,0 | `#c5ac8f` | orange 80 % |
| objets-tenus/h99-S1 | 25,8 | 15 % | 14 % | 146 | 172 | 86,4 | `#a29078` | orange 59 % |
| actions/ep767-S20 | 25,8 | 3 % | 21 % | 162 | 157 | 48,7 | `#be9e79` | orange 86 % |
| actions/ep767-S6 | 34,8 | 1 % | 43 % | 171 | 121 | 61,6 | `#d3a572` | orange 86 % |
| actions/ep767-S14 (extérieur, herbe) | 40,1 | 20 % | 63 % | 192 | 143 | 67,6 | `#a7cd8a` | jaune-vert 81 % |

Lecture : la couleur moyenne de l'image est presque toujours un gris ou un beige. Le contraste de luma est correct (écart 120 à 210) : ce n'est pas un manque de contraste global. Le seul plan nettement coloré est l'extérieur (ep767-S14), où la lumière clé arrive.

### 2.2 Par zone, sur les mêmes images (couleur de l'auteur → couleur à l'écran)

| Plan | Zone | Couleur choisie par l'agent | À l'écran | C\* | neutre |
|---|---|---|---|---|---|
| h99 S3 (couloir, `interior`) | plafond | `#faf6ee` | `#a59c90` | 7,9 | 99 % |
| h99 S3 | mur du fond | `#f5efe2` | `#ddbd99` | 24,0 | 1 % |
| h99 S3 | sol | `#cfc2ab` | `#ebc291` (écart de luma : 2) | 31,2 | 0 % |
| h99 S18 (cafétéria) | plafond | `#faf7ef` | `#978e83` | 7,5 | 98 % |
| h99 S18 | mur « vert menthe » | `#dcf0e4` | gris-vert pâle | 15,3 | 41 % |
| ep77 S01 (couloir, `day`) | mur | `#e5d9c3` | `#8f9293` | 3,9 | 89 % |
| ep77 S03 | mur | `#ded0b8` | `#b0b5b5` | 2,0 | 100 % |
| nr8 S2 | mur | — | `#d5d6cc` | 5,3 | 100 % |

Image : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/clips-existants_ep77-S01_ep77-S03_nr8-S2_ep767-S20.png`.

Le sol de h99 S3 a un écart de luma de 2/255 sur toute sa surface : aucune ombre, aucun dégradé. Zoom : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/S3-sol-sans-ombre_base-haut_lampes-x3-bas.png` (pas d'ombre sous les pieds ni sous la plante).

## 3. Chaîne de couleur, maillon par maillon

### 3.1 Couleurs des matériaux — CAUSE

- Primitive par défaut : gris `#c2c6c8` (`src/object-colors.js:8`, `src/scene-objects.js:73-78`). Modèle importé : `#c49a6c` (`src/scene-objects.js:118`), sans effet visible sur un GLB qui a ses matériaux.
- `set-quality.mjs:76-82` refuse seulement des murs restés au gris par défaut. Un mur blanc cassé passe.
- Consigne : `bin/video-studio/manual.mjs:13` (« mid-to-light walls and floors »), `manual.mjs:15` (« a plain colour », « in the episode's palette »), `director-light.mjs:8` (« murs et sols dans des tons moyens à clairs »), `exposure.mjs:29` (« éclaircis les murs et le sol s'ils sont sombres »). Aucune ne donne de saturation minimale ni ne demande des teintes différentes entre mur, sol et meubles.

Couleurs réelles (S = saturation HSV, V = valeur) :

| Épisode / décor | Murs | Sol | Plafond |
|---|---|---|---|
| h99 cafétéria | `#f6f0e2` S 0,08 · `#dcf0e4` S 0,08 (« vert menthe » dans le texte du décor) | `#e5dfd2` S 0,08 | `#faf7ef` S 0,04 |
| h99 couloir | `#f5efe2` S 0,08 · `#f2eadb` S 0,10 | `#cfc2ab` S 0,17 | `#faf6ee` S 0,05 |
| h99 réserve | `#c7d6e2` S 0,12 · `#bfd0de` S 0,14 | `#c6c9cc` S 0,03 | `#dce4ea` S 0,06 |
| h99 salon | `#f6ede0` S 0,09 ×3 · `#d89d83` S 0,39 (un seul mur) | `#cbb08e` S 0,30 | `#faf5ec` S 0,06 |
| ep77 couloir course | `#f7e8d8` S 0,13 · `#eddcc9` S 0,15 | `#c8a97e` S 0,37 | `#f5f2eb` S 0,04 |
| ep77 couloir entrée | `#e5d9c3` S 0,15 · `#ded0b8` S 0,17 | `#c7ab84` S 0,34 | `#f7f4ec` S 0,04 |
| ep77 impasse | `#efe7da` S 0,09 · `#e6dfd2` S 0,09 | `#beb6a8` S 0,12 | `#f2efe8` S 0,04 |
| 0jjs chambre de Noé (sculpts) | `#bdc9cb` S 0,07 · `#c6cfd0` S 0,05 · `#809ba9` S 0,24 | `#d9c6a5` S 0,24 | `#e1dfd4` S 0,06 |
| 0jjs chambre de Lucas | `#b4c1c6` S 0,09 · `#aebac2` S 0,10 · `#647d90` S 0,31 | `#d2c8b7` S 0,13 | `#d8d6cf` S 0,04 |

Les petits objets, eux, sont colorés (gobelet `#ff9624` S 0,86, affiche `#f76c9a`, casiers `#3b6e8c`). Le fade vient des grandes surfaces : elles couvrent 60 à 80 % d'un plan large. Dans 0jjs, 38 % des couleurs de sculpt de la chambre de Noé ont S < 0,15.

Matériaux des GLB de bibliothèque : **non vérifié** (pas lu les matériaux des modèles un par un).

### 3.2 Préréglages d'éclairage — CAUSE

`src/stage-lighting.js:66-79`. Valeurs des recettes, puis ce que les agents écrivent par-dessus.

| Préréglage | ambient | lumière du ciel (`hemiSky`) | rebond du sol (`hemiGround`) | clé (intensité, couleur) | fill |
|---|---|---|---|---|---|
| studio | 1 | `#ffffff` | `#5a5d64` | 0,9 · `#e8f0ff` | 1 |
| day (`:67`) | 1,15 | `#c4dcff` (bleu) | `#6b6253` | 2,1 · `#fff3df` | 0,7 |
| overcast (`:69`) | 1,9 | `#e3e8ef` | `#5c5f64` | 0,55 · `#e8ecf2` | 1,2 |
| interior (`:77`) | 0,7 | `#ffe2bf` (orange) | `#3d3128` (brun très sombre) | 1,35 · `#ffd29c` | 0,55 |

- Usage réel sur 71 décors de 20 épisodes : `interior` 30, `studio` 28, `dusk` 5, `overcast` 4, `day` 3, `golden` 1. Ambient médiane 0,74 (0,35 à 1), exposure médiane 1,05 (0,85 à 1,4).
- Les consignes poussent l'ambiante vers le haut : `manual.mjs:13` et `director-light.mjs:8` (« ambient 0,7 à 0,9 »), `exposure.mjs:25` (« ne descends pas ambient sous 0,7 »), `exposure.mjs:29`, `master-luma.mjs` (message « ambient 0,7 à 0,9 »).
- Calcul des intensités : `stage-lighting.js:136` (lumière du ciel = 0,9 × ambient), `:149` (ambiante = 0,18 × ambient), `:150` (fill 0,36 et rim 0,22 × fill). Montage du rig : `src/room.jsx:164-188` (une seule lumière porte une ombre : la clé).
- Le look toon multiplie la lumière sans direction par 2,2 (`src/stage-finish.js:29`, `fill: 2.2` ; `src/stage-finish-surface.js:62` et `:93`) et plafonne la lumière directe à 0,75 (`:13`). Le fill et le rim éclairent toutes les faces pareil (`:13`, `room.jsx:187-188`).

**Budget de lumière recalculé d'après ces formules** (`budget.mjs`, linéaire, part de luminance) :

| Surface | environnement | ambiante | fill + rim | lampes sans ombre | avec ombre | rendu calculé | rendu mesuré |
|---|---|---|---|---|---|---|---|
| h99 couloir, sol `#cfc2ab` | 67 % | 12 % | 5 % | 16 % | 0 % | `#f1ca9a` | `#ebc291` |
| h99 couloir, mur `#f5efe2` | 53 % | 17 % | 7 % | 22 % | 0 % | `#f1d6b6` | `#ddbd99` |
| h99 couloir, plafond `#faf6ee` | 11 % | 57 % | 25 % | — | 8 % | `#857f76` | `#a59c90` |
| ep77 couloir (`day`), mur `#e5d9c3` | 65 % | 19 % | 16 % | — | 0 % | `#bdbdb8` | `#b0b5b5` |
| ep77 couloir, sol `#c7ab84` | 72 % | 15 % | 13 % | — | 0 % | `#aea38e` | `#baab93` |
| le même mur ep77 si la clé l'atteignait | 34 % | 10 % | 9 % | — | 47 % | `#f5e8d1` | — |

Le calcul retombe sur les mesures : le modèle est juste. Il explique le gris d'ep77 : la lumière totale sur le mur vaut (0,455 · 0,518 · 0,622), un bleu. Beige × bleu = gris. Si la clé (blanc chaud) entrait, le mur sortirait crème, comme l'agent l'a voulu.

Le plafond ne reçoit que le « sol » de la carte d'environnement (`#3d3128`) : il sort gris-brun et couvre 20 à 30 % d'un plan large en contre-plongée.

### 3.3 Ombres — CAUSE

- Présentes dans le moteur : `src/App.jsx:4440-4441` (`shadows="percentage"`), ombre de la clé (`room.jsx:172-177`), bord dur sous le look toon (`stage-finish-surface.js:32`).
- En intérieur fermé elles ne servent à rien : la clé est hors de la pièce, tout l'intérieur est dans l'ombre du toit. Essai R3 (plafond caché) : la clé n'éclaire qu'une bande de sol devant la caméra, les murs l'arrêtent ailleurs.
- Les lampes : une seule sur 4 ou 5 porte une ombre dans h99 (`shadow: true`). Dans le couloir elle est à (0,4 · 3,1 · 0,6), **dans** le modèle du néon (posé à y 2,95, haut de 0,67) : sa lumière ne sort que vers le plafond.
- Sous le look toon une lampe éclaire en nappe plate (`stage-finish-surface.js:78`) et son intensité est multipliée par 0,35 (`src/object-look.js:30`). Une lampe d'intensité 3,4 pèse environ 5 % de la lumière d'un mur.
- Ombre de contact : le look toon coupe l'occlusion (`stage-finish.js:32`, appliqué `:175`). Les préréglages écrivent pourtant `ao: 0,8 à 0,9` : sans effet.
- Essais R4 et R5 : même avec les lampes ×3, puis avec une lampe d'intensité 14 qui porte une ombre, placée hors de tout luminaire, **aucune ombre portée n'apparaît au sol**. La raison exacte n'est pas établie (non vérifié).

### 3.4 Rendu — hors de cause

- Tone mapping : `NeutralToneMapping`, exposition du look ×1,3 (`stage-finish.js:28`, appliqué `:163-164`), multipliée par `stage.lighting.exposure` (`src/stage-sky.jsx:116`).
- Espace : sortie sRGB (défaut de react-three-fiber, `App.jsx:4440-4447` ne le change pas). Le passage final encode une seule fois (`stage-finish.js`, shader `FINISH`, `toLinear` avant écriture dans une cible sRGB). Pas de double gamma : les couleurs recalculées en 3.2 tombent sur les mesures.
- Saturation du look : ×1,1 (`stage-finish.js:33`). Elle ajoute, elle ne retire pas.
- Brouillard : `stage-sky.jsx:102`. Avec `fog` 0,35 il commence à 36 m (`stage-lighting.js`, `hazeRange`) : sans effet dans une pièce de 10 m. **Non vérifié en extérieur.**
- Preuve que le rendu garde la couleur : essai R2, la palette saturée arrive saturée à l'image.
- Limite connue du tone mapping neutre : il comprime au-dessus de 0,76. Sur des murs presque blancs exposés à ×1,6 (1,22 × 1,3), l'image tire vers le blanc. Effet secondaire, pas la cause.

### 3.5 Personnages et décor — cohérents, mais ternis

- Les VRM arrivent avec `KHR_materials_unlit` + `VRMC_materials_mtoon`. Le Studio remplace chaque matériau par un `MeshStandardMaterial` éclairé (`src/imported-rig-root.js:17-25`) : texture et couleur gardées, le reste du MToon perdu.
- Conséquence : personnages et décor reçoivent la même lumière et les mêmes paliers (cohérent). Mais la couleur d'ombre propre au MToon est perdue (`shadeColorFactor` de la peau de Katie : 0,52 · 0,20 · 0,16, une ombre chaude et saturée) : l'ombre devient la même couleur en plus sombre. Et la peau prend la teinte de la lumière d'ambiance (bleue ou orange) comme les murs.
- Le facteur de couleur du fichier est gardé : 0,86 sur les vêtements, (0,79 · 0,71 · 0,66) sur la peau. Tout le personnage est assombri de 14 à 30 % avant éclairage.
- Poids de cet effet sur la plainte : **non vérifié** (aucun essai fait sur les personnages).

### 3.6 Encodage vidéo — défaut réel, mais pas la cause du gris

- `clip-frames.mjs:105-106`, `render-clips.mjs:70-71`, `master.mjs:170`, `master-fx.mjs:80` : `libx264`, `-pix_fmt yuv420p`, aucune matrice ni étiquette de couleur.
- ffmpeg convertit alors le RGB en YUV avec la matrice BT.601, plage limitée, et le fichier sort sans étiquette (`yuv420p(progressive)`).
- Essai (`matrice.mjs`, aplats aux couleurs des épisodes) : lu comme du BT.709, ce que fait en général un lecteur pour de la HD, l'écart atteint 15/255.

| Aplat | Source | Lu en BT.709 | Écart max |
|---|---|---|---|
| rouge | `#d93644` | `#e64440` | 14 |
| vert menthe | `#7fd9a8` | `#75caa5` | 15 |
| vert feuille | `#4f9d34` | `#488e2f` | 15 |
| rose | `#f76c9a` | `#ff7a99` | 14 |
| peau | `#f2cdb4` | `#f3ccb1` | 3 |
| mur beige | `#f5efe2` | `#f4ebde` | 4 |

Les rouges tirent vers l'orange, les verts foncent. Ça ne ternit pas (la saturation bouge de ±0,05). Avec la matrice et l'étiquette BT.709, l'erreur tombe à 3/255. Quel lecteur lit quoi (TikTok, QuickTime, Chrome) : **non vérifié**.

### 3.7 Étalonnage du master — n'aide pas, retire souvent

- Looks : `bin/video-studio/fx-grades.mjs:17-28`. Pas de LUT. Pas d'étalonnage par défaut : un plan sans `grades` sort tel quel. Finition par défaut : grain seul (`fx-spec.mjs:50`).
- Effet mesuré de chaque look sur le plan de base h99 S3 (C\* 19,5, neutre 37 %), à la force que les agents emploient :

| Look (force) | saturation du filtre | C\* | neutre | vif |
|---|---|---|---|---|
| aucun | — | 19,5 | 37 % | 1 % |
| dread 0,55 | ×0,67 | 13,9 | 40 % | 0 % |
| power 0,6 | ×0,73 | 15,4 | 39 % | 0 % |
| night 0,5 | ×0,875 | 18,8 | 36 % | 1 % |
| cold 0,5 | ×0,95 | 19,8 | 28 % | 1 % |
| warm 0,45 | ×1,054 | 21,2 | 29 % | 1 % |
| neon 0,5 | ×1,25 | 25,1 | 9 % | 19 % |
| turn 0,55 | ×1,066 + rouge/bleu | 28,4 | 8 % | 33 % |
| essai : saturation ×1,25 seule | ×1,25 | 25,3 | 10 % | 32 % |
| essai : saturation ×1,4 + contraste 1,1 | ×1,4 | 28,3 | 8 % | 35 % |

- Ce que les agents choisissent (20 épisodes, 26 599 images) : 59 % des images sans étalonnage. Sur les 10 788 images étalonnées : cold 2 590, warm 2 511, dread 2 438, turn 2 237, flashback 756, power 149, neon 107. Soit 55 % sous un look qui retire de la couleur, 1 % sous le seul look qui en ajoute franchement.
- La levée d'exposition (`exposure-lift.mjs:28`) rend un peu de saturation (×1,05 pour un clip de luma 80) : négligeable.

### 3.8 Le contrôle « brûlé » pousse-t-il au terne ? — Non pour les lampes, oui pour l'ambiante

- `exposure.mjs:7-9` : sombre sous 80, brûlé à partir de 205. Les plans mesurés sont entre 80 et 198 : le contrôle « brûlé » ne se déclenche presque jamais. Il ne fait pas baisser les lampes.
- Le vrai effet est ailleurs. Toutes les phrases de correction disent la même chose : exposure 1,2 à 1,4, ambient 0,7 à 0,9, murs clairs (`exposure.mjs:25` et `:29`, `director-light.mjs:8`, `manual.mjs:13`, `check-stills.mjs` `nextStep`). Elles fabriquent l'image mesurée : claire, plate, pâle.
- Aucun contrôle ne regarde la couleur. `video_check_shots` et le master ne mesurent que la luma moyenne (`exposure.mjs`, `master-luma.mjs`).

## 4. Expériences

Copie de `h99oryz_7_g` dans le scratchpad, rendu local 540×960, plans S3 (couloir, large, 39 images) et S18 (cafétéria, large, 38 images). 6 rendus. La copie a été remise à l'état d'origine, le verrou est libéré.

| Rendu | Variante | Plan | C\* moy | neutre | vif | luma | écart | colorful | couleur moyenne |
|---|---|---|---|---|---|---|---|---|---|
| R1 | base | S3 | 19,5 | 37 % | 1 % | 162 | 149 | 55,4 | `#b2a086` |
| R1 | base | S18 | 18,2 | 27 % | 1 % | 179 | 151 | 38,2 | `#c6b194` |
| R2 | palette : murs S ×4 (0,30 à 0,50), sols S ×2,5, même teinte | S3 | **30,7** | **9 %** | 39 % | 139 | 113 | 77,2 | `#a3885d` |
| R2 | palette | S18 | **32,6** | **6 %** | 57 % | 146 | 106 | 63,8 | `#ac905c` |
| R3 | plafond caché (la clé peut-elle entrer ?) | S3 | 20,7 | 36 % | 2 % | 134 | 178 | 60,1 | `#978468` |
| R4 | lampes ×3 | S3 | 20,1 | 18 % | 1 % | 182 | 160 | 55,6 | `#c6b499` |
| R5 | lumière neutre (`hemiSky #fff7ec`, `hemiGround #b0a595`, ambient 0,5, exposure 1,12) + lampe clé à ombre, intensité 14 | S3 | 17,1 | 17 % | 0 % | 151 | 133 | 45,2 | `#a2967f` |
| R6 | palette + lumière neutre + lampe clé | S3 | 28,4 | 9 % | 37 % | 129 | 115 | 66,3 | `#947f57` |
| R6 | palette + lumière neutre + lampe clé | S18 | 30,0 | 8 % | 19 % | 140 | 107 | 54,6 | `#a18a5a` |

Images :
- `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/S3-base_palette_neutre_palette+neutre.png` (R1, R2, R5, R6 côte à côte)
- `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/S18-base_palette_palette+neutre.png` (R1, R2, R6)
- `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/S3-base_sans-plafond_lampes-x3.png` (R1, R3, R4)
- Clips : `r1-base-S3.mp4`, `r1-base-S18.mp4`, `r2-palette-S3.mp4`, `r5-neutre-cle-S3.mp4`, `r6-palette-neutre-cle-S3.mp4`, `r6-palette-neutre-cle-S18.mp4`, même dossier.

Ce que les essais montrent :
- **R2** : la palette est le levier le plus fort mesuré. C\* +57 % (S3) et +79 % (S18), part neutre divisée par 4. Le mur « vert menthe » devient enfin vert. Mais l'image vire à l'ocre uni : la teinte est gardée, et la lumière orange la renforce. Une palette plus saturée ne suffit pas, il faut des teintes différentes entre mur, sol et meubles.
- **R3** : plafond caché, l'intérieur ne change presque pas. La clé est bien arrêtée, par les murs autant que par le plafond.
- **R4** : lampes ×3, image plus claire, pas plus colorée, toujours sans ombre au sol.
- **R5** : lumière neutre sur palette pâle, l'image devient **plus grise** (C\* 19,5 → 17,1). La teinte orange du préréglage cachait le blanc des murs. Corriger la lumière sans corriger la palette aggrave.
- **R6** : les deux ensemble, la couleur tient (C\* 28,4) sans le voile orange du plafond, mais l'image reste plate : toujours aucune ombre.
- **Aucune variante ne donne une image qu'on dirait réussie.** Les essais établissent les causes. Ils ne valident pas encore un réglage cible.

Mesures sans rendu : étalonnages du master (tableau 3.7), matrice d'encodage (tableau 3.6), budget de lumière (tableau 3.2).

## 5. Pistes de correction, classées par gain / coût

### Piste 1 — Consigne de palette + contrôle « image fade » (gain fort, coût faible, P2)

- **Quoi.** a) Consigne : grandes surfaces en couleur franche, saturation 0,25 à 0,50, valeur 0,60 à 0,88, mur, sol et meubles de teintes différentes, plafond clair mais pas blanc, au plus un mur blanc cassé. Retirer « tons moyens à clairs » et « éclaircis les murs » comme remède unique. b) Contrôle chiffré à côté de « brûlé » et « sombre » : C\* moyen, part neutre, part de la teinte dominante.
- **Fichiers.** `bin/video-studio/manual.mjs:13` et `:15` (c'est le texte servi aux agents MCP par `video_manual`), `bin/video-studio/director-light.mjs:8`, `bin/video-studio/director-messages.mjs:81`, `bin/video-studio/set-quality.mjs:76-82` (étendre « murs gris » à « murs sans couleur » : S < 0,15 sur toutes les grandes surfaces), `bin/video-studio/exposure.mjs` (mesure de couleur à côté de `meanLuma`, phrases de correction `:25` et `:29`), `bin/video-studio/check-stills.mjs` (`checkFrames`, `nextStep`), `bin/video-studio/master-luma.mjs` (même mesure sur la vidéo finale), `plugins/cozyclay/skills/cozyclay-video/SKILL.md:40-41`. Test : `test/verify-video-studio-p<N>.mjs`.
- **Preuve.** R2 : C\* 19,5 → 30,7 et 18,2 → 32,6, neutre 37 % → 9 % et 27 % → 6 %.
- **Seuils à caler.** Départ proposé pour un plan large : C\* moyen < 22 ou neutre > 30 % = fade. Sur les 11 clips du tableau 2.1, ce seuil signale 7 plans (les 7 premières lignes). Il laisse passer ep767-S20, beige sur beige à l'œil (orange 86 %) : d'où le troisième critère, la part de la teinte dominante. À recaler sur des images de référence (non vérifié).
- **Risques.** Un plan serré sur un visage devant un mur a peu de couleur par nature : limiter le contrôle aux plans larges et moyens-larges, comme le contrôle de décor. Les looks `noir`, `dread`, `flashback` sont ternes par choix : les exempter comme `DARK_LOOKS` dans `master-luma.mjs`. Une palette saturée de même teinte donne de l'ocre uni (R2) : d'où la règle des teintes différentes.

### Piste 2 — Éclairage des intérieurs : une clé qui entre et des ombres (gain fort, coût moyen à élevé, P2/P3)

- **Quoi.** a) Dans un décor fermé, la clé ne doit plus être arrêtée par l'enveloppe : plafond et murs sans ombre portée pour la clé, ou clé remplacée par une lampe intérieure. b) Rendre une ombre de contact sous le look toon (occlusion aujourd'hui coupée). c) Refaire `interior` et `day` pour l'intérieur : lumière d'ambiance presque neutre, rebond du sol clair (le plafond ne doit plus sortir gris), part sans direction réduite.
- **Fichiers.** `src/stage-lighting.js:67` et `:77` (recettes), `:136`, `:149-150` ; `src/stage-finish.js:29` (`fill: 2.2`) et `:32` (`occlusion: false`) ; `src/room.jsx:172-188` ; `src/props.jsx:51-90` (ombre portée des primitives) ; `src/scene-light-place.js`, `src/object-look.js:30` (lampes ×0,35), `src/stage-finish-surface.js:78` (nappe plate). Côté consigne : `manual.mjs:13`, `director-light.mjs:8-10`, `exposure.mjs:25` (retirer « ne descends pas ambient sous 0,7 »), `bin/video-studio/dress-set.mjs:29-53` (si un préréglage d'intérieur change).
- **Preuve.** Budget 3.2 : 100 % de la lumière sans ombre en intérieur. Calcul : le mur d'ep77 sortirait `#f5e8d1` au lieu de `#bdbdb8` si la clé l'atteignait. R3, R4, R5 : aucun réglage accessible à un agent ne fait apparaître une ombre au sol.
- **Non vérifié.** Aucun rendu n'a pu valider cette piste : l'essai « occlusion rallumée » était prêt (copie de `dist/` modifiée dans le scratchpad) et n'a pas été lancé. La cause de l'absence d'ombre des lampes reste à trouver avant de coder.
- **Risques.** Touche le look toon validé par le propriétaire du Studio le 2026-11-16 (commentaires de `stage-finish.js` et `stage-lighting.js`) : à faire dans un préréglage ou une option propre à Video Studio, pas en changeant le look pour tous. Ombres dures sur les visages à surveiller. Les épisodes déjà rendus changeraient d'aspect au prochain rendu.

### Piste 3 — Étalonnage de base au master (gain moyen, coût faible, P2)

- **Quoi.** Un étalonnage de base appliqué à tout plan sans look : saturation ×1,2 à ×1,25, contraste ×1,06, sans vignette. Réglable et coupable dans `finish`, comme le grain. Baisser la désaturation de `dread` (×0,4 à pleine force) et `power` (×0,55). Dire dans le manuel quels looks retirent de la couleur.
- **Fichiers.** `bin/video-studio/fx-spec.mjs:50` (`FINISH_DEFAULT`, `compileFinish`), `bin/video-studio/master-fx.mjs` (`buildSegmentFilters`), `bin/video-studio/fx-grades.mjs:17-28`, `bin/video-studio/manual.mjs` (`PLAN`, `grades`), `plugins/cozyclay/skills/cozyclay-video/SKILL.md:110`.
- **Preuve.** Saturation ×1,25 seule sur R1 : C\* 19,5 → 25,3, neutre 37 % → 10 %, sans rendu. `dread 0,55` : C\* 19,5 → 13,9.
- **Risques.** C'est un pansement : il renforce la teinte unique (plus d'orange, pas plus de teintes) et ne crée aucune ombre. À faire après ou avec la piste 1, jamais à sa place. Peaux à surveiller au-delà de ×1,3.

### Piste 4 — Matrice et étiquette BT.709 à l'encodage (gain faible mais sûr, coût très faible, P1)

- **Quoi.** Convertir en BT.709 et étiqueter les flux (`scale=out_color_matrix=bt709:out_range=tv`, `-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv`) sur les quatre encodages.
- **Fichiers.** `bin/video-studio/clip-frames.mjs:105-106`, `bin/video-studio/render-clips.mjs:70-71`, `bin/video-studio/master.mjs:170`, `bin/video-studio/master-fx.mjs:80`. Vérifier aussi `bin/video-studio/modal_render.py` (non lu).
- **Preuve.** Tableau 3.6 : écart 15/255 → 3/255.
- **Risques.** Les filtres du master qui passent par le RGB (`colorbalance`) doivent lire et écrire la même matrice, sinon l'erreur revient. Les clips en cache gardent l'ancienne matrice : ne pas mélanger anciens et nouveaux clips dans un même master. Dans mon essai les étiquettes primaires et transfert ne sont pas sorties (`bt709/unknown/unknown`) : la ligne de commande exacte reste à valider.

### Piste 5 — Personnages : rendre l'ombre colorée du MToon (gain inconnu, coût moyen, P2)

- **Quoi.** Garder la couleur d'ombre du fichier (`shadeColorFactor`) dans le palier d'ombre, et ne plus appliquer le facteur 0,86 aux vêtements.
- **Fichiers.** `src/imported-rig-root.js:17-25`, `src/stage-finish-surface.js:13`.
- **Preuve.** Lecture du fichier `episodes/h99oryz_7_g/cast/katie.vrm` seulement. Aucun essai. **Non vérifié.**
- **Risques.** Touche le Studio. À ne traiter qu'après les pistes 1 et 2.

## 6. Ce que je n'ai pas pu vérifier

- Les repères « anime coloré » : aucune image de référence mesurée. Seule l'échelle Hasler est publiée.
- Les matériaux des GLB de bibliothèque.
- Les extérieurs : brouillard et préréglages `golden`, `dusk`, `night`, `stage` non testés (un essai `overcast` → jour fait en complément).
- Le rendu GPU (Modal) : supposé identique au rendu local, non comparé. `modal_render.py` non lu.
- Le comportement des lecteurs face à un fichier sans étiquette de couleur.
- L'effet de la conversion MToon → standard sur la plainte.
- Une vidéo finale après master : aucune sur le poste, les mesures portent sur des clips.
- Validation à l'œil par Pulsy : à demander sur les deux planches de la section 4.

## 7. État du dépôt

Aucun fichier suivi modifié par cet audit, `dist/` non touché (les essais sur le rendu utilisent une copie dans le scratchpad). Seul ce fichier est créé. `git status` montre aussi `src/lowvis/engine-simple/engine.js` modifié et deux fichiers neufs (`first-grip.js`, `test/lowvis/verify-carry-first-frame.mjs`) : ils ne viennent pas de cet audit.

## Complément (2026-12-09, suite)

Audit seul, aucun fichier suivi modifié hors cette note, `dist/` non touché (occlusion : copie `fake/dist` du scratchpad). Outils de la suite : `/private/tmp/claude-502/s/394124409802/scratchpad/audit-couleurs/suite/` (`variante2.mjs`, `variante2-a.mjs` = version finale, `variante-rue.mjs`, `cadres.mjs` = images fixes d'un plan par Studio headless, `sonde-*.mjs`, `rendu2.sh`, `m.mjs`/`m2.mjs` = mesure avec `mesure.mjs`). 5 rendus de clips (R7 à R10, R9b) sous verrou, plus 9 sessions de sonde (images fixes) sous le même verrou. Copies d'épisode remises à l'état d'origine (vérifié par `cmp`).

### C.1 Cause de l'absence d'ombre : une lampe ponctuelle à ombre n'éclaire rien

Mesures (sondes `sonde-lampes.mjs`, `sonde-point.mjs`, `sonde-mini.mjs`, couloir de h99, même cadre, luma du sol par bandes) :

| Lampe d'essai (1,9 · 2,75 · 3,4) | luma du sol (8 bandes) | ombres des personnages |
|---|---|---|
| éteinte (intensité 0) | 169 181 181 180 177 178 177 175 | — |
| point-light 14, `shadow: true` | **169 181 181 180 177 178 177 175** (pixels identiques à éteinte) | aucune |
| point-light 14, `shadow: false` | 174 187 190 196 197 200 200 199 | aucune (pas d'ombre demandée) |
| spot-light 60, angle 40, `shadow: true` | 185 204 211 217 218 221 218 189 | **oui, au sol, nettes** |
| point-light 14, `shadow: true`, look toon coupé (`window.__cozyFinish("off")`) | identique à éteinte | aucune |
| idem avec `shadow.bias` 0 / +0,002, `near` 0,1 | identique à éteinte | aucune |

- **Cause.** Une lampe ponctuelle qui porte une ombre est entièrement « dans l'ombre » dans une pièce fermée : elle n'ajoute aucun photon. Dans une scène minimale (sol + cube, rien autour), la même lampe éclaire mais le cube ne projette rien. Les deux cas disent la même chose : la lecture de la carte d'ombre en cube renvoie le mauvais occultant (en pièce : un mur ou le plafond, donc tout est ombré ; à vide : rien, donc tout est éclairé). Les spots (carte d'ombre 2D) marchent.
- **Hors de cause** (vérifié) : le look toon (même résultat look coupé), les drapeaux du sol et des meubles (`src/props.jsx:51-94` `castShadow`/`receiveShadow` sur toutes les primitives, `src/imported-mesh.jsx:66-67`, `src/imported-rig-root.js:58-59` ; sonde : 172 meshes portent, 174 reçoivent), la shadow map (allouée, 512², near 0,03, far 40), le biais, le plafond de 4 ombres (`src/object-look.js:44`, non atteint).
- **Où.** Création : `src/scene-lights.jsx:31-47` (`makeLight` : `castShadow` sur une `PointLight`, carte 512, near 0,03, far `SHADOW_FAR`), far mis à jour `src/scene-light-place.js:67-73`. Mode d'ombre : `src/App.jsx:4440` (`shadows="percentage"` = PCF, donc chemin `samplerCubeShadow`). Rendu : three 0.187, `node_modules/three/src/renderers/webgl/WebGLShadowMap.js:246-263` (cube de profondeur + `LessEqualCompare`) et `getPointShadow` dans `node_modules/three/src/renderers/shaders/ShaderChunk/shadowmap_pars_fragment.glsl.js`. Moteur WebGL du rendu local : `ANGLE (Intel, ANGLE Metal Renderer: Intel Iris Plus Graphics 655)`. La ligne fautive dans three ou ANGLE n'est pas isolée.
- **Ce qui le déclenche.** La consigne : `bin/video-studio/manual.mjs:13` et `bin/video-studio/director-light.mjs:9` demandent « point-light ou spot-light, shadow: true ». Sur 21 épisodes : **89 lampes ponctuelles sur 174 ont `shadow: true`** (14 épisodes) ; 3 spots seulement. Dans h99, la lampe `key_couloir_1` (3,4) était donc éteinte de fait, pas seulement « enfermée dans le néon » (§3.3), et la lampe d'essai de R5/R6 (intensité 14) n'a rien éclairé : R5 et R6 ont été faits sans lampe clé.

Images : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/suite-lampes_point-ombre_point-sans-ombre_spot-ombre_spot-sans-ombre.png` (ombres des personnages visibles sur le 3e panneau seulement), `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/suite-scene-minimale_point_sans-ombre_ombre_ombre-stock_look-coupe-ombre_look-coupe-sans-ombre.png`.

### C.2 Essai « occlusion rallumée » (`occlusion: true` dans la copie de `dist/`, `src/stage-finish.js:32`, appliqué `:175`)

| Image | C\* | neutre | luma | écart |
|---|---|---|---|---|
| h99 S3 base / occlusion | 19,4 / 18,8 | 38 % / 39 % | 163 / 158 | 150 / **166** |
| h99 S18 base / occlusion | 18,5 / 18,1 | 27 % / 28 % | 181 / 177 | 153 / **163** |
| clip S3 variante finale R7 / R10 (occlusion) | 26,3 / 25,6 | 8 % / 9 % | 138 / 133 | 123 / **137** |
| clip S18 variante finale R8 / R10 (occlusion) | 32,5 / 32,0 | 7 % / 7 % | 148 / 146 | 125 / **134** |

Lecture : l'occlusion ajoute une ombre de contact douce sous les chaises, les tables et les pieds, et assombrit les coins (contraste +9 à +16). Elle ne colore rien (C\* −0,5). Gain réel mais secondaire, et il demande du code (look toon validé par le propriétaire). Image : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/suite-occlusion_S3-base_S3-occl_S18-base_S18-occl.png`.

### C.3 Variante réussie en intérieur : oui pour S3 (couloir), oui à l'œil pour S18 (cafétéria)

Tout est réglable aujourd'hui par MCP, sans code : couleurs des objets, `video_dress_set lighting {…}` (le champ passe par `normalizeLighting`, `bin/video-studio/dress-set.mjs:29-53`, donc `hemiSky`, `hemiGround`, `fill` sont acceptés), `lights [{ kind: "spot-light", …, softness, shadow, aim }]` (`dress-set.mjs:92-108`), étalonnage `neon` du master (`bin/video-studio/fx-grades.mjs`). L'étalonnage est **émulé** ici par ffmpeg avec les filtres exacts de `neon` à 0,3 (`eq=saturation=1.15:contrast=1.03,colorbalance=rs=0.018:bs=0.024`), pas passé par le master.

| Clip (540×960) | C\* | neutre | vif | luma | écart | colorful | teintes |
|---|---|---|---|---|---|---|---|
| S3 base (R1) | 19,5 | 38 % | 1 % | 162 | 149 | 54,9 | orange 85 % |
| **S3 variante finale (R7)** | **26,3** | **8 %** | 9 % | 138 | 123 | 65,5 | rouge 48 %, orange 38 % (+ vert, jaune, bleu des casiers) |
| S3 variante + `neon` 0,3 | 31,2 | 7 % | 39 % | 137 | 126 | 74,1 | idem |
| S18 base (R1) | 18,6 | 26 % | 1 % | 179 | 152 | 38,2 | orange 94 % |
| S18 essai sol bleu (R7) | 18,8 | 8 % | 11 % | 150 | 127 | 55,8 | vert-cyan 40 %, rouge 31 % |
| **S18 variante finale, sol miel (R8)** | **32,5** | **7 %** | 57 % | 148 | 125 | 62,1 | orange 80 %, rouge 18 % (+ menthe, bleu des chaises) |
| S18 variante + `neon` 0,3 | 38,4 | 5 % | 60 % | 147 | 128 | 71,7 | idem |

À l'œil (planches ci-dessous) : S3 a quatre couleurs lisibles (murs sauge, mur du fond jaune, sol terre cuite, casiers bleus), un plafond crème au lieu du gris, une flaque de lumière qui entre par la droite et les ombres des personnages au sol. S18 : mur corail, murs menthe, sol miel, chaises bleues, ombres des chaises au sol. Le contraste de luma baisse (150 → 125) parce que les murs ne sont plus blancs ; l'image ne paraît pas plus plate pour autant, l'ombre et la flaque la structurent. Défauts restants : sur S18 la lampe `key_cafe_center`, rallumée (ombre retirée) et pendue à 0,6 m du plafond, dessine sur le plafond le bord de sa nappe (dessins en escalier) ; le sol terre cuite de S3 reste très présent (caméra basse, sol = 40 % de l'image).

Essais intermédiaires (images fixes, `cadres.mjs`) : palette seule S3 C\* 32,3 mais sol rouge envahissant ; palette + lumière neutre sans clé 30,2 ; sol cafétéria bleu-gris `#abbdd6` C\* 14,4 et neutre 56 % (à éviter : un bleu très pâle sort gris) ; sol bleu `#7eb2cc` trop cyan.

**Réglages exacts de la variante finale** (`suite/v7a.cclayproject`, script `suite/variante2-a.mjs`, réglages `suite/t5.json`) :
- `lighting` (on garde `preset: "interior"` et ses autres champs) : `ambient 0.4`, `exposure 1.3`, `fill 0.4`, `hemiSky "#fff6ea"`, `hemiGround "#d9ccb8"` (rebond clair : le plafond sort crème, pas gris-brun).
- Lampes ponctuelles existantes : `shadow: false` partout, intensité ×0,6 (couloir 2,04 / 1,56 / 1,5 / 1,5 / 1,68 ; cafétéria 1,86 / 1,44 / 1,44 / 1,44).
- Lampe clé ajoutée : `spot-light`, `shadow: true`, `color "#fff1d6"`, `intensity 110`, `angle 50`, `softness 0.5`, `range 0`, placée côté fenêtre, à 0,4-0,5 m sous le plafond, visant le sol où jouent les personnages : couloir (2,6 · 3,2 · 1,6) → aim (−0,8 · 0 · 0) ; cafétéria (4,2 · 3,3 · 1,0) → aim (−1,0 · 0 · 0,6).
- Palette (teinte°, saturation, valeur HSV → hex) : couloir murs latéraux 95/0,22/0,84 `#bbd6a7`, murs fond/avant 46/0,40/0,88 `#e0cb87`, lambris 165/0,40/0,56 `#568f81`, sol 14/0,32/0,76 `#c29284`, plafond 40/0,12/0,92 `#ebe1ce` ; cafétéria murs latéraux 146/0,30/0,82 `#92d1ae`, murs fond/avant 16/0,40/0,88 `#e09f87`, sol 36/0,36/0,80 `#ccaf83`, plafond 42/0,12/0,92 `#ebe2ce`.
- Master : `grades` look `neon`, force 0,3 (le seul look existant qui ajoute de la couleur sans virer).

Images et clips :
- `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/suite-S3_base_v6_v6-occl_v6-occl-neon03.png` (base, finale, finale + occlusion, + `neon` 0,3)
- `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/suite-S18_base_v6-sol-bleu_v7a-sol-miel_v7a-neon03.png`
- `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/suite-essai1-S3_base_teintes_teintes+neutre+sansombre_teintes+neutre+spot.png`
- Clips, même dossier : `suite-r7-v6-S3.mp4`, `suite-r7-v6-neon03-S3.mp4`, `suite-r7-v6-S18.mp4`, `suite-r8-v7a-S18.mp4`, `suite-r8-v7a-S18-neon03.mp4`, `suite-r10-v7a-occl-S3.mp4`, `suite-r10-v7a-occl-S18.mp4`.

### C.4 Extérieur (épisode `7708080951171026207`, décor `rue`, plan S32) : une variante, réussie

| Clip | C\* | neutre | vif | luma | écart | colorful |
|---|---|---|---|---|---|---|
| S32 base (R9b) | 9,6 | 72 % | 2 % | 99 | 165 | 24,3 |
| S32 variante (R9) | **17,5** | **15 %** | 5 % | 137 | 155 | 43,4 |
| S32 variante + `neon` 0,3 | 19,0 | 14 % | 6 % | 136 | 159 | 49,4 |

Réglages (`suite/variante-rue.mjs`) : `lighting { preset "day", sky "#bcd2e8", skyTop "#4f86c6", ambient 0.8, hemiSky "#dbe8ff", hemiGround "#9a8f78", fill 0.6, fog 0.12, exposure 1.2, shadowSoftness 0.15, envLight 1, ao 0.8, keyLight { x -4, y 10, z -6, intensity 2.1, color "#fff1da" } }` au lieu d'`overcast` (clé 0,55, brouillard 0,24, rebond `#5c5f64`) ; terrain `#a9a69b` → herbe `#7a9e5c`, chaussée `#343942` → `#515762`, trottoir `#bdbbb4` → sable rosé `#d6b9a6`. À l'œil : ciel bleu, herbe verte, trottoir rosé, ombre portée du personnage au sol ; la chaussée reste grise, c'est voulu. La « voiture rouge » (`#bb3038`) sort brun foncé : un GLB garde ses matériaux, la couleur de l'objet ne s'y applique pas.
Images : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-couleurs/suite-rue-S32_base_v2_v2-neon03.png` ; clips `suite-r9b-rue-base-S32.mp4`, `suite-r9-rue-v2-S32.mp4`, `suite-r9-rue-v2-S32-neon03.mp4`, même dossier.

### C.5 Pistes mises à jour

- **Nouvelle piste 0 — plus d'ombre sur les lampes ponctuelles (gain fort, coût très faible, P1).** Consigne : `shadow: true` réservé aux `spot-light` ; une `point-light` reste `shadow: false`. Fichiers : `bin/video-studio/manual.mjs:13`, `bin/video-studio/director-light.mjs:9`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`. Garde-fou côté code (à choisir) : avertissement dans le reçu de `video_dress_set` comme `SHADOW_CAP` (`src/object-look.js` `withShadowCapWarnings`), ou ne plus poser `castShadow` sur une `PointLight` dans `src/scene-lights.jsx:36` tant que le défaut n'est pas corrigé. Les 89 lampes existantes (14 épisodes) se rallument au prochain rendu : vérifier l'exposition des plans concernés. La correction de fond (three / ANGLE) est une tâche à part.
- **Piste 1 (palette) — confirmée.** Ajouter à la consigne la règle des teintes différentes et un exemple chiffré (tableau C.3). Avertir : un bleu ou un gris très pâle (S < 0,2, V > 0,8) sort neutre à l'image.
- **Piste 2 (éclairage intérieur) — atteignable sans code pour l'essentiel.** Consigne proposée (à mettre dans `manual.mjs:13` et `director-light.mjs:9`, donc servie par MCP) : « Intérieur : une lampe clé `spot-light` à `shadow: true` près d'une fenêtre ou d'une source, 0,4 à 0,6 m sous le plafond, `aim` sur le sol où jouent les personnages, `angle` 45 à 50, intensité 80 à 120 ; les autres lampes en `point-light` sans ombre, faibles (1,5 à 2), à plus d'un mètre du plafond ; `ambient` 0,4 à 0,5, `exposure` 1,3, `hemiSky` blanc chaud, `hemiGround` clair (`#d9ccb8`) ». Retirer « ambient 0,7 à 0,9 » et « ne descends pas ambient sous 0,7 » (`exposure.mjs:25`). L'occlusion (`stage-finish.js:32`) reste une piste de code, gain secondaire (C.2).
- **Piste 3 (étalonnage)** : `neon` 0,3 donne +4 à +6 de C\* sans dérive visible ; à proposer en consigne tout de suite, l'étalonnage de base par défaut reste une piste de code.
- **Seuils du contrôle « fade »** : le critère « au moins 2 teintes au-dessus de 20 % » échoue sur S18 final (orange 80 %), jugé réussi à l'œil : l'histogramme pondéré par la chroma est dominé par le sol. Compter la part neutre et le C\* moyen, et la teinte dominante seulement au-delà de 90 %, ou par zone.

### C.6 Ce qui reste non vérifié

- La ligne fautive (three 0.187 ou ANGLE Metal sur GPU Intel) ; le comportement des ombres de lampes ponctuelles sur le rendu GPU Modal (NVIDIA) : si elles y marchent, rendu local et Modal diffèrent déjà.
- L'étalonnage `neon` 0,3 passé par le vrai master (émulé par ffmpeg ici).
- Les réglages de C.3 sur d'autres décors et d'autres caméras (deux plans d'un épisode) ; les plans serrés.
- Validation à l'œil par Pulsy des planches C.3 et C.4.
- Les points de §6 restants (références anime, GLB, MToon, lecteurs, Modal, master).
- Outil : rouvrir un projet dans la même page du Studio headless ne recharge pas le décor (constaté avec `cadres.mjs`, contourné par une page par projet) ; sans incidence sur `render-clips` qui n'ouvre qu'un projet.
