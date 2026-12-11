# Lot V2a — sols et murs texturés (2026-12-11)

Palier P2 (plusieurs couches : rendu, données d'un décor, outils MCP et agent, manuel). Exécuté sur demande de la session de contrôle. Pas de commit, pas de push.

## Constat de départ

- La cause des aplats n'est pas le rendu : c'est une **consigne**. Le manuel (`DECOR`) et le prompt du Studio (`GROUND_RULE`, `bin/agent/studio-prompt.mjs`) imposaient « sols, murs et toute surface de plus de 3 m : clay, mat, couleur unie (un motif s'y lit comme des rayures) ». Les deux sont réécrits (voir plus bas).
- **Étape 1, les motifs existants au rendu toon** (copie de `dd8f2vzcu3q`, bureau S3, image 40, rendu local à l'échelle 0,5). Mesure : écart-type de la luma dans une zone du mur droit, puis dans une zone du sol.

| Variante | Mur droit | Sol |
|---|---|---|
| clay (avant) | 97 ± 0,0 | 190 ± 0,0 |
| wood | 97 ± 4,6 | 190 ± 2,9 |
| brick, sol stone | 103 ± 9,1 | 190 ± 1,8 |
| concrete, avant | 97 ± **0,9** | 190 ± 0,6 |
| concrete, après le correctif | 97 ± **2,4** | 190 ± 1,6 |

  Le rendu toon garde le motif peint dans la couleur : les paliers découpent la lumière, pas la couleur (`stage-finish-surface.js` FLAT garde `diffuseColor`). En revanche, il efface le **relief** (bump) : les paliers saturent. Le béton (`concrete`) tient presque tout son motif dans le relief, donc il sortait presque uni. Correctif : sous le rendu toon seulement (`#ifdef COZY_BANDS`), un préréglage qui a un champ `relief` assombrit légèrement la couleur là où le relief est sous sa moyenne, **avant** les paliers. Seul `concrete` en a un (0,18). Les surfaces sans motif ne changent pas, et les préréglages sans `relief` non plus (uniforme à 0).

## Fait

1. **10 matières de pièce générées par le code** (`src/material-textures-room.js`), toutes à taille réelle, couleur de base réglable par `color` :

| Matière | Motif | Tuile |
|---|---|---|
| `parquet` | lames de 0,15 × 0,6 m, joints décalés au quart, ton par lame, fil du bois | 1,2 m |
| `chevron` | point de Hongrie : colonnes de 0,3 m, lames à 45° d'environ 8,5 cm | 1,2 m |
| `tile` | carreaux de 30 cm, joint de 6 mm (couleur de joint grise), émail nuancé | 0,9 m |
| `checker` | damier de 30 cm : `color` et une case crème | 0,6 m |
| `carpet` | moquette : velours, touffes, zones de poil couché | 0,5 m |
| `wallpaper` | papier peint rayé : rayure large claire et filet foncé, tous les 25 cm | 0,5 m |
| `wallpaper-motif` | papier peint à petit motif : losanges tous les 10 cm, en quinconce, points | 0,4 m |
| `plaster` | enduit taloché : balayages, arcs, grain de sable | 1,5 m |
| `polished-concrete` | béton ciré : nuages de ton, traînées, rares points | 2 m |
| `paneling` | lambris : lames verticales de 12 cm, rainure en V | 0,48 m |

   Le bruit (hash, bruit de valeur, fbm, cellules) est sorti dans `src/material-noise.js`, partagé par `material-textures.js` et le nouveau fichier. Cela respecte le plafond de 250 lignes.

2. **Plinthes, tapis et changement de matière** dans `video_dress_set` (`bin/video-studio/set-trim.mjs`) :
   - `baseboards: true | { height, depth, color, material, finish, walls }` pose une plinthe au pied de chaque mur, côté intérieur. Le côté intérieur est celui qui regarde le centre de `roomBox`. Les plinthes ont l'id `baseboard-<mur>`. Les reposer les remplace. Elles ne comptent pas comme objets dans la densité.
   - `rugs: [{ x, z, width, depth, rot, color, material, id }]` pose un tapis de 5 mm, en `carpet` par défaut, **sur le sol tel que le Studio le dessine** (voir « Constat annexe »).
   - `updates: [{ id, material, finish, color }]` change la matière des objets déjà posés. Sans cette option, le conseil n'était pas applicable avec les outils de fichier : il aurait fallu retirer puis recréer chaque mur.

3. **Conseil, jamais refus** (`bin/video-studio/surface-advice.mjs`, appelé par `assessSet`) : il signale un grand sol (≥ 4 m²) ou un grand mur (face ≥ 4 m²) d'une matière sans motif (`clay`, `plastic`…), dans un lieu fermé. Il propose des matières selon le lieu, déduit du nom et de l'environnement du décor dans le plan :

| Lieu | Sol | Murs |
|---|---|---|
| bureau | `carpet` ou `polished-concrete` | `plaster`, `paneling` ou `wallpaper` |
| logement | `parquet`, `chevron` ou `carpet` | `wallpaper`, `wallpaper-motif` ou `plaster` |
| cuisine, salle de bain | `tile` ou `checker` | `tile` ou `plaster` |
| réception, gala | `parquet`, `chevron` ou `carpet` | `wallpaper-motif`, `paneling` ou `plaster` |
| couloir | `tile`, `polished-concrete` ou `carpet` | `plaster`, `paneling` ou `wallpaper` |
| lieu public | `tile` ou `polished-concrete` | `plaster` ou `paneling` |
| autre lieu | `parquet`, `tile`, `carpet` ou `polished-concrete` | `plaster`, `wallpaper`, `paneling` ou `brick` |

   Le conseil sort dans `quality.advice`, **à part** de `quality.issues` : le réalisateur ne le renvoie pas comme correction. Il suggère des plinthes tant qu'il n'y en a pas. Exemple réel sur la copie de dd8f2 (bureau) : « sol uni sans motif (« sol_bureau », 21 m²) : pour un bureau, essaie material carpet ou polished-concrete (video_dress_set updates: [{ id, material }]) ; color garde ta teinte (conseil, jamais bloquant) ».

4. **Côté MCP** : un texte unique, `SURFACE_HELP` (`surface-advice.mjs`), est repris par le manuel (`DECOR`, à la place de l'ancienne règle « sols unis »), par la description de `video_dress_set` sur MCP et dans l'agent, et ses options `updates`, `baseboards` et `rugs` sont déclarées dans les deux schémas. `SKILL.md` gagne un paragraphe « Patterned floors and walls ». `GROUND_RULE` est réécrit sans dépasser le budget de caractères du prompt (`verify-motion3-prompt`). Le sol extérieur (pelouse, route) reste en clay uni, pour ne pas empiéter sur V3. La liste des matières du Studio (`studio-elements.js` `object.material`) contient les 10 nouvelles.

## Fichiers

Modifiés : `src/material-presets.js`, `src/material-textures.js`, `src/material-look.js`, `src/studio-elements.js`, `bin/video-studio/dress-set.mjs`, `bin/video-studio/set-quality.mjs`, `bin/video-studio/manual.mjs` (ma part : import de `SURFACE_HELP` et une phrase de `DECOR`), `bin/agent/studio-prompt.mjs`, `bin/agent/video-studio-tools.mjs`, `mcp/video-studio-motion.mjs`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md` (ma part : un paragraphe), `test/verify-material-presets.mjs`.

Le test `verify-material-presets` attendait une liste de matières qui finit par `foliage`. Je l'ai adapté (`…foliage, parquet, …paneling; got "thatch"`) sans l'affaiblir.

Créés : `src/material-noise.js`, `src/material-textures-room.js`, `bin/video-studio/set-trim.mjs`, `bin/video-studio/surface-advice.mjs`, `test/verify-video-studio-p80.mjs`.

## Validation (commandes lancées dans cette session)

| Commande | Résultat |
|---|---|
| `node test/verify-video-studio-p80.mjs` (`COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9`) | **12/12** |
| 46 tests ciblés : ceux qui importent un fichier modifié (trouvés par ast-grep : material-*, studio-elements, studio-prompt, set-quality, dress-set, manual, video-studio-tools, video-studio-motion), plus smoke, p76, p80 et p81 (V2b) ; script `/private/tmp/claude-502/s/394124409802/scratchpad/v2a/run-tests.sh` | **44/46** |
| Les 2 échecs, rejoués sur une copie de HEAD (`git archive`) | échouent aussi sur HEAD, donc **pré-existants** : `p50` appelle `dressEpisodeSet` sans `await` puis `syncEpisodeScene` attend le verrou d'épisode (60 s) ; `p6` demande Pillow, absent de ce poste |
| `verify-motion3-prompt` | échouait d'abord (prompt de 18 721 caractères pour un budget de 18 468) ; corrigé en raccourcissant `GROUND_RULE` ; passe |
| `node tools/check-loc.mjs` | 69 fichiers au-dessus de 250 (référence 69), **0 nouveau** |
| `node tools/check-knip.mjs` | 40 constats (référence 40), **0 nouveau** |
| ESLint ciblé sur les 16 fichiers touchés | **0** |

### Mutations (p80 doit échouer, puis le fichier est restauré par `/bin/cp -f`)

| Mutation | Test qui échoue |
|---|---|
| `relief` retiré de `concrete` | « concrete keeps a visible texture under the toon finish » |
| conseil coupé (`advice: []`) | « a large plain floor and plain walls are advice… » |
| plinthes posées côté extérieur du mur | « baseboards stand at the inner foot of every wall… » |
| tapis posé sur le `y` du fichier au lieu du sol dessiné | « a rug lies on the floor the Studio draws… » |
| `ROOM_PATTERNS` retiré de `PATTERNS` | 3 tests (presets, contraste, raccord) |

Après restauration, p80 repasse à 12/12.

## Images (hors dépôt)

Dossier : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-11-visuel/V2-sols-murs/`.

Rendu local headless, avec un build Vite à part (`COZYCLAY_DIST_DIR`), en 1080×1920. Source : une copie de `dd8f2vzcu3q` dans `/private/tmp/claude-502/s/394124409802/scratchpad/v2a/root/`. Le plan est bureau S3, image 40. Les rendus ont pris un verrou de rendu (`render.lock` avec `owner.json` : `V2a-sols-murs`, pid), libéré à la fin. Les variantes ont été fabriquées par `dressEpisodeSet` (`updates`, `baseboards`, `rugs`) sur la copie, puis la copie a été remise à l'état d'origine (vérifié par `cmp`).

| Fichier | Contenu |
|---|---|
| `00-comparaison.png` | les 6 variantes côte à côte |
| `00b-motifs.png` | les 13 motifs seuls (10 nouveaux, plus wood, brick et concrete), 1,5 m × 1,5 m à l'échelle, teintés comme le fait le shader |
| `00c-motifs-au-rendu-toon.png` | étape 1 : clay, wood, brick, concrete avant puis après le relief |
| `01-avant.png` | l'original : clay uni |
| `02-parquet-papier-peint.png` | parquet, papier peint rayé, plinthes crème |
| `03-moquette-enduit.png` | moquette `#6d6a8a`, enduit, plinthes foncées |
| `04-beton-cire-lambris.png` | béton ciré `#a8a197`, lambris au fond et en face, enduit sur les côtés |
| `05-damier-papier-motif.png` | damier `#34363c`, papier peint à motif, plinthes |
| `06-chevron-platre-tapis.png` | chevron, plâtre, papier peint rayé à droite, plinthes, tapis bleu |

Les murs gardent leur couleur d'origine. Le sol aussi, sauf pour la moquette, le béton ciré et le damier.

## Non vérifié / limites

- **Modal** : les rendus de production partent sur Modal. Le motif des nouvelles matières (et le relief du béton) n'y sera visible qu'après `node tools/modal-deploy.mjs`, à lancer par Pulsy. Seul le rendu local a été vérifié.
- **Sol surexposé** : dans ce bureau, le sol est éclairé presque au blanc (luma 190 à 227). La courbe de tons y écrase le motif : le béton ciré y sort presque uni (± 0,6), la moquette et le parquet restent lisibles (± 4 à 5). Cela tient à la lumière du décor, pas aux matières.
- **Constat annexe, pré-existant, non corrigé (hors lot)** : un sol nommé `sol_bureau` n'est pas reconnu comme dalle de sol. Le mot « bureau » est pris pour un meuble (`NON_FLOOR_NAME`, dans `src/floor-slab.js` et `floor-height.mjs`). Le Studio le remonte donc à y = 0 : son dessus est à 4 cm, au lieu de 0 dans le fichier. Le tapis de 1 cm de dd8f2 est caché sous ce sol, et les pieds s'enfoncent de 4 cm dans ce décor. `video_dress_set` annonce `floorTopY: 0`, ce qui est faux pour ce décor. Mes tapis tiennent compte de ce relèvement. À traiter dans un lot « pieds » : un nom qui commence par `sol`/`floor` devrait l'emporter.
- **Raccord des motifs** : vérifié par un test (le raccord n'est pas plus dur que la pire frontière interne), et à l'œil sur `00b`. Le moiré à grande distance n'a pas été mesuré sur un plan très large.
- **Descriptions des sculptures** (`mcp/tool-handlers.mjs`, `src/commands/objects.js`) : elles listent encore les 14 anciennes matières pour les pièces sculptées. Le validateur accepte les nouvelles ; seule la liste affichée est incomplète.
- **Option 3 tons** (`steps: 3`) et tests navigateur (`qa-*`) : non lancés.

## Fichiers partagés avec V2b

`bin/video-studio/manual.mjs` et `plugins/cozyclay/skills/cozyclay-video/SKILL.md` contiennent aussi les ajouts de V2b (`ASSETS`, paragraphe « Library assets »). Au commit, il faut séparer les parties avec `git add -p`, ou faire un seul commit commun.

## À commiter (V2a)

```
src/material-noise.js
src/material-textures-room.js
src/material-textures.js
src/material-presets.js
src/material-look.js
src/studio-elements.js
bin/video-studio/set-trim.mjs
bin/video-studio/surface-advice.mjs
bin/video-studio/set-quality.mjs
bin/video-studio/dress-set.mjs
bin/video-studio/manual.mjs            (partie V2a seulement)
bin/agent/studio-prompt.mjs
bin/agent/video-studio-tools.mjs
mcp/video-studio-motion.mjs
plugins/cozyclay/skills/cozyclay-video/SKILL.md   (partie V2a seulement)
test/verify-material-presets.mjs
test/verify-video-studio-p80.mjs
```

Message proposé :

```
feat(video-studio): patterned floors and walls drawn by code, baseboards, rugs and flat-surface advice (p80)

Ten room materials (parquet, chevron, tile, checker, carpet, wallpaper, wallpaper-motif, plaster,
polished-concrete, paneling) at real tile sizes; concrete keeps its relief as tone under the toon
finish. video_dress_set takes updates, baseboards and rugs, and advises (never refuses) on large
plain floors and walls with materials suited to the place. The manual, the MCP and agent tool
descriptions, the skill and the Studio rule no longer ask for plain floors and walls.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```
