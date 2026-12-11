# Lot V1 — rendu des personnages (2026-12-11)

**Palier** P2 (rendu visible, 3 fichiers modifiés et 1 créé, plus un test). Ni commit ni push.

## Fait

### 1. Carrés sur le visage (corrigé)

Les « plaques » d'expression des figures VRoid (`FX_blush`, `FX_sweat`, `FX_tears`, `FX_sparkle`, `FX_vein`, `FX_heart_*`, `FX_spiral_*`, `FX_gloom`) sont des quads transparents placés devant le visage. Chaque figure en a environ 10, et 70 sont chargées dans la scène gala. La passe de trait les voyait comme de la géométrie et dessinait leur rectangle.

Il y avait **deux causes**. La seconde n'apparaissait pas dans l'audit :
- **Cause 1** : la pré-passe profondeur/normales du trait dessinait les plaques visibles. Correctif : `bindFace` (`src/vrm-face.js`) marque `userData.noInk` les meshes dont tous les matériaux sont des plaques (alpha de base ≤ 0,01). `noLine` (`src/stage-finish.js`) exclut déjà les meshes marqués `noInk`. La couleur des plaques ne change pas.
- **Cause 2** : le marquage seul ne suffisait pas. Chaque `renderer.render` met à jour les matrices du monde, et la figure se repose alors (`vroid-skin.jsx` `followBody`). Ce faisant, `applyFace` remettait `visible = true` sur la plaque que la passe venait de masquer. Correctif : `scene.matrixWorldAutoUpdate = false` pendant la pré-passe et la passe des traits propres (`src/stage-finish.js`), puis la valeur d'origine est rétablie (y compris dans `finally`). Ces passes dessinent l'image que le dessin couleur vient de poser. Effet de bord utile : la figure n'est plus reposée une deuxième fois à chaque image.

### 2. Styles de trait (options désactivées par défaut)

- Nouveau fichier `src/stage-finish-line.js` : le shader de la passe image, sorti de `stage-finish.js`, avec les options.
- Une option à sa valeur par défaut **n'ajoute aucun code au shader** (un `#define` par option). La passe par défaut est donc celle d'avant, ce que la mesure confirme (voir plus bas).

Options ajoutées au réglage `line` du finish :

| Option | Défaut (éteinte) | Effet |
|---|---|---|
| `tint` | 0 | 0-1 : l'encre passe de `#0a0a0c` à une version sombre de la couleur de la surface (trait coloré) |
| `outer` | 1 | largeur du contour extérieur (profondeur), en multiple de celle des plis ; la bande est remplie à 3 rayons, sans trou |
| `wobble` | 0 | tremblé, en px pour une image de 1080 lignes |
| `wobbleHold` | 3 | le tremblé et les coupures changent toutes les N images (`drawingFrame()`) |
| `breakup` | 0 | 0-1 : part du trait retirée par un bruit (trait interrompu) |

- **Ombrage 3 tons** : `surface.bands.steps: 3` (défaut 2) ajoute une marche intermédiaire (0,6 du niveau éclairé) sur les faces tournées à plus de ~78° de la lumière. Code : `#ifdef COZY_BANDS3` dans `src/stage-finish-surface.js`.

### 3. Lumière (options désactivées par défaut)

- `rim` (0-1, défaut 0) : lumière de contour en espace écran. Elle éclaire le bord intérieur de ce qui se trouve devant un objet plus lointain, surtout du côté haut-gauche. La bande fait 2 px à 1080 lignes, en mélange « écran » (screen) vers un blanc chaud.
- `contact` (0-1, défaut 0) : ombre de contact. Elle assombrit une face tournée vers le haut quand quelque chose est posé juste au-dessus, dans un disque de 0,22 m (positions reconstruites depuis la profondeur), avec un bord dur.

Toutes les clés sont ajoutées à `TOON_BASE` avec leur valeur éteinte. `FINISH_LOOKS.toon` et `toonVideo` donnent donc `finishDefines(...) = {}`.

## Fichiers

- `src/vrm-face.js` : marquage `noInk` des plaques (+5 lignes).
- `src/stage-finish.js` : shader déplacé, options câblées (`setFinishOptions`), gel des matrices du monde pendant les passes de trait.
- `src/stage-finish-line.js` (nouveau, 174 lignes pures) : shader de la passe image, `finishDefines`, `optionUniforms`, `setFinishOptions`.
- `src/stage-finish-surface.js` : 3 tons (`COZY_BANDS3`).
- `test/verify-video-studio-p76.mjs` (nouveau).

Lignes pures : `stage-finish.js` 163 (contre 215 avant), `stage-finish-line.js` 174, `stage-finish-surface.js` 128, `vrm-face.js` 128, test 92.

## Commandes et résultats

Toutes lancées avec `COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9`.

| Commande | Résultat |
|---|---|
| `node test/verify-video-studio-p76.mjs` | PASS |
| `node test/verify-stage-finish-surface.mjs` | PASS |
| `node test/verify-video-studio-p21.mjs` (importe `vrm-face.js`) | PASS |
| `node test/verify-vroid-cast.mjs` (importe `vrm-face.js`) | PASS |
| `node test/verify-video-studio-p52.mjs` (importe `stage-finish.js`) | PASS |
| `node test/verify-export-capture.mjs` | PASS |
| `node test/bus/verify-light-facts-drawn.mjs` (lit `stage-finish-surface.js`) | PASS |
| `node test/verify-video-studio-smoke.mjs` | PASS (23 outils, 8 artefacts, 11 appels journalisés) |
| `npx eslint` sur les 5 fichiers | 0 |
| `node tools/check-eslint.mjs` | 294 = base, 0 régression |
| `node tools/check-loc.mjs` | 0 violation (69 = base) |
| `node tools/check-knip.mjs` | 40 = base, 0 nouveau. Un passage intermédiaire a montré 2 « new » dans `src/lowvis/engine-simple/arm-rest.js` (fichier de V5, en cours) ; ils avaient disparu au passage final |

**Sélection CI** (`tools/select-tests.mjs`) : ces fichiers déclenchent la suite complète (848, sélection ≥ 50 %). Elle n'a pas été lancée en local (règle : tests courts seulement).

### Défaut identique au bit près (mesuré sur rendu réel)

J'ai rendu le même plan avec deux builds :
- un build **avant** toute modification, dans `/private/tmp/.../v1/dist-before` ;
- un build **après**, dans lequel j'ai retiré à la main le `noInk` des plaques pour reproduire l'ancien comportement. C'est la variante `01x`.

| Comparaison (1080×1920) | Pixels différents |
|---|---:|
| S22 (plan moyen gala), avant / après 01x | **0** |
| S16 (MCU), avant / après 01x | 0, 16 et 28 selon les passages |
| Bruit de fond : même build, même variante, deux captures (S16) | 8 à 57 |
| Le correctif des carrés : avant / 02 (S16) | **1 117** (zone des plaques) |

Conclusion : hors correctif, le shader par défaut ne change rien. L'écart de S16 reste dans le bruit de capture, et les pixels concernés tombent hors du visage (bras, guitare).

## Mutations (test p76)

| Mutation | Résultat |
|---|---|
| Retirer le marquage `noInk` dans `bindFace` | échec « an overlay plate is out of the line pass » |
| Faire ignorer `noInk` à la pré-passe (`noLine`) | échec « a visible expression plate is not in the prepass » |
| Supprimer le gel `matrixWorldAutoUpdate = false` | échec « a visible expression plate is not in the prepass ». Le faux moteur de rendu met à jour les matrices comme three, et la figure de test redessine son visage à chaque mise à jour, comme `followBody` |
| Toujours activer `LINE_TINT` | échec « toon: no option on » |

Après chaque mutation, le fichier a été restauré depuis une copie (`/bin/cp -f`) et p76 est repassé au vert.

## Images à comparer

Dossier : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-11-visuel/V1-trait-visage/`. Aucune image n'est dans le dépôt.

Rendu local (headless, build Vite à part via `COZYCLAY_DIST_DIR`), en 1080×1920. Source : une **copie** de `dd8f2vzcu3q`, dans `/private/tmp/claude-502/s/394124409802/scratchpad/v1/episodes/`.
- **MCU** : S16, image 335 (Ricky, `star_eyes+happy`, deux plaques étoile visibles).
- **Plan moyen gala** : S22, image 642 (Père en pied, pieds et socle de table au sol). J'ai pris S22 plutôt que S20 parce que les pieds sont dans le cadre, ce qu'il faut pour juger l'ombre de contact.

| Fichier (`-mcu` / `-ms-gala`) | Ce qu'il montre |
|---|---|
| `00-comparaison.png` | Planche 6 × 2 (2160×1280). Rangée du haut MCU, rangée du bas plan moyen ; colonnes dans l'ordre 01 → 06 |
| `00b-zoom-visage.png` | Visage du MCU agrandi ×1,5, 3 × 2 : 01, 02, 03 / 04, 05, 06 |
| `00c-zoom-pieds.png` | Pieds du plan moyen, 3 × 2 : 01, 02, 03 / 04, 05, 06 |
| `01-actuel` | Rendu actuel (build d'avant) : les étoiles sont dans des carrés tracés |
| `02-sans-carres` | Correctif seul : les étoiles flottent sans cadre. Sur le plan moyen, aucune plaque n'est visible, donc l'image est identique à 01 |
| `03-trait-colore` | `line.tint: 1` : traits brun foncé sur les cheveux, rouge sombre sur la nappe, chair sombre sur le visage |
| `04-colore-epaisseur-variable` | `tint: 1, outer: 2.5` : contour extérieur plus épais que les plis |
| `05-crayon-tremble-interrompu` | `wobble: 0.8, breakup: 0.55` : trait qui tremble et se coupe (crayon) |
| `06-3tons-contact-contour` | `surface.bands.steps: 3, contact: 1, rim: 0.5` |
| `07-3tons-seul`, `08-contact-seul`, `09-contour-seul` | Les trois options de 06, chacune seule, pour les juger séparément |

## Non vérifié / limites

- **Modal** : les rendus de production partent sur Modal. Le correctif n'y sera actif qu'après `node tools/modal-deploy.mjs`, à lancer par Pulsy. Seul le rendu local a été vérifié.
- **Ombre de contact** : peu visible sur S22, où l'ombre portée des lampes couvre déjà les pieds. Elle est mieux jugée sur `08-contact-seul`. Elle assombrit aussi les angles mur/sol (faces tournées vers le haut près d'un objet qui monte), ce qui est attendu pour cette technique.
- **Contour (rim)** : en espace écran, il touche tout objet devant un fond lointain, pas seulement les personnages. Sur un vêtement noir, il donne un liseré gris.
- **3 tons** : la marche intermédiaire suit aussi les lampes (spots), et pas seulement la lumière principale. Sur S22, elle adoucit le contraste de la nappe.
- **Tremblé** : `wobbleHold` est lu sur `drawingFrame()`. Je n'ai vérifié ce changement toutes les 3 images ni dans un clip animé ni à l'œil (images fixes seulement).
- **Agents** : les options ne sont exposées ni par MCP ni dans les réglages de l'épisode. C'est volontaire tant que Pulsy n'a pas choisi ; une fois le choix fait, il faudra l'exposer côté MCP.
- **Tests navigateur** (`qa-*`) : non lancés.
- **Bruit de capture** : 8 à 57 pixels changent d'une capture à l'autre sur S16. Il existait avant ce lot et n'a pas été étudié.

## Message de commit proposé

```
fix(video-studio): keep VRM expression plates out of the toon line pass, add opt-in line and light styles (p76)

The toon finish outlined the blush/sweat/sparkle overlay quads of VRoid figures as rectangles: bindFace now marks
overlay-only meshes noInk, and the line passes no longer update world matrices (the figure re-posed itself there and
showed the plates again). The frame pass shader moves to stage-finish-line.js with opt-in options, all off by default
(no define, same frame bit for bit): coloured, wider outer, wobbling and broken lines, rim light, contact shadow, and
three-tone surface bands (surface.bands.steps 3).
```

(Sans ligne de signature d'outil, conformément au `CLAUDE.md` du projet.)
