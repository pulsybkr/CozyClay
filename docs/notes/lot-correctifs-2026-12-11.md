# Lot « correctifs » de la vague 1 (2026-12-11)

Branche `feat/video-studio`. Quatre correctifs indépendants et un test neuf, `test/verify-video-studio-p83.mjs`. Rien n'a été commité. Modal n'a pas été appelé : les tests ont tourné avec `COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9`.

## 1. Un sol nommé comme un meuble

**Constat** (`lot-V2a-sols-murs-2026-12-11.md`, « Constat annexe ») : un sol nommé `sol_bureau` n'était pas reconnu comme dalle de sol, parce que le mot « bureau » le classait comme meuble. La règle (`NON_FLOOR_NAME`) était recopiée dans deux fichiers.

**Correctif** : une seule règle, `isNonFloorName(name)`, exportée par `src/floor-slab.js` et importée par `bin/video-studio/floor-height.mjs`. Le nom est découpé en mots, et **le premier mot parlant l'emporte** :
- `sol`, `floor` ou `ground` en premier : c'est un sol. Exemples : `sol_bureau`, `floor_desk`, `grand_sol_bureau`.
- Un mot de meuble, de bordure, de tapis ou de plafond en premier : ce n'est pas un sol. Exemples : `bureau`, `tapis_sol`, `desk_floor`, `plafond_bureau`.

C'est un peu plus strict que « contient `sol_` ». Avec cette dernière règle, `tapis_sol` serait devenu une dalle recalibrable, alors que c'est un tapis.

**Effet** : le Studio laisse `sol_bureau` s'enfoncer de son épaisseur (`floorSlabMinY`), au lieu de le remonter à y = 0. `video_dress_set` le voit comme un sol (`floorInfo`) et ramène son dessus à 4 mm (`recalibrateFloorSlabs`). Le commentaire de `set-trim.mjs` qui citait ce cas a été mis à jour.

## 2. Les plans arrivent en avance au montage

**Hypothèse de départ** (les transitions raccourcissent la vidéo) : **non confirmée.** Dans le master, une transition n'est qu'un effet sur les bords des deux segments (`master-fx.mjs` `segmentItems`). Il n'y a ni chevauchement ni `xfade`, et chaque segment garde son nombre exact d'images (`fx-filters.mjs` : `tpad` puis `trim=end_frame`).

**Cause trouvée** : la version de ffmpeg de l'image Modal. Le master local relu sur `dd8f2vzcu3q`, en lecture seule et en basse définition, donne :

| ffmpeg | segments (somme) | après le raccord (`-f concat` puis réencodage) |
|---|---|---|
| 6.1.1 (poste local) | 1162 images | 1162 images, 48,417 s |
| 5.1.9 (Debian bookworm, docker) | 1162 | 1162 |
| 7.1.6 (Debian trixie, docker ; `debian_slim` de Modal) | 1162 | **1141 images, 47,541667 s** |

Le MP4 final de dd8f2 a exactement 1141 images et dure 47,541667 s, soit 21 images de moins, une par raccord (22 segments). Avec ffmpeg 7, le démultiplexeur `concat` fait commencer chaque MP4 de la liste une image trop tôt. En cause : la liste d'édition (edit list) que libx264 écrit pour ses B-frames. Les horodatages reculent (copie : 1162 paquets pour 47,54 s), et le réencodage à cadence fixe jette les doublons. La détection de coupes sur le MP4 final montre une avance qui grandit d'environ une image par raccord. Elle vaut 16 images (0,67 s) à S18, l'insert de la montre, et 21 images à la fin.

**Correctif** (code partagé, celui que Modal lance aussi par `MASTER_SCRIPT`) : les segments intermédiaires sont encodés en MPEG-TS (`.ts`) et non plus en MP4. `master-fx.mjs` exporte `segmentFile(dir, seg)` et `concatListText(files)`, et `master.mjs` les utilise. Le reste ne change pas : même encodeur, mêmes filtres, même passe d'assemblage. Le TS porte des horodatages simples, sans liste d'édition. Avec ce correctif, 1162 images pour 48,417 s sous 6.1 comme sous 7.1, aussi bien en réencodage (grain, calques, sous-titres) qu'en `-c:v copy` vers MP4. La voix et les sous-titres ne bougent pas : ils suivent déjà la timeline, et c'était l'image qui prenait de l'avance.

J'ai d'abord essayé les directives `duration` dans la liste `concat`. Elles corrigent la copie, mais pas le réencodage (1157 images sous 7.1). Je les ai écartées.

## 3. README du moteur

`src/lowvis/README.md`, « Not done » : la ligne « Attaching a prop to a body point, doors » est remplacée.
- Attacher un objet à un point du corps existe : `ride { joint, of, at }` (`engine-simple/ride.js`). Ce qui manque encore, c'est qu'il reste attaché d'un plan au suivant : chaque plan le refait.
- Une porte ou un couvercle est un objet séparé (son propre battant), tourné autour de sa charnière par `tip { pivot, axis, deg, over }` (exemples à la fin du texte de spec d'`engine.js`). Ce qui manque encore, c'est une charnière qui le tienne seule à son cadre.

## 4. Les matières des pièces sculptées

`mcp/tool-handlers.mjs` (`sculpt_object`) et `src/commands/objects.js` (`object.sculpt`) ne recopient plus la liste des matières. Ils la lisent dans `MATERIAL_PRESETS` (`src/material-presets.js`) : 24 matières, dont les 10 matières de pièce. Pour respecter le cliquet, `tool-handlers.mjs` reste à 1695 lignes pures : l'import tient sur la ligne d'un autre import, comme la ligne 37 le fait déjà.

## Fichiers

- Point 1 : `src/floor-slab.js`, `bin/video-studio/floor-height.mjs`, `bin/video-studio/set-trim.mjs` (commentaire)
- Point 2 : `bin/video-studio/master-fx.mjs`, `bin/video-studio/master.mjs`
- Point 3 : `src/lowvis/README.md`
- Point 4 : `mcp/tool-handlers.mjs`, `src/commands/objects.js`
- Test : `test/verify-video-studio-p83.mjs` (présent dans `npm run test:manifest`) ; `test/verify-video-studio-p80.mjs` (point 1, cas mis à jour) ; `test/verify-sculpt-repeat.mjs` (point 4, borne de longueur)
- Cette note

## Test p83

- **Sols** : 7 noms de sol et 7 noms de non-sol, passés par les deux règles (Studio et video studio). Le cas dd8f2 est rejoué (`sol_bureau` à 4 cm de haut, un `bureau` à côté) : le sol passe à 4 mm, le bureau ne bouge pas.
- **Master** : un épisode synthétique de 3 plans de couleur unie (24, 30 et 18 images), avec un `flash` (entrée seule) et un `whip` (sortie et entrée). Les clips sont en MP4 avec B-frames et un peu plus longs que leur segment. Le test vérifie :
  - le nombre d'images du master (72) et sa durée (3 s) ;
  - la couleur de chaque image hors des bords de transition ;
  - que l'image 23 est encore S1 et que la 24 ne l'est plus ;
  - que les segments sont en `.ts`.
- **Matières** : la liste de chacune des deux descriptions est égale à `MATERIAL_PRESETS`, et les 10 matières de pièce sont présentes.

Durée : environ 22 s, dont 20 pour le master.

## Résultats

- `node test/verify-video-studio-p83.mjs` : ok (ffmpeg 6.1 local). Aussi ok dans un conteneur Debian trixie avec ffmpeg 7.1.6, le `node` local monté et le dépôt monté en lecture seule.
- `node tools/check-loc.mjs` : 69 fichiers au-dessus de 250 (base 69), 0 violation.
- `node tools/check-knip.mjs` : 40 constats, 0 nouveau.
- ESLint sur les 8 fichiers touchés : 0 erreur, 0 avertissement.

### Tests ciblés

Les 26 tests ont été lancés un par un, avec `COZYCLAY_RENDER=local`. Ce sont smoke, p80, `verify-sculpt-repeat`, `verify-tool-handlers`, `verify-studio-actions`, et les tests qui importent `floor-slab`, `floor-height`, le master, `set-trim`, `dress-set`, `feet-check` ou `studio-support-gap`.

**Passent (22)** : smoke (39 s), agent-text, studio-agent-geometry, director-gates (63 s), p6, p10, p11, p12, p22, p23, p24, p42, p44, p47, p48, p52, p53, p70, p74, p83, tool-handlers, studio-actions.

**Deux tests mis à jour, attendu** :
- **p80** affirmait l'ancien comportement (« sol_bureau est remonté à y = 0, le tapis se pose sur son dessus à 4 cm »). Le cas est maintenant `bureau` (toujours remonté, tapis à 4 cm), et `sol_bureau` s'ajoute comme sol (tapis à 0). Il passe.
- **verify-sculpt-repeat** borne la description de `object.sculpt` à moins de 5300 caractères. Avec les 10 matières de pièce, elle en fait 5396. La borne passe à 5400, avec un commentaire. Il passe.

**Échouent, sans lien établi avec ce lot (2)** :
- **p5** : `video_master` côté MCP répond `job_running`, parce que le `video_render_clips` lancé juste avant tourne encore en tâche de fond. Le master en CLI du même test passe.
- **p50** : `EPISODE_LOCK_TIMEOUT` sur le verrou de l'épisode. p50 n'appelle pas le master.

Ces deux échecs touchent aux tâches et aux verrous de rendu. Ces fichiers sont modifiés en parallèle par l'autre session et non commités (`render-job.mjs`, `render-clips.mjs`, `mcp/video-studio*.mjs`, `finish-look.mjs`). Aucun fichier de ce lot n'y touche. Non vérifié sur un arbre sans ces modifications.

## Mutations (chacune appliquée puis retirée)

| Mutation | Résultat |
|---|---|
| `isNonFloorName` ignore les mots de sol | échoue : « sol_bureau is a floor » |
| `floor-height.mjs` reprend sa propre règle (`bureau\|desk\|tapis`) | échoue : « sol_bureau: the video studio recalibrates it » |
| segments de nouveau en `.mp4` | échoue : « segments are MPEG-TS, never MP4 » ; sans cette assertion, sous ffmpeg 7.1 : « the master lasts the timeline's 3 s (2.917) » |
| une image perdue par segment (`trim=end_frame=${frames - 1}`) | échoue : « the master has the timeline's 72 frames » |
| `object.sculpt` recopie les 14 anciennes matières | échoue : « object.sculpt lists every material preset » |
| `sculpt_object` recopie les 14 anciennes matières | échoue : « sculpt_object lists every material preset » |

## Non vérifié

- **Master sur Modal** : pas de nouveau master lancé (le déploiement est périmé). Que l'image Modal ait ffmpeg 7.1 est une déduction. L'image est `debian_slim(python_version="3.11")`, et la relecture sous Debian trixie reproduit à l'image près le MP4 de dd8f2 (1141 images, 47,541667 s). Ce n'est pas lu sur Modal. Il faut redéployer, puis refaire le master de dd8f2 pour confirmer que S18 tombe à 38,958 s.
- **Avec ffmpeg 6.1 local**, la partie du test qui fait tourner le master ne distingue pas MP4 et TS, car le défaut n'existe pas sous 6.1. Seule l'assertion sur l'extension `.ts` attrape le retour en arrière.
- `episodes/dd8f2vzcu3q` n'a pas été modifié et n'a pas été remasterisé.
- `overlay-composite.mjs` `overlayEditArgs` lit aussi une liste `concat`. Il n'est pas appelé par le master et n'a pas été changé.
- Des sols nommés autrement (`plancher`, `parquet`, `dalle`) ne sont ni favorisés ni exclus par les mots : ils passent par les seules mesures de taille, comme avant.
- La suite complète n'a pas été lancée. Le sélecteur CI demande la suite entière pour ces fichiers (569/853).
