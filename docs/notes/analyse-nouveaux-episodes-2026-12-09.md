# Analyse des 4 nouveaux épisodes — 2026-12-09

Source : archive `episodes/CozyClay-episodes-sans-medias.zip` (sans images, sans son, sans clips).
Code de référence : `feat/video-studio` à `0880e3f4` (après le pull de ce matin).

## Ce qui a été mesuré, et comment

- Journaux `out/journal.md` et `log/journal.jsonl` de chaque épisode (temps, échecs, boucles, temps morts, notes laissées).
- `video_check_shots` **relancé avec le code actuel** sur des copies des épisodes, sans juge et sans réseau
  (`/private/tmp/claude-502/s/394124409802/scratchpad/check.mjs`). Les images fixes manquent dans l'archive : seules les
  mesures géométriques ont tourné (visage, tête dans le cadre, corps dans un meuble, moment du contact). Les contrôles sur image
  (mur nu, brûlé, lisibilité) n'ont pas tourné.
- Variété des plans lue dans `timeline.json` ; son et luminosité finale dans `out/report.json` et `out/mixcheck.json`.

Heure des épisodes : le 8 au soir, après les derniers commits de l'autre agent (20:11). On ne peut pas savoir quelle version du code
tournait sur le poste qui les a fabriqués (`~/Musique/2d/CozyClay`).

## Vue d'ensemble

| Épisode | Voie | Plans | Durée | Fabrication | Appels (échecs) | État |
|---|---|---|---|---|---|---|
| `0jjs-00fzwo-v3` « Qui lui a appris à parler comme ça ? » | Studio (gpt-6.1-sol) | 14 | 40 s | 41 min | 87 (8) | fini |
| `ep-7707761003336895775` « Mon premier jour… » | MCP (agy) | 35 | 81 s | 1 h 26 | 81 (16) | fini |
| `h99oryz_7_g` « Amoureuse de son garde du corps… » | MCP (agy) | 42 | 87 s | 1 h 15 | 88 (3) | fini |
| `7708080951171026207` « Mon petit ami m'a accusée… » | Studio | 36 | 115 s | arrêté | 185 entrées (16) | **inachevé** (étape `review`, 8/9) |

Les trois dossiers `0jjs-00fzwo`, `0jjs-00fzwo-v2`, `ep-0jjs_00fzwo` ne contiennent qu'un fichier de suivi : des essais arrêtés au démarrage.

## Ce qui va bien

- **Variété des plans respectée** : aucun plan qui reprend la taille et la vue du plan d'avant, dans les 4 épisodes.
  Inserts et B-roll : 3/14, 5/35, 8/42, 7/36. Tailles de plan bien réparties (du plan large au très gros plan), vues variées
  (face, trois-quarts, plongée, contre-plongée).
- **Son et image finale propres** : −14 LUFS partout, aucun plan sombre au master, mixcheck validé au final.
- **h99oryz_7_g** : propre au contrôle géométrique actuel (0 défaut). 4 objets tenus par `hold` acceptés, 6 assises.
- Rendu GPU stable : 3,1 à 3,2 s de calcul par seconde de vidéo, 0 part en échec.

## Problèmes trouvés

### 1. Un objet tenu contre le buste est refusé → l'agent abandonne `hold` (à corriger, cause trouvée)

`ep-7707761003336895775`, S01 : Théo à genoux tient un bouquet contre lui. `video_animate_shot` refuse :
« theo's body is 131 mm inside bouquet_theo (deepest part: Spine) ». Même refus sur S03 (avant-bras, 73 mm) et S18
(livres de Lina, 112 mm).

Cause, dans `src/lowvis/pi/inside.mjs` (en-tête, l. 9-11) : pendant un `hold`, **seul l'avant-bras** de la main qui tient est
exempté ; le reste du corps est mesuré contre l'objet comme contre un meuble. Un bouquet ou des livres serrés contre la poitrine
sont donc refusés.

Conséquence : l'agent a retiré tous les `hold` et posé les bouquets en `ride` (objet collé au personnage). Le nouveau chemin
« objet dans la main visible » (lot Gestes G2) n'a **pas servi** dans cet épisode.

Correction proposée (à valider) : exempter tout le haut du corps du personnage qui tient (buste, bras, mains) contre l'objet qu'il
tient, pendant le `hold` seulement. Les autres personnages et les autres objets restent mesurés.

### 2. Boucle de cadrage sur S17 : 9 échecs de suite (amélioration)

`ep-7707761003336895775`, 22:36-22:39 : `video_frame_shot` sur S17, 10 essais (hauteur, décalage, vue, taille). À chaque essai,
un autre obstacle cache la tête de Lucas : un mur, puis le bouquet, puis un tableau. Le message ne propose une vue dégagée que
quand l'autre côté est libre (« The other side is clear »), ce qui n'arrive pas ici. Aucun des 10 essais n'a écrit de caméra ; l'agent est passé à la suite.

Amélioration proposée : quand le plan est bloqué, l'outil essaie lui-même les vues voisines (face, trois-quarts gauche et droite,
plongée) avec la taille prévue, et renvoie la première dégagée. L'agent n'a plus à chercher à l'aveugle.

À noter : un bouquet tenu compte ici comme « meuble » qui cache le visage. C'est peut-être juste (il est devant la tête), mais le
point 1 peut aussi jouer.

### 3. Défauts livrés que le contrôle actuel signale

Relancé avec le code d'aujourd'hui :

| Épisode | Plan | Défaut |
|---|---|---|
| ep-7707… | S06 | Chloé de profil (92°) et sa tête sort du cadre sur 9 des 12 images |
| ep-7707… | S01 | tête de Théo hors cadre au contact (2 images sur 12) |
| ep-7707… | S15 | corps de Lina 8 cm dans `livres_lina` (dans `motions/S15.json`, les livres sont déplacés à un point fixe, pas tenus) |
| ep-7707… | S03, S09 | contact avec le bouquet à 82-83 % du plan (note) |
| 0jjs-v3 | S8 | père tête baissée, yeux invisibles (déjà parti en note pendant la fabrication) |

Le journal de `ep-7707…` dit « 35 plans animés et cadrés » sans relance finale de `video_check_shots` après le dernier
`video_frame_shot`. Possible aussi que le poste tournait sur une version plus ancienne de ces contrôles.

### 4. Studio : l'éditeur se déconnecte (bloquant sur 7708)

`7708080951171026207` s'arrête à l'étape `review` après 13 erreurs « NO_EDITOR: Live editor disconnected » (dont 2 sur
`video_check_shots`) et une « UNCERTAIN_APPLY ». Même erreur 3 fois sur `0jjs-v3`, plus un `script` coupé à 120 s.
Ce n'est pas un défaut du contenu : l'onglet de l'éditeur s'est fermé ou a planté. À vérifier de ton côté : onglet resté ouvert,
mise en veille du poste, mémoire de l'onglet.

Notes laissées par le réalisateur sur 7708 : décors trop nus (appartement S2, S8 ; hôpital S35), S35 brûlé (213/255), Charles et
Emma sans animation, `video_check_shots` non lancé après deux cadrages, une action « clés de voiture » non réalisée.

### 5. Autres points

- `0jjs-v3` : « poing fermé » remplacé par un geste de victoire. Les poses de main (`fist`) existent depuis le lot Gestes ;
  l'agent Studio ne les a pas utilisées. Soit sa session a démarré avant la mise à jour du manuel, soit la consigne n'est pas assez
  visible. À revoir sur le prochain épisode.
- Temps morts côté agent (pas des outils) : 17 min 32 s et 7 min 29 s sur `ep-7707…`, 12 min sur `h99…`. Probablement la
  réflexion de l'agent ou une attente de ta part.
- Master long sur `h99…` : 9 min 9 s, dont 5 min 26 s d'assemblage (42 plans, 7 calques, 15 effets).
- `7708` : 18 plans fixes (`static`) sur 36. Ce n'est pas une erreur, mais c'est le moins dynamique des 4.

## Rendu local des objets tenus (ajout du 2026-12-09)

Rendu avec le code à `0880e3f4` (540×960). Planches et clips : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-objets-tenus/`.

| Plan | Comment l'objet est tenu | Ce qu'on voit |
|---|---|---|
| h99 S24 (téléphone) | `hold` | dans la main, devant le visage |
| h99 S29 (gobelet) | `hold` | dans la main ; bras tendu raide sur le côté |
| h99 S1 (téléphone) | `hold` | hors du cadre presque tout le plan |
| ep77 S03 (bouquets, livres) | `ride` sur `RightHand`, décalage `[0, 0.14, 0.18]` | **bouquets qui flottent** à 20-40 cm de la main ; pile de livres en l'air |
| ep77 S01 (bouquet) | idem | tiges plantées dans le visage et le buste en gros plan |
| ep77 S25 (pancarte) | `ride` sur `RightHand` | grand panneau qui coupe le visage en deux |

Lecture : avec `hold`, l'objet est dans la main. Les objets qui flottent viennent tous de `ride` avec un décalage fixe dans le
repère de la main : le décalage tourne avec le poignet et éloigne l'objet. L'agent a pris `ride` parce que `hold` était refusé
(problème 1). Aucun contrôle ne mesure la distance objet-main en dehors de l'image du contact.

Corrections ajoutées à la liste :
- refuser (ou convertir en `hold`) un `ride` sur une main, ou au minimum refuser un objet collé à une main dont la boîte est à plus
  de 10 cm de la paume ;
- mesurer la distance objet-main sur tout le plan, pas seulement à l'image du contact.

## Vue de dessus (question de Pulsy)

- **Studio** : une vue de dessus existe (encart de l'éditeur, image « top-view plan » envoyée à l'agent sur les demandes de mise
  en place). Elle n'est plus envoyée à chaque tour : `bin/agent/studio-review.mjs` note qu'elle n'a mené à aucune correction
  sur 12 tours.
- **Moteur** : la planche sait dessiner une vue de dessus (`src/lowvis/pi/render.mjs`, `view: "top"`), accessible par
  `motion_compile` avec `look`. Mais `video_animate_shot` ne renvoie que la planche vue depuis la caméra du plan.
- **MCP** : aucun outil ne donne aujourd'hui un plan 2D du décor avec meubles, personnages, objets et caméras nommés.

## Suite proposée

1. Corriger le point 1 (objet tenu contre le buste), avec un test qui échoue avant et passe après. Petit lot, un fichier principal
   (`src/lowvis/pi/inside.mjs`) et son test.
2. Ajouter au point 2 la recherche automatique d'une vue dégagée dans `video_frame_shot`.
3. Relancer un épisode Studio en surveillant l'onglet de l'éditeur (point 4).

Les points 1 et 2 changent le comportement des refus et du cadrage : j'attends ton accord avant de les lancer.
