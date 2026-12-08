# Reste à faire — lots écourtés le 2026-12-08

Branche `feat/video-studio`, après le commit `6035560f`. Ce fichier liste ce qui a été livré incomplet ou non vérifié. Le détail d'exécution (exemples de code, tests, critères) est dans `2026-12-08-spec-gestes-et-finitions.md`.

Chaque ligne dit : ce qui existe, ce qui manque, la preuve attendue. « Vu à l'image » veut dire qu'un rendu local a été regardé ; « par calcul » veut dire mesuré sur le projet sans rendu.

## 0. Vérifications jamais lancées sur ces commits

| Quoi | Commande | État |
|---|---|---|
| Suite complète | `node tools/run-tests.mjs` | non lancée depuis le 2026-12-07 (767 tests, près de 2 h sur un poste lent) |
| Cliquet ESLint complet | `npm run lint` | non lancé depuis le lot cheveux ; ESLint ciblé sur les 48 fichiers de `6035560f` : 0 erreur |
| Rouge connu, reporté | `node test/verify-package-agent-imports.mjs` | `three` est chargé par le paquet npm mais n'est qu'une dépendance de développement |

## 1. Cheveux sur un geste brusque (ouvert)

- **Existe** : simulation des chaînes souples VRM (`src/vrm-springs.js`, `src/spring-step.js`, `src/spring-clock.js`), bornes `HAIR_BEND = 40°` par os et `HAIR_SPEED = 2 m/s`.
- **Défaut** : sur un geste très vif (la tête passe de 0 à 3 m/s en une image), une coupe courte part à l'horizontale pendant 4 à 6 images. Vu à l'image sur `ep-767` S6.
- **Cause mesurée** : les chaînes de cheveux VRoid font 40 cm quelle que soit la coiffure ; le dernier os porte des sommets situés 13 à 25 cm au-dessus de son articulation ; 40° par os se cumulent (40°, 55°, 65° par rapport à la pose raide).
- **Essai non retenu** : `docs/specs/patches/cheveux-tour2.patch` (borne par rapport à la pose raide, proportionnelle à la longueur réelle de la coiffure, `HAIR_SHARE = 0.4`). Il ramène S6 de 20 cm à 4 cm, mais déplace de 15 à 20 cm les cheveux de deux plans validés à l'œil par l'utilisateur (`nr8` S2 et S7). Jamais rendu.
- **Manque** : rendre S6, S2 et S7 avec le patch et juger à l'œil ; si S2 et S7 changent visiblement, une part plus large pour les coiffures longues ; un test avec une vraie peau.
- **Parade actuelle** : `springs: false` dans `episode.json`.

## 2. `video_frame_shot` (caméra sur tout le plan)

- **Existe** : `bin/video-studio/shot-camera.mjs` (`frameShotCamera`), `bin/video-studio/frame-shots.mjs` (`frameEpisodeShots`, `reframeHint`), outil MCP dans `mcp/video-studio-motion.mjs`, outil du Studio dans `bin/agent/video-frame-tool.mjs`, test `test/verify-video-studio-p29.mjs`.
- **Vérifié par calcul seulement** : `nr8` S2, tête dans le cadre sur 47 puis 65 images sur 65.
- **Manque** :
  1. un rendu de `nr8` S2 recadré, regardé ;
  2. un essai de l'outil dans un Studio ouvert (sauvegarde du travail, réouverture) ;
  3. `frame_shot` du Studio cadre toujours sur une seule image (`frameDraft` dans `src/studio-agent-commands.js`) ;
  4. une vue ou une taille imposée par l'outil n'est pas réécrite dans la timeline : les contrôles lisent encore celles du plan ;
  5. plans où le personnage entre ou sort du champ (`ep-767` S37, S48) : restent sous 100 %, à traiter comme voulus ou non ;
  6. `ep-767` S6 et S38 tournent de 83° et 111° parce que la vue suit le sens réel du corps dans la prise : à juger au rendu.

## 3. Planche du moteur depuis la caméra du plan

- **Existe** : la planche du moteur dessine en arêtes les murs qui cachent un personnage (`src/lowvis/pi/cutaway.mjs`). Vu à l'image.
- **Manque** : une seconde planche vue depuis la caméra du plan, pour que l'agent voie ce que le spectateur verra pendant qu'il écrit le mouvement. Trois morceaux : option `camera` dans `drawSheet` (module à part, `src/lowvis/pi/render.mjs` est à 245 lignes sur 250) ; option de `createCompileTool` ; dans `bin/video-studio/motion-shots.mjs`, passer la caméra échantillonnée du plan (`sampleFraming` de `clip-frames.mjs`).

## 4. Contrôle « action réalisée »

- **Existe** : `bin/video-studio/action-view.mjs`, `action-target.mjs`, `shot-body.mjs`, branché dans les deux `video_check_shots` et la porte de tournage ; `test/verify-video-studio-p28.mjs`.
- **Manque** :
  1. les 9 hors-cadre signalés sur l'épisode `fbi-found-me` n'ont pas été regardés : faux positifs possibles (caméras par clés posées loin d'un personnage animé) ;
  2. les objets sont mesurés comme des boîtes : utiliser les formes dessinées (`motion-shapes.mjs`) ;
  3. la voie MCP ne lit pas `episodes/<slug>/motions/*.json` pour connaître l'objet visé ;
  4. « tend la main vers … » n'est pas contrôlé ;
  5. les prises d'anciens formats (v4, v5) ne sont pas mesurées ;
  6. seuils réglés sur deux épisodes : à recaler après une vraie fabrication (lire `out/journal.md`).

## 5. Voie MCP du mouvement

- **Existe** : formes des meubles, objets tenus, refus (`motion-gate.mjs`), échelle recalée ; `test/verify-video-studio-p26.mjs`. Vu à l'image sur `ep-767` S6 et S20.
- **Manque** :
  1. un objet porté suit une piste, il n'est pas accroché à l'os de la main ;
  2. `accept` côté outil du Studio n'a pas de test ;
  3. un buste plié par l'aide à l'atteinte n'est pas refusé (une cible à 1,2 m donne 113° de pliage) ;
  4. `aim` n'agit pas à la première image : l'objet tenu se redresse sur 5 images ;
  5. `carry` écarte les mains selon la boîte englobante, rabats ouverts compris (`src/lowvis/engine-simple/spec-layers.js`, verbe `carry`) : mains à 14–17 cm d'un carton ; `hold both` sur une partie fonctionne mieux et le manuel ne le dit pas ;
  6. les mouvements déjà installés d'`ep-767` seraient décalés de 5 à 28 cm (ancienne échelle 0,943 pour tous) : par calcul, non vérifié au rendu.

## 6. Accessoire tenu visible

- **Existe** : une consigne (« matière opaque ») dans `director-messages.mjs` et `manual.mjs`.
- **Manque** : un contrôle. Dans `ep-767`, le téléphone a la matière `glass` : tenu en main, on ne voit qu'un reflet. `propIssues` (`bin/video-studio/action-props.mjs`) pourrait signaler un accessoire déclaré dont l'objet est en verre.

## 7. Cheveux, tranches non faites

- Tranche 4 : dans l'éditeur, les cheveux sont posés sans balancement quand on saute d'une image à l'autre (sans effet sur les vidéos).
- Tranche 5 : mesure de l'amplitude par plan, écrite dans le journal de l'épisode.

## 8. Divers relevés en passant

- Les sols et plafonds de 3 cm ou plus (« Tapis salon » 5 cm, « Sol » 6 cm) sont proposés au moteur comme objets et servent de marches sous les pieds.
- Un objet au-delà du quota de la scène du moteur, déplacé par une prise, peut prendre l'identifiant d'un homonyme (`pen_2` sans prise, `pen` avec).
- Le prompt général du Studio pousse encore vers les rails de caméra (`bin/agent/studio-guides.mjs`) ; un test fige ce texte.

## Lots jamais commencés

Moteur des gestes (spécifié dans l'autre fichier) · corps au repos (respiration, transfert de poids) · effets au rendu (flou de mouvement, lueur, ralenti, zoom net) · ombres (`src/scene-lights.jsx:40`, cartes de 512 à 2048 points) · accélérer la fabrication (attend un journal d'épisode réel).

## Écartés par l'utilisateur, à ne pas reproposer

Le rythme (voix plus lente, coupes sur virgule, retour sur un plan) et le regard des personnages. Aucune vignette par défaut, sauf flash-back léger.
