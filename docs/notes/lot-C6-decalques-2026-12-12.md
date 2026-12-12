# Lot C6 — décalques (2026-12-12)

## Fait

- Nouveau type d'objet `mark` (renderer `mark`), une marque plate posée sur une surface statique. Formes : `puddle` (flaque), `stain` (tache avec gouttes), `trace` (traînée large), `scratch` (rayure fine, parfois avec brins parallèles), `splash` (éclaboussure : centre et gouttes étirées radialement). Couleur = `color` de l'objet.
- Forme dessinée à partir de `shape` et `seed` seuls (PRNG mulberry32, aucun `Math.random`, aucune horloge) : même graine = mêmes polygones. `size` (m, plus grande demi-étendue x2), `aspect` (0.1..1, écrase la marque), `turn` (degrés dans le plan de la surface).
- Pose : `x, y, z` est le point sur la surface ; `markPose(normal)` donne `rotX`/`rotZ` (ordre XYZ du Studio) qui couchent la marque sur la normale (sol, mur, portière, pente). Le rendu lève la marque de 2 mm le long de sa normale et ajoute `polygonOffset` (-2, -2), pas de z-fighting. `userData.noInk` : pas de contour parasite en toon.
- Croissance : `mark.grow = { from, over }` en images de la scène (les mêmes numéros que `startFrame`/`endFrame` de `video_shot_scene`). Facteur = 0 avant `from`, lissé (smoothstep) sur `over` images, 1 ensuite ; `over: 0` = apparition d'un coup. Fonction pure du numéro d'image (`markGrowthAt`), écrite dans `place()` de props.jsx (donc aussi dans l'export hors boucle de rendu). Sans `grow`, la marque est toujours là. Le facteur s'applique en plan (x, z) et en y sur un groupe interne ; la boîte (`footprint`) reste à la taille finale.
- Pose côté MCP : `video_dress_set` prend `marks: [{ id, shape, x, y, z, normal, size, color, seed, turn, aspect, grow }]` (MCP et agent interne). `y` par défaut = haut du sol. Même id = remplacée. Forme inconnue = tache + avertissement. Retour : `addedMarks`. La description de l'outil porte `MARKS_HELP` (une phrase).
- Écriture progressive : les objets texte existants (`object.text`, `src/text/`) n'ont ni palier ni révélation : `value` est une chaîne fixe, sans piste. Pas fait (consigne). Ce qui manque : un champ `text.reveal = { from, over }` (ou une piste d'objet par image) qui limite le nombre de caractères tracés (`SolidText`/`FlatText` découpent `value` à `n = floor(factor * longueur)`), la boîte restant celle du texte entier pour ne pas bouger. Même mécanique que `markGrowthAt`.

## Fichiers

Nouveaux : `src/mark/mark-record.js` (record, normalisation, croissance, pose), `src/mark/mark-outline.js` (polygones), `src/mark/mark-geometry.js` (ShapeGeometry + `placeMarkGrowth`), `src/mark/mark-object.jsx` (rendu), `bin/video-studio/set-marks.mjs` (`addMarks`, `MARKS_HELP`), `test/verify-video-studio-p89.mjs`.
Modifiés : `src/scene-objects.js` (entrée, normalisation, patch ; `objectPatchFields` passe par une table pour rester à 1114 lignes), `src/props.jsx` (rendu + croissance ; à 380 lignes), `bin/video-studio/dress-set.mjs`, `bin/video-studio/set-trim.mjs` (`floorTop` exporté), `mcp/video-studio-motion.mjs`, `bin/agent/video-studio-tools.mjs`.
Aucun fichier de C2 ni de C4ab touché. `bin/video-studio/manual.mjs` et les SKILL.md non modifiés.

## Résultats

- p89 : 8 checks, tout passe. smoke, p76, p80, p84, p85, p26, p64, verify-scene-objects, verify-text-object, verify-auto-color, mcp/verify-tool-annotations, verify-package-agent-imports, verify-video-director : passent.
- `check-loc` : 0 violation. `check-eslint` : 294 erreurs, baseline 294, 0 régression. `check-knip` : 1 nouveau, `bin/video-studio/shot-changes.mjs#findChangeObject` (fichier de C2, pas du C6) ; rien de nouveau côté C6.

## Mutations (chacune fait échouer p89, puis rétablie)

1. `markGrowthAt` : avant `from` renvoie 1. 2. Croissance sans progression (`t = 1`). 3. PRNG sans graine (`s = 5`). 4. Signe de `rotZ` de `markPose` inversé. 5. `atan2(ny, nz)` au lieu de `atan2(nz, ny)`. 6. `addMarks` jamais appelé par `dressEpisodeSet`. 7. Couleur donnée ignorée. 8. Géométrie couchée dans l'autre sens (`rotateX(+90)`). 9. `aspect` ignoré (a survécu au premier jet, assertion ajoutée, tue maintenant). 10. `markPatch` retiré de `updateSceneObject`.

## Non vérifié

- Aucun rendu réel : ni navigateur ni Modal, donc pas vu à l'image : lisibilité en toon, `noInk` effectif, absence de z-fighting sur un mur ou une portière en perspective rasante, ombrage de la marque. Pas d'image dans CozyClay-rendus/2026-12-12-C6/ (optionnel, non fait faute de rendu local sans GPU). À faire après build et redéploiement Modal.
- Le protocole de l'agent Studio (`src/studio-agent-protocol.js`, `object.text` y a son schéma) n'a pas de `object.mark` : une marque se pose par `video_dress_set`, pas par `object.set` dans le Studio. Pas d'UI d'inspecteur (panneau) ni de libellé coréen pour `mark`.
- Effet d'une marque sur `video_shot_scene` (elle y apparaît comme un objet du décor), `set-quality` (comptée comme pièce de décor ?), `placement-facts` : non regardé en détail. Hauteur 3 mm et `supportY` 0 : prévue pour ne jamais compter comme marche (même idée que les tapis), non mesuré sur un plan de pieds.
- Une marque sur une surface qui bouge (portière qui s'ouvre) : elle reste dans le monde, on peut la lier à un parent (`parent`) mais ce n'est pas testé. Pas de marque sur un personnage (voir C8).
- Les tests de p89 créent leur épisode dans un dossier temporaire (comme p84), pas dans CozyClay/episodes/.

## Consigne proposée pour manual.mjs et les SKILL.md

> Marques (flaque, tache, rayure, éclaboussure). `video_dress_set` `marks: [{ id, shape: puddle|stain|trace|scratch|splash, x, y, z, normal, size, color, seed, turn, grow }]` pose une marque plate sur une surface immobile. `x, y, z` est le point sur la surface (y vaut le sol si omis) ; `normal` est la normale sortante de la surface : `[0,1,0]` sol (défaut), `[0,0,1]` mur tourné vers +z, `[1,0,0]` côté droit d'une voiture (une portière). `size` en mètres, `color` en #rrggbb (la flaque de café est brune, l'eau bleu-gris, la rayure claire sur une carrosserie sombre), `seed` fixe la forme (même graine, même dessin), `turn` la tourne dans son plan. `grow: { from, over }` (numéros d'image de la scène, ceux de `startFrame`/`endFrame` de `video_shot_scene`) la fait grandir de rien à sa taille : une flaque qui s'étend commence au choc (`from`) et dure `over` images. Une marque ne suit pas un corps qui bouge et ne se pose pas sur un personnage ; pour une tenue tachée, voir la variante de tenue. Écriture qui avance : pas encore possible (aucun révélateur de texte).

## Message de commit proposé

```
feat(video-studio): flat marks (puddle, stain, trace, scratch, splash) laid on still surfaces by video_dress_set; seeded outline, surface-normal pose, growth between two frames

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
```
