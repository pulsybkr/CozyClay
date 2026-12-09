# Vérification des lots 1 à 8 (2026-12-09)

Vérification sans correction de tout ce qui a été fait depuis `7328d4f3`. Aucun fichier source modifié (les mutations ont été restaurées par `git checkout -- <fichier>`, `git status` propre après chacune), pas de commit ni de push. Les mesures ont été faites sur des copies dans `/tmp/verif-lots/` (`episodes/` et `saves/` intacts). Scripts : `/tmp/verif-lots/measure.mjs`, `mut.sh`, `l5/m.mjs`, `l8/r.mjs`.

## 0. État du dépôt

- `git pull --ff-only` **échoue** : `feat/video-studio` est « devant 9, derrière 1 ». Le commit `7328d4f3` (audit écrans) n'existe que sur `origin` ; les 9 commits des lots n'ont jamais été poussés. Je n'ai fait ni merge ni rebase (interdits). `docs/notes/audit-ecrans-ecrits-2026-12-09.md` est non suivi en local : c'est le fichier de `7328d4f3`. Les plages `7328d4f3..HEAD` et `7328d4f3...HEAD` restent valides (base commune `a4f8a78b`).
- `git log --oneline 7328d4f3..HEAD` → 9 commits :

| Lot | Commit(s) |
|---|---|
| 1 Couleurs A | `6bd67d26` |
| 2 Décors A | `07aff777` |
| 3 Présence A | `a743c569` |
| 4 Pieds A | `f848a61a` |
| 5 Présence B | `970b331c` (parties indépendantes) + `2e0ee003` |
| 6 Couleurs B | `9d78d712` |
| 7 Pieds B | `5b6da1e3` |
| 8 Écrans (lot 1 de l'audit) | `61321b15` |

## 1. Contrôles communs (toutes les commandes lancées par moi)

| Contrôle | Commande | Résultat |
|---|---|---|
| Tests des lots | `node test/verify-video-studio-p42.mjs` … `p55.mjs` | **14/14 exit 0** |
| Tests cités dans les rapports | p6, p9, p10, p11, p12, p14, p17, p23, p24, p26, p27, p33, p37, p38, p40, p41, `verify-video-director`, `bus/verify-object-look`, `bus/verify-light-blocked`, `v4/verify-v4-track`, `lowvis/verify-gesture-held-hand`, `lowvis/verify-gesture-arm-ik`, `lowvis/verify-small-props-and-grid`, `verify-playback-render-isolation` | **24/24 exit 0** |
| p3 / p6 et Pillow | `python3 -c "import PIL"` → aucune erreur ; p6 → exit 0 | Pillow **est installé** sur cette machine, p6 passe. La remarque « p3, p6 échouent faute de Pillow » ne s'applique pas ici. |
| Lint CI | `npm run lint` | exit 0 — `knip: 40 findings, 0 new` ; `loc: 69 files over 250 (baseline 69), 0 violations` ; `eslint: 295 errors (baseline 298), 0 regressions` |
| LOC | `node tools/check-loc.mjs` | exit 0, 0 violation |
| Knip | `node tools/check-knip.mjs` | exit 0, 0 nouveau |
| Baselines | `git diff --stat 7328d4f3...HEAD -- tools/` | **vide** : aucun baseline relevé |
| Tests choisis par la CI | `git diff --name-only 7328d4f3...HEAD \| node tools/select-tests.mjs` | `mode: "full"`, 822/822, raison : `no test reaches bin/video-studio/render-job.mjs` → suite complète `node tools/run-tests.mjs` : voir § 1.1 |

### 1.1 Suite complète (sélection CI = full)

**La suite complète n'a pas pu aller jusqu'au bout.** `tools/run-tests.mjs` s'arrête au premier test en échec. Trois passages, trois échecs, tous **préexistants** :

| Passage | Échec | Cause | Au commit de base `a4f8a78b` (worktree détaché, supprimé ensuite) |
|---|---|---|---|
| 1 : `node tools/run-tests.mjs` | `test/motion3/verify-motion3-repair.mjs` | seuil de temps « under 10 s » : 42 s dans la suite, 17,2 à 36,6 s seul | **échoue aussi** (17,5 et 17,7 s) → préexistant, machine trop lente pour le seuil |
| 2 : `--only-from` sans ce test | `test/bus/verify-objects-metrics.mjs` | `deepStrictEqual` : `wind: 0.3` dans le stage, en trop par rapport à l'attendu | **échoue aussi** ; les lots n'ajoutent aucun `wind` (`git diff … -- src \| grep wind` → 0) → préexistant |
| 3 : `--only-from` sans les deux | `test/bus/verify-parity-matrix.mjs` | même `wind: 0.3` | **échoue aussi** → préexistant |

J'ai ensuite lancé les 822 tests un par un (4 en parallèle, sans arrêt au premier échec). Le système l'a **arrêté faute de mémoire** après 16 tests (16/16 exit 0). Je ne l'ai pas relancé.

Conclusion : aucune régression trouvée parmi les tests qui ont tourné, mais **une partie de la sélection CI n'a pas été exécutée**. Les tests des lots et ceux cités dans les rapports (38) passent tous. À relancer quand la machine aura assez de mémoire, par exemple avec `COZYCLAY_TEST_JOBS=2 node tools/run-tests.mjs --only-from <sélection sans les 3 tests préexistants>`.

### 1.2 Fichiers de plus de 250 lignes

`wc -l` sur chaque fichier JS touché, comparé à `a4f8a78b` :

| Fichier | Lignes brutes avant → après | Dans le baseline LOC ? |
|---|---|---|
| `src/figure-leg-ik.js` (**nouveau**) | 0 → **272** | non (≈ 223 lignes pures, sous la règle « pure 250 » de `check-loc`) |
| `bin/video-studio/plan.mjs` | 272 → 274 | non |
| `mcp/video-studio.mjs` | 252 → 253 | non |
| `src/stage-finish.js` | 261 → 264 | non |
| `bin/agent/video-studio-tools.mjs` | 263 → 263 | non |
| `bin/video-studio/motion-shots.mjs` | 256 → 253 | non |

Le cliquet CI (lignes pures) passe. Mais un fichier **nouveau de 272 lignes brutes** a été ajouté, et `plan.mjs` / `mcp/video-studio.mjs` ont été allongés alors que l'audit écrans (§ 4) disait « ne pas les allonger ».

### 1.3 Règles transverses

| Règle | Preuve | Statut |
|---|---|---|
| Aucune dépendance npm ajoutée | `git diff --name-only 7328d4f3...HEAD \| grep package` → aucun | OK |
| Aucune image commitée | `git diff --numstat` binaires : 3 `.woff2` seulement ; aucun `png/jpg/webp/gif/svg/mp4` | OK |
| Polices sous licence libre | `Caveat-OFL.txt`, `Noto-Emoji-OFL.txt` : « SIL Open Font License, Version 1.1 » ; lignes ajoutées à `public/fonts/README.md` | OK |
| Aucune interface ni logo de vraie marque | `resolveOverlays` sur « Ouvre WhatsApp » → refusé, « Commande un Uber » → refusé, « signalement », « fenêtre » → acceptés ; aucune couleur signature (`#25D366`, `#34C759`, `#007AFF`, …) dans `overlay-*.mjs` | OK |
| Pas de vignette | rendu plein cadre 1080×1920 : Δ luma coins / haut-centre **0,22** (0jjs) et **0,22** (7708) ; `baseGradeFilter` = `eq=saturation=1.22:contrast=1.06` sans vignette | OK |
| Plan large permis, pas de plans tous centrés | grep des ajouts : « les plans larges et plans de coupe restent permis », « Keep full shot variety (wide shots included, never centring every shot) » ; les messages de présence disent « place-le hors du décor », jamais « resserre le cadre » ; le seul « resserre » vise les murs du décor | OK |
| Consignes côté MCP | `manual.mjs` sert `LIGHT`, `SET_SIZE`, `FLOOR`, `PRESENCE` aux surfaces `agent` **et** `MCP` (lignes 50-51 et 69-70) ; `screen`/`paper` dans `manual.mjs` (3), `mcp/video-studio.mjs` (1), `SKILL.md` (6) ; fade dans `manual.mjs:13` et `SKILL.md:114` ; contrôles branchés dans `mcp/video-studio-check.mjs:20-23,62-66` | OK, avec réserves (écarts 5 et 8) |

### 1.4 Régressions (appelants des fonctions modifiées)

ast-grep n'est pas installé (`/usr/bin/sg` est l'outil système `setgroups`). Lancé via `npx -y -p @ast-grep/cli ast-grep` (0.51.3, cache npm, `package.json` intact), motif `fn($$$A)` sur `bin src mcp tools`. Liste complète : `/tmp/verif-lots/callers.txt`.

| Fonction modifiée | Appelants hors du lot | Vérification |
|---|---|---|
| `assessSet`, `roomIssues` | `bin/video-studio/director-gate.mjs:162`, `:172` | `roomIssues` y est appelé **sans `aspect`** (défaut 9:16), alors que `video-check-tool.mjs:99` et `mcp/video-studio-check.mjs:62` passent le vrai format. Mesure sur `h99oryz_7_g_16x9_2k` (16:9) : 9:16 vs 16:9 → mêmes résultats (couloir 1/1, salon 1/1, autres 0/0). Incohérence latente, pas d'effet mesuré. `test/verify-video-director-gates.mjs` est dans la suite complète. |
| `carryState` | `src/lowvis/engine-simple/spec-layers.js:46` | c'est un **autre** `carryState` (`./carry.js`), non concerné |
| `playTakeFrame` (règle `rig.visible`) | alias `applyTakeFrame` dans `App.jsx`, `ghost-set.js`, `studio-agent-motion.js`, `domains/motion*.js` | `test/verify-playback-render-isolation.mjs` exit 0 ; suite complète |
| `placedTake` (propage `vis`) | `src/motion-v4/editor/install-action.js:42` | `test/v4/verify-v4-track.mjs` exit 0 |
| `syncEpisodeScene` (applique `vis`) | 14 appelants (`cli`, `motiongrid`, `render-clips`, `stills`, routes agent, MCP) | lancé moi-même sur copie ep-77 → `ok` ; `renderEpisodeStills` sur copie h99 → `ok`, 2 stills rendus |
| `renderEpisodeStills/Clips` (option `occlusion`) | `cli.mjs`, `video-studio-routes.mjs`, `video-studio-tools.mjs`, `video-studio-finish-tools.mjs` | option facultative, défaut `false` ; les outils de l'agent Studio (`bin/agent/`) n'exposent pas `occlusion` (écart 9) |
| `finalLight` (master-luma) | `master.mjs:210` | toujours exporté et appelé ; `finalColor` appelé dans `master-luma.mjs:68` |
| `applyLegIk` | `character-playback.js:47`, `feet-check.mjs:56` | p53, p47, p48 exit 0 |

---

## 2. Lot 1 — Couleurs A (`6bd67d26`)

| Exigence (synthèse § 1, audit couleurs C.5) | Statut | Preuve |
|---|---|---|
| Consigne : plus de `point-light` à ombre | Fait | `director-light.mjs:10` « Réserve shadow: true aux spot-light ; une point-light reste toujours à shadow: false » ; `manual.mjs:13` « Shadow rule » |
| Clé `spot-light` à ombre côté fenêtre (0,4–0,6 m sous plafond, 45–50°, 80–120) | Fait | `director-light.mjs:9`, `manual.mjs:13`, `SKILL.md` |
| Lampes ponctuelles sans ombre, faibles (1,5–2) | Fait | mêmes lignes |
| Palette à teintes distinctes S 0,25–0,50, V 0,60–0,88, alerte bleu/gris pâle | Fait | `director-light.mjs:8`, `manual.mjs:13` |
| Ambiance neutre : retirer « ambient 0,7 à 0,9 », « ne descends pas sous 0,7 » | Fait | `exposure.mjs:25,29` (diff) |
| Refus ou correction automatique d'une `point-light` à ombre, côté MCP | **Partiel** | `light-guard.mjs:10` branché seulement dans `dress-set.mjs:109` (`video_dress_set`). Les lampes **déjà présentes** dans les projets ne sont pas corrigées (mesure ci-dessous), ni celles posées en direct dans le Studio. `src/scene-lights.jsx:36` inchangé (choix documenté du rapport). |

**Mutation** : `light-guard.mjs:11` `if (true || …)` → p42 **exit 1** (`point-light shadow: true is auto-corrected to false`) ; restauré → exit 0.

**Mesure** (`node measure.mjs 1`, copies) : `point-light` à `shadow: true` encore présentes dans les projets : h99 **4/17** (`key_cafe_center`, `key_couloir_1`, `key_reserve_warm`, `key_salon_warm`), ep-77 3, 7708 **6/7**, 0jjs 0. `guardPracticalLight` les corrigerait toutes. Rapport : « corrige `key_couloir_1` et `key_cafe_center` » → **reproduit** (ces deux-là en font partie), mais seulement si l'agent repasse par `video_dress_set`.

**Pas reproduit** : C\* S3 19,2 → 27,4, S18 18,3 → 34,2 (rendu Modal T4). Je n'ai pas accès à Modal ; mon rendu local de S3 avec le projet actuel ne contient pas le changement de lumière (la garde ne touche pas les projets existants). Non vérifié.

## 3. Lot 2 — Décors A (`07aff777`)

| Exigence | Statut | Preuve |
|---|---|---|
| Taille calculée sur le plan le plus large (Studio + MCP + Skill) | Fait | `director-kinds.mjs:22`, `director-messages.mjs:54,79`, `manual.mjs:17` (`SET_SIZE` dans les deux surfaces), `SKILL.md:128` |
| Marge 1,1 m derrière les caméras (complément audit) | Fait | mêmes lignes |
| Densité minimale ~0,8 objet/m² vu dans `assessSet` | Fait | `set-quality.mjs:11` `MIN_SET_DENSITY = 0.8`, `:126-133` |
| Message « resserre d'abord, meuble ensuite » | Fait | `set-quality.mjs:127,133` |
| Seuil `room-bounds.mjs` corrigé + exposé au MCP | Fait | `mcp/video-studio-check.mjs:23,62`, `video-check-tool.mjs:29,99`, `dress-set.mjs:206` |
| Hauteur > 1,80 m et traces de vie (piste 3) | Fait | `director-messages.mjs:81` |
| « Aucun vide » qui recule les murs (cause de l'audit) | **Partiel** | `manual.mjs:15` garde « Decor: no void in any shot » ; contrebalancé par `director-messages.mjs:79` « ne recule pas les murs par prudence ». |
| Rapport par mur vu, replacer les accessoires hors axe (piste 4 et complément) | Absent | hors périmètre déclaré du lot |

**Mutation** : `set-quality.mjs` `if (false && area > MIN_DENSITY_AREA …)` + repli → p43 **exit 1** (`sparse 73 m² hallway A must trigger density check`) ; restauré → exit 0.

**Mesure** (`node measure.mjs 2`) : ep-77 `couloir_entree` → « 73 m², 37 objets vus sur 71 m² vus = **0,52** objet/m² vu » + `roomIssues` « 6 × 13 m (73 m²) ». Rapport : 73,1 m², 0,52/m² vu, ALERTE/ALERTE → **reproduit**. Les autres décors mesurés (h99, 0jjs, 7708) donnent le même statut que le tableau du rapport. Le décor B resserré n'a pas été refait.

## 4. Lot 3 — Présence A (`a743c569`)

| Exigence (audit présence § 9.5) | Statut | Preuve |
|---|---|---|
| Note de présence dans `video_check_shots` (MCP + Studio) | Fait | `presence-check.mjs:184`, appelé `mcp/video-studio-check.mjs:64`, `video-check-tool.mjs:128` |
| Note, pas défaut, tant que `present` n'existe pas | Fait | plans sans `present` → `fix: 0` (mesure) |
| Appariement `lowvis-Julie` | Fait | p45:81-84 ; 7708 → 0 note |
| B-roll / inserts exemptés | Fait | mesure : 0 note sur les b-roll |
| Aucune phrase qui pousse à resserrer | Fait | messages : « place-le hors du décor dans ce plan » |
| Report de `vis` au plan suivant | Fait | `motion-objects.mjs:163` |
| Consigne MCP | Fait | `manual.mjs:34`, `mcp/lowvis-motion.mjs`, `SKILL.md` |

**Mutation** : suppression de `if (vis) vis[to] = vis[from];` (`motion-objects.mjs:163`) → p46 **exit 1** (`shot 2 frame 36: hide carries over to unmentioned shot`) ; restauré → exit 0.

**Mesure** (`node measure.mjs 3`) : ep-77 **6**, h99 **8**, 0jjs **1**, 7708 **0** = **15 notes** (mêmes plans : S03 noah, S20 ×4, S22 chloe ; Alice S1/S2/S3/S19/S26/S30/S42, Katie S25 ; Père S1). Rapport : 6/8/1/0 = 15 → **reproduit exactement** (mesuré sur le code actuel, après le lot 5).

## 5. Lot 4 — Pieds A (`f848a61a`)

| Exigence (audit pieds pistes 1-3) | Statut | Preuve |
|---|---|---|
| `video_dress_set` annonce la hauteur du sol et recale une dalle > 1 cm | Fait | `dress-set.mjs:187` `recalibrateFloorSlabs`, `floor-height.mjs:8-9,146` |
| Fait `floor_above_zero` dans `placementFacts` | Fait | `placement-facts.mjs:170` |
| Contrôle pied/sol dans `video_check_shots` (MCP + Studio), seuils 2 cm / 3 cm | Fait | `feet-check.mjs:16-17,139` ; `mcp/video-studio-check.mjs:65`, `video-check-tool.mjs:136` |
| Signal des plans périmés | Fait | `stale-shots.mjs:99`, `motion-shots.mjs:186`, outils check |
| Voie Studio `src/studio-support-gap.js` (dalle dessus à 0) | **Absent** | `DECK_LIFT_M = 0.003` inchangé (`studio-support-gap.js:115`), reconnu par le rapport |

**Mutation** : `floor-height.mjs` filtre des dalles → `.filter(() => false)` → p47 **exit 1** (`Expected values to be strictly equal`) ; restauré → exit 0.

**Mesure** (`node measure.mjs 4`, copie 7708) :
- Hôpital avant : `topY = 0.063` (rapport 0,063 ✔) ; Emma **−6,3 cm** sur S35 (53/53) et S36 (120/120). Rapport : **−5,5 / −5,7 cm** → **écart chiffré**, expliqué : `feet-check` applique maintenant l'IK jambes du lot 7, la semelle est posée à y = 0, donc l'écart vaut toute la hauteur de la dalle. Le chiffre du rapport n'est plus reproductible sur le code actuel.
- Hôpital après recalage : `Sol perle` `0.063 → 0.004`, `y 0.003 → -0.056` (identique au rapport ✔), **0 note** ✔.
- Rue avant : Emma et `lowvis-Julie` **−5,5 cm** partout (rapport : Emma −4,8 à −5,3, Julie −7,2 à −7,4 ; même explication). Après recalage : **0 note** (le rapport annonçait un résidu Julie −2,2 cm, effacé depuis par le lot 7).
- h99 salon : `staleShotIssues` S9, S10, S25 « tapis_salon (18 cm) a disparu, surface actuelle à 1,4 cm » ✔ ; Katie flotte **+14,8 cm** (39/41, 40/44, 44/45) ✔ identique au rapport.

## 6. Lot 5 — Présence B (`970b331c` + `2e0ee003`)

| Exigence (décisions Pulsy : option A + 3b) | Statut | Preuve |
|---|---|---|
| `shots[].present` par plan, hérité dans le décor | Fait | `presence.mjs:28,92,130`, `plan.mjs:240` |
| `appears` / `gone` pour les objets | Fait | `presence.mjs:186`, `presence-vis.mjs` |
| `sets.<id>.extras` (piste 5) | Fait | `presence-extras.mjs` |
| Piste `vis` personnage : codec, lecture Studio, VRoid, Lowvis | Fait | `codec.js:84`, `character-playback.js:103-104`, `vroid-skin.jsx:107`, `skin-pose.js`, `skin.jsx` |
| Défaut bloquant quand `present` est donné | Fait | `presence-check.mjs:198` |
| Borner l'objet tenu (piste 6) | Fait | `motion-carry.mjs` |
| `CLIP_RENDER_VERSION` relevé | Fait | `git show` : 5 (`a4f8a78b`) → 6 (`5b6da1e3`) → **7** (`2e0ee003`) |
| Consigne MCP | Fait | `manual.mjs:34`, `mcp/video-studio.mjs`, `video-studio-check.mjs`, `SKILL.md` |

**Mutation** : `codec.js:84` `const vis = false && …` → p49 **exit 1** (`character vis with 0s is encoded as base64`) ; restauré → exit 0.

**Mesure** (copie séparée `l5/` d'ep-77 ; `present` posé par moi sur S03, S10, S20, S21, S27 d'après les entrées décrites dans l'audit) :
- avant piste `vis` : **6 défauts bloquants, 0 note** (S03 noah, S20 chloe/theo/lucas/noah, S22 chloe) ;
- après `syncEpisodeScene` : **0 défaut, 0 note**.
Rapport ep-77 : 6 → 0 → **reproduit**. h99 (8 → 0) non refait.

**Non vérifié** : effet visuel de `vis = 0` sur la peau VRoid (images `h99-S3-before/after.png` du rapport, dans un scratch qui n'existe plus ici) ; rendu Modal.

## 7. Lot 6 — Couleurs B (`9d78d712`)

| Exigence (audit couleurs pistes 1, 3, 4, C.2, C.5) | Statut | Preuve |
|---|---|---|
| Contrôle « image fade » (C\* < 22, neutre > 30 %, teinte dominante > 90 %) | Fait | `color-fade.mjs:17` |
| Plans larges et moyens seulement ; noir/dread/flashback exemptés | Fait | `color-fade.mjs:13,15` |
| Branché MCP + Studio + master | Fait | `check-stills.mjs:124` (utilisé par MCP), `video-check-tool.mjs:119`, `master-luma.mjs:68` |
| Étalonnage de base au master, sans vignette, sans double étalonnage | Fait | `fx-grades.mjs:16-18`, `fx-spec.mjs` `FINISH_DEFAULT`, `master-fx.mjs:66` |
| BT.709 matrice + étiquette | Fait | `bt709.mjs`, 4 chaînes d'encodage |
| Occlusion opt-in, `toon` inchangé | Fait | `stage-finish.js:35,37` ; `mcp/video-studio.mjs:197`, `mcp/video-studio-render.mjs:29` |

**Mutation** : `fx-grades.mjs:18` `return false ? … : null` → p52 **exit 1** ; restauré → exit 0.

**Mesure** (`node measure.mjs 6`, 42 stills h99 copiés ; « après » = filtre `eq=saturation=1.22:contrast=1.06` appliqué par ffmpeg, c'est-à-dire `baseGradeFilter(1)`) :

| | Moi | Rapport |
|---|---|---|
| Alertes fade avant → après | **8 → 1** (S3, S14, S18, S19, S23, S29, S40, S42 → S23) | 8 → 1, mêmes plans ✔ |
| S3 C\* / neutre | 19,3 → 24,6 ; 37,6 % → 11,3 % | 19,3 → 24,6 ; 37,6 % → 11,3 % ✔ |
| S18 C\* / neutre / teinte dom. | 18,1 → 23,3 ; 26,6 % → 6,3 % ; 93,2 % → 83,6 % | identique ✔ |
| S24 (MCU, exempté) | 9,0 → 11,8 | identique ✔ |

BT.709 : encodage de S3 avec `BT709_VF` + `BT709_ENCODE_ARGS` → `ffprobe` `tv,bt709,bt709,bt709` (sans : `unknown ×4`). Les écarts RGB 15 → 1 n'ont pas été refaits. Occlusion `toonVideo` : pas de rendu refait.

## 8. Lot 7 — Pieds B (`5b6da1e3`)

| Exigence (audit pieds piste 4) | Statut | Preuve |
|---|---|---|
| `src/figure-leg-ik.js` sur le modèle de `figure-arm-ik.js` | Fait | `figure-leg-ik.js:174` `applyLegIk` |
| Appelé dans `character-playback.js` | Fait | `character-playback.js:47`, avant l'IK des bras |
| Fondu sur 5 images | Fait | `LEG_CONTACT_FADE` (p53 : `maxJump 1.70cm`) |
| Debout inchangé, assis 0 ± 0,5 cm, à genoux 0 ± 1 cm | Fait | p53 : `seated -4.1->0.00cm`, `kneel foot 7.7->0.15cm`, `knee 5.0->-0.00cm` |
| `CLIP_RENDER_VERSION` relevé | Fait | 5 → 6 |
| Contrôle pied/sol aligné sur ce que rend le Studio | Fait | `feet-check.mjs:56` |
| Fichier ≤ 250 lignes | **Partiel** | 272 lignes brutes (≈ 223 pures) |

**Mutation** : `figure-leg-ik.js:175` `return dst;` → p53 **exit 1** (`expected seated sole 0 ± 0.5 cm after IK, got -4.12 cm`) ; restauré → exit 0.

**Mesure** (`node measure.mjs 7` pendant la mutation = sans IK, puis après restauration = avec IK ; h99, 0jjs, ep-77) :
- sans IK : **20 notes pied** = **17 « assis sous le sol »** (h99 cafétéria S20/S21 −4,5 cm, salon S6/S7/S8 −5,7 cm, 0jjs chambre_noe 5, chambre_lucas 7) + 3 flottants périmés (S9/S10/S25) ;
- avec IK : **3 notes** (S9, S10, S25 +14,8 cm, de vrais plans périmés).
Rapport : « 20 alertes assis → 0, seuls les 3 plans périmés restent ». Le résultat (assis → 0) est **reproduit** ; le rapport compte 20 assis là où j'en compte **17** (20 = total, périmés inclus) : écart de libellé.
ep-77 à genoux : 0 note avec et sans IK (le contrôle exclut les postures à genoux), donc la mesure n'a rien vu sur ce cas ; seul p53 le couvre.

## 9. Lot 8 — Écrans et écrits, lot 1 de l'audit (`61321b15`)

| Exigence (audit écrans § 4, § 5 lot 1, § 7) | Statut | Preuve |
|---|---|---|
| Élément `screen` générique, un style par appareil (phone, laptop/monitor, tv, tablet) | Fait | `overlay-screen.mjs` |
| `paper` : note, card, sign, grade (+ letter, poster) | Fait | `overlay-paper.mjs` |
| Deux modes : plan graphique ou carte sur insert 3D | Fait | `overlay-frame.mjs`, `overlay-cues.mjs` |
| Zoom 9:16 sur la zone utile | Fait | mutation p54 (rapport) ; image `l8-0jjs-game-plein.png` |
| Même dessin pour texture 3D | Fait (fonction seule) | `screenSurfaceSvg`, `paperSurfaceSvg` ; pose sur objet 3D = lots 2-3 de l'audit |
| Marques refusées | Fait | `overlay-brands.mjs` ; refus WhatsApp/Uber reproduits |
| Cœur SVG ; émojis | Fait | `HEART_SVG` ; Noto Emoji (OFL) ajouté, choix permis par l'audit § 7 |
| Coupe Unicode sûre | Fait | `safeSlice` |
| `toast` agrandi | Fait | `overlay-marks.mjs` (48 px) |
| Polices OFL + couverture « » ’ œ | Fait | licences ✔ ; rendu `l8-7708-julie-plein.png` : « », ’, é, à visibles |
| Zone des sous-titres libre | Fait | alpha moyen bas du cadre = **0,0** sur les deux inserts |
| Consigne MCP (`manual.mjs`, `video_plan`, `SKILL.md`), suppression de `video_overlays` | Fait | grep `video_overlays` → 0 ; `screen` dans les 3 fichiers |
| « No speech bubbles » à préciser | Partiel | précisé seulement dans `SKILL.md:101` |
| Pas de mot d'interface figé sans table fr/en | **Partiel** | `overlay-screen.mjs:8-9` a une table fr/en (`uiLabels`) ; `overlay-paper.mjs:32,33,72,84` a des valeurs par défaut en français seul (« 15 / 20 », « Devoir surveillé », « CARTE », « ANNONCE ») et ignore `lang` |
| Ne pas allonger `plan.mjs` (272) et `mcp/video-studio.mjs` (252) | **Non respecté** (sur l'ensemble des lots) | 274 et 253 lignes aujourd'hui (lots 5 et 6) |

**Mutation** : `overlay-brands.mjs:56` `return null;` → p54 **exit 1** (`must refuse brand "WhatsApp"`) ; restauré → exit 0.

**Mesure** (`node l8/r.mjs`, rendu Chrome sans écran 1080×1920) : Δ luma des coins plein cadre **0,22** (0jjs et 7708) ; rapport **0,13 / 0,25** avec des patchs plus petits. Même conclusion (pas de vignette, seuil du test : 6), chiffre exact non reproduit. Inserts sur les vrais stills : `l8-0jjs-S2-apres.png`, `l8-7708-S24-apres.png`.

---

## 10. Rendus à valider à l'œil par Pulsy

Dossier `/tmp/verif-lots/rendus/` (hors dépôt, à copier avant le nettoyage de `/tmp`) :

| Lot | Images | Ce qu'il faut juger |
|---|---|---|
| 6 Couleurs B | `l6-h99-S3-avant-apres.png`, `l6-h99-S18-avant.png` / `l6-h99-S18-apres-basegrade.png` | l'étalonnage de base suffit-il ? À mon œil : un peu plus chaud et saturé, mais l'image reste dominée par le beige |
| 8 Écrans | `l8-0jjs-game-plein.png`, `l8-0jjs-S2-avant.png` → `l8-0jjs-S2-apres.png`, `l8-7708-julie-plein.png`, `l8-7708-S24-avant.png` → `l8-7708-S24-apres.png` | lisibilité, style fictif, place de la carte sur le plan. À mon œil : lisible, accents justes ; l'écran de téléphone en plein cadre est vide aux deux tiers ; sur 0jjs, les messages débordent sur le dessin du jeu |
| 7 Pieds B | `l7-h99-S8-avant-apres.png` (still du 9 déc. 00:27 contre rendu actuel, même image 190) | **ne prouve rien** : le cadrage MCU coupe les pieds. Il faut les vues rasantes du rapport (`before/after-ep77-kneeling.png`, `before/after-h99-seated.png`), absentes de cette machine |
| 1 Couleurs A | aucune | pas de rendu Modal possible ici ; les planches avant/après du rapport restent à valider |

## 11. Écarts, par gravité

**Majeur**
1. **Branche non poussée et divergente** : `pull --ff-only` échoue (devant 9, derrière 1). Les 9 commits n'existent qu'en local ; il faudra intégrer `7328d4f3` (merge ou rebase, à décider par Pulsy).
2. **Lot 1 : les projets existants ne sont pas corrigés.** La garde `point-light` ne s'applique qu'aux lampes ajoutées par `video_dress_set`. 13 lampes `point-light` à `shadow: true` restent dans les 4 épisodes mesurés (h99 4, ep-77 3, 7708 6), et rien ne garde les lampes posées en direct dans le Studio. Selon le rapport, la panne n'existe que sur macOS (ANGLE Metal).

3. **Suite CI complète non terminée** (§ 1.1) : trois échecs préexistants l'arrêtent (`verify-motion3-repair` sur un seuil de temps ; `verify-objects-metrics` et `verify-parity-matrix` sur `wind: 0.3`), puis l'exécution test par test a été arrêtée faute de mémoire. Ce ne sont pas des régressions des lots, mais la CI de la PR sera rouge tant qu'ils ne sont pas réglés.

**Moyen**
3 bis. **Chiffres du lot 4 périmés** : la mesure pied/sol du rapport (Emma −5,5 cm, Julie −7,4 → −2,2 cm) ne se reproduit plus (−6,3 / −5,5 → 0), parce que le lot 7 a changé `feet-check`. La conclusion tient, les chiffres non.
4. **Nouveau fichier de 272 lignes brutes** (`src/figure-leg-ik.js`) ; **`plan.mjs` et `mcp/video-studio.mjs` allongés** (272 → 274, 252 → 253) contre la consigne de l'audit écrans. Le cliquet CI (lignes pures) passe.
5. **Lot 4 : voie Studio non traitée** (`studio-support-gap.js`, `DECK_LIFT_M` inchangé).

**Mineur**
6. Lot 7 : « 20 alertes assis » dans le rapport = 17 assis + 3 périmés.
7. Lot 8 : valeurs par défaut de `paper` en français seul (`overlay-paper.mjs:32-33,72,84`) ; « 15 / 20 » inventé si aucune note n'est donnée.
8. Lot 8 : la précision « une carte de message n'est pas une bulle » n'est que dans `SKILL.md`.
9. Lot 6 : `occlusion` exposé côté MCP mais pas dans les outils de l'agent Studio (`bin/agent/`), qui n'ont que la variable d'environnement et `episode.occlusion`.
10. `director-gate.mjs:172` appelle `roomIssues` sans `aspect` (incohérent avec les outils check ; aucun effet mesuré sur l'épisode 16:9).
11. Lot 2 : « Decor: no void in any shot » (`manual.mjs:15`), une des causes de l'audit, est toujours là, avec un contrepoids.
12. eslint passe de 298 à 295 erreurs sans `npm run lint:update` (la règle du dépôt demande de mettre à jour le baseline quand on réduit).
13. Lot 8 : Δ luma coins 0,22 contre 0,13 dans le rapport (méthode différente, même verdict).

## 12. Non vérifié

- Mesures C\* du lot 1 sur rendu Modal T4 (S3 27,4, S18 34,2) et la sonde « panne macOS seulement » : pas d'accès Modal ni de macOS ici.
- Lot 2 : décor B resserré (40,9 m², 0,93/m²) non reconstruit.
- Lot 5 : h99 (8 → 0) non refait ; images VRoid `vis = 0` ; rendu Modal.
- Lot 6 : écarts RGB 15 → 1 après BT.709, rendu `toon` / `toonVideo`.
- Lot 7 : images rasantes avant/après ; mesures VRM détaillées par posture (tableau § 4B du rapport), hors ce que p53 vérifie.
- Lot 8 : texture 3D posée sur un objet (hors lot) ; composition avec `libass` (absent ici aussi).
- Images des rapports de lot : leurs dossiers scratch n'existent pas sur cette machine.
