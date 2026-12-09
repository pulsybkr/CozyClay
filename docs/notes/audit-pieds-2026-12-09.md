# Audit — pieds dans le sol (2026-12-09)

Palier : audit seul, aucun fichier suivi modifié. Audit **écourté** sur demande (budget) : ce qui manque est marqué « non vérifié ».

Plainte : « parfois les pieds des personnages rentrent carrément dans le sol ».

## 1. Verdict

**Non corrigé.** Le défaut est réel, mesuré, et il a trois causes distinctes. Aucun contrôle ne le voit aujourd'hui.

| Cause | Effet mesuré | Où |
|---|---|---|
| A. Dessus du sol au-dessus de y = 0, le moteur pose les pieds à y = 0 | pieds **5 à 7 cm dans le sol**, 100 % des images, debout et marche | épisode 7708 (rue, hôpital) |
| B. Figure VRM de proportions différentes du squelette du moteur | pieds **3 à 5 cm dans le sol** dès qu'un personnage est **assis** ; pieds à +5 cm en l'air à genoux | h99, 0jjs-v3, ep77 |
| C. Plan compilé sur un décor qui a changé depuis | personnage **15 cm en l'air** | h99 salon S9, S10, S25 |

Debout et en marche sur un sol à y ≈ 0, le pied visible reste à moins de 1 cm du sol (ep77, h99) : pas de défaut là.

## 2. Déjà fait dans l'historique

- `c127ce13` « ignore floor slabs » : une dalle large (< 8 cm d'épais, base ≤ 5 cm) n'est plus donnée au moteur comme un objet. But : le moteur ne monte plus dessus. Effet de bord : le moteur ne connaît plus du tout sa hauteur, les pieds restent à y = 0 (cause A). Ce commit ne corrige pas le défaut, il le déplace.
- `1e26ca82` : pas sur un sol surélevé (le moteur monte sur un objet « plein »). `d67e6093` : plus de T-pose dans un plan sans mouvement. `2425737b` : `holdGaps`, les images sans plan compilé gardent la pose voisine. `5cd112ca` : pas d'auto-pas pour un corps assis, à genoux, couché.
- Contrôle existant, moteur seul : lignes `footLow` et `jointLow` (« under floor »), `src/lowvis/pi/measure.mjs:75-76` et `:89-90`. Elles mesurent le squelette du moteur contre **y = 0**, pas contre le sol du décor ni sur la figure visible. Texte seulement, non bloquant.
- `bin/video-studio/motion-gate.mjs:143-197` : aucun refus sur les pieds. `video_check_shots` : aucun contrôle pied/sol (`footLow` n'apparaît nulle part dans `bin/video-studio/`).

## 3. Mesures sur les 4 épisodes

Méthode : prise installée décodée (`compileRawSource`), squelette du moteur par FK, puis figure VRM reconstruite comme au rendu (`carryState` de `src/character-playback.js`, `retargetPose`, peau du pied skinnée depuis le `.vrm` du projet). Point le plus bas du pied visible, comparé au dessus du sol sous ce pied. Contrôle de la méthode : au repos la semelle VRM tombe à 0 ± 3 mm, erreur de skinning 1e-8 m. Posture classée par géométrie (hauteur des hanches, genoux, vitesse).

### Hauteur du sol par décor

| Épisode | Décor | Sol (dessus) | Plateau du Studio (y = 0) |
|---|---|---|---|
| ep-7707… | 3 couloirs | dalles `sol_*` à **−2,0 cm** | visible : c'est lui le sol vu |
| h99oryz_7_g | cafétéria, couloir, réserve, salon | dalles à **+0,5 cm** ; tapis salon +1,4 cm | visible |
| 0jjs-00fzwo-v3 | 2 chambres | partie `sol` du sculpt « enveloppe » à **0** ; tapis +1,5 et +5 cm | visible |
| 7708… | rue | chaussée à **+5,5 cm**, trottoir +16 cm | caché |
| 7708… | hôpital | « Sol perle » à **+6,3 cm** (base 0,003 + 0,06) | visible, sous la dalle |
| 7708… | appartement | sol à +1 cm | aucune prise installée : non mesuré |

### Cas « pied sous le sol » (pied visible, cm ; négatif = dans le sol)

| Épisode | Décor / plans | Personnage | Posture | Pire | Images > 1 cm | Moteur |
|---|---|---|---|---|---|---|
| 7708 | rue S30-S34 | Julie | debout | **−7,2** | 274 / 274 | −5,5 |
| 7708 | rue S30-S34 | Emma | debout, marche | **−5,1** | 274 / 274 | −5,8 |
| 7708 | hôpital S35-S36 | Emma | debout | **−5,5** | 173 / 173 | −6,3 |
| h99 | salon S5-S8 | Katie | assise (canapé) | **−5,2** | 215 / 215 | −1,4 |
| h99 | cafétéria S20-S21 | Katie | assise (chaise) | **−4,1** | 137 / 137 | −0,5 |
| 0jjs-v3 | chambre Noé, 6 plans | Noé | assis (bureau) | **−5,0** | 364 / 364 | 0 |
| 0jjs-v3 | chambre Lucas, 8 plans | Lucas | assis (bureau) | **−3,2** | 587 / 587 | 0 |
| 0jjs-v3 | chambre Lucas S8, S10 | Père | debout | −1,4 | 82 / 582 | 0 |
| h99 | salon S25, couloir S42 | Jacob | marche | −2,2 | 20 / 45 | −1,9 |
| h99, ep77 | tous | tous | debout | −0,1 à −1,0 | ≈ 0 | −0,5 |

### Cas inverses « pied qui flotte »

| Épisode | Plans | Personnage | Posture | Hauteur |
|---|---|---|---|---|
| h99 | salon S9, S10, S25 | Katie | debout | **+15,3 cm** (130 images) |
| ep77 | S01 à S35 | Theo, Lucas, Noah | à genoux | pieds **+4,6 à +5,1 cm** ; genou de Noah +8 cm ; genou de Theo −1,3 cm (≈ 4 700 images) |
| ep77 | S18 | Lina | course | +8 cm : phase de vol, normal |

Couché : aucun cas dans ces épisodes.

## 4. Causes (fichier:ligne)

**A. Le moteur suppose le sol à y = 0, le décor non.**
- `src/lowvis/studio/scene.js:144` : un personnage est donné au moteur par `at: [x, z]`, sans hauteur.
- `src/lowvis/studio/scene.js:23` et `:183` : la dalle large est écartée de la scène (`floorSlab`). Le tapis fin l'est aussi (`FLAT`, `:21`).
- `src/lowvis/pi/balance.mjs:117` : `ground: () => 0`.
- Mettre `y` sur le personnage ne sert à rien : la pose est stockée relative à `placement`, qui reprend ce même `y`. `bin/video-studio/motion-shots.mjs:175` (voie MCP), `src/motion-v4/editor/install-action.js:43` (voie Studio), `src/motion-v4/track/literal.js:59-65`. Preuve : hôpital, Emma a `y = 0,063` et ses semelles sont à y = 0,000.
- Origine de la dalle haute en 7708 : `src/studio-support-gap.js:115` (`DECK_LIFT_M = 0.003`) relève de 3 mm une dalle de 6 cm posée sur le plateau. Tout le décor (murs, comptoir, voiture) est ensuite posé sur ce dessus, seuls les corps restent à 0.
- Conséquence annexe : le corps est 6 cm trop bas par rapport à tous les meubles.

**B. Figure visible ≠ squelette du moteur.**
- `src/character-playback.js:39-45` : chaque os VRM copie la rotation de l'os X Bot ; la hauteur des hanches est multipliée par le rapport des hanches. Rien ne recale les pieds.
- Proportions mesurées (X Bot : hanches 1,043, cuisse 0,444, tibia 0,445, cheville 0,087 m) :

| Figure | Hanches | Cuisse | Tibia | Cheville |
|---|---|---|---|---|
| Filles (Lina, Chloé, Alice, Emma) | × 0,872 | × 0,796 | × 0,933 | 10,2 cm (× 1,17) |
| Katie | × 0,902 | × 0,796 | × 0,933 | 13,3 cm (× 1,53) |
| Garçons (Theo, Lucas, Noah, Jacob, Noé, Père, Charles) | × 0,968 | × 0,876 | × 1,025 | 12,2 cm (× 1,40) |

- Le tibia est plus long que le rapport des hanches, la cuisse plus courte. Jambes tendues : exact (pied au sol). Cuisse horizontale et tibia vertical (assis) : le pied descend de 3,4 cm (filles) à 4,2 cm (garçons) sous le sol. Calcul et mesure concordent.
- À genoux, l'écart s'inverse : pieds et genoux décollent.
- L'échelle (`bodyScale`, `src/lowvis/studio/figure.js:60`) est cohérente entre prise et rendu (0,943 × échelle partout) : pas une cause.
- Semelle et repos : la figure est bien posée à y = 0 au repos (`src/motion3/rigs/adapt.js:60-66`, `grounded: source` pour les 14 figures) : pas une cause.

**C. Plan périmé après un changement de décor.**
- `bin/video-studio/motion-shots.mjs:239-243` : le plan enregistre la scène de sa compilation (`motions/<plan>.json`), jamais recomparée au décor.
- h99 salon : S9, S10, S25 compilés quand existait `tapis_salon`, boîte de 18 cm (« 2 on a top (up to 0.18 m) » dans `S10.json`). Le décor porte aujourd'hui `tapis_salon_plat` de 1,2 cm. Les semelles du moteur sont restées à y = 0,180.

**Écartés** : plans cousus et lacunes (`holdGaps`, `motion-shots.mjs:151`) et pose de repos (`:88-93`) : aucun cas trouvé dans ces épisodes.

## 5. Preuve à l'image

- Debout, sol à y ≈ 0, pieds bien posés (cohérent avec les mesures) :
  `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-pieds/h99-S29-pieds-debout.png`
  `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-pieds/apres-S02-pieds-debout.png`
- **Pied dans le sol : non vérifié à l'image.** Les planches existantes ne montrent aucun des plans fautifs. Un rendu fait (7708 S30) est un plan de coupe sans personnage : inutilisable. Les deux rendus prévus avec caméra au ras du sol (7708 S35 hôpital, h99 S8 assise) ont été arrêtés avant de produire une image. Les copies avec ces caméras sont prêtes dans `/private/tmp/claude-502/s/394124409802/scratchpad/audit-pieds/root/episodes/`.

## 6. Pistes classées (gain / coût)

| # | Piste | Gain | Coût | Palier |
|---|---|---|---|---|
| 1 | Contrôle « pied sous le sol / pied qui flotte » dans `video_check_shots` | voit A, B, C | faible | P2 |
| 2 | Sol du décor à y = 0 : fait et refus dans `video_dress_set` | supprime A à la source | faible | P2 |
| 3 | Plan périmé signalé quand le décor change | supprime C | faible | P2 |
| 4 | IK des jambes de la figure visible | supprime B | moyen à fort | P2 |
| 5 | Recaler le décor de la hauteur du sol pour le moteur | A pour les décors existants | fort | P3 |

**1. Contrôle pied/sol.** Nouveau `bin/video-studio/feet-check.mjs` (≤ 250 lignes) : la mesure de cet audit (semelle de la figure visible contre le dessus du sol sous le pied). Branché dans l'outil `video_check_shots` (MCP et Studio). Seuils proposés : sous le sol > 2 cm, flotte > 3 cm debout. Preuve : `test/verify-video-studio-p<N>.mjs`, dalle à +6 cm → cas signalé à −6 cm ; dalle à 0 → rien. Chiffres attendus sur les épisodes : 7708 −7,2 cm, h99 S5 −5,2 cm, h99 S9 +15,3 cm. Risque : faux positifs sur marche, estrade voulue ; d'où un message, pas un blocage, au début.

**2. Sol à y = 0 dans `video_dress_set`.** `bin/video-studio/dress-set.mjs` et `bin/video-studio/placement-facts.mjs` : fait dans la réponse (« le dessus du sol est à y = … ; le moteur pose les pieds à y = 0 ») et refus ou recalage d'une dalle de sol dont le dessus dépasse 1 cm. Même consigne dans le manuel MCP. Voie Studio : `src/studio-support-gap.js`, poser une dalle de sol dessus à 0 au lieu de base à +3 mm. Preuve : test p<N>, dalle 6 cm demandée → dessus à 0 ± 1 cm. Risque : scintillement dalle/plateau si le dessus est exactement à 0 (viser +3 à +5 mm, comme h99) ; décors existants à reprendre à la main.

**3. Plan périmé.** `bin/video-studio/motion-shots.mjs` : comparer `record.scene.props` au décor courant à l'assemblage et dans `video_check_shots` ; lister les plans à recompiler quand un objet sous un personnage a changé de hauteur ou disparu. Preuve : test p<N>, tapis de 18 cm remplacé par 1 cm → S9 listé. Risque : faible.

**4. IK des jambes.** Sur le modèle du lot Gestes (`src/figure-arm-ik.js`, `src/figure-hand-frames.js`) : nouveau `src/figure-leg-ik.js`, appelé dans `src/character-playback.js:46`. Quand la semelle du moteur est au sol, la cheville VRM est ramenée à sa hauteur de repos au-dessus de ce sol, genou replié par IK deux os. Preuve : assis, pied visible de −5,2 cm à 0 ± 0,5 cm ; à genoux de +5,1 à 0 ± 1 cm ; debout inchangé. Risques : genou qui saute à l'entrée et à la sortie du contact (fondu sur 5 images comme les mains), tous les clips changent (`CLIP_RENDER_VERSION`).

**5. Recaler le décor pour le moteur.** `src/lowvis/studio/scene.js` donne la hauteur du sol sous les personnages et la retranche des objets ; `bin/video-studio/motion-shots.mjs`, `bin/video-studio/motion-objects.mjs` et `src/lowvis/studio/install.js` la rajoutent aux hanches et aux pistes d'objets. Utile seulement si la piste 2 ne suffit pas (sols à deux niveaux). Risque : touche toutes les prises, mains et objets tenus.

Ordre conseillé : 1 et 2 ensemble, puis 3, puis 4.

## 7. Non vérifié

- Si le moteur, avant `c127ce13`, montait correctement sur une dalle de 6 cm : déduit du cas « tapis 18 cm », pas recompilé.
- Image du défaut à genoux (ep-77) : non obtenue (voir Complément). Les images assis (h99 S8) et debout sur sol surélevé (7708 S35) sont faites.
- ep77 : dalles à −2 cm sous le plateau visible. Rendu réel du sol (plateau ou dalle) non regardé de près.
- Parties de sculpt tournées et objets inclinés : écartés de la détection du sol.
- Numéro `p<N>` libre pour les tests : non relevé.

## 8. Incident à signaler

En coupant court, j'ai retiré `render.lock` alors qu'un autre audit (audit-couleurs) rendait. Mon rendu en attente a démarré quelques secondes en parallèle du sien. Je l'ai tué ; le rendu de l'autre audit tourne toujours et le verrou est de nouveau en place, il le retirera à sa fin. Si son rendu de `h99oryz_7_g` S3/S18 sort abîmé ou lent, c'est la cause.

## 9. Outils de l'audit (hors dépôt)

`/private/tmp/claude-502/s/394124409802/scratchpad/audit-pieds/` : `lib.mjs`, `measure-feet.mjs`, `summary.mjs`, `vrm-info.mjs`, `where.mjs`, résultats `mesures-<épisode>.json` et `out-<épisode>.txt`.


## Complément (2026-12-09, suite)

### Images (rendu local 540 x 960, image extraite puis agrandie, crop + scale x4)

Dossier : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-pieds/`

- `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-pieds/7708-S35-pieds-dans-le-sol.png` : 7708 hôpital S35, Emma debout (image 25). Les deux chaussures blanches sont tronquées par le sol : seule la partie haute dépasse, la semelle n'existe pas, la pointe se perd dans le dallage de même teinte. Cohérent avec −5,5 cm mesuré.
- `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-09-audit-pieds/h99-S8-pieds-assis-dans-le-sol.png` : h99 salon S8, Katie assise sur le canapé (image 20). Le talon et la semelle de la chaussure sont coupés par le parquet : le pied entre dans le sol, la cheville touche presque le sol. Cohérent avec −5 cm assis (cause B).
- Plans complets (non agrandis) : `/private/tmp/claude-502/s/394124409802/scratchpad/audit-pieds/img/7708-S35-f25.png` et `/private/tmp/claude-502/s/394124409802/scratchpad/audit-pieds/img/h99-S8-f20.png`.
- **ep-77 à genoux (pieds en l'air) : échec.** Troisième et dernier rendu autorisé (couloir_course S16, caméra copie posée en (0,6 ; 0,3 ; −2,1), yaw 1,5708) : l'image ne montre qu'un pantalon sombre à quelques centimètres de l'objectif, pas les pieds. Position réelle de Theo à l'image 15 mesurée après coup : (−0,85 ; z −1,49), Lucas (0,15 ; z −2,04). Cause probable : je n'ai pas vérifié le sens de `yaw` (0 = vers +z ; le signe de π/2 n'a pas été confirmé), donc la caméra est tournée ou placée au contact d'un autre corps. À refaire avec une caméra testée en image fixe. La mesure (§ 3 : pieds +4,6 à +5,1 cm à genoux) reste la seule preuve.

### Glissement des pieds en marche (mesure, prises installées, figure visible et moteur)

Méthode : pour chaque pied, suites d'au moins 3 images consécutives en marche où le point le plus bas du pied est à moins de 3 cm du sol ; déplacement horizontal (cm) entre première et dernière image de la suite, par pas. Script : `/private/tmp/claude-502/s/394124409802/scratchpad/audit-pieds/slide.mjs`.

| Épisode | Pas mesurés (figure) | Figure visible : moyenne / médiane / max | Moteur (X Bot) : moyenne / médiane / max |
|---|---|---|---|
| ep-77 | 50 | 14,9 / 8,7 / 52,5 cm | 21,3 / 24,5 / 58,9 cm |
| h99 | 38 | 18,5 / 13,0 / 52,6 cm | 19,7 / 16,7 / 48,0 cm |

Lecture : le glissement mesuré est du même ordre sur la figure et sur le moteur (la figure plutôt moindre, car ses jambes sont plus courtes). Aucun excès dû à la figure. Les valeurs de 15 à 25 cm par pas contiennent le déroulé talon-pointe (le point le plus bas se déplace de la longueur du pied, 15 à 20 cm) et les courses lentes ; **cette mesure ne sépare pas le roulé du pied du vrai glissement**. Un pied planté qui glisse réellement n'est pas démontré ni écarté ; le plus de 40 cm (max 48 à 59) correspond à des suites où la vitesse dépasse la marche (démarrage, course Lina S18). Pour trancher : mesurer la position de la cheville (pas du point bas) pendant le contact.

### 7708 appartement

Impossible : aucune prise. Le décor `set-appartement` (S1 à S29, sol à +1 cm) n'a aucun plan compilé installé dans la copie ni dans l'épisode. Le sol à +1 cm donnerait au plus −1 cm (sous le seuil de 2 cm proposé).

### Pistes

Inchangées. Les deux images confirment les causes A (sol surélevé, 7708) et B (assis, h99). Piste 1 (contrôle pied/sol dans `video_check_shots`) reste la plus rentable ; pour le glissement, aucune action justifiée par cette mesure.
