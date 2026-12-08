# Spec d'exécution — finitions des lots écourtés et lot « Moteur des gestes »

Pour un agent qui reprend le travail sans le contexte de la session. Branche `feat/video-studio`, à partir du commit `6035560f`. Inventaire de ce qui manque : `2026-12-08-reste-a-faire-lots-ecourtes.md`.

Les exemples de code sont des **esquisses** : ils montrent la forme attendue et les fonctions à réutiliser, pas un code vérifié. Les lignes marquées « hypothèse » n'ont pas été établies : les vérifier avant d'agir.

## 1. But du produit

L'utilisateur fabrique des vidéos courtes en 3D (personnages VRM) avec le « Video Studio », presque toujours **par MCP** avec un agent externe (Codex, agy, Claude Code). Son critère : **une personne qui regarde la vidéo comprend ce qui se passe sans le son**.

Quatre conditions pour qu'une action se lise :
1. le personnage est à portée de l'objet ;
2. le geste touche le vrai objet, qui existe dans le décor et se voit ;
3. le moment clé est à l'image, tôt et assez longtemps ;
4. la pose se lit (visage visible, corps hors des meubles, main crédible).

## 2. Règles qui s'appliquent à tout ce qui suit

### 2.1 Variété des plans (exigence de l'utilisateur, prioritaire)
La vidéo ne doit pas devenir une suite de plans centrés sur les personnages.
- Un contrôle sur le personnage ne s'applique qu'aux plans de scène qui ont un sujet et une action. Jamais aux plans de coupe (`kind: "broll"`) ni aux inserts : filtrer par `isCharacterShot` (`bin/video-studio/shot-kind.mjs`).
- Respecter la taille, la vue et le mouvement demandés par le plan : dos, profil, plongée, plan large sont légitimes.
- Aucune phrase de correction ne propose de recentrer ou de resserrer. Ordre des conseils : déplacer le personnage, viser l'objet par son nom, avancer le moment clé, déplacer le meuble, puis déplacer la caméra **en gardant la taille, la vue et le mouvement prévus**.
- Ne retirer aucune consigne existante. Ces phrases doivent survivre à toute modification (vérifier par `grep -c -F`) :

| Phrase | Fichier |
|---|---|
| `n'ont pas le même cadrage` | `bin/video-studio/director-messages.mjs` |
| `changent vraiment d'angle` | `bin/video-studio/director-messages.mjs` |
| `jamais tous au centre` | `bin/video-studio/director-messages.mjs` |
| `never all lined up` | `bin/video-studio/manual.mjs` |
| `kind "broll"` | `bin/video-studio/manual.mjs` |
| la règle des plans de coupe (`BROLL_PLAN`, « environ un plan sur trois ou quatre ») | `bin/video-studio/director-kinds.mjs` |

### 2.2 Parité MCP
Toute capacité ou consigne ajoutée côté agent du Studio (`bin/agent/`) doit exister côté MCP (`mcp/`), et inversement. Les listes d'outils sont figées par des tests : `test/verify-video-studio-p6.mjs` (nombre d'outils d'agent, aujourd'hui 24), `mcp/verify-live.mjs`, `mcp/verify-tool-annotations.mjs`, `test/verify-tool-handlers.mjs`, `bin/agent/turn-telemetry.mjs` (famille de télémétrie).

### 2.3 Cliquets de la CI (`npm run lint`)
- 250 lignes pures par fichier ; un fichier déjà au-dessus ne peut pas grossir (`node tools/check-loc.mjs`). Proches du plafond : `src/App.jsx` (2 lignes de marge), `src/lowvis/pi/render.mjs` (245), `bin/agent/video-studio-tools.mjs` (245), `bin/video-studio/plan.mjs` (246).
- Aucun export inutilisé ajouté (`node tools/check-knip.mjs`).
- Aucune erreur ESLint ajoutée (`node tools/check-eslint.mjs`, plusieurs minutes ; en cours de travail : `npx eslint --quiet <fichiers>`).
- Ne jamais lancer `npm run lint:update` pour faire passer.

### 2.4 Tests
- Un test par lot, nommé `test/verify-video-studio-p<n>.mjs` (`p1` à `p29` sont pris) ou `test/lowvis/verify-<nom>.mjs` pour le moteur. Lancement : `node <fichier>`.
- Sans navigateur ni réseau : construire un épisode synthétique dans un dossier temporaire (modèle : `test/verify-video-studio-p25.mjs`, section 8).
- Tout correctif a un test qui échoue avant et passe après. Tout test neuf est vérifié par mutation : casser le correctif, constater l'échec, rétablir. Noter le compte.
- Interdits pour faire passer : `skip`, assertion affaiblie, `eslint-disable`, délai allongé.
- Les tests vidéo demandent `ffmpeg` avec le filtre de sous-titres et un Python avec `numpy` et `Pillow` dans le `PATH`.
- Suite complète : `node tools/run-tests.mjs` (longue). À lancer une fois en fin de lot, pas à chaque essai.

### 2.5 Rendu local de contrôle
Tout changement visible se vérifie sur un rendu regardé, pas seulement par des chiffres. Deux corrections de cette session avaient des tests verts et un rendu faux.

```bash
# 1. construire le Studio (dist/ est ignoré par git ; le rendu sert dist/app/index.html)
npx vite build --outDir /tmp/cozy-dist --emptyOutDir && rm -rf dist && cp -R /tmp/cozy-dist dist
# 2. rendre un ou plusieurs plans d'une COPIE d'épisode (racine = dossier qui contient episodes/<slug>/)
COZYCLAY_RENDER=local node clip.mjs <racine> <slug> S6 S20
```

```js
// clip.mjs
import { renderEpisodeClips } from "<dépôt>/bin/video-studio/render-clips.mjs";
const [rootDir, slug, ...shots] = process.argv.slice(2);
console.log(JSON.stringify(await renderEpisodeClips({ slug, rootDir, shots, scale: 0.5, force: true })).slice(0, 600));
process.exit(0);
```

```bash
# 3. planche de 8 images pour regarder (une image sur deux des 16 premières)
ffmpeg -loglevel error -y -i S6.mp4 -vf "select='lt(n,16)*not(mod(n,2))',tile=8x1" -frames:v 1 planche.png
```

Coût mesuré sur un portable de 2018 : environ 0,7 s par image en 540 × 960. Les épisodes (`episodes/`) sont ignorés par git : travailler sur une copie, jamais sur l'original. Après un changement du dessin seul, monter `CLIP_RENDER_VERSION` (`bin/video-studio/render-clips.mjs`, aujourd'hui 3), sinon d'anciens clips sont resservis.

### 2.6 Ne pas faire
- Aucune dépendance ajoutée sans accord de l'utilisateur.
- Ne pas modifier le comportement de compilation du moteur `src/lowvis/engine-simple/` hors du lot « Moteur des gestes ».
- Ne pas commiter d'épisode, de rendu, d'image ni de fichier de travail.

## 3. Finitions des lots écourtés

### F1 — Cheveux sur un geste brusque

**Point de départ** : `docs/specs/patches/cheveux-tour2.patch` (`git apply docs/specs/patches/cheveux-tour2.patch`). Il mesure, pour chaque os de cheveux, les sommets qu'il porte, et borne sa rotation par rapport à la pose raide :

```js
// src/vrm-springs.js (patch) : la coiffure ne bouge pas de plus de HAIR_SHARE de sa portée réelle
const HAIR_SHARE = 0.4, HAIR_BEND = (40 * Math.PI) / 180;
// bend d'un os = min(HAIR_BEND, reach * HAIR_SHARE / lever)
//   lever : le sommet porté le plus loin de l'articulation de l'os ; reach : le plus loin de la racine de la chaîne

// src/spring-step.js (patch) : l'angle est mesuré contre la direction dans la pose raide (held), pas contre l'os parent
if (seg.bend !== undefined) next = within(joint, next, held, length, seg.bend);
```

**À faire**
1. Appliquer le patch, reconstruire, rendre trois plans : un geste brusque (un personnage qui bascule le buste de 20° et avance de 10 cm en 3 images, tête droite ; dans la session : `ep-767` S6) et deux plans de mouvement normal validés par l'utilisateur (dans la session : `nr8` S2, tête qui se penche en marchant ; `nr8` S7, marche).
2. Si les plans normaux perdent visiblement leur balancement : rendre la part dépendante de la longueur réelle de la coiffure (une coiffure longue garde `HAIR_BEND`, une coiffure courte est tenue), par exemple `share = clamp(reach / 0.25, 0.4, 1)`. Hypothèse à régler par le rendu.
3. Ajouter à `test/verify-video-studio-p24.mjs` un cas avec une vraie peau : des sommets au-dessus de l'articulation du dernier os, le buste qui bascule sous une tête droite.

**Critères**
- Geste brusque : le déplacement maximal d'un sommet de cheveux par rapport à la pose raide reste sous 6 cm (20 cm aujourd'hui), et la coupe reste reconnaissable sur la planche.
- Mouvement normal : les mèches balancent encore ; aucun changement que l'œil remarque sur les deux plans validés (à soumettre à l'utilisateur côte à côte).
- Personnage immobile tête penchée : écart sous 3 cm, comme aujourd'hui.
- Même résultat quel que soit l'ordre d'accès aux images (test existant dans `p24`).

### F2 — `video_frame_shot`

**Existant**

```js
// bin/video-studio/frame-shots.mjs
frameEpisodeShots({ slug, rootDir, shots, size, view, height, offset, focus, dry })
// -> par plan : position, hauteur, visée, focale, part du plan où la tête est dans le cadre avant / après
// bin/video-studio/shot-camera.mjs
frameShotCamera(...) // pose la caméra par computeShotFraming (taille, vue, mouvement du plan) autour de la place
                     // réelle du sujet sur tout le plan, puis tourne au minimum et élargit l'objectif de 15 % au plus
```

**À faire**
1. Rendre un plan recadré où le sujet se déplace et le regarder (`nr8` S2 dans la session).
2. Essayer l'outil du Studio (`bin/agent/video-frame-tool.mjs`) dans un Studio ouvert : le travail en cours est sauvé avant, l'épisode rouvert après, rien n'est perdu.
3. Faire prendre à `frame_shot` du Studio l'enveloppe du sujet sur la durée du plan (`frameDraft`, `src/studio-agent-commands.js`), sans changer sa signature.
4. Quand `view` ou `size` sont imposés par l'outil, soit les réécrire dans `timeline.json`, soit le dire clairement dans la réponse et faire lire aux contrôles la valeur jouée.
5. Entrée et sortie de champ : ne pas forcer 100 % quand l'action du plan dit que le personnage entre ou sort (réutiliser la détection de `action-view.mjs`).

**Critères**
- Sur un épisode de test aux plans variés (large de face, moyen de profil, gros plan trois quarts, dos, un plan de coupe), l'outil appliqué à tous les plans garde pour chacun sa taille (tolérance `SIZE_SLACK`) et sa vue, et ne touche pas au plan de coupe (test existant dans `p29`, à étendre).
- Deux plans voisins laissés avec la même caméra sont signalés.
- La tête du sujet reste dans le cadre du début à la fin, sauf entrée ou sortie voulue.

### F3 — Planche du moteur depuis la caméra du plan

```js
// src/lowvis/pi/sheet-camera.mjs (nouveau : render.mjs est à 245 lignes sur 250)
// de { position, target, fov } vers la base que drawSheet attend
export function cameraBasis({ position, target, fov }, aspect) {
	const dir = unit(sub(target, position)), right = unit(cross(dir, [0, 1, 0])), up = cross(right, dir);
	return { eye: position, dir, right, up, ty: Math.tan((fov * Math.PI) / 360), tx: Math.tan((fov * Math.PI) / 360) * aspect };
}
// bin/video-studio/motion-shots.mjs : donner au compilateur la caméra du plan, image par image
camera: f => sampleFraming(shotRow, shotRow.startFrame + f), // clip-frames.mjs ; shotScene doit renvoyer shotRow
```

**Critères** : la planche « from the shot's camera » montre le sujet là où le rendu le montrera (comparer à une image de `video_motion_grid` du même plan) ; la planche existante est inchangée ; les caméras suivies et sur rail, qui dépendent du mouvement en cours de compilation, sont soit prises en charge, soit annoncées comme non dessinées.

### F4 — Contrôle « action réalisée »

Constantes actuelles (`bin/video-studio/action-view.mjs`) : `REACH_MM = 150`, `INSIDE_MM = 50`, `OUT_SHARE = 0.25` (bloquants) ; `BEND_DEG = 45`, `LATE_SHARE = 2/3` (notes) ; `SAMPLES = 12`.

**À faire**
1. Mesurer la main contre les formes dessinées de l'objet, pas sa boîte : `withDrawnParts` et `shapesFor` (`bin/video-studio/motion-shapes.mjs`) donnent les mêmes formes que le moteur.
2. Voie MCP : lire l'objet visé dans `episodes/<slug>/motions/<plan>.json` (champ `spec` : cibles `{ on }`, verbes `hold`, `carry`, `place`), avant le texte de l'action.
3. Contrôler « tend la main vers X » : la main doit finir plus près de X qu'au début, sans exiger le contact.
4. Regarder les hors-cadre signalés sur un épisode dont les caméras sont par clés et les personnages animés, et corriger les faux positifs.
5. Accessoire en verre : dans `propIssues` (`bin/video-studio/action-props.mjs`), signaler un accessoire déclaré dont l'objet a `material: "glass"` ou une opacité basse.

```js
// action-props.mjs, esquisse
const scene = /* le décor du plan */, found = resolveFocus(scene, { focus: prop });
if (found.found && found.object?.material === "glass") {
	issues.push(`${shot.id} : « ${prop} » est en verre, il ne se verra pas en main : donne-lui une matière opaque`);
}
```

**Critères** : chaque règle a un cas signalé et un cas voisin non signalé ; le test de variété de `p28` (§7) reste vert ; sur une fabrication réelle, moins d'un plan bloqué sur cinq l'est à tort (à mesurer avec le journal `out/journal.md`).

### F5 — Voie MCP du mouvement

1. **Buste plié refusé à la porte.** `bin/video-studio/motion-gate.mjs` exporte `refusals` et `refusalText` avec `HAND_MISS_MM = 150` et `BODY_INSIDE_MM = 50`. Ajouter un refus quand l'aide à l'atteinte plie le bassin au-delà de 45° sans que la spec le demande (`bow`, se pencher, ramasser). La ligne du moteur existe déjà (« hips hinged by the reach assist », seuil `HINGE = 45` dans `src/lowvis/pi/held-rows.mjs`).

```js
// motion-gate.mjs, esquisse
export const TRUNK_HINGE_DEG = 45;
// refusé : { kind: "hinge", who, deg, frame, stand: { at, heading } } — même conseil que pour une main hors de portée
```

2. **Manuel** (`mcp/lowvis-motion.mjs`, section EPISODE SHOTS) : dire que pour porter une boîte, `hold both` sur ses flancs est préférable à `carry`, et qu'un objet tenu a besoin de `aim` pour être orienté.
3. **Test de `accept` côté Studio** (`bin/agent/video-studio-tools.mjs`, outil `video_animate_shot`).
4. **Épisodes existants** : rendre un plan d'un épisode cousu avant `6035560f`, puis le même après une nouvelle couture, pour confirmer ou infirmer le décalage calculé (5 à 28 cm).

## 4. Lot « Moteur des gestes »

### 4.1 État de départ

| Fait | Où |
|---|---|
| Le moteur anime un squelette de 17 articulations ; « Fingers and wrists: the hand is one piece » | `src/lowvis/README.md:177` |
| La figure VRM recopie les rotations du squelette, os par os ; elle ne recalcule rien | `carryAcross`, `src/character-playback.js:28` |
| Les bras de la figure sont 16 à 23 % plus courts que ceux du squelette : la main visible arrive 3 à 9 cm à côté de la main calculée, 3 à 5 cm trop haut | mesuré sur trois plans rendus |
| Un objet tenu suit la main du squelette, pas la main visible | piste d'objet, `bin/video-studio/motion-objects.mjs` |
| Quand une main tient un objet, le moteur le sait image par image ; le corps-cube ferme alors le poing | `handGrips`, `src/lowvis/grip.js` |
| Une cible hors de portée ne fait pas faire un pas : l'aide à l'atteinte plie le bassin et le buste, jusqu'à 80° et plus | `src/lowvis/engine-simple/solve.js`, `balance.js`, `low-reach.js` |
| Le coude se pince quand il est très plié (81° mesurés, torsion de l'avant-bras 0°) : la cause est dans la peau de la figure, mécanisme non établi | vu à l'image |
| `aim` n'agit pas à la première image d'un plan | vu à l'image |

Ce que le lot doit apporter à l'écran : la main arrive sur l'objet, l'objet tenu est dans la main visible, la main a une pose (ouverte, poing, index tendu, détendue), le personnage fait un pas plutôt que de se plier en deux, le coude ne se pince plus.

### 4.2 Tranches, de la plus rentable à la plus risquée

#### G1 — La main visible sur la cible
**Idée** : aux images où une main a un contact (cible sur un objet, objet tenu), corriger le bras de la figure par une cinématique inverse à deux os, pour amener son poignet au poignet calculé par le moteur. Hors contact, garder la recopie actuelle, avec un fondu de quelques images.

```js
// src/figure-arm-ik.js (nouveau), esquisse : épaule fixe, coude et poignet résolus vers la cible du moteur
/** Rotations locales du bras et de l'avant-bras qui posent le poignet de la figure sur `target` (monde). */
export function reachArm({ shoulder, upperLen, foreLen, target, pole }) {
	const to = sub(target, shoulder), d = Math.min(len(to), upperLen + foreLen - 1e-4);
	const elbow = Math.acos(clamp((upperLen ** 2 + foreLen ** 2 - d * d) / (2 * upperLen * foreLen), -1, 1));
	// le coude garde le côté où le moteur l'a mis (pole = coude du squelette), pour ne pas retourner le bras
	return { upper: aimWithPole(to, pole, upperLen, foreLen, d), fore: Math.PI - elbow };
}
// src/character-playback.js : après carryAcross, pour chaque main en contact à cette image
//   poids w de 0 à 1 (fondu de 4 images de part et d'autre du contact) ; pose = slerp(recopie, ik, w)
```

- **Où savoir qu'une main est en contact** : `handGrips(clip, index)` (`src/lowvis/grip.js`) pour un objet tenu ; pour une main posée sur un objet, les clés de main de la prise (`motionTake.spec`). Hypothèse : l'information est disponible au dessin ; sinon l'écrire dans la prise à l'installation.
- **Limite connue** : un bras plus court n'atteint pas une cible que le squelette atteint bras tendu. Dans ce cas, tendre le bras de la figure et accepter l'écart restant, sans étirer les os.
- **Critères** : aux images de contact, distance entre la paume de la figure et la cible sous 15 mm quand la cible est à portée du bras de la figure, sinon bras tendu vers elle ; aucune saccade à l'entrée et à la sortie du contact (vitesse du poignet continue, à tester) ; aucune différence hors contact (égalité au bit avec la recopie actuelle, à tester).
- **Autre voie, plus lourde** : compiler le mouvement sur un corps aux mesures de la figure (`bodyScale`, `src/lowvis/studio/figure.js`, ne donne aujourd'hui qu'une échelle globale ; il faudrait les longueurs de bras). Ne la prendre que si G1 ne suffit pas.

#### G2 — L'objet tenu dans la main visible
Après G1, accrocher l'objet tenu à la main de la figure pendant le contact, avec le décalage de prise que la piste donnait par rapport à la main du squelette.

```js
// au dessin, pour un objet dont la piste dit « tenu par <personnage>, main <côté> » à cette image
objet.matrixWorld = mainFigure.matrixWorld × inverse(mainSqueletteMonde) × objetPisteMonde;
```

**Critères** : l'objet ne flotte plus à côté de la main (écart sous 10 mm au point de prise) ; à la prise et à la pose, aucune téléportation de plus de 10 mm d'une image à l'autre ; hors des images tenues, l'objet est exactement là où la piste le met.

#### G3 — Poses de main
Vocabulaire proposé (à confirmer avec l'utilisateur) : `open`, `fist`, `point` (index tendu), `relaxed`.

```js
// spec de mouvement : une pose de main par clé, avec une valeur par défaut déduite
[12, "pose", { R: { on: "Tasse" }, hand: { R: "open" } }]
[20, "pose", { R: [0.3, 1.4, 0.5], hand: { R: "point" } }]

// src/figure-hands.js (nouveau), esquisse : courbure des doigts de la figure VRM par pose (0 = tendu, 1 = fermé)
const CURL = { open: [0, 0, 0, 0, 0], relaxed: [0.2, 0.3, 0.35, 0.4, 0.45], fist: [0.7, 1, 1, 1, 1], point: [0.6, 0, 1, 1, 1] };
// ordre : pouce, index, majeur, annulaire, auriculaire ; appliqué aux trois phalanges de chaque doigt
```

- Par défaut : `fist` quand la main tient un objet (c'est ce que `grip.js` signale déjà), `relaxed` sinon (aujourd'hui la main est raide, doigts tendus).
- Le moteur garde sa main d'un bloc : la pose est une donnée de la prise, lue par le dessin de la figure. Ne pas toucher à la compilation.
- Réintroduire « pointer » dans les consignes **seulement** quand `point` fonctionne au rendu. Aujourd'hui les consignes disent : « La main est d'un bloc : ouverte, ou en poing sur ce qu'elle tient » (`director-messages.mjs`), « The hand is one piece » (`manual.mjs`), et `test/verify-video-studio-p27.mjs` interdit les mots de geste de doigts dans ces textes : adapter ce test avec le vocabulaire nouveau, sans l'affaiblir.
- **Critères** : chaque pose se reconnaît sur un gros plan rendu ; une main au repos n'est plus une planche ; fondu entre deux poses sur 4 à 6 images ; un personnage sans os de doigts (figure cube) n'est pas affecté.

#### G4 — Un pas plutôt qu'un buste plié
Deux niveaux :
1. **Refus à la porte** (petit, voir F5.1) : la prise est refusée avec le point où se tenir.
2. **Pas automatique** (moteur) : quand l'aide à l'atteinte demanderait plus de 30° de pliage, insérer avant le geste un pas vers le point à portée, si le sol est libre.

```js
// moteur, esquisse : au moment où une clé de main vise une cible hors de portée
const need = reachHinge(body, target);            // pliage que l'aide demanderait, en degrés
if (need > STEP_INSTEAD_DEG && !spec.bowAsked) {
	const stand = standPoint(target, body, props);  // même calcul que le conseil de motion-gate.mjs
	if (stand && pathClear(body.at, stand.at, props)) insertStep(keys, frame - STEP_FRAMES, stand);
}
```

- Ne jamais déplacer un personnage assis, ni un personnage dont la spec fixe la place à cette image.
- **Critères** : sur une cible à 1,2 m, le personnage fait un pas et le pliage reste sous 30° ; une spec qui demande de se pencher (`bow`) est inchangée ; les tests de marche existants de `test/lowvis/` restent verts ; le pas ne traverse aucun meuble (ligne « inside » absente).

#### G5 — Le coude
Étude d'abord, la cause n'est pas établie. Pistes : la figure VRoid n'a pas d'os de torsion d'avant-bras ; la rotation du coude recopiée contient une torsion autour de l'axe de l'os que la peau ne sait pas répartir.

```js
// piste : séparer la rotation du coude en flexion (autour de l'axe du coude) et torsion (autour de l'os),
// garder la flexion sur le coude et reporter la torsion sur le poignet
const { swing, twist } = swingTwist(elbowLocal, boneAxis);
elbow.quaternion.copy(swing); wrist.quaternion.premultiply(twist);
```

**Critères** : sur un gros plan rendu d'un coude plié à 80° et plus, plus de pincement « en papier de bonbon » ; la main garde son orientation dans le monde (écart sous 2°).

#### G6 — `aim` dès la première image
Un objet tenu dès l'image 0 d'un plan doit être orienté dès cette image (aujourd'hui il se redresse sur 5 images). **Critère** : à l'image 0, l'orientation de l'objet est celle demandée, à 2° près.

### 4.3 Ordre et dépendances
G1 puis G2 (G2 dépend de G1) ; G3 indépendant ; F5.1 avant G4 niveau 2 ; G5 et G6 indépendants. Deux tranches qui touchent `src/character-playback.js` ne se font pas en parallèle.

### 4.4 Vérification d'ensemble du lot
Refaire quatre plans par la voie MCP normale (`video_shot_scene` puis `video_animate_shot`), les rendre, les regarder :

| Plan témoin | Ce qu'on doit voir |
|---|---|
| Assis sur un canapé, un téléphone tenu devant le visage | assis sur l'assise ; le téléphone dans la main visible, écran vers le visage dès la première image ; main refermée dessus |
| Main posée sur un carnet sur un bureau | la paume sur le carnet, pas au-dessus ; buste peu penché ; visage visible |
| Se retient à un plan de travail | les deux mains sur l'arête ; pas de coude pincé |
| Arrive en portant un carton | le carton dans les mains, pas dans le buste ; le visage visible (un seul carton, ou plan plus haut : c'est de la mise en scène, à régler par les consignes) |

Spec de référence pour le premier plan (acceptée par la voie actuelle ; `Canap_familial` et `Telephone` sont les identifiants que `video_shot_scene` donne aux objets du décor) :

```json
{
  "papa": [
    [0, "sit", { "on": "Canap_familial", "height": 0.45, "over": 0 }],
    [0, "hold", { "prop": "Telephone", "hand": "R", "over": 0 }],
    [0, "pose", { "R": [-0.05, 0.36, 0.3], "L": { "joint": "LeftUpLeg", "at": [0, -0.3, 0.09] }, "bow": 4, "look": "Telephone", "over": 0 }],
    [8, "pose", { "R": [-0.05, 0.38, 0.27], "bow": 13, "over": 12, "ease": "inout" }],
    [22, "pose", { "nod": 1, "over": 10, "ease": "inout" }]
  ]
}
```

## 5. Attentes globales sur la livraison

1. **Une tranche à la fois**, chacune avec : un court plan écrit avant le code si elle touche plus de trois fichiers, son test, ses mutations, les trois cliquets, un rendu regardé quand le changement se voit.
2. **Un rapport par tranche** : fichiers et lignes, avant / après chiffré, ce qui a été vu sur le rendu, ce qui n'a pas été vérifié et pourquoi, limites.
3. **Rien d'inventé** : chaque « vert » renvoie à une commande lancée ; ce qui n'a pas tourné est écrit « non exécuté ».
4. **La variété des plans est une condition d'acceptation** (§2.1), au même titre que les tests.
5. **Compatibilité** : un épisode fabriqué avant reste lisible et se rend ; une spec valide avant le reste, ou son refus dit quoi changer.
6. **Coût** : dire ce que la tranche ajoute au temps de fabrication (par plan, par décor) et au temps de rendu par image.
7. **Validation finale par l'utilisateur, à l'œil** : lui soumettre des planches avant / après côte à côte, hors du dépôt.
8. **Commits** : message conventionnel en anglais, fichiers nommés un par un, aucune image ni épisode.

## 6. Vocabulaire

- **Squelette** : le corps à 17 articulations que le moteur anime.
- **Figure** : le personnage VRM affiché, qui recopie les rotations du squelette.
- **Spec** : la description d'un mouvement (liste de clés par personnage), que le moteur compile en prise.
- **Prise** : le mouvement compilé et installé dans le projet (`.cclayproject`).
- **Couture** : l'installation d'une prise par la voie fichier (`bin/video-studio/motion-shots.mjs`).
- **Aide à l'atteinte** : le moteur plie le bassin et le buste quand la main n'atteint pas sa cible.
- **Chaîne souple** : suite d'os d'une mèche ou d'un pan de tissu (`VRMC_springBone`).
- **Pose raide** : la coiffure telle qu'elle est quand rien n'est simulé.
- **Cliquet** : contrôle de la CI qui interdit d'ajouter des défauts à une référence chiffrée.
- **Plan de coupe** : plan sans personnage pour sujet (`broll` : un lieu ; `insert` : un objet en très gros plan).
