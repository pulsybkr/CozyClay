# Feuille de route : causalité, états et finitions visuelles (2026-12-11)

À faire exécuter par Claude Code sur l'autre machine, vague par vague. Chaque prompt est complet : il se colle tel quel.

## Sources (toutes dans `docs/notes/`)

| Note | Contenu |
|---|---|
| `audit-causalite-etats-2026-12-11.md` | 17 épisodes, 199 moments de cause ou de changement d'état, 24 % montrés ; inventaire du moteur ; lots C1 à C8 |
| `bibliotheques-threejs-etats-2026-12-11.md` | Bibliothèques three.js évaluées. Conclusion : effets faits à la main, comme fonctions pures de (temps, graine), à cause du rendu image par image |
| `inventaire-exterieurs-2026-12-11.md` | Ce que Polyfork propose pour les extérieurs ; manquent ciel, fond lointain, eau |
| `lot-V1-…`, `lot-V2a-…`, `lot-V2b-…`, `lot-V4-…`, `lot-V5-…` | Lots visuels faits et commités le 2026-12-11 |

## État au 2026-12-11

Commits locaux sur `feat/video-studio` (de `0637a6d9` à `a8340e9b`, plus cette note) : animation sur Modal par défaut, rendu en tâche de fond, mixcheck Modal, démon GPU, V1 visage et trait, V4 hook et calques, V5 bras, V2a sols et murs, V2b assets.

**À faire par Pulsy avant la vague 1** :
- `git pull --ff-only` sur l'autre machine, puis `node tools/modal-deploy.mjs` (V1, V2 et V4 changent des fichiers envoyés à Modal).

**Décisions encore ouvertes (Pulsy)** :
1. Style de trait : choisir dans `CozyClay-rendus/2026-12-11-visuel/V1-trait-visage/` (02 à 06). Tant qu'il n'y a pas de choix, seul le correctif des carrés s'applique. → prompt « V1-bis » plus bas.
2. Conseil sur les bras (V5) : seuils actuels 30° et 1 s, il sort sur 20 plans sur 21 de dd8f2. Garder ou relâcher (par exemple 45° et 2 s). → même prompt « V1-bis ».
3. 2 cœurs CPU pour `animate` dans `bin/video-studio/modal_app.py` (défaut 3 de l'audit des deux projets) : non tranché.

## Règles communes à tous les prompts

Elles sont déjà recopiées dans chaque prompt :
- toute consigne existe côté MCP (manuel `bin/video-studio/manual.mjs`, `motion_manual` sous `src/lowvis/pi/`, descriptions d'outils `mcp/`, `plugins/cozyclay/skills/*/SKILL.md`) ;
- les contrôles restent des **conseils**, jamais de refus ;
- variété des plans préservée (plans larges, B-roll, inserts permis) ; pas de vignette ; ne pas toucher au rythme ni au regard ;
- tests courts seulement : tests ciblés + `test/verify-video-studio-smoke.mjs`, jamais la suite complète ni le rejeu d'un épisode ; un test neuf par lot, avec mutation notée ;
- `node tools/check-loc.mjs`, `node tools/check-knip.mjs`, ESLint ciblé : 0 nouveau ; 250 lignes pures au plus par fichier ;
- recherche de code par ast-grep ; pas de commit ni de push sans demande de Pulsy ; images à valider hors dépôt, dans `~/…/CozyClay-rendus/<date>-<sujet>/` (adapter le chemin à la machine).
- numéros de test : prendre le prochain `test/verify-video-studio-pNN.mjs` libre (les numéros cités ci-dessous sont indicatifs).

## Vue d'ensemble des vagues

| Vague | En parallèle (2 agents max) | Pourquoi ça ne se gêne pas |
|---|---|---|
| 1 | **C1** consigne cause → effet · **Correctifs** (sol_bureau, insert en avance, README, listes de matières) | texte du manuel d'un côté ; floor-slab, master, descriptions sculpture de l'autre |
| — | **Pulsy refait un épisode d'essai** (plombier ou maillot en papier) et regarde ce que C1 change | mesure avant d'investir dans le code |
| 2 | **C2** continuité et état « après » · **C4ab** verbe `level` + particules d'eau | C2 : bin/video-studio (presence, motion-objects, check) ; C4ab : src/lowvis + src/effects |
| 3 | **C3** garde-robe par plan · **V3** ciel et fond lointain | C3 : cast ; V3 : stage/décor extérieur |
| 4 | **C4c** écran 3D · **C5** objets avec version « après » | C4c : rendu d'objet émissif ; C5 : assets et outil casser |
| 5 | **C6** décalques | seul (touche rendu et décor) |
| plus tard | **C7** corps contre corps · **C8** vêtement et peau dans le temps | gros chantiers, à décider après mesure |
| quand Pulsy a choisi | **V1-bis** style de trait + seuils des bras | petit |

---

## Vague 1

### Prompt C1 — consigne « cause → effet visible »

```
Dépôt CozyClay, branche feat/video-studio. Lot C1 « cause → effet visible ». Pas de commit ni de push sans ma demande.
Un autre agent travaille en même temps sur src/floor-slab.js, bin/video-studio/floor-height.mjs, le master (bin/video-studio/master*.mjs), mcp/tool-handlers.mjs, src/commands/objects.js, src/lowvis/README.md : n'y touche pas.

Lis d'abord docs/notes/audit-causalite-etats-2026-12-11.md (sections 0, 2, 3, 4) : sur 199 moments où l'histoire demande une cause visible ou un changement d'état, 24 % sont montrés ; environ 110 relèvent de la consigne seule, parce que le moteur sait déjà le faire (tip, launch, ride {joint}, hide/show, shots[].appears/gone, cible de main sur un autre corps {joint, of}, passage d'objet de main en main) mais les agents ne s'en servent pas, et manual.mjs:37 les pousse au geste de remplacement.

À faire, uniquement du texte et des descriptions, côté MCP :
1. Dans bin/video-studio/manual.mjs (PLAN, KEY_MOMENT, PRESENCE ou le paragraphe qui parle de appears/gone), bin/video-studio/video-cues.mjs, bin/video-studio/director-messages.mjs, plugins/cozyclay/skills/cozyclay-video/SKILL.md et les descriptions des outils video_plan / motion (mcp/video-studio*.mjs, bin/agent/video-studio-tools.mjs), cinq règles :
   a. chaque changement que dit la narration a un objet qui change à l'écran : tenu, posé, passé, lancé (launch), basculé (tip), caché ou montré (hide/show, appears/gone) ;
   b. l'état « après » (flaque, objet cassé, porte ouverte, neige au sol) n'est jamais posé au décor avant sa cause : on le déclare avec appears au plan qui le montre, et l'état « avant » avec gone ;
   c. un insert sur un écran porte un calque screen ;
   d. un accessoire porté (badge, numéro, cravate, sac) est un objet attaché au corps (ride { joint }) et le reste dans les plans suivants ;
   e. réécris la phrase de manual.mjs:37 (« An action the engine cannot play … the nearest one it can play (an open hand or a point) ») : le geste de remplacement ne sert que quand aucun objet ni verbe du moteur ne peut montrer l'action ; sinon on montre l'objet qui change.
2. Dans le manuel de mouvement (motion_manual : texte de la SPEC en tête de src/lowvis/engine-simple/engine.js et src/lowvis/pi/prompt.mjs), un exemple court par verbe sous-utilisé : tip pour une porte, un gobelet renversé, un ordinateur qu'on referme ; launch pour un objet jeté ; une paire hide/show à la même image pour un échange d'état (intact → cassé) ; { joint, of } pour une main sur l'épaule d'un autre ; ride { joint: "Spine2" } pour un numéro épinglé. Les exemples doivent compiler : vérifie-les avec l'outil de compilation lowvis.
3. Garde : variété des plans, inserts et B-roll permis (un insert doit simplement montrer le changement) ; pas de vignette ; ne touche ni au rythme ni au regard ; aucun contrôle bloquant.
4. Si des tests figent le texte du manuel (test/lowvis/manual-before.mjs, verify-writer-on-use, verify-balance-assist, verify-body-size, test/verify-video-studio-p6 et p77), adapte-les comme l'a fait le lot V5 (retirer tes lignes avant l'empreinte), sans affaiblir d'assertion.
5. Test neuf test/verify-video-studio-p82.mjs : les 5 règles présentes dans le manuel MCP et dans le SKILL ; les exemples du motion_manual compilent ; la phrase du geste de remplacement n'est plus inconditionnelle. Mutation notée.
6. Lance : p82, smoke, p77, p79, les tests test/lowvis/ qui lisent le manuel, mcp/verify-tool-annotations.mjs, test/verify-tool-handlers.mjs (COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9). check-loc, check-knip, ESLint ciblé : 0 nouveau.

Recherche de code par ast-grep. Tests courts seulement. Livrable : docs/notes/lot-C1-cause-effet-<date>.md (fait, fichiers, résultats chiffrés, mutation, non vérifié, fichiers à commiter et message de commit proposé).
```

### Prompt Correctifs — sol, insert en avance, README, listes

```
Dépôt CozyClay, branche feat/video-studio. Lot « correctifs ». Pas de commit ni de push sans ma demande.
Un autre agent (C1) modifie en même temps bin/video-studio/manual.mjs, video-cues.mjs, director-messages.mjs, SKILL.md, mcp/video-studio*.mjs, bin/agent/video-studio-tools.mjs, src/lowvis/engine-simple/engine.js (en-tête) et src/lowvis/pi/prompt.mjs : n'y touche pas.

1. Sol pris pour un meuble. Un sol nommé « sol_bureau » n'est pas reconnu comme dalle : le mot « bureau » le classe meuble (NON_FLOOR_NAME dans src/floor-slab.js et bin/video-studio/floor-height.mjs). Le Studio le remonte à y = 0 : dessus à 4 cm, pieds enfoncés de 4 cm, tapis caché ; video_dress_set annonce floorTopY 0, ce qui est faux. Correctif : un nom qui commence par sol/floor/ground (ou contient « sol_ »/« floor_ ») l'emporte sur les mots de meuble. Les deux fichiers doivent partager la même règle. Détail : docs/notes/lot-V2a-sols-murs-2026-12-11.md, « Constat annexe ». Test avec « sol_bureau », « floor_desk », et un vrai meuble « bureau » qui reste meuble.
2. Insert en avance au montage. Dans episodes/dd8f2vzcu3q/out/dd8f2vzcu3q-final.mp4, l'insert S18 (montre) tombe environ 0,5 s trop tôt (sous « disparaît ! » au lieu de « vider ses poches ») ; le mp4 est plus court que la timeline d'environ 0,875 s, la somme des transitions. Cherche dans le master (bin/video-studio/master*.mjs, transitions) si les transitions raccourcissent la vidéo au lieu de chevaucher deux plans sans décaler la suite. Si c'est confirmé : corrige pour que chaque plan commence à son temps de timeline (la voix et les sous-titres restent calés). Test sur une timeline synthétique de 3 plans avec 2 transitions : durée du master = durée de la timeline, début de chaque plan au bon temps. Si l'épisode n'est pas présent sur la machine, travaille sur la timeline synthétique seulement.
3. README du moteur périmé : src/lowvis/README.md:181 dit qu'attacher un objet au corps n'est pas fait ; ride { joint, of } existe (engine.js:138-144, ride.js). Mets à jour cette ligne et celle des portes (tip permet un battant séparé).
4. Listes de matières incomplètes : mcp/tool-handlers.mjs et src/commands/objects.js listent encore les 14 anciennes matières pour les pièces sculptées ; ajoute les 10 matières de pièce (parquet, chevron, tile, checker, carpet, wallpaper, wallpaper-motif, plaster, polished-concrete, paneling) en les lisant depuis src/material-presets.js plutôt qu'en les recopiant, si possible.
5. Test neuf test/verify-video-studio-p83.mjs (points 1, 2, 4). Mutations notées. Lance aussi smoke, p80, et les tests qui importent floor-slab.js, floor-height.mjs et le master (ast-grep), avec COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9. check-loc, check-knip, ESLint ciblé : 0 nouveau.

Recherche de code par ast-grep. Tests courts seulement. Livrable : docs/notes/lot-correctifs-<date>.md (fait, fichiers, résultats chiffrés, mutations, non vérifié, fichiers à commiter et message proposé).
```

### Entre la vague 1 et la vague 2 (Pulsy)

Commit de C1 et des correctifs, `node tools/modal-deploy.mjs`, puis refaire un épisode d'essai avec Antigravity (plombier `ep-7708760859559955743` ou maillot `euhkkl4uvoa`). Regarder si les objets changent vraiment à l'écran. Si C1 suffit pour une bonne partie, la vague 2 peut se réduire.

---

## Vague 2

### Prompt C2 — continuité des objets et état « après » trop tôt

```
Dépôt CozyClay, branche feat/video-studio. Lot C2 « continuité et état après ». Pas de commit ni de push sans ma demande.
Un autre agent (C4ab) modifie en même temps src/lowvis/** et src/effects/** : n'y touche pas (si un changement y est indispensable, décris-le dans le rapport).
Partagés : bin/video-studio/manual.mjs et plugins/cozyclay/skills/cozyclay-video/SKILL.md : petites éditions sur TON paragraphe seulement, relis avant d'écrire.

Lis docs/notes/audit-causalite-etats-2026-12-11.md (sections 2, 3 et la ligne C2 de la section 4). Constats : la ventouse posée revient au sol au plan suivant (plombier S13-S34) ; la montre reste sur la table (dd8f2) ; flaque et serrure cassée visibles dès S1 (h99oryz_7_g), mousse avant le versement (afno), neige avant la tempête (vs3gvytwbbo).

À faire :
1. Continuité : un objet posé (place) ou attaché au corps (ride) à la fin d'un plan garde cette place ou cette attache dans les plans suivants du même décor, comme un objet tenu (heldFromBefore). Fichiers probables : bin/video-studio/motion-objects.mjs, presence.mjs, motion-shots.mjs (vérifie avec ast-grep). Un plan peut toujours repositionner l'objet.
2. Champ de plan shots[].changes: [{ object, becomes, at? }] dans video_plan (bin/video-studio/plan.mjs, plan-merge.mjs, schémas MCP et agent) : « object » devient « becomes » (deux objets du décor) à l'instant at (début de plan par défaut), compilé en gone/appears (entre plans) ou hide/show (dans le plan). Enregistré dans timeline.json.
3. Conseil (jamais bloquant) dans video_check_shots ou la réponse de video_plan : un objet d'état visible avant le plan qui le cause (son nom contient renversé, cassé, flaque, ouvert, allumé, broken, spilled, puddle, open, lit…, ou il est la cible d'un changes/appears plus tard) ; le texte dit quoi faire (gone jusqu'au plan X, ou changes).
4. Consigne dans le manuel MCP et le SKILL (paragraphe court) ; descriptions des outils mises à jour.
5. Test neuf test/verify-video-studio-p84.mjs : continuité place/ride sur 2 plans, changes compilé, conseil d'état trop tôt. Mutations notées. Lance aussi smoke, p1, p77, p82, p83 et les tests qui importent les fichiers modifiés (COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9). check-loc, check-knip, ESLint ciblé : 0 nouveau.

Recherche de code par ast-grep. Tests courts seulement. Livrable : docs/notes/lot-C2-continuite-<date>.md (fait, fichiers, résultats, mutations, non vérifié, fichiers à commiter, message proposé).
```

### Prompt C4ab — verbe `level` et particules d'eau

```
Dépôt CozyClay, branche feat/video-studio. Lot C4ab « lumière qui change et eau ». Pas de commit ni de push sans ma demande.
Un autre agent (C2) modifie en même temps bin/video-studio/motion-objects.mjs, presence.mjs, motion-shots.mjs, plan.mjs, plan-merge.mjs : n'y touche pas.
Partagés : bin/video-studio/manual.mjs, video-cues.mjs et SKILL.md : petites éditions sur TON paragraphe, relis avant d'écrire.

Lis docs/notes/audit-causalite-etats-2026-12-11.md (lignes ECRAN, MAT_T, FLUIDE) et docs/notes/bibliotheques-threejs-etats-2026-12-11.md (pas de bibliothèque de particules : tout doit rester déterministe, fonction du numéro d'image).

1. Verbe level dans la spec lowvis : { level: { prop, to, over? } } écrit la piste lvl existante (src/object-travel.js:111-115, object.glow dans src/studio-elements.js:56) pour un objet lumineux ou une lumière : écran qui s'allume, néon, gyrophare (alternance), flash. Aujourd'hui seule l'ancienne voie src/motion3/take.js:39-43 l'écrit. Fichiers : src/lowvis/engine-simple/engine.js (spec + en-tête du manuel), prop-keys.js, la sortie du clip, et ce qui transmet lvl au Studio (vérifie avec ast-grep).
2. Préréglages de particules water, splash, drip, foam dans src/effects/effect-record.js (champs existants : color, gravity, speed, spread, rate, area), et ce qu'il faut dans src/effects/simulate.js pour des gouttes lisibles en toon. Ajoute la consigne dans bin/video-studio/video-cues.mjs (où sont décrits les émetteurs) : débordement, chasse d'eau, verre renversé, pluie qui mouille.
3. Consigne côté MCP (motion_manual pour level, manuel et SKILL pour l'eau).
4. Images : un plan court rendu en local avec un écran qui s'allume et un débordement d'eau, avant/après, dans CozyClay-rendus/<date>-C4ab/ (00-comparaison). Rien dans le dépôt.
5. Test neuf test/verify-video-studio-p85.mjs : level compilé en piste lvl ; préréglages connus et déterministes (même image deux fois = mêmes positions). Mutations notées. Lance aussi smoke, p79, les tests test/lowvis/ et des effets qui importent les fichiers modifiés (COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9). check-loc, check-knip, ESLint ciblé : 0 nouveau.

Recherche de code par ast-grep. Tests courts seulement. Livrable : docs/notes/lot-C4ab-lumiere-eau-<date>.md.
```

---

## Vague 3

### Prompt C3 — garde-robe par plan

```
Dépôt CozyClay, branche feat/video-studio. Lot C3 « garde-robe par plan ». Pas de commit ni de push sans ma demande.
Un autre agent (V3) travaille sur le ciel et le fond des extérieurs : n'y touche pas. Partagés : manual.mjs et SKILL.md, petites éditions sur ton paragraphe.

Lis docs/notes/audit-causalite-etats-2026-12-11.md (ligne TENUE_PLAN, et les épisodes afno-kwxt7s, plombier, euhkkl4uvoa). Aujourd'hui : une recette VRoid par nom (bin/video-studio/cast.mjs, bin/agent/video-cast-tool.mjs : tops, bottoms, onepiece, shoes, glasses, hat, neck, makeup), une figure par personnage et par épisode ; la tenue en papier d'afno n'a jamais existé, le père plombier n'a pas de costume.

1. Variantes de tenue d'un même personnage : même visage et mêmes cheveux, autre tenue, accessoire ou maquillage (« Camille / papier », « Père / costume »), déclarées dans le cast (video_cast) et générées comme les figures actuelles.
2. Choix par plan : shots[].wear: { <personnage>: "<variante>" } ou par plage de plans dans video_plan ; un seul jeu d'animation : seule la figure (skin) change selon le plan (bin/video-studio/cast-skins.mjs, presence.mjs ou le chargeur de figures du rendu : vérifie avec ast-grep). Pas de duplication de motion.
3. Consigne côté MCP (manuel, SKILL, descriptions video_cast et video_plan) : une tenue qui change dans l'histoire = une variante + wear au plan où elle change.
4. Images : un même personnage dans 2 variantes sur 2 plans d'une copie d'épisode, dans CozyClay-rendus/<date>-C3/. Rien dans le dépôt.
5. Test neuf test/verify-video-studio-p86.mjs : variante déclarée, wear enregistré, la bonne figure choisie par plan, motion partagée. Mutations notées. Lance aussi smoke, verify-vroid-cast, p21 et les tests qui importent les fichiers modifiés. check-loc, check-knip, ESLint ciblé : 0 nouveau.

Recherche de code par ast-grep. Tests courts seulement. Livrable : docs/notes/lot-C3-garde-robe-<date>.md.
```

### Prompt V3 — ciel et fond lointain des extérieurs

```
Dépôt CozyClay, branche feat/video-studio. Lot V3 étape 2 « ciel et fond lointain ». Pas de commit ni de push sans ma demande.
Un autre agent (C3) travaille sur le cast et les tenues : n'y touche pas. Partagés : manual.mjs et SKILL.md, petites éditions sur ton paragraphe.

Lis docs/notes/inventaire-exterieurs-2026-12-11.md : Polyfork couvre bâtiments, rues, mobilier, végétation (kits generic-world-city-and-8242ad, neighborhood-pathways-kit-a992cf, nyc-city-kit-fbca88, coast-and-boardwalk-d883fd) ; il manque le ciel (0 skybox), le fond lointain (collines, silhouette de ville) et l'eau. La consigne « kits d'abord » est déjà dans le manuel (lot V2b).

1. Ciel en dégradé avec quelques nuages, généré par le code et déterministe, réglable (heure : jour, coucher, nuit ; couleur), compatible avec le rendu toon (src/stage-finish*.js) et avec les ciels HDR existants (stage.set lighting hdr).
2. Fond lointain peint : une ou deux couches de silhouettes (ville, collines, montagnes, mer) sur un cylindre ou des plans éloignés, couleur atténuée par la distance ; option du décor extérieur dans video_dress_set.
3. Mer ou plan d'eau simple et stylisé (pas de simulation) pour coast-and-boardwalk.
4. Consigne côté MCP (manuel, SKILL, description video_dress_set). Un extérieur garde son sol jusqu'au loin et un horizon fermé.
5. Images : un extérieur de speed-pari (copie) avant/après, dans CozyClay-rendus/<date>-V3/. Rien dans le dépôt.
6. Test neuf test/verify-video-studio-p87.mjs (options du ciel et du fond acceptées et déterministes). Mutations notées. Lance aussi smoke, p80, p81 et les tests qui importent les fichiers modifiés. check-loc, check-knip, ESLint ciblé : 0 nouveau.

Recherche de code par ast-grep. Tests courts seulement. Livrable : docs/notes/lot-V3-ciel-fond-<date>.md.
```

---

## Vague 4

### Prompt C4c — écran 3D qui change

```
Dépôt CozyClay, branche feat/video-studio. Lot C4c « écran 3D ». Pas de commit ni de push sans ma demande. Un autre agent (C5) travaille sur les objets à version « après » : n'y touche pas.

Lis docs/notes/audit-causalite-etats-2026-12-11.md (ligne ECRAN : 25 moments ; TV et laptop figés dans xnlyioidv-e, commentaire effacé dans ujwhn9ajzkk, écran éteint dans speed-pari). Le calque screen (bin/video-studio/overlay-cues.mjs, overlay-*.mjs) est 2D ; l'écran du décor reste figé.
1. Projeter le contenu d'un calque screen sur l'écran 3D d'un objet du décor (texture émissive), par plage de temps, avec le verbe level du lot C4ab pour l'allumage. Déterministe, rendu identique image par image.
2. Consigne côté MCP. 3. Image avant/après dans CozyClay-rendus/<date>-C4c/. 4. Test neuf p88, mutations notées, smoke, p78, p85 et tests liés ; check-loc, check-knip, ESLint : 0 nouveau.
Livrable : docs/notes/lot-C4c-ecran-<date>.md.
```

### Prompt C5 — objets avec leur version « après »

```
Dépôt CozyClay, branche feat/video-studio. Lot C5 « version après ». Pas de commit ni de push sans ma demande. Un autre agent (C4c) travaille sur l'écran 3D : n'y touche pas.

Lis docs/notes/audit-causalite-etats-2026-12-11.md (CASSE, PROP_SWAP, PROP_ANIM : portes composites). Aujourd'hui, montrer intact → cassé demande deux objets construits à la main et une paire hide/show.
1. Outil ou option « casser » : remplace un objet par 2 à 4 morceaux (découpe pré-calculée, par exemple avec three-bvh-csg déjà présent dans le dépôt, ou des boîtes de fragments) qui partent avec un petit launch déterministe ; « déchirer » pour un objet plat (papier, maillot en papier).
2. Variantes « après » prêtes à poser : renversé (tip), ouvert/fermé, plein/vide, en s'appuyant d'abord sur les variantes Polyfork (params) quand elles existent.
3. Porte composite : battant séparé animable par tip.
4. Consigne côté MCP (avec shots[].changes du lot C2). 5. Images avant/après dans CozyClay-rendus/<date>-C5/. 6. Test neuf p89, mutations notées, smoke, p84 et tests liés ; check-loc, check-knip, ESLint : 0 nouveau.
Livrable : docs/notes/lot-C5-version-apres-<date>.md.
```

---

## Vague 5

### Prompt C6 — décalques

```
Dépôt CozyClay, branche feat/video-studio. Lot C6 « décalques ». Pas de commit ni de push sans ma demande.

Lis docs/notes/audit-causalite-etats-2026-12-11.md (DECAL : 18 moments — flaque, tache, rayure sur une portière, écriture qui avance, éclaboussures de soda) et docs/notes/bibliotheques-threejs-etats-2026-12-11.md (DecalGeometry ne suit pas les os ; préférer une marque plate posée sur la surface, ou un masque dans le matériau).
1. Objet « marque » : plat, épouse une surface statique (sol, mur, portière, papier), forme (flaque, tache, trace, rayure) et couleur réglables, rendu lisible en toon sans contour parasite (voir le noInk du lot V1).
2. Apparition et croissance dans le temps (flaque qui s'étend) : piste de taille ou paliers déterministes ; écriture progressive par paliers de object.text.
3. Consigne côté MCP. 4. Images dans CozyClay-rendus/<date>-C6/. 5. Test neuf p90, mutations notées, smoke, p76, p80 et tests liés ; check-loc, check-knip, ESLint : 0 nouveau.
Livrable : docs/notes/lot-C6-decalques-<date>.md.
```

---

## Plus tard (à décider après mesure)

- **C7 corps contre corps** : entraîner, tirer, rattraper, porter un autre personnage. Gros chantier moteur (`src/lowvis`). ~10 moments.
- **C8 vêtement et peau dans le temps** : mouillé, pâle, sale, vêtement retiré. Gros chantier rendu VRM (MToon, masques). ~10 moments. Contournements déjà possibles : C3 (variante de tenue) et accessoire attaché au corps.

## Prompt V1-bis — quand Pulsy a choisi

```
Dépôt CozyClay, branche feat/video-studio. Lot V1-bis. Pas de commit ni de push sans ma demande.
1. Style de trait : active par défaut la variante <À REMPLIR par Pulsy : 03 trait coloré / 04 coloré + épaisseur variable / 05 crayon / 06 3 tons + contact + contour, ou un mélange> parmi les options ajoutées par le lot V1 (src/stage-finish.js, src/stage-finish-line.js, src/stage-finish-surface.js ; détail dans docs/notes/lot-V1-rendu-personnages-2026-12-11.md). Expose le réglage côté MCP (finish de l'épisode) pour qu'un agent puisse revenir à l'ancien trait.
2. Conseil des bras (lot V5, src/lowvis/pi/arm-rows.mjs) : seuils <À REMPLIR : garder 30° / 1 s, ou par exemple 45° / 2 s>.
3. Adapte test/verify-video-studio-p76.mjs et p79.mjs (sans affaiblir d'assertion : ce sont les valeurs par défaut qui changent). Lance p76, p79, smoke, p21, verify-vroid-cast. check-loc, check-knip, ESLint : 0 nouveau.
4. Une image avant/après du MCU de dd8f2 (copie) dans CozyClay-rendus/<date>-V1-bis/.
Livrable : docs/notes/lot-V1-bis-<date>.md. Rappel : relancer node tools/modal-deploy.mjs après le commit.
```
