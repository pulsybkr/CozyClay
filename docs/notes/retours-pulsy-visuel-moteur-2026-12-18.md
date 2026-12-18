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
