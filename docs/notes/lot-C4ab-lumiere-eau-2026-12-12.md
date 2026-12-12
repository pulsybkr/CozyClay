# Lot C4ab : lumière qui change et eau (2026-12-12)

Branche feat/video-studio. Contrat suivi : `docs/notes/contrats-vague-2-2026-12-12.md` section 1 (forme du verbe `level`, pulse compris), inchangée.

## Fait

### 1. Verbe `level` du moteur lowvis

`<propId>: [[frame, "level", { to, over?, ease?, pulse?: { every, low? } }]]`, clé de la couche des props comme `tip`, `move`, `hide`, `show`.

- `to` 0..4 (hors de l'intervalle : ramené dans 0..4), `over` images du passage (0 par défaut : immédiat), `ease` comme `move` (par défaut `inout`), `pulse` : alterne `to` / `low` (0 par défaut) toutes les `every` images jusqu'à la clé suivante. Avec `pulse`, `over` n'est pas lu. Avant la première clé : 1.
- Un `to` qui n'est pas un nombre, un `pulse.every` inférieur à 1 : erreur nommée (comme `tip` et `move`).
- Sortie : `clip.props[i].level` (une valeur par image, 0..4), validée et sérialisée par `src/lowvis/clip.js`.
- Un objet sans glow, lumière ni effet : une note dans `clip.notes`, rien d'écrit. Le moteur le sait par `scene.lit` (liste d'ids que `studioScene` remplit : glow, light ou effect de l'objet). Une scène sans liste `lit` (démos, tests) écrit tous les niveaux.
- `level` ne déplace rien : `auto-step.js` et `pi/compile-tool.mjs` le traitent comme `hide` / `show` (`STILL` de `prop-keys.js`).

Transmission jusqu'au Studio, qui n'existait pas (seule l'ancienne voie `src/motion3/take.js` écrivait `lvl`) :

1. `installClip` (`src/lowvis/studio/install.js`) met une piste `lvl` (Float32, une valeur par image, seulement si une valeur est différente de 1) sur la piste de l'objet : avec `pos` / `quat` s'il bouge, `{ vis?, lvl }` sinon.
2. Le codec `src/motion-v4/track/codec.js` (encodage et décodage, 0..4 vérifié) et `placedTake` (`src/motion-v4/track/literal.js`) gardent `lvl` ; avant, le codec la jetait.
3. `objectTracksOf` la recopie déjà dans `take.objectTracks`, `trackLevel` la lit déjà.
4. Côté rendu : `placeObjectLook` (`src/scene-light-place.js`) multiplie déjà par le niveau l'intensité de la **lumière** (avec le vacillement), le **glow** et son halo ; `src/effects/simulate.js` multiplie le débit d'un **effet**. Aucun branchement de lumière à ajouter : la lumière était déjà pilotée par `lvl`.

### 2. Préréglages d'eau

`src/effects/effect-record.js` (champs existants) : `water` (jet qui retombe en arc), `splash` (éventail de gouttes lancé par un choc, 4 à 8 images), `drip` (gouttes lentes), `foam` (bulles blanches sur une surface). Opaques, non additifs.
`src/effects/simulate.js` : une forme (`LOOKS`) par préréglage pour des gouttes lisibles en toon : peu de traînée (arc balistique), pas de fondu avant le sol (`fadeOut` 0), ronds (`clean`), étirés le long de leur vitesse (`streak`) ; les gouttes s'arrêtent au sol (y < 0, déjà en place). Tout reste une fonction du numéro d'image et de la graine (aucun état entre images).
`src/studio-elements.js` (note de `object.effect`, lue par l'agent Studio) et `bin/video-studio/video-cues.mjs` : liste des préréglages et un conseil par préréglage (débordement, chasse d'eau, verre renversé). La liste des préréglages de `video_plan` vient de `EFFECT_PRESETS` (`fx-spec.mjs`) : rien à ajouter.

### 3. Consigne pour motion_manual

L'en-tête de `src/lowvis/engine-simple/engine.js` (6 lignes sous `hide | show`) : le manuel de `motion_manual` le lit tel quel (`pi/prompt.mjs`). Des tests figent le manuel par un hachage « tel qu'avant » : `test/lowvis/manual-before.mjs` retire maintenant ces lignes avant le calcul (aucune assertion changée), ce qui remet `verify-body-size.mjs` au vert.

## Fichiers modifiés

`src/lowvis/engine-simple/{engine,prop-keys,auto-step}.js`, `src/lowvis/clip.js`, `src/lowvis/studio/{install,scene}.js`, `src/lowvis/pi/compile-tool.mjs`, `src/motion-v4/track/{codec,literal}.js`, `src/motion3/object-tracks.js` (commentaire), `src/effects/{effect-record,simulate}.js`, `src/studio-elements.js` (une note), `bin/video-studio/video-cues.mjs`, `test/verify-video-studio-p88.mjs` (neuf), `test/lowvis/manual-before.mjs`.
`engine.js` reste à 250 lignes pures (les ajouts sont dans des lignes existantes ou en commentaire).

## Résultats

- `test/verify-video-studio-p88.mjs` : 8 vérifications OK (immédiat, over, pulse, avant la 1re clé = 1, clamp 0..4, objet non lumineux = note, `lit` de `studioScene`, chemin complet jusqu'à `trackLevel`, glow et lumière de `placeObjectLook`, objet qui bouge, préréglages connus et déterministes).
- p79, p11, p82, smoke, `verify-effects`, `verify-object-look`, `verify-motion3-switch`, `verify-motion3-follow`, `verify-motion3-timing`, `verify-kits`, `verify-body-studio`, `verify-attach-bone` et les 108 `test/lowvis/verify-*.mjs` : tous OK, sauf `verify-balance-assist.mjs` (hachage du texte SPEC « tel qu'avant », en échec **avant** mon ajout aussi : le texte de l'en-tête a changé par un commit précédent ; avec ou sans mes lignes le hachage est le même, `5399187b326fbaeb`) ; `verify-inside.mjs` dure 100 s seul (dépasse 250 s quand 4 tests tournent ensemble, OK seul).
- `check-loc` 0 violation (69 / 69), `check-knip` 0 nouveau (40 / 40), ESLint ciblé sur les fichiers modifiés : 0 erreur.

## Mutations (toutes rattrapées par p88, puis rétablies)

| Mutation | Échecs |
|---|---|
| pulse : toujours `to` | 2 |
| clamp 0..4 retiré | 1 |
| avant la 1re clé : 0 au lieu de 1 | 5 |
| `over` ignoré (passage immédiat) | 2 |
| `out.level.push` retiré du moteur | 5 |
| note de l'objet sans lumière retirée (`lit` ignoré) | 2 |
| `install.js` : `lvl` d'un objet qui bouge retiré | 1 |
| `install.js` : piste `{ lvl }` seule retirée | 1 |
| codec : encodage de `lvl` retiré | 1 |
| codec : décodage de `lvl` retiré | 1 |
| `placedTake` : `lvl` retiré | 1 |
| `studioScene` : liste `lit` non remplie | 2 |
| préréglage `drip` renommé | 2 |
| `rnd` mêlé de `Math.random()` (non déterministe) | 1 |
| conseil `foam` retiré de `video-cues.mjs` | 1 |

(Une première mutation de `rnd` qui ne changeait rien — `Math.random() * 0 +` — n'est pas comptée.)

## Non vérifié

- **Raccord de plusieurs plans (`bin/video-studio/motion-objects.mjs`, lot C2)** : `sceneObjectTracks` recompose une piste d'objet sur toute la scène à partir des pistes de chaque plan, mais ne recopie que `pos`, `quat`, `vis`, `hand`, `holders`. Un `lvl` écrit par un plan est donc jeté à ce raccord et n'atteint pas le rendu d'une vidéo. Je n'y ai pas touché (fichier de C2). Correctif proposé ci-dessous.
- Le rendu Studio réel (navigateur ou Modal) d'un écran qui s'allume ou d'un débordement : pas lancé. La chaîne est vérifiée en code (codec, `placedTake`, `trackLevel`, `placeObjectLook` sur de vrais groupes three.js), pas sur une image rendue.
- `lit` suppose que les lignes de `describe` portent `glow`, `light` ou `effect` (c'est le cas des lignes du projet lues par `motion-shots.mjs`). Si le `describe` du hub en direct les omettait, un `level` serait noté « sans effet » à tort : non vérifié sur le hub.
- Aspect des gouttes en toon : réglé sur les chiffres, jamais regardé à l'écran.
- Pas d'image avant/après (option 6) : non faite.
- Le build et le redéploiement Modal restent à faire (src/ a changé).

## Correctif proposé pour le lot C2 (`bin/video-studio/motion-objects.mjs`, `sceneObjectTracks`)

```js
// avec vis / hand
const lit = spans.some(s => s.track.lvl), lvl = lit ? new Float32Array(totalFrames).fill(1) : null;
// dans la boucle des images d'un plan
if (lvl && track.lvl) lvl[f] = track.lvl[src];
// dans holdGaps (image non couverte : garde le niveau où le plan l'a laissé)
if (lvl) lvl[to] = lvl[from];
// sortie
[id] = { pos, quat, ...(vis ? { vis } : {}), ...(lvl ? { lvl } : {}), ...(hand ? { hand } : {}), ... }
```

Le codec accepte maintenant `lvl` ; `presence-vis.mjs` fait passer les pistes par `decodeRawTrack` / `encodeRawTrack`, qui la gardent.

## Consigne proposée pour manual.mjs et SKILL.md (à écrire par toi)

Pour `manual.mjs` (section motion) et `plugins/cozyclay/skills/cozyclay-video/SKILL.md` :

> Lumière qui change : un écran qui s'allume, un néon, un gyrophare, une lampe qui s'éteint s'écrivent par une clé `level` sur l'objet lumineux (celui qui a un `glow`, ou une lumière du décor) : `tv: [[0, "level", { to: 0 }], [30, "level", { to: 1, over: 4 }]]`. `to` va de 0 (éteint) à 1 (tel que réglé) et jusqu'à 4 ; `over` est la durée du passage en images (0 : d'un coup). Un clignotant : `{ to: 1, pulse: { every: 6 } }` (alterne `to` et 0 toutes les 6 images ; `low` règle le bas) jusqu'à la clé suivante. Avant la première clé le niveau est 1 : pour un écran éteint au début, écris `[0, "level", { to: 0 }]`. Sur un objet sans glow, lumière ni effet, la clé ne change rien et le moteur le note : donne-lui d'abord un glow (`object.glow`) ou une lumière. Le niveau règle aussi le débit d'un émetteur de particules.
>
> Eau : particules `water` (jet qui retombe en arc : robinet, débordement, chasse d'eau, verre renversé, à poser à la bouche d'où elle sort), `splash` (4 à 8 images, là où l'eau touche), `drip` (fuite, gouttes une à une), `foam` (bulles sur une surface). Un liquide qui change une chose (flaque, tache, vêtement mouillé) s'écrit aussi avec l'objet ou le changement qu'il cause : la particule accompagne, elle ne remplace pas.

Pour la ligne Particles de SKILL.md (ligne 121) : ajouter « plus `water`, `splash`, `drip`, `foam` ».

## Message de commit proposé

```
feat(video-studio): level verb lights and dims props (screen on, neon, beacon) from lowvis to the Studio, and water particle presets

- lowvis prop layer: { to, over?, ease?, pulse? } writes clip.props[].level; no glow/light/effect = a note, nothing written
- installClip puts it on the object's lvl track; the raw-track codec and placedTake keep lvl (they dropped it)
- presets water, splash, drip, foam with toon-readable looks, deterministic by frame; directions in video-cues
- test p88

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
```
