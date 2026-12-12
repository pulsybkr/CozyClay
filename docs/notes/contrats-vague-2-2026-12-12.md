# Contrats de la vague 2 (2026-12-12)

Deux formes d'écriture sont fixées avant le code, pour que les lots C4c (écran 3D) et C5 (version « après ») puissent
s'appuyer dessus pendant que C2 et C4ab les implémentent. Un lot qui a besoin d'en changer la forme le dit dans son
rapport au lieu de la changer.

## 1. Verbe `level` (lot C4ab, moteur lowvis)

Clé de la couche des props, comme `tip`, `move`, `hide` et `show` (`src/lowvis/engine-simple/engine.js`, en-tête « Prop layer ») :

```
<propId>: [[frame, "level", { to, over?, ease?, pulse? }], ...]
```

- `to` : niveau d'éclairage de 0 à 4. 0 est éteint, 1 est l'objet tel qu'il a été réglé (son `glow`, ou l'intensité de
  la lumière), et 4 est le maximum. Au-delà, la valeur est ramenée dans 0..4.
- `over` : nombre d'images du passage depuis le niveau précédent. Par défaut 0 : le passage est immédiat.
- `ease` : comme pour `tip` et `move`.
- `pulse` : `{ every, low? }`. Pour un gyrophare, un néon qui clignote ou une alarme, le niveau alterne entre `to` et
  `low` (0 par défaut) toutes les `every` images, jusqu'à la clé suivante.
- Avant la première clé, le niveau vaut 1.
- **Sortie** : la piste `lvl` du prop dans le clip, une valeur par image, celle que lit déjà `trackLevel`
  (`src/object-travel.js`). Rien de nouveau côté Studio.
- **Cibles** : un objet qui a un `glow` (écran, néon, ampoule) ou une lumière du décor. Sur un autre objet, le moteur
  laisse une note et n'écrit rien.
- **Usage prévu par C4c** : `level` allume et éteint l'écran 3D. Son contenu suit le calque `screen` lié à l'objet.

## 2. Champ de plan `shots[].changes` (lot C2, `video_plan`)

```
shots: [{ id, ..., changes: [{ object, becomes, at? }] }]
```

- `object` : l'objet du décor dans son état « avant ». Il est désigné comme pour `focus` et `props` : par son nom ou
  son id, et un nom exact l'emporte.
- `becomes` : l'objet du même décor dans son état « après ».
- `at` : le moment, au format des repères de `edit.at` à l'intérieur du plan (`"S3+6"`, un mot, `"f:96"`, `"s:4.2"`).
  Par défaut, le début du plan.
- **Effet**, que C2 compile en `gone` / `appears` entre deux plans ou en `hide` / `show` dans le plan :
  - avant `at`, `object` est visible et `becomes` caché, dans ce plan et dans les plans précédents du même décor,
    inserts compris ;
  - à partir de `at`, c'est l'inverse, dans ce plan et dans les suivants, jusqu'à un autre `changes`.
- Les deux noms se retrouvent dans `timeline.json` (`shots[].changes`, normalisés en ids).
- **Usage prévu par C5** : « casser » et les variantes « après » fabriquent l'objet `becomes` (des morceaux, un objet
  renversé, une porte ouverte), puis l'agent écrit `changes` sur le plan de l'action. C5 ne change pas la forme du champ.

## 3. Hors contrat

- Le lot C6 (décalques) est indépendant : un objet « marque » et sa croissance dans le temps. Il peut lire `level`
  mais n'en dépend pas.
- Les numéros de test réservés sont p87 pour C2, p88 pour C4ab et p89 pour C6, ainsi que p90 et p91 pour C4c et C5.
