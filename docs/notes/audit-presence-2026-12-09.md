# Audit présence à l'image — 2026-12-09

**Palier** P0 (audit, lecture seule). Aucun fichier du dépôt modifié hors ce rapport.
Audit coupé court à la demande du coordinateur : ce qui manque est marqué « non vérifié ».

Plainte : des personnages ou objets sont à l'image avant leur entrée dans l'histoire, ou encore là après leur sortie.

Vocabulaire :
- **Décor** = une scène du projet (`set-<id>`), avec tous ses personnages et objets.
- **Couture** = assemblage des mouvements par plan en une prise par décor (`stitchSceneMotions`).
- **Piste `vis`** = un octet par image dans la prise, 1 montré, 0 caché. Existe pour les objets seulement.
- **Visite** = suite de plans consécutifs du montage dans un même décor.

## 1. Verdict

La plainte est confirmée sur 3 épisodes sur 4, par la géométrie et par 2 planches rendues.
La présence n'existe qu'au niveau du décor. Rien ne dit, par plan, qui est là.
Un personnage ne peut pas être caché par plan. Un objet le peut, mais seulement plan par plan, à la main.
Aucun contrôle ne mesure la présence. L'agent n'a rien fait pour les personnages.

## 2. Mécanisme actuel

### 2.1 Qui est dans un décor
- Le plan déclare le casting **par décor** : `sets.<id>.cast` (`bin/video-studio/cast.mjs:37-47`).
- Un plan porte : `subject`, `action`, `faces`, `says`, `props`, `kind`, `focus` (`bin/video-studio/plan.mjs:233-241`). Aucun champ de présence.
- La ligne de plan du projet porte : `id, name, startFrame, endFrame, camera, cameraKeys, subjectIds`. Aucune visibilité par plan (lu sur `project.cclayproject`).
- Le personnage a un seul drapeau `hidden`, fixe pour tout le décor. Les lecteurs le filtrent en bloc (`bin/video-studio/sync-scene.mjs:29`, `src/lowvis/studio/scene.js:136,172`).
- Consigne Studio : « avec les personnages là où ils sont » (`bin/video-studio/director-messages.mjs:92`) et « place chaque personnage là où il fait sa première action » (`:84`).
- Manuel : aucun mot sur la présence, l'entrée ou la sortie (`bin/video-studio/manual.mjs:20,25,63`, `mcp/lowvis-motion.mjs:23-36`).

Conséquence : tout personnage et tout objet du décor est visible dans tous les plans du décor, par défaut.

### 2.2 `hide` / `show`
- Verbes réservés aux objets (`src/lowvis/engine-simple/prop-keys.js:10-11,39-40`, `engine.js:138`).
- Ils deviennent une piste `vis` de la prise (`src/lowvis/studio/install.js:223-231`, format `src/motion-v4/track/codec.js:6-7`).
- Le Studio cache l'objet quand `vis` vaut 0 (`src/object-travel.js:84-109`, `src/props.jsx:290`).
- Il existe un drapeau objet `showOnlyInTake` : caché sauf si une piste le montre (`src/object-travel.js:92-108`). Utilisé par les kits seulement (`src/kits/smoking.js`, `src/kits/held.js`).
- Aucun équivalent pour un personnage. Le point unique de lecture d'une prise est `playTakeFrame` (`src/character-playback.js:92`) : il ne lit aucune visibilité.

### 2.3 Personnage sans action dans la spec d'un plan
- Chaque plan est compilé seul, sur la scène du décor (`bin/video-studio/motion-carry.mjs:1-4`).
- Tout personnage de la scène reçoit une prise pour ce plan, même sans action (`bin/video-studio/motion-objects.mjs:44-49`).
- Il se tient donc au repos **à sa place du décor**, pas à sa dernière pose.
- Preuve : h99, Alice sort en S41 (fin en -2,04 ; -1,34), puis est revenue à sa place (-1,75 ; -0,89) en S42.
- Un plan sans spec (insert, B-roll) prend la pose du plan compilé le plus proche (`bin/video-studio/motion-shots.mjs:150-151`, `motion-objects.mjs:56-64`).
- Voie MCP : `video_animate_shot` accepte une scène modifiée (`mcp/video-studio-motion.mjs`, paramètre `scene`). L'agent peut y déplacer un personnage pour un plan. Il ne peut pas le retirer : un personnage absent de la scène garde sa dernière pose.

### 2.4 Couture et visibilité
- `vis` est rempli à 1 sur tout le décor (`bin/video-studio/motion-objects.mjs:123`).
- Seuls les plans dont la spec nomme l'objet écrivent `vis` (`:131`).
- Le report entre plans copie la main, le porteur, la position. **Pas `vis`** (`:149-161`).
- Preuve exécutée (ep-77, `fx_dust_s18`, spec `[[0,"hide"],[4,"show"],[38,"hide"]]`) :
  - specs telles qu'installées : S16 0/30, S17 0/62, S18 34/41, S19 0/62 images montrées ;
  - si seul S18 nomme l'objet : S16 30/30, S17 62/62, S18 34/41, S19 62/62.
- Donc un `hide` en fin de plan ne tient pas au plan suivant. Et un insert sans spec remontre l'objet.

### 2.5 Effets (`fx_*`)
- Un émetteur est un objet du décor. Rien ne le lie à sa fenêtre (`bin/video-studio/director-props.mjs:25-27`).
- Le plan calcule pourtant la fenêtre : `timeline.particles[] = { shot, startFrame, durationFrames }` (`bin/video-studio/fx-spec.mjs:148-162`). Personne ne l'applique.
- Voie Studio : le réalisateur demande de nommer l'effet dans l'appel motion (`bin/video-studio/video-cues.mjs:57`). Une prise unique par décor : le `hide` tient.
- Voie MCP : aucune consigne dans le manuel. L'agent doit cacher chaque effet dans chaque spec.

### 2.6 Objet tenu
- Un objet tenu en fin de plan reste en main dans les plans suivants du même décor (`bin/video-studio/motion-carry.mjs:38-49,62-73`, `motion-objects.mjs:7-11`). Sans limite, même à travers un saut dans le temps.

### 2.7 Contrôles
- `video_check_shots` mesure : visage, action, accessoires, axe, exposition, juge d'image (`mcp/video-studio-check.mjs:50-57`, `bin/agent/video-check-tool.mjs:112-119`). Aucun contrôle de présence.
- La notion d'entrée et de sortie existe, mais **dans un plan** seulement (`bin/video-studio/action-view.mjs:34-35,128-139`).

## 3. Cas trouvés

Méthode : scripts hors dépôt, dans `/private/tmp/claude-502/s/394124409802/scratchpad/audit-presence/` (`measure.mjs`, `specs.mjs`, `track.mjs`, `vis-carry.mjs`, `hold-carry.mjs`, `heuristic.mjs`).
Caméra jouée par le Studio (`shot-body.mjs cameraTrack`), tête et poitrine de la prise, 5 images par plan.
« n/5 » = images où la tête ou la poitrine est dans le cadre. « taille » = hauteur du corps sur la hauteur d'image.
Limite : l'occultation par un autre corps n'est pas mesurée. Le premier test d'occultation comptait un bouquet comme un meuble (faux négatif sur S03, corrigé dans le script, relance non lue).

### 3.1 `ep-7707761003336895775` (voie MCP)

Entrées d'après le script : Theo S01, Chloé S06, Lucas S08, Noah S10. Impasse : garçons S21, Chloé S27-S28.

| Plan | Qui / quoi | Type | Preuve |
|---|---|---|---|
| S02 (B-roll) | Chloé, Lucas, `bouquet_lucas` | (a) | Chloé 5/5 taille 0,24 ; Lucas 5/5 taille 0,54 ; bouquet 5/5 |
| S03 | Noah et `bouquet_noah` | (a)(c) | Noah 5/5 taille 0,72 ; **vu sur la planche** `CozyClay-rendus/2026-12-09-objets-tenus/ep77-S03.png` : un second garçon avec roses derrière Theo |
| S20 | Theo, Lucas, Noah à genoux, 3 bouquets, Chloé | (a)(c) | tous 5/5, tailles 0,22 à 0,32. Lina, seule attendue, est à 0/5 |
| S22 | Chloé | (a) | 4/5, à 0,5 m de la caméra, entre la caméra et Lina |

- Chloé est immobile en (0,15 ; -0,86) de S20 à S27. Elle « traverse le groupe » en S28 depuis cette place, devant le groupe.
- Les garçons sont à genoux dans l'impasse dès S20 (verbe `kneel` dans toutes les specs S20-S35).
- Effets : 0 cas. L'agent les a cachés partout à la main.
- Pancarte en S22 : dans le cadre, derrière le dos de Lina. Visible ou non : non vérifié.
- (d) même personnage dans deux décors au même moment : 0 cas.

### 3.2 `h99oryz_7_g` (voie MCP)

Histoire : Jacob engagé en S7, viré en S25, revient en S36. Alice apparaît en S4, renvoyée en S41. Jus drogué en S28-S34.

| Plan | Qui / quoi | Type | Preuve |
|---|---|---|---|
| S1, S2 | Alice | (a) | 5/5, tailles 1,10 et 0,88. L'action dit « Jacob stands behind » : Jacob 0/5. **Vu sur** `h99-S1.png` : c'est Alice derrière Katie |
| S3 | Jacob | (a) | 3/5, taille 0,27. Pas encore engagé |
| S3 | `flaque_jus_sol`, `gobelet_sol` | (c) | flaque 5/5, 11 % de la hauteur d'image. Événement en S34 |
| S30 | Alice | (a) | 5/5, taille 0,65, pendant que Katie fouille son casier. Révélée en S32 |
| S38, S40 | Alice | (b) faible | 5/5, tailles 0,87 et 0,45, derrière le couple |
| S42 | Alice | (b) | 5/5, taille 0,23. Sortie en S41, revenue à sa place |
| S1, S3, S13, S14, S17, S33, S35-S38, S40, S42 | `fx_magic_s2` | (c) | `vis` = 1 partout. **Vu sur** `h99-S1.png` : particules roses dès S1 |
| S3, S14, S36, S40 | `fx_confetti_s42` | (c) | confettis de la fin, émis depuis le début |
| S3, S14, S36, S37 | `fx_magic_s39` | (c) | idem |
| S7, S25 | `fx_magic_s9` | (c) | idem |
| S23 | `fx_burst_s24` | (c) | idem |
| S3 à S42 | `phone` | (b) | figé en l'air en (-0,64 ; 1,24 ; 0,69) après S1, dans le cadre en S35 (11 %), S37 (19 %) |
| S36, S37, S39 | `badge` | (b) | figé en l'air en (0,90 ; 1,28 ; -0,21) après S15 ; Jacob est à 0,66 m en S37 |

- Le projet h99 date du 08/12, avant le report de l'objet tenu (commit `316cce9a`, 09/12).
- Simulation avec la couture d'aujourd'hui : le téléphone reste dans la main de Katie de S1 à S42, le badge dans celle de Jacob de S15 à S42. Le défaut change de forme, il ne disparaît pas.
- Alice en cafétéria S18, S19 (taille 0,15 à 0,31) : sans rôle annoncé. Figurante voulue ou non : non tranché.
- Preuves du casier en S14 : 3 à 4 % de l'image. Négligeable.
- Jacob S26-S35 : 0/5 partout. Pas de cas, par chance de cadrage (il est à sa place du décor).

### 3.3 `0jjs-00fzwo-v3` (voie Studio)

| Plan | Qui | Type | Preuve |
|---|---|---|---|
| S1 (plan d'ouverture) | Père | (a) | 5/5, taille 0,99, à côté de Lucas. Il n'entre qu'en S8 |
| S10 (insert, vue du dessus) | Père | (b) faible | 5/5, taille 0,56 |

- Le Père est immobile en (1,00 ; -1,37) de S1 à S13. Aucune entrée, aucune sortie.
- Le rédacteur de mouvement a signalé « porte ouverte absente » (journal). Le plan demandait « depuis la porte ouverte ».

### 3.4 `7708080951171026207` (voie Studio)

- Appartement : Charles et Emma **sans animation** (prise refusée, limite 1 440 images pour 2 327). Non jugeable.
- La carte est « jetée » en S6 mais reste sur le frigo dans 9 plans après (S8, S10, S13, S20, S22, S25, S27, S28, S29). Conséquence de l'animation absente : non retenu comme cas.
- Rue, hôpital : 0 cas.

## 4. Ce que l'agent a fait

| Épisode | `hide` / `show` | Sur quoi | Personnages |
|---|---|---|---|
| ep-77 | 124 / 8 | 8 émetteurs `fx_*` (cachés dans chacune des 35 specs) ; 3 `hide` sur `livres_lina` (S04, S12, S13) | 0. Places identiques dans tous les plans (sauf Lina en S31) |
| h99 | 0 / 0 | rien. 8 plans sans spec | Scène modifiée dans quelques plans (S30, S36, S38, S40, S41, S42) pour placer l'action. Jamais pour sortir un absent |
| 0jjs, 7708 | non mesuré (prise unique Studio) | — | Demandes motion lues : aucune ne parle d'entrée, de sortie ou d'absence |

Journaux (`log/journal.jsonl`, 4 épisodes) : 0 note, 0 message sur la présence.

## 5. Causes

1. **Présence déclarée par décor, jamais par plan.** Tout le casting du décor est posé dès l'image 0.
2. **Aucun moyen de cacher un personnage par plan.** Ni verbe, ni piste, ni champ.
3. **Chaque plan repart de la place du décor.** Une sortie ne tient pas au plan suivant.
4. **`vis` non reporté par la couture.** Un `hide` vaut pour un plan. Un insert sans spec remontre tout.
5. **Fenêtres d'effets calculées mais non appliquées** sur la voie MCP. Consigne absente du manuel MCP.
6. **Un décor = un temps continu.** Les objets à venir (flaque, gobelet) sont posés d'avance. L'objet tenu est reporté sans limite, même quand le décor est revisité plus tard dans l'histoire.
7. **Aucun contrôle.** `video_check_shots` ne compare jamais qui est à l'image et qui le plan annonce.

## 6. Pistes, classées par gain / coût

Tests : le dernier est `test/verify-video-studio-p41.mjs`. Les suivants partent de p42.
`motion-shots.mjs` (256 lignes) et `plan.mjs` (272 lignes) sont au plafond : toute logique neuve va dans un fichier neuf.

### Piste 1 — Contrôle de présence dans `video_check_shots` (gain fort, coût faible, P2)
- Fichier neuf `bin/video-studio/presence-check.mjs` : `presenceIssues(timeline, scenes, { set })`, sur le modèle de `axis-check.mjs`. Géométrie seule.
- Branchement : `mcp/video-studio-check.mjs:56-57`, `bin/agent/video-check-tool.mjs:119`. Mention dans `manual.mjs` (les deux surfaces).
- Phrase : « Lucas est à l'image dans S02 (5 images sur 5) mais n'entre qu'en S08 : sors-le du champ ou recadre. »
- Sans champ de plan : par visite, un personnage cadré avant le premier plan qui le nomme (sujet, action, says) → note ; cadré après un plan dont l'action dit qu'il sort (`LEAVES`) → note. Avec `present` (piste 3) → défaut à corriger.
- Prototype lancé sur ep-77 : 7 cas (S02 Chloé et Lucas, S20 Chloé et les 3 garçons, S22 Chloé). Les 3 autres épisodes : non vérifié (relance coupée).
- Test p42 : scène à 2 personnages, B nommé au plan 2 seulement. Plan 1 large → 1 note ; plan 1 serré sur A → 0. Mutation : retirer le test de cadre → le cas serré doit échouer.
- Risques : faux positifs sur un figurant voulu (voir piste 5). Occultation par un corps non mesurée. Jamais une incitation à serrer sur les personnages : la phrase propose de sortir le personnage, pas de changer la taille du plan.

### Piste 2 — Effets et `vis` automatiques à la couture (gain fort, coût faible à moyen, P2)
- 2a. Report de `vis` : dans `bin/video-studio/motion-objects.mjs:149-161`, copier `vis[to] = vis[from]`. Une ligne. Un `hide` tient jusqu'au prochain plan qui nomme l'objet, inserts compris.
- 2b. Fenêtres d'effets : fichier neuf `bin/video-studio/fx-windows.mjs`. À la couture, chaque émetteur lié à un repère de `timeline.particles` reçoit `vis` = 1 dans sa fenêtre, 0 ailleurs. Appel depuis `motion-shots.mjs` (`stitchSceneMotions`).
- Consigne : une phrase dans `manual.mjs` (MCP, étape g) et `mcp/lowvis-motion.mjs` (EPISODE).
- Gain mesuré : supprime les 124 `hide` manuels d'ep-77 et les 20 plans fautifs de h99.
- Test p43 : reprendre la preuve `vis-carry.mjs` (S18 seul nomme l'effet → S19 doit donner 0/62). Mutation : retirer la copie → 62/62.
- Risques : l'appariement émetteur / repère se fait par preset et par ordre (`director-props.mjs:25-41`) : fragile si deux effets du même preset. Un décor sans personnage animé n'a pas de prise pour porter la piste : non vérifié. Recoudre un épisode existant change ce qui est montré dans les plans sans spec.

### Piste 3 — `present` par plan, appliqué automatiquement (gain le plus fort, coût moyen à élevé, P2 puis P3)
- Déclaration : `shots[].present: ["lina", "theo"]`. Absent sur un plan : hérité du plan précédent du même décor ; premier plan : `sets.<id>.cast`. Objets : `shots[].appears` / `shots[].gone` (les objets sans événement restent toujours là).
- Fichiers : neuf `bin/video-studio/presence.mjs` (résolution par plan) ; `plan.mjs:233-241` (passage du champ, par un helper comme `kindFields`) ; description de `video_plan` dans `mcp/video-studio.mjs:112` et `bin/agent/video-studio-tools.mjs:97` ; `manual.mjs` (PLAN, commun aux deux surfaces) ; `director-messages.mjs`.
- Application aux objets (P2) : piste `vis` écrite à la couture pour chaque plan, plans sans spec compris.
- Application aux personnages, deux voies :
  - 3a (P2) : « garer » l'absent hors du décor dans sa prise, sur les images des plans où il est absent (`stitchSceneMotions`). Aucun changement du Studio. Marche pour tous les rendus.
  - 3b (P3) : piste `vis` de personnage (`src/motion-v4/track/codec.js`, `src/character-playback.js:92`). Propre, mais touche le format de prise et le rendu du Studio.
- Fait dans la réponse de `video_shot_scene` (`motion-shots.mjs:64-76`) : « Présents dans ce plan : … ; absents : … ; entre ici : … ».
- Test p44 : plan à 3 plans, B présent au plan 2 seulement → B hors cadre (ou `vis` 0) sur les images des plans 1 et 3, à sa place au plan 2. Mutation : ignorer `present` → B cadré au plan 1.
- Risques : 3a, saut de 50 m entre deux plans → cheveux et vêtements à ressort peuvent fouetter à la reprise (non vérifié) ; caméra qui suit un personnage garé. 3b, la peau VRoid suit-elle la visibilité du squelette : non vérifié. Rendu distant (`modal_render.py`) : non vérifié.

### Piste 4 — Consigne seule, sans code moteur (gain moyen, coût très faible, P1)
- `manual.mjs` (STAGING, les deux surfaces) et `mcp/lowvis-motion.mjs` (EPISODE) : « un personnage qui n'est pas encore entré, ou déjà sorti, se tient hors du champ de ce plan : donne-lui une place hors cadre dans la scène de ce plan ; un objet à venir est caché (`hide`) jusqu'à son plan ».
- Le moyen existe déjà côté MCP (scène modifiée par plan). h99 s'en est servi pour autre chose.
- Limite : repose sur la discipline de l'agent. ep-77 a suivi la consigne d'effets, h99 non.
- Test : présence de la phrase dans les deux manuels (`videoManual({ surface })`).

### Piste 5 — Figurants voulus (coût faible, P2, à livrer avec 1 ou 3)
- `sets.<id>.extras: ["eleve_1", …]` : toujours présents, jamais masqués, jamais signalés.
- Garde la vie des plans larges et des B-roll (consigne de variété des plans).
- Sans ce champ, la piste 1 reste en note pour un personnage jamais nommé dans la visite.

### Piste 6 — Borner l'objet tenu (coût faible, P2, après la piste 3)
- `bin/video-studio/motion-carry.mjs:38-49` : ne pas reporter la tenue quand le porteur est absent du plan, ni au-delà d'un `gone`.
- Cas réel : téléphone de S1 en main jusqu'à S42, badge de S15 à S42 (simulation h99).

Ordre conseillé : 1 et 2 d'abord (détection, effets), puis 3 avec 5, puis 6. La piste 4 peut partir tout de suite.

## 7. Non vérifié

- Relance des mesures après correction du test d'occultation : lancée, résultat non lu. Les tableaux viennent de la première passe (plus stricte, donc sans faux positif connu).
- Prototype du contrôle sur h99, 0jjs, 7708.
- Occultation par un autre corps ; pancarte en S22.
- Aucun rendu vidéo fait. Seules 2 planches existantes ont été regardées (`ep77-S03.png`, `h99-S1.png`).
- Voie Studio : effet d'un `hide` écrit par le rédacteur de mouvement sur les épisodes réels (pas de spec par plan à lire).
- 7708, décor appartement : sans animation.
- Risques des pistes 3a et 3b (cheveux, peau VRoid, rendu distant).
- Écart entre 35 specs et 9 appels `video_animate_shot` au journal d'ep-77 (34 et 5 pour h99) : non expliqué.

## 8. Fin de tâche

**Fait** : ce rapport. Aucun code modifié, aucun commit.
**Validation** : `vis-carry.mjs` → 62/62 images montrées en S19 sans `hide` répété ; `specs.mjs` → ep-77 `hide` 124, `show` 8 ; h99 0 / 0 ; `hold-carry.mjs` → téléphone en main de S1 à S42.
**À surveiller** : choix produit pour Pulsy — forme du champ (`present` par plan ou entrée / sortie), et voie 3a ou 3b pour les personnages.
