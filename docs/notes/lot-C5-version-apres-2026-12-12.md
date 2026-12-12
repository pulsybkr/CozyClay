# Lot C5 — objets avec leur version « après » (2026-12-12)

## Fait

`video_dress_set` prend deux options neuves. Elles fabriquent l'objet « après » ; l'agent l'écrit ensuite avec `shots[].changes` (forme inchangée du lot C2).

- `breaks: [{ id, into?: 2..4 (3), seed?, name? ("<nom> casse"), tear?, floor? }]`
  - Casser : un groupe (un `empty` + 2 à 4 enfants) posé comme tombé autour de l'objet, du même look (couleur, matière, finish, glow). Une primitive cube/cylindre/cône garde un socle bas de son corps, le reste en éclats plats inclinés. Les éclats sont tirés d'une graine : même graine, mêmes morceaux. Sans graine, la graine est l'id de l'objet.
  - Modèle importé : éclats en boîtes dans sa couleur de matériau dominante, lue dans le GLB (`glb-colour.mjs`). Pas de découpe CSG du maillage (non fait). Un modèle tout en texture prend `color` de l'objet.
  - `tear: true` (objet plat) : deux moitiés écartées et tournées de 4 à 10° dans le plan. La ligne de déchirure est droite (pas irrégulière).
  - `floor: true` : les morceaux atterrissent sur le sol sous l'objet (`floorTop`). Par défaut, ils restent à la hauteur de l'objet (posés sur la table).
  - Pas de `launch` des morceaux : ils sont déjà au sol, ce qui va avec `changes` au moment du choc.
- `afters: [{ id, state: tipped|open|full|empty, name?, dir?, hinge?, swing?, part?, liquid? }]`
  - `tipped` : copie couchée à 90° autour de l'arête de sa base, du côté `dir` (degrés, 0 = vers +x, 90 = vers +z), posée à la hauteur de ce qui la porte (y de l'original). Les enfants suivent.
  - `open` : porte (par défaut) = battant tourné de 90° sur sa charnière (`hinge` left|right vu de face, `swing` front|back). `part: "lid"` = couvercle relevé de 100° sur son arête arrière. `part: "drawer"` = tiroir sorti de 0,6 de sa profondeur. La part est devinée du nom (tiroir, couvercle, capot, coffre...), sinon porte.
  - `full` : copie + disque de liquide (`liquid` = couleur) enfant, à 78 % de la hauteur. `empty` : copie sans ses enfants nommés liquide, eau, lait, jus, vin. Les variantes Polyfork par `params` ne sont pas branchées (voir « non vérifié »).
  - Nom par défaut : `<nom> renverse`, `<nom> ouvert`, `<nom> plein`, `<nom> vide`.
- Réponse : `afters: [{ from, id, name, state, pieces?, part?, hint?, note? }]` et `next` (« écris shots[].changes [{ object: from, becomes: name, at }] »). `hint` donne le pivot d'un `tip` lowvis (`{ tip: { pivot, axis, deg } }`) ou le `move` d'un tiroir : on peut animer l'objet « avant » avec ce `tip` au lieu de swapper.
- Forme choisie : l'objet « après » est un seul objet pour `changes` (un `empty` parent). `visAt` / `trackShown` suivent les parents : cacher le parent cache les enfants (vérifié au rendu).
- Cacher l'après avant `at` : aucun champ `hidden` (presence.mjs ignore les objets `hidden`). C'est la piste vis de `changes` qui le fait.
- Porte composite : la porte primitive est déjà un objet à part, donc animable par `tip` autour de sa charnière. La recette est dans `afters[].hint.tip`. Un modèle importé dont le battant est dans le même maillage que le cadre tourne en entier (`note` dans la réponse).

## Fichiers

- Neufs : `bin/video-studio/set-breaks.mjs`, `set-afters.mjs`, `set-state-copy.mjs` (copie de groupe, rotation rigide, graine), `glb-colour.mjs`, `test/verify-video-studio-p91.mjs`.
- Modifiés : `bin/video-studio/dress-set.mjs` (options, appel après la bibliothèque, avant les marques, réponse), `mcp/video-studio-motion.mjs`, `bin/agent/video-studio-tools.mjs` (schéma + une phrase de description chacun via `BREAKS_HELP` / `AFTERS_HELP`).
- Non touchés : `manual.mjs`, SKILL.md, `src/lowvis`, `props.jsx`, overlays.

## Résultats

- p91 : 10 PASS. p84, p87, p89, p6, smoke, manual-before, p14..p29, p42, p44, p47, p57, p64, p80, p82, p85, director, package-agent-imports : OK.
- `verify-video-studio-p50` échoue (`EPISODE_LOCK_TIMEOUT`) aussi sur un HEAD propre (worktree temporaire, retiré) : un `dressEpisodeSet` sans `await` dans le test. Sans lien avec le lot.
- check-loc : 0 nouveau de mon fait (le seul écart est `src/scene-objects.js` 1114 -> 1115, de C4c). check-knip : mes exports sont propres (j'ai retiré `AFTERS_STATES`) ; 4 nouveaux restent dans `src/screen-feed/` (C4c). ESLint : rien dans mes fichiers.

## Mutations (toutes attrapées par p91)

| | Mutation | Échecs |
|---|---|---|
| M1 | graine ignorée (`Math.random`) | 1 |
| M2 | morceaux en gris au lieu de la couleur de l'objet | 2 |
| M3 | morceaux sans parent | 3 |
| M4 | renversé : pivot abaissé (le verre s'enfonce) | 1 |
| M5 | charnière du mauvais côté | 1 |
| M6 | objet inconnu : exception au lieu d'un avertissement | 1 |
| M7 | `afters` absent de la réponse | 7 |

## Ce que montrent les images (`CozyClay-rendus/2026-12-12-C5/`)

Épisode `episodes/controle-c5/` (copie de controle-vague2, `vase_casse` manuel retiré).
- `planche-C5-S2.png` (images 0, 8, 14, 30 de S2, `changes` à S2+10) : le vase rouge entier aux images 0 et 8, puis (images 14 et 30) son socle bas et deux éclats plats rouges posés sur la table, et le verre translucide devenu un verre couché à côté. Seuls 2 des 3 éclats se voient ; le troisième est hors cadre ou tombé hors du plateau. Le vase entier a bien disparu (le parent caché cache les enfants).
- `planche-C5-S3.png` (images 0, 18, 24, 50 de S3, `changes` à S3+20) : la porte fermée contre le mur gauche aux images 0 et 18, puis la porte ouverte à 90°, perpendiculaire au mur, charnière du côté gauche vu de face, avec son ombre portée, aux images 24 et 50.

## Non vérifié

- Variantes `full` / `empty` via Polyfork `params` : non faites (disque de liquide seulement) ; `full` et `empty` n'ont pas été rendus à l'image.
- `open` lid / drawer, `tear` et `floor` : testés en géométrie, pas rendus. Casse d'un modèle importé : lecture de la couleur GLB testée sur des GLB synthétiques, pas rendue.
- Les éclats peuvent déborder du plateau d'un meuble (rayon jusqu'à 1,2 fois la plus grande dimension).
- Aucun appel Modal, aucun test réseau Polyfork.

## Consigne proposée pour `bin/video-studio/manual.mjs`

> Montrer un objet qui change (casser, renverser, ouvrir) : demande l'état « après » à video_dress_set au lieu de le modeler à la main. `breaks: [{ id: "vase", into: 3, seed: 1 }]` casse l'objet en 2 à 4 morceaux du même look, tombés autour de lui (`tear: true` pour une feuille ou un maillot en papier, `floor: true` pour les poser au sol). `afters: [{ id: "verre", state: "tipped", dir: 0 }]` le couche sur le côté ; `state: "open"` ouvre une porte de 90° sur sa charnière (`hinge: "left"|"right"`, `swing: "front"|"back"`), un couvercle (`part: "lid"`) ou un tiroir (`part: "drawer"`) ; `state: "full"` / `"empty"` ajoute ou retire un disque de liquide. La réponse donne `afters: [{ from, name }]` : écris alors `changes: [{ object: from, becomes: name, at }]` sur le plan de l'action, `at` au moment du choc ; l'après n'est pas visible avant. Un modèle importé se casse en boîtes de sa couleur dominante (pas de découpe du maillage). `afters[].hint.tip` donne le pivot si tu préfères animer l'objet d'avant avec un `tip`.

Pour SKILL.md (cozyclay-video), une ligne : « Casser, renverser, ouvrir : `breaks` / `afters` de `video_dress_set` fabriquent l'objet après, puis `shots[].changes` le montre. »

## Message de commit proposé

```
feat(video-studio): breaks and afters in video_dress_set make the "after" object (pieces, tipped, open door/lid/drawer, full/empty) for shots[].changes

breaks lays 2-4 seeded pieces of the object's look fallen around it (a flat thing is torn in two, an imported model breaks into boxes in its
dominant GLB colour); afters lays a tipped copy over its base edge, a door swung on its hinge, a lid or a drawer, a full or empty container.
The answer lists afters [{ from, id, name, state }] and says to write shots[].changes on the action's shot.
```
