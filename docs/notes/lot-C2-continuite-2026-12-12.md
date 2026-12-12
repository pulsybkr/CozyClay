# Lot C2 : continuité des objets et état « après » trop tôt (2026-12-12)

Branche `feat/video-studio`. Rien n'est commité. `manual.mjs` et les `SKILL.md` ne sont pas touchés : le texte de consigne est plus bas.

## Fait

1. **Continuité d'un objet posé ou porté sur le corps** (`bin/video-studio/motion-keep.mjs`, neuf). Avant de compiler un plan, on lit le plan d'avant du même décor qui a un mouvement installé (`motions/<id>.json` et `motions/<id>/clip.json`). Pour chaque prop du clip qu'aucune main ne tient à la dernière image et qui est affiché :
   - s'il porte un `ride {joint, of}` à ce moment, sa place sur l'articulation (lue dans le clip : `at`, `axis`, `deg`) est remise : `[0, "ride", {joint, of, at, axis?, deg?, over: 0}]` est ajouté en tête de ses actions propres, sauf si la spec nomme le prop (clé propre, hold, carry, release, place, give) ;
   - sinon, s'il se tient ailleurs qu'à la place du décor (posé, déplacé, lancé), la scène du plan le met là où il a été laissé (`props[].at`), si bien que la main l'atteint là et que le contrôle le mesure là.
   Un plan peut toujours repositionner l'objet : une spec qui le nomme est compilée telle quelle, et une scène que l'appelant a déjà déplacée garde sa place. `video_shot_scene` dit `keptFromBefore` (+ `keptText`), `video_animate_shot` dit `worn`. Avant : la ventouse du plombier revenait au sol à S13, et le plan suivant était refusé (« body inside Mug ») dès que le personnage marchait sur la place d'origine (vérifié sur la sonde, voir « Résultats »).
2. **`shots[].changes: [{ object, becomes, at? }]`** (`bin/video-studio/shot-changes.mjs`, neuf ; `plan.mjs`, `presence.mjs`). Forme du contrat respectée. `planChanges` vérifie la forme (6 changements au plus, deux noms courts et différents, `at` texte non vide ou nombre). `resolveChanges`, une fois les repères connus, remplace les noms par les ids de l'objet du décor (id exact, nom exact, sinon la règle des mots du `focus`, un seul objet), calcule `offset` (images depuis le début du plan) et lève une erreur claire de `video_plan` pour un nom inconnu ou ambigu quand le décor est construit, pour un `at` hors du plan, pour une forme fausse. Avant la construction du décor, les noms sont gardés tels quels (le contrôle dit l'erreur plus tard, voir 3). `presence.mjs` lit `changes` comme `gone` (object) et `appears` (becomes) : décalage 0, c'est `gone`/`appears` entre plans ; décalage > 0, c'est une coupure dans le plan (`objectCuts`), et la piste de visibilité de chaque objet change à cette image (`objectPresenceVis`). Inserts compris, puisque la piste couvre tout le décor. Enregistré dans `timeline.json` : `shots[].changes: [{ object: <id>, becomes: <id>, at?, offset? }]` (`at` tel qu'écrit, `offset` en plus, absent quand il est 0).
3. **Conseil d'état trop tôt** (`bin/video-studio/state-advice.mjs`, neuf, appelé par `presenceIssues` : donc dit par `video_check_shots` du MCP et de l'agent, sans toucher à leurs fichiers). Jamais bloquant, sauf un nom de `changes` inconnu du décor construit, qui est un `fix`. Lignes :
   - objet d'état dans le nom (renversé, cassé, brisé, déchiré, flaque, tache, ouvert, allumé, broken, spilled, puddle, open, lampe/écran/bougie... lit) que le plan ne traite pas par changes/appears/gone : si un plan plus loin raconte l'objet dans son action, « visible dès S1, avant S3 qui le cause : écris changes: [...] sur S3, ou gone: [...] jusqu'à S3 puis appears sur S3 » ; sinon une ligne groupée « visible dès le premier plan du décor » ;
   - cible d'un changes/appears qu'un plan plus tôt cadre ou tient (focus, props) : « cadré ou tenu dans S1, avant S2 qui le fait apparaître ».
   Un « Lit » seul (le lit) ou un « Open » seul (une enseigne) n'est pas un état.
4. **Descriptions** (une phrase chacune) : `video_plan` (MCP `mcp/video-studio.mjs` et agent `bin/agent/video-studio-tools.mjs`) : `shots[].changes` ; `video_shot_scene` (`mcp/video-studio-motion.mjs`) : `keptFromBefore` ; `video_check_shots` (`mcp/video-studio-check.mjs`) : le conseil et le `fix` du nom inconnu. Le schéma MCP de `shots` est un `z.record` libre : `changes` passe sans changement de schéma ; `plan-merge.mjs` remplace le plan entier par id, donc `changes` suit sans modification.

## Fichiers

Ajout du coordinateur : `bin/video-studio/motion-objects.mjs` (`sceneObjectTracks` recopie la piste `lvl` de C4ab au raccord : tableau rempli à 1, copié dans `holdGaps`, présent dans la sortie seulement s'il diffère de 1 ; p87 section 2b, mutations M7a/M7b).
Neufs : `bin/video-studio/motion-keep.mjs`, `bin/video-studio/shot-changes.mjs`, `bin/video-studio/state-advice.mjs`, `test/verify-video-studio-p87.mjs`, ce document.
Modifiés : `bin/video-studio/motion-shots.mjs` (+ import, scène et `keptFromBefore` de `shotScene`, `carryRides` dans `animateEpisodeShot`), `bin/video-studio/plan.mjs` (+ `planChanges`, `resolveChanges`), `bin/video-studio/presence.mjs` (`objectEvents`, coupures), `bin/video-studio/presence-check.mjs` (+ `stateIssues`), `mcp/video-studio.mjs`, `bin/agent/video-studio-tools.mjs`, `mcp/video-studio-motion.mjs`, `mcp/video-studio-check.mjs` (descriptions seulement). Rien dans `src/lowvis/**`, `src/effects/**`, `src/scene-objects*`, `src/stage*`, `video-cues.mjs`.
Pas de changement indispensable dans les zones de C4ab / C6.

## Résultats

- `test/verify-video-studio-p87.mjs` : PASS (continuité place et ride sur 2 plans, `changes` entre plans, dans le plan et sur inserts, erreurs de `video_plan`, conseil d'état trop tôt, `lvl` au raccord).
- 65 tests lancés ensemble (6 en parallèle, `COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9`) : smoke, p1, p77, p82, p83, p84, p85, p89, les tests qui importent les fichiers touchés (p2 à p73 listés par grep sur presence / plan / motion-shots / motion-carry / motion-objects / presence-check / tools MCP et agent), `verify-video-director*`, `verify-package-agent-imports`, `verify-mcp-modal-runtime`, `test/lowvis/verify-gesture-held-hand` : 61 PASS. 4 échecs :
  - p11 : timeout 280 s sous la charge ; relancé seul, PASS (83 s) ;
  - p68 : échec sous la charge (null attendu 0) ; relancé seul, PASS ;
  - p5 (`video_master`) et p50 (verrou d'épisode après `dressEpisodeSet` sans `await`, `EPISODE_LOCK_TIMEOUT`) : échouent à l'identique sur un arbre propre du commit de départ (worktree temporaire, retiré) : **pas causés par C2**, à traiter à part.
- `node tools/check-loc.mjs` : 69 fichiers au-dessus de 250, baseline 69, 0 violation ; fichiers neufs 73 / 46 / 45 lignes pures, `plan.mjs` 247, `motion-shots.mjs` 241, `presence.mjs` 201, `presence-check.mjs` 222.
- `node tools/check-knip.mjs` : 40 trouvailles, 0 nouvelle (baseline 40).
- `npx eslint` sur tous les fichiers modifiés et neufs : 0 erreur.
- Sonde avant/après sur le mug (hors test) : sans continuité, le plan 2 d'une marche était refusé (« body inside Mug », le mug au sol d'origine) ; avec, le plan 2 est compilé, le mug reste à la place du plan 1 sur les images du plan 2 (place) ou suit la tête (ride, z de 0 à 1,18 m).

## Mutations (p87, chacune fait échouer une assertion, fichier restauré après)

| # | Mutation | Assertion qui échoue |
|---|---|---|
| M1 | `keptFromBefore` ne renvoie que la scène (pas de continuité) | `place: shot 2 is told what shot 1 left` |
| M2 | `carryRides` laisse la spec telle quelle | `ride: shot 2 is compiled with the mug where it was left` (le plan 2 est refusé : le mug au sol d'origine est dans le corps) |
| M3 | `objectEvents` ignore `changes` | `both objects get a vis track` |
| M4 | `objectPresenceVis` ignore la coupure (`objectCuts`) | `S3 frame 5: still the vase` |
| M5 | `resolveChanges` ne résout pas les noms en ids | `timeline.json keeps the change, normalized to ids` |
| M7a | `sceneObjectTracks` ne copie pas `lvl` des plans | `the scene track carries lvl` |
| M7b | `holdGaps` ne copie pas `lvl` sur les images non couvertes | `lvl at frame 36: ... held over the shots after it` |
| M6 | `stateIssues` ne renvoie aucune note | le test du conseil (une note attendue pour `Flaque d'eau`) |

## Non vérifié

- Pas de rendu image : la continuité est vérifiée sur les pistes de la prise assemblée (position du mug sur les images du plan 2) et sur la compilation, pas sur un épisode réel (plombier, montre) rendu. La suite recommandée de la feuille de route : refaire un épisode d'essai.
- La continuité d'un objet posé garde la position seulement, pas l'orientation, dans la scène de compilation du plan suivant (la prise assemblée, elle, garde déjà le dernier tour). Un objet basculé (`tip`) est donc compilé debout au plan suivant, à sa place.
- `ride {on: <prop>}` (objet sur un autre objet) est traité comme un objet posé : il reste à sa place, sans suivre son porteur d'un plan à l'autre.
- Un plan d'insert ou un plan sans animation ne remet pas de `ride` (il n'est pas compilé) : l'objet porté reste à sa dernière place dans la prise assemblée (comportement existant de `holdGaps`).
- `at` d'un `changes` sur un plan montré deux fois dans le montage : le décalage se compte depuis la première occurrence.
- Les mots d'état du conseil sont français et anglais seulement ; une heuristique, d'où le ton de conseil.
- Les conseils ne tournent que dans `video_check_shots` (pas dans la réponse de `video_plan`, car le décor n'est en général pas encore construit à ce moment).

## Texte de consigne proposé

Pour `bin/video-studio/manual.mjs`, à ajouter à la fin du paragraphe `CHANGE` (après « ... never dressed into the set before its cause ») ou dans `PRESENCE` :

> One change, two objects: write shots[].changes: [{ object, becomes, at? }] on the shot that shows it (object: the thing before, the vase; becomes: the thing after, the broken vase, both objects of the set, by name or id). Before `at` (a cue of edit.at inside the shot: "S3+6", a word, "f:96"; the start of the shot by default) object is shown and becomes hidden, from `at` the reverse, in that shot and the following ones of the set, inserts included: it replaces a gone plus an appears and is the way to show broken, spilled, open or lit. An unknown name is refused once the set is built. What a shot puts down (place) or puts on a body (ride) stays there in the next shots of the set: video_shot_scene's keptFromBefore says where, and a worn object is put on again from frame 0 unless the spec names it; move, hold or place it to change that. video_check_shots notes an object named broken, spilled, puddle, open, lit... that is visible before the shot that causes it, and says to write changes there.

Pour `plugins/cozyclay/skills/cozyclay-video/SKILL.md` (puce « Cause and effect on screen », ligne 94, et la ligne 65 sur `shots[].appears`) :

> A change of state is one `shots[].changes: [{ object, becomes, at? }]` on the shot of the action (the intact object and its broken, spilled, open or lit twin; `at` a cue inside the shot, the start by default): the first is shown and the second hidden before, the reverse after, inserts included. A prop put down (`place`) or worn (`ride`) at the end of a shot keeps that place in the next shots of the set (`keptFromBefore`); `video_check_shots` advises when an after-state object is visible before its cause.

Pour `video-cues.mjs` / `director-messages.mjs` (si tu veux le prompt de l'agent Studio aussi) : même phrase courte que le SKILL ; le texte de `director-messages.mjs:57-58` dit déjà « appears / gone », ajoute « ou shots[].changes: [{ object, becomes, at? }] ».

## Message de commit proposé

```
feat(video-studio): objects keep where a shot put them down or put them on a body, shots[].changes swaps an object for its after state, and an after-state object seen before its cause draws advice

A prop put down or worn (ride) at the end of a shot is where it was left in the next shots of the set (keptFromBefore, ride put on again from frame 0 unless the spec names it). video_plan takes shots[].changes: [{ object, becomes, at? }], compiled as gone/appears between shots or a cut inside the shot, inserts included, normalized to ids in timeline.json; an unknown name is an error. video_check_shots advises on a changed-state object visible before its cause.
```
