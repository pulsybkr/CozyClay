# Lot C1 : « cause → effet visible » (2026-12-11)

Branche `feat/video-studio`. Lot de texte seulement : consignes et descriptions côté MCP, et exemples dans le manuel de mouvement. Aucun contrôle neuf : ce sont des conseils, jamais des refus. Rien n'a été commité.

Point de départ : `docs/notes/audit-causalite-etats-2026-12-11.md`, sections 0, 2, 3 et 4. Sur 199 moments, 24 % sont montrés. Environ 110 se règlent par la consigne seule, parce que le moteur sait déjà faire `tip`, `launch`, `ride`, `hide`/`show`, `appears`/`gone` et `{ joint, of }`.

## Ce qui a été fait

### 1. Les cinq règles, sur chaque surface

Les cinq règles :
- **a.** Chaque changement que dit la narration a un objet qui change à l'écran : tenu, posé, passé, lancé (`launch`), basculé (`tip`), caché ou montré (`hide`/`show`, `appears`/`gone`).
- **b.** L'état « après » n'est jamais posé au décor avant sa cause. Il apparaît (`appears`) au plan qui le montre, et l'état « avant » disparaît (`gone`) à ce même plan. On peut aussi échanger les deux par `hide`/`show` à la même image.
- **c.** Un insert sur un écran porte un calque `screen`.
- **d.** Un accessoire porté (badge, numéro, cravate, sac) est un objet attaché au corps (`ride { joint: "Spine2", of }`). Il le reste dans les plans suivants.
- **e.** Le geste de remplacement devient conditionnel. On montre l'objet qui change dès qu'un objet ou un verbe du moteur le peut. Seule une action qu'aucun d'eux ne peut montrer est signalée avant l'animation, puis remplacée par le geste le plus proche.

Variété préservée : le texte dit explicitement « Inserts and B-roll stay welcome: they show the change ». Il n'y a pas de vignette, et rien ne touche au rythme ni au regard.

Où se trouve chaque règle :
- **`bin/video-studio/manual.mjs`** (les deux surfaces, MCP et agent) :
  - nouvelle constante `CHANGE` (règles a à d), insérée dans `PLAN` juste après la consigne d'action ;
  - `KEY_MOMENT` réécrit pour la règle e : la phrase « An action the engine cannot play … the nearest one it can play » n'existe plus ;
  - le point 1 de l'agent (« Who drives ») est rendu conditionnel de la même façon ;
  - `PRESENCE` ajoute qu'`appears`/`gone` servent aussi au changement d'état ;
  - à l'étape g du MCP, le pointeur vers `motion_manual` nomme ses exemples de `tip`, `launch`, `ride` et `hide`/`show`.
- **`bin/video-studio/director-messages.mjs`** (en français) :
  - étape de plan : une puce « Cause → effet visible » qui porte les règles a à d ;
  - étape d'animation : la consigne « Remplacé : … » est conditionnelle (règle e) ;
  - `GESTURES` (ce que le moteur sait faire) ajoute `launch`, `tip`, `ride`, `hide`/`show` et la main sur l'épaule d'un autre.
- **`bin/video-studio/video-cues.mjs`** : une phrase dans les particules. Une particule ou un effet accompagne un changement, il ne le remplace pas : l'objet qui change se voit aussi.
- **`plugins/cozyclay/skills/cozyclay-video/SKILL.md`** :
  - une puce « Cause and effect on screen » à l'étape 3 (`video_plan`), qui porte les règles a à d et renvoie aux exemples du `motion_manual` ;
  - la phrase du geste de remplacement est réécrite (règle e).
- **Descriptions d'outils** :
  - `video_plan`, côté MCP (`mcp/video-studio.mjs`) et côté agent (`bin/agent/video-studio-tools.mjs`) : règles a à d ;
  - `video_animate_shot` (`mcp/video-studio-motion.mjs`) : montrer avec l'objet, renvoi aux « Examples » ;
  - outil `motion` du Studio (`bin/agent/motion-door.mjs`) : nommer dans `request` l'objet qui change.

### 2. Exemples dans le manuel de mouvement

Le bloc « Examples: » est ajouté à la fin du texte SPEC, en tête de `src/lowvis/engine-simple/engine.js`. Il fait 14 lignes de commentaire, qui ne comptent pas dans le LOC. `prompt.mjs` le reprend tel quel par `specFormat()`, donc toutes les variantes et `motion_manual` côté MCP l'ont.

Le bloc donne une petite scène (a et b, une table, sept objets), puis un exemple par verbe :
- `tip` : une porte qui s'ouvre, un gobelet renversé, un écran d'ordinateur refermé (le battant `lid`) ;
- `launch` : une balle tenue, lâchée puis lancée, et la main revient à `rest` ;
- échange intact → cassé à la même image : `vase` `hide` et `shards` `show` à l'image 40 ;
- `{ joint: "RightArm", of: "b" }` : une main sur l'épaule d'un autre ;
- `ride { joint: "Spine2", of: "b", at }` : un numéro épinglé, à refaire dans le spec de chaque plan suivant.

Les exemples ont été vérifiés avec l'outil de compilation lowvis (`createCompileTool`, variante `studio`, la même que `motion_compile`) :
- statut `ok` ;
- aucune ligne « off its target » ni « riding the drawn body » ;
- les effets sont mesurés dans p82.

`prompt.mjs` n'a pas eu besoin d'être modifié.

### 3. Tests qui figent le texte du manuel

`test/lowvis/manual-before.mjs` gagne une fonction `EXAMPLES`. Elle retire le bloc avant l'empreinte, appliquée dans `ARMS` comme pour le lot V5. Aucune assertion n'est affaiblie. Les hachages de `verify-balance-assist` et de `verify-body-size` restent identiques.

### 4. Test neuf `test/verify-video-studio-p82.mjs`

Le manifeste trouve p82 tout seul : `npm run test:manifest` affiche `RUN node test/verify-video-studio-p82.mjs`. `tools/run-tests.mjs` découvre les `verify-*.mjs` du dossier, donc aucune liste n'est à éditer.

Ce que p82 vérifie :
- les règles a à e dans le manuel MCP, le manuel agent et le SKILL ;
- l'ancienne phrase inconditionnelle est absente ;
- il n'y a ni « refus » ni « blocking » dans le passage ;
- les règles en français dans `setupMessage` et `shootMessage`, et la phrase de `fxDirection` ;
- les descriptions de `video_plan` (MCP et agent), de `video_animate_shot` et de l'outil `motion` ;
- les exemples sont présents dans `systemPrompt` (studio, base, lean) et leur scène correspond, objet par objet, à celle du test ;
- les exemples sont extraits du texte, compilés, puis mesurés :
  - porte, gobelet et battant tournés de 90° et arrivés à leur position attendue, à 1 cm près ;
  - balle partie à plus d'1 m et retombée ;
  - échange vase/éclats à l'image 40 ;
  - main de a à moins de 15 cm de l'épaule de b ;
  - numéro à moins de 20 cm du Spine2 de b, aux images 0, 30 et 59.

## Résultats (COZYCLAY_RENDER=local, MODAL_SERVER_URL=http://127.0.0.1:9)

| Test | Résultat |
|---|---|
| test/verify-video-studio-p82.mjs | ok (4 s) |
| test/verify-video-studio-smoke.mjs | ok (32 s) |
| test/verify-video-studio-p77.mjs | ok |
| test/verify-video-studio-p79.mjs | ok |
| p9, p12, p27, p43, p81 (messages du réalisateur, manuel) | ok |
| mcp/verify-tool-annotations.mjs | ok |
| test/verify-tool-handlers.mjs | ok |
| test/lowvis : verify-balance-assist, verify-balance-row, verify-body-carry, verify-body-parts, verify-body-size, verify-frame-jumps, verify-held-swing, verify-look-body, verify-prop-parts, verify-reach-studio, verify-repeat-count, verify-told-once, verify-writer-on-use (tous ceux qui appellent `specFormat`/`systemPrompt`) | 13/13 ok |
| test/verify-video-studio-p6.mjs | **échec antérieur au lot**, voir plus bas |
| node tools/check-loc.mjs | 69 fichiers au-dessus de 250 (référence 69), 0 violation. `engine.js` reste à 250 lignes pures, `manual.mjs` passe de 67 à 68, `director-messages.mjs` de 141 à 142 |
| node tools/check-knip.mjs | 40 constats, 0 nouveau |
| ESLint ciblé (10 fichiers touchés) | 0 erreur ; `tools/check-eslint.mjs` : 294 (référence 294), 0 régression |

## Mutations (chacune fait échouer p82, puis le fichier est remis à l'identique, vérifié par `cmp`)

| Mutation | Échec |
|---|---|
| retirer « An insert on a screen carries a screen overlay. » de `manual.mjs` | `mcp manual: rule c` |
| remettre l'ancienne phrase « An action the engine cannot play … nearest one it can play » | `mcp manual: rule e` |
| retirer la règle d (accessoire porté) du SKILL | `skill: rule d` |
| casser l'exemple du gobelet (`pivot: [0.29, 0.75]`, deux valeurs) | `cup tipped 90 deg …` (positions nulles) |
| inverser le sens du battant (`deg: 90` au lieu de `-90`) | `lid tipped 90 deg to [-0.2,0.75,0.64]` |
| décaler le `show` des éclats (44 au lieu de 40) | `vase and shards swap on frame 40` |
| éloigner le numéro du torse (`at: [0, 0.05, 0.4]`) | `no hand off its target, no prop off the body` |

Une première version de p82 ne vérifiait que l'angle. Les mutations « pivot à deux valeurs » et « sens inversé » passaient alors. J'ai ajouté le contrôle des positions d'arrivée.

## Non vérifié, constats

- **p6 échoue sans lien avec ce lot.** L'assertion « agent: the manual cites only tools of its surface » trouve `crash_zoom`. Ce mot vient du catalogue des hooks (`bin/video-studio/hook-catalogue.mjs:6`, « an impact or crash_zoom »), que le lot V4 a commité et que je n'ai pas modifié. Mon diff de `manual.mjs` ne contient pas `crash_zoom`. Correctif possible, hors lot : écrire « crash zoom » dans le catalogue, ou ajouter `crash_zoom` aux noms permis par p6.
- **Constat moteur.** Un `tip` dont le `pivot` n'a que deux nombres compile avec le statut `ok`, mais donne des positions `null` (NaN). La mutation l'a montré. Le refuser ou le signaler serait un petit correctif moteur (`scene-problems.mjs` ou `prop-keys.js`), hors de ce lot de texte.
- **Effet réel sur les épisodes non mesuré.** Aucun épisode n'a été rejoué. L'épisode d'essai prévu par la feuille de route (plombier ou euhkkl4uvoa) le mesurera.
- **`ride` ne se reporte pas d'un plan à l'autre.** L'exemple demande donc de refaire le `ride` dans le spec de chaque plan suivant. Le report automatique relève du lot C2.
- Les descriptions d'outils ont été relues dans le code et vérifiées par p82, pas dans un client MCP réel.
- Le fichier `saves/` (non suivi) n'a pas été touché.

## Fichiers à commiter

```
bin/agent/motion-door.mjs
bin/agent/video-studio-tools.mjs
bin/video-studio/director-messages.mjs
bin/video-studio/manual.mjs
bin/video-studio/video-cues.mjs
mcp/video-studio-motion.mjs
mcp/video-studio.mjs
plugins/cozyclay/skills/cozyclay-video/SKILL.md
src/lowvis/engine-simple/engine.js
test/lowvis/manual-before.mjs
test/verify-video-studio-p82.mjs
docs/notes/lot-C1-cause-effet-2026-12-11.md
```

## Message de commit proposé

```
feat(video-studio): show a change with the object that changes, with motion examples of tip, launch, hide/show and ride (C1, p82)
```
