# Retours de Pulsy sur le visuel et le moteur — 18/12/2026

Palier : P2/P3 (moteur d'animation). Ce document classe les retours de Pulsy, dit ce qui existe déjà
dans le code (vérifié par une recherche rapide, pas par un test), et propose des lots. Rien n'est codé.

## 1. Les retours, un par un

| # | Retour de Pulsy | Ce qui existe aujourd'hui | Ce qui manque |
|---|---|---|---|
| R1 | **Mouvements raides** | Respiration, poses vivantes, geste qui part de l'épaule (13/12) | Les vidéos du 14 au 18/12 sont encore jugées raides (vidIQ : 16 sur 36). Le progrès ne suffit pas |
| R2 | **Bras croisés en X**, pas naturels | Aucune détection trouvée dans le gate ni dans les contrôles (seulement une démo) | Un contrôle « les avant-bras se croisent » et une pose de repos correcte. Cause à trouver sur un plan réel |
| R3 | **Prise des objets courants** : téléphone, papier | `hold`, `carry`, `place` ; quatre poses de main (relaxed, open, fist, point) ; doigts qui s'adaptent à l'objet (13/12) | Des prises toutes faites par objet : téléphone tenu devant soi, à l'oreille, papier tenu à deux mains, lu, tendu |
| R4 | **Tendre un objet à quelqu'un** | Un commit du 13/12 met en scène les gestes à deux et les remises (« handoffs ») | À vérifier sur un plan réel : les agents s'en servent-ils, et le rendu est-il correct ? |
| R5 | **Plans plus rapprochés** sur le visage quand un personnage parle ou ressent | Les tailles de plan existent ; la consigne « réaction principale en gros plan » vient d'être ajoutée (18/12) | Une règle dans le plan : toute réplique jouée et toute émotion forte a son plan rapproché, en plus du plan large |
| R6 | **Synchronisation des lèvres** | Les bouches bougent sur les répliques du personnage (`says`, mode dialogue du 16/12) | À vérifier : est-ce une vraie forme de bouche par son (visèmes) ou une simple ouverture rythmée ? vidIQ parle de « bouches robotiques » |
| R7 | **Personnages toujours debout** | Le moteur sait : assis, à genoux, accroupi, penché, allongé | Les agents choisissent debout par défaut. Consigne, puis contrôle « plus de N plans debout de suite dans un décor qui a des sièges » |
| R8 | **Plus de plans et de coupes** sur les vidéos courtes | Cible actuelle : 24 coupes par minute sur les 15 premières secondes, plans de 1,5 à 3,5 s | Étendre la cible à toute la vidéo quand elle fait moins de 2 minutes, et découper une action en large puis serré |
| R9 | **Caméra qui bouge** : zoom, rails | `push`, `orbit`, `handheld`, `pull`, `track`, crash zoom | Peu utilisés (la copie n'a presque que des plans fixes). Consigne et contrôle « part de plans fixes » |
| R10 | **Personnages qui tournent sur eux-mêmes, ou regardent ailleurs** au lieu de se faire face | Cible de regard dans le moteur ; contrôle de la règle des 180° et des regards contradictoires | Par défaut, deux personnages qui se parlent se font face et se regardent ; contrôle « A parle à B sans le regarder » |
| R11 | **Effets spéciaux presque jamais utilisés**, alors qu'ils pourraient remplacer une action que le moteur ne sait pas faire | `fx` (impact, flash, shake, zoom, ralenti, arrêt sur image, glitch, vhs), particules, transitions, étalonnages | Une table « action impossible → effet de remplacement » dans le manuel, et un contrôle « aucun effet dans toute la vidéo » |
| R12 | **Calques par-dessus l'image** : scène passée, « on est filmé », vue dans un téléphone | Étalonnage flash-back ; écrans de téléphone en overlay | Des calques nouveaux : viseur de caméra (REC, cadre, minuterie), direct (LIVE, compteur), caméra de surveillance, cadre de téléphone autour de l'image 3D |
| R13 | **L'agent fait le strict minimum ou oublie des choses** : contexte trop long ? | Manuel `video_manual` : environ 32 000 caractères (environ 8 000 jetons) en un seul bloc, plus `motion_manual`, plus le skill (45 000 caractères) | Voir section 2 |

## 2. Pourquoi l'agent fait le minimum (R13)

Oui, c'est très probable. Trois raisons :
1. **Le manuel est un seul bloc de 32 000 caractères**, lu une fois au début. Après 200 à 300 appels
   d'outils, les consignes du début pèsent peu face au contexte accumulé.
2. **Une consigne non contrôlée est facultative.** L'audit le montre : ce que la barrière avant rendu
   vérifie est fait ; ce qui n'est qu'écrit (visages, effets, plans rapprochés, bruitages) est oublié.
3. **Un seul contexte pour toute la vidéo** : plan, décors, animation, son, rendu.

Ce que je propose :
- **Des contrôles plutôt que des phrases** : chaque règle visuelle importante devient une note de
  `video_check_shots` ou de `video_plan` (pas de visage sur une réplique, aucun effet, tout debout,
  tout fixe, pas de plan rapproché). L'agent corrige ce que l'outil lui signale.
- **Un rappel court à chaque étape** : la réponse de chaque outil finit par les trois ou quatre
  choses à faire à cette étape, au lieu de compter sur la mémoire du manuel.
- **Un manuel par étape** : `video_manual { step: "plan" | "decor" | "animation" | "son" | "rendu" }`,
  court, appelé au moment où il sert.
- **Une liste de contrôle finale** dans `video_master` : ce qui manque à la vidéo, en clair.

## 3. Lots proposés

| Lot | Contenu | Touche le moteur ? | Taille |
|---|---|---|---|
| V1 | **Contrôles visuels** dans `video_plan` et `video_check_shots` : réplique sans `faces`, aucun plan rapproché sur une réplique, tout debout, tout fixe, aucun effet, deux personnages qui se parlent sans se regarder (R5, R7, R8, R9, R10, R11) | non | moyenne |
| V2 | **Manuel par étape et rappels en fin de réponse** (R13) | non | moyenne |
| V3 | **Table des remplacements par effets** et **calques** viseur, direct, surveillance, cadre de téléphone (R11, R12) | non (overlays) | moyenne |
| V4 | **Prises toutes faites** : téléphone, papier, remise d'un objet (R3, R4) | oui | moyenne à grande |
| V5 | **Bras en X** : trouver la cause sur un plan réel, corriger la pose, ajouter le contrôle (R2) | oui | à mesurer |
| V6 | **Lèvres** : vérifier ce qui existe, puis formes de bouche par son si absent (R6) | oui | à mesurer |
| V7 | **Raideur générale** : transitions entre poses, poids, anticipation (R1) | oui | grande |

Ordre conseillé : V1 et V2 d'abord (ils font utiliser ce qui existe déjà et règlent l'oubli), puis V3,
puis V5 et V4 (les défauts les plus visibles), puis V6 et V7.

## 4. Ce dont j'ai besoin

- Pour V5, V4 et V6 : deux ou trois exemples précis (épisode et plan) où tu as vu les bras en X, une
  mauvaise prise de téléphone ou de papier, une bouche qui ne suit pas. Sinon je les cherche sur les
  planches des épisodes audités.

## 5. Exemples et compléments donnés par Pulsy (18/12)

- **Bras croisés** : kh-copie, Malik au début (S2 à S4).
- **Pieds qui traversent le sol** : kh-copie, quand Malik ramasse la copie (S5). Le contrôle des pieds
  existe (plus de 2 cm sous le sol = note) : à vérifier pourquoi il n'a pas bloqué une pose à genoux.
- **Répliques sans plan rapproché** : kh-copie, les plans où Malik ou la prof parlent.
- **Pas de plan à deux** : kh-alliance, quand la fille entre dans le garage, aucun plan ne montre le
  père et la fille ensemble. Nouveau contrôle à ajouter : une entrée ou un échange entre deux
  personnages a au moins un plan qui les montre tous les deux.
- **Plans de réaction** : quand la classe rit, des plans sur les autres élèves ou sur un élève précis
  qui rit. Règle : une réaction de groupe dite par la voix a son plan de coupe.
- **Bruitages** : l'agent ne génère presque jamais de son avec ElevenLabs. Pulsy a beaucoup de
  crédits : l'agent ne doit pas hésiter. (Mes prompts du 18/12 interdisaient toute génération : à
  retirer pour les bruitages.)
- **Objets qui flottent** : quand une action ne sait pas se faire, l'objet flotte à côté (téléphone).
  Appeler avec le téléphone à l'oreille est à traiter.
- **Interactions entre personnages** : toucher, pousser, accolade… à faire.
- **Méthode demandée** : inventaire des actions les plus fréquentes sur les projets déjà faits
  (en cours : `actions` par épisode), puis Pulsy dit lesquelles sont bien gérées et lesquelles revoir.

## 6. Suivi des lots V1 et V2 (18/12)

**Fait**
- V1, contrôles visuels : `bin/video-studio/visual-advice.mjs` (nouveau), branché dans `plan.mjs` ;
  six avertissements dans `pace.warnings` de `video_plan` (Faces, Close-ups, Posture, Camera, Effects,
  Short video) ; test `test/verify-video-studio-p112.mjs` ; `p8` adapté (son épisode « sans
  avertissement » était tout en plans fixes).
- V2, manuel par étape et rappels : `bin/video-studio/reminders.mjs` (nouveau), `manual.mjs`,
  `bin/agent/video-manual-tool.mjs`, `bin/agent/video-studio-tools.mjs`, `mcp/video-studio.mjs`, skill ;
  test `test/verify-video-studio-p113.mjs`.
- Plancher de durée d'un plan : 1,2 s → 0,5 s (`bin/video-studio/director-gate.mjs`), consigne « flash
  cut » dans le manuel et le skill ; cas ajouté à p112 (échoue avec l'ancien plancher).
- Bug trouvé au contrôle : `video_job_status { waitS: 1 }` pouvait répondre sans attendre
  (`bin/video-studio/jobs.mjs`, la dernière tranche d'attente était perdue) ; corrigé, p73 passe 6 fois
  sur 6 en parallèle.

**Validation** (contrôleur) : 91 tests Video Studio choisis, 82 passent + p73 après correctif ; 8 échecs
d'environnement connus (p2, p3, p5, p6, p11, p50, p55, p69). `check-loc` 69/69, `check-knip` 40/40,
`check-eslint` 294/294.

**Non fait** : le contrôle « deux personnages qui se parlent sans se regarder » (le regard n'existe
qu'après l'animation) ; le plan à deux et le plan de réaction (demandés après le lancement du lot).
Non testé sur un vrai épisode.

## 7. Avis de Pulsy sur les actions (18/12) et lots moteur proposés

| Action | Avis de Pulsy | Type de défaut |
|---|---|---|
| Assis | traverse parfois la chaise, le canapé, le banc | traversée |
| Tête (regarder, tourner, hocher) | raide, robotique | raideur |
| Marcher, tendre, poser, prendre, pointer | raide, robotique | raideur |
| Téléphone | pas naturel ; traverse parfois la main ; mal orienté à l'oreille | prise |
| Porter une boîte | correct | — |
| Sac et autres objets | l'objet flotte parfois à côté du personnage | prise |
| Se pencher, à genoux | raide ; à genoux traverse parfois le sol | raideur, traversée |
| Boire, manger, mains au visage | trop rare pour juger | — |
| Toucher, accolade, pousser | le moteur ne semble pas savoir faire | manque |

Trois familles, donc trois lots moteur :
- **M1, traversées** (assis dans le siège, genoux et pieds dans le sol, téléphone dans la main) : ce sont
  des erreurs mesurables. Corriger la pose (hauteur du bassin sur le siège, appui des genoux) et refuser
  ce qui traverse encore. Le plus sûr et le plus visible.
- **M2, prises d'objets** : prises toutes faites pour le téléphone (devant soi, à l'oreille, tendu, en
  train de filmer), le papier et le sac, avec l'orientation de l'objet fixée à la main ; refus d'un objet
  « tenu » qui est à plus de quelques centimètres de la main (fin des objets flottants).
- **M3, raideur** (tête, marche, gestes) : adoucir les départs et arrivées des gestes, faire suivre la tête
  et le buste, petit décalage entre épaule, coude et poignet. Le plus gros, à juger à l'œil sur des
  planches avant/après.
- **M4, contacts entre personnages** (main sur l'épaule, accolade, pousser, poignée de main) : vérifier
  d'abord ce que le travail du 13/12 sur les gestes à deux sait faire, puis compléter.

## 8. Suivi des lots V3a, V3b et M1 (18/12)

**Fait**
- V3a, calques : looks de `grades` `viewfinder`, `live`, `cctv`, `phone_frame` (`bin/video-studio/fx-layers.mjs`,
  `overlay-hud.mjs` nouveaux ; `fx-spec.mjs`, `master-fx.mjs`, `overlay-frame.mjs`, `overlay-composite.mjs`,
  `overlay-episode.mjs`, `video-cues.mjs`, `mcp/video-studio.mjs`) ; test p115 ; description dans le manuel et le skill.
- V3b, contrôles : plan à deux et plan de réaction (`group-advice.mjs`), gestes sans son (`sound-advice.mjs`, champ
  `warnings` de `video_sfx` et `video_mixcheck`), table des remplacements dans le manuel ; test p116.
- Bruitages : consigne « chaque geste qui compte a son son, un son absent se génère » (manuel, skill, rappel).
- M1, traversées : pieds sortis du siège avant de s'asseoir (`src/lowvis/engine-simple/seat-feet.js` nouveau,
  `spec-layers.js`), bassin qui ne descend plus sous les genoux posés (`posture.js`, `solve.js`, `size.js`), refus
  `floor` et `seat` (`bin/video-studio/body-floor.mjs` nouveau, `motion-gate.mjs`) ; test p114 ; quatre tests
  existants ré-épinglés (`verify-body-start`, `verify-prop-turn`, `verify-reach-studio`, p53).
  Mesures : canapé 193 → 0 mm, banc 142 → 0, à genoux puis ramasser 69 → 0.
  Un personnage assis dès la première image ne fait aucun pas (cas ajouté à p114 après contrôle).

**Validation** (contrôleur) : 244 tests moteur et Video Studio, 236 passent, 8 échecs d'environnement connus ; après la
retouche de M1, 150 relancés, 149 passent et `test/lowvis/verify-inside.mjs` dépasse 400 s en parallèle mais passe
seul (225 s). `check-loc` 69/69, `check-knip` 40/40, `check-eslint` 294/294.

**Limites** : allongé (`lie`) laisse les pieds jusqu'à 92 mm sous le sol, non corrigé et exclu du refus ; les calques
ne se voient que dans le master ; rien n'a été rendu sur un vrai épisode ; `select-tests` choisit toute la suite
(901 tests) dès que le moteur change : la CI la lancera en entier.

## 9. Suivi du lot M2, prises d'objets (18/12)

**Fait** : champ `grip` sur `hold` (`phone.front`, `phone.ear`, `phone.show`, `phone.film`, `paper.two_hands`,
`paper.read`, `paper.give`, `bag.hand`, `bag.shoulder`), verbe `give { prop, to }`, appel à l'oreille des figures
VRM par marque et vrais axes de l'objet, six notes de prise (`bin/video-studio/motion-grip-gate.mjs`), consignes
dans le manuel, le rappel et le skill. Fichiers moteur : `src/lowvis/engine-simple/grips.js`, `grip-hold.js`
(nouveaux), `engine.js`, `take.js`, `share.js`, `spec-layers.js`, `action-shapes.js`, `src/lowvis/clip.js`,
`src/figure-drink.js`, `src/lowvis/pi/inside-held.mjs`, `compile-tool.mjs`. Test p117.

**Mesures** (agent, p117) : téléphone devant soi 51° → 2° ; à l'oreille 58-84° → 5°, hors de la tête ; feuille à
deux mains à plat → levée à 41°, face au regard ; sac porté 586 mm → 0 mm de la main. Une spec sans `grip` donne
le même clip (empreinte).

**Validation** (contrôleur) : 245 tests moteur et Video Studio, 237 passent, 8 échecs d'environnement connus.
`check-loc` 69/69, `check-knip` 40/40, `check-eslint` 294/294.

**Limites** : la main entre d'environ 3 cm dans la feuille, les doigts de 5 cm dans le haut du sac ; un don entre
deux personnages trop éloignés reste mauvais (note seulement) ; les notes de prise ne sont pas des refus
(14 plans touchés sur 379 du corpus local) ; `engine.js` est à 250 lignes ; rien n'est jugé sur des figures habillées.
