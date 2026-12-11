# Audit : causalité et changements d'état dans les vidéos (2026-12-11)

Audit en lecture seule, sans code. Il couvre 17 épisodes réels de `episodes/` : on écarte custom-*, vroid-e2e et vroid-spike, et pour une série de variantes on garde la plus récente.
- 0jjs-00fzwo-v3, 7708080951171026207, afno-kwxt7s, dd8f2vzcu3q, e3re6gma6ky ;
- ep-7607928841037712671, ep-7707761003336895775, ep-7708760859559955743, euhkkl4uvoa ;
- f3e2vf9cr8m-v3, fbi-found-me, h99oryz_7_g, kwo-nz66ynq ;
- speed-pari, ujwhn9ajzkk, vs3gvytwbbo, xnlyioidv-e.

Méthode :
- On a lu, pour chaque épisode, le script, les plans, les sous-titres, les specs de mouvement, le décor de chaque plan, les calques, les particules, les fx et le journal :
  - `episode.json` ;
  - `timeline.json` (shots, segments, overlays, particles, fx) ;
  - `motions/<plan>.json` (`spec`, `scene.props`) ;
  - `log/journal.jsonl` ;
  - `project.cclayproject` ;
  - `cast/cast.json`.
- Deux épisodes seulement ont encore une vidéo finale : `dd8f2vzcu3q` et `speed-pari`. On en a extrait les images avec ffmpeg, hors dépôt, dans `/private/tmp/claude-502/s/394124409802/scratchpad/causalite/frames/`. Les 15 autres n'ont que leur `out/clips/manifest.json` : on juge sur les fichiers.
- Deux épisodes n'ont pas de spec lisible :
  - `afno-kwxt7s` vient de l'ancien pipeline, qui ne garde que les pistes compilées. On y a mesuré la géométrie des `clip.json` : la distance entre la main et l'objet.
  - `7708080951171026207` n'a jamais été animé. On le juge sur le plan seul.
- Le code a été cherché avec ast-grep. `rg` n'a servi que pour des chaînes exactes, comme `"confetti"` et `decal`.

Vocabulaire :
- **Prop** : un objet du décor.
- **Spec** : ce que le rédacteur de mouvement écrit pour un plan (verbes `pose`, `hold`, `place`, `hide`…).
- **Calque** : un élément 2D posé sur l'image au montage (`overlays`).
- **Fx** : un effet d'image au montage (impact, flash, shake…).
- **Plaque visage** : les calques d'expression du VRM (rougeur, larmes, sueur), pilotés par `shots[].faces`.

---

## 0. Synthèse

**199 moments** de l'histoire impliquent une cause et son effet, un changement d'état d'un objet ou un changement d'état d'un personnage.

Ce qui a été montré (un moment peut cumuler plusieurs formes) :

| Forme | Moments | Part |
|---|---|---|
| Geste dans le vide | 70 | 35 % |
| Calque ou fx | 43 | 22 % |
| Insert ou broll statique | 33 | 17 % |
| Rien | 30 | 15 % |
| Particule | 23 | 12 % |
| Remplissage | 1 | — |
| Réellement montré, en tout ou en partie | 48 | 24 % |

Ce qui est bien couvert : les **visages**. Rougeur, larmes, sueur et mine sombre sont des plaques VRM réellement posées (blush ×34, crying ×19, sweat_drop ×56, gloom ×36).

Six constats sortent de l'audit.

1. **Le moteur sait déjà beaucoup plus que ce que les agents utilisent.** Les verbes d'objet `tip`, `launch`, `ride {joint}`, `show` et `hide`, ainsi que `appears` et `gone` dans le plan, existent tous. Leur usage :
   - `tip` : 0 ;
   - `launch` d'objet : 1 épisode (kwo) ;
   - `appears` / `gone` : 2 plans sur 468 ;
   - `show` / `hide` : presque uniquement sur des émetteurs de particules ;
   - `hold` : 33 fois seulement, dans 7 épisodes. Des épisodes entiers n'ont aucun objet tenu (afno, vs3gvytwbbo, ep-76079…, e3re6gma6ky, f3e2…).
2. **L'état « après » est posé dès l'habillage.** Il est donc visible avant sa cause :
   - afno : mousse dans le labo dès S21, flaque de café avant le choc, néons allumés avant de « s'allumer » ;
   - h99oryz_7_g : serrure déjà cassée, casier ouvert, gobelet renversé dès S1 ;
   - vs3gvytwbbo : neige au sol dès l'arrivée de la tempête ;
   - ep-76079… : couteau et gyrophares déjà là.
3. **Les consignes poussent au geste.** Le manuel demande « one visible physical action… a verb with a hand, an object or a direction » (`bin/video-studio/manual.mjs:31`). Il demande aussi de remplacer ce que le moteur ne sait pas faire par « the nearest one it can play (an open hand or a point) » (`manual.mjs:37`). Aucune consigne ne parle d'état avant/après, d'objet qui change, ni de laisser une trace.
4. **La continuité des objets n'est pas tenue d'un plan à l'autre :**
   - la ventouse posée en S12 revient au sol à partir de S13 (plombier) ;
   - le sac reposé après S24 (plombier) ;
   - le sac de speed-pari n'est attaché qu'en S7, et en S9 il flotte à côté de Nendi (vu à l'image) ;
   - la montre de dd8f2vzcu3q ne quitte jamais la table : l'insert S18 « vide ses poches » la montre posée seule (vu à l'image).
5. **Les vraies lacunes du moteur :**
   - tenue par plan : une seule tenue VRM par personnage et par épisode ;
   - décalques : flaque, tache, trace, écriture ;
   - liquide qui coule ;
   - écran 3D dont le contenu change ;
   - matériau ou intensité dans le temps : la piste `lvl` existe, mais pas dans le moteur lowvis ;
   - entraîner un autre corps.
6. **Les deux exemples de Pulsy :**
   - **afno** : la tenue en papier n'existe jamais. Camille garde l'uniforme de son VRM unique, du flash-back à la fin (14 plans de la séquence).
   - **euhkkl4uvoa** : le « 9 » en papier n'est jamais sur Brock. Les 9 restent sur le bureau, et les deux déchirures sont deux bursts de particules.
   - **Plombier** : il s'en sort mieux. La ventouse est tenue puis posée, et les visages sont justes. Mais le costume et la cravate n'existent pas (« je desserre sa cravate » = mains tendues dans le vide), et l'égout qui déborde n'est qu'une particule de vapeur.

---

## 1. Tableaux par épisode

Légende de « Ce qui a été montré » :

| Forme | Sens |
|---|---|
| MONTRÉ | Mis en scène pour de vrai |
| GESTE | Geste ou pantomime dans le vide |
| PARTICULE | Une particule à la place de l'effet |
| INSERT | Gros plan ou broll statique, sans le changement |
| CALQUE | Calque ou fx d'image à la place |
| REMPLISSAGE | Plan sans rapport |
| RIEN | Aucun plan dédié |

Les chemins sont relatifs à `episodes/<slug>/`. `tl` = `timeline.json`, `mo/Sx` = `motions/Sx.json`, `proj` = `project.cclayproject`, `ep.json` = `episode.json`, `jrnl` = `log/journal.jsonl`.

Pour 0jjs et kwo, la spec se lit dans `project.cclayproject scenes[set-*].stage.characters[0].motionTake.spec.lowvis.spec`. Le rapport du moteur est dans `.lowvis.left`.

Tags de la dernière colonne :

| Tag | Ce qui manque |
|---|---|
| PROP_VIS | Faire apparaître ou disparaître un objet à un moment donné |
| PROP_SWAP | Remplacer un objet par sa version « après » |
| PROP_ANIM | Un objet qui bouge : tombe, roule, bascule, porte qui s'ouvre |
| FLUIDE | Un liquide qui coule, déborde, éclabousse |
| DECAL | Flaque, tache, trace, écriture |
| MAT_T | Une couleur ou une lumière qui change dans le temps |
| CASSE | Un objet qui se brise ou se déchire |
| TENUE_PLAN | Une tenue différente selon le plan |
| TENUE_IN | Mettre, enlever ou déchirer un vêtement pendant le plan |
| ETAT_PERSO | Mouillé, sale, blessé, pâle… |
| CONTACT | Un contact physique entre deux personnages |
| ECRAN | Le contenu d'un écran qui change |
| CONSIGNE | Le moteur le permettait déjà |

### ep-7708760859559955743 — Mon père plombier débarque en classe avec sa ventouse

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S01 0–0.958 · S08 8.333–9.875 · S09 9.875–11.167 | c (accessoire central) | Papa arrive « ventouse à la main » | MONTRÉ : la ventouse est tenue main droite | `mo/S01`, `mo/S08`, `mo/S09` `spec.papa` : `hold{prop:ventouse, hand:R}` | — |
| 2 | S04–S06 (2.542–6.375) vs S08+ (8.333→) | c | La veille, Papa est en tenue de tous les jours. Le lendemain, il vient « en costume, cravate rouge » | RIEN : un seul VRM pour Papa, la même tenue dans les 3 sets. Que `tops-n00-142` soit un costume avec cravate rouge reste à vérifier (pas de catalogue dans le dépôt, aucun prop cravate) | `cast/cast.json` `members.papa.recipe.outfit` = `{tops-n00-142, bottoms-n00-003, shoes-n00-101}` ; `jrnl` `video_dress_set` : pas de prop cravate | TENUE_PLAN |
| 3 | S05 4.833–5.708 | a | Ellie pose sa fourchette | MONTRÉ : `hold` puis `place` sur l'assiette à la frame 7 | `mo/S05` `spec.ellie` : `hold{fourchette}` ; `7:place{at:[0.52,0.77,0.47]}` | — |
| 4 | S12 13.208–14.542 | a/b | Il pose sa ventouse « comme un trophée » sur le bureau | MONTRÉ : marche puis `place` sur le bureau à la frame 12 | `mo/S12` `spec.papa` : `12:place{prop:ventouse, at:[0.98,1.09,-2.22]}` | — |
| 5 | S13→S34 (14.542–53.708) | b | La ventouse reste dressée sur le bureau jusqu'à la sonnerie | RIEN, continuité cassée : dès S13 la ventouse revient à sa position d'habillage au sol, et aucun plan ne la replace. Elle est déjà au sol dans la classe en S07 (6.375 s), avant l'arrivée de Papa (cadrage à vérifier) | `mo/S13`, `mo/S20`, `mo/S34`, `mo/S07` `scene.props` : `ventouse at [0.95,0.31,-1.95]` ; `proj` `mesh-9 ventouse y=0`. Pour comparer : `chaise_ellie` est bien reposée à chaque plan avec `move{over:0}` | CONSIGNE · AUTRE:état persistant entre plans |
| 6 | S16 18–18.917 | c | « J'ai le visage en feu » | MONTRÉ (expression) et CALQUE : `shy+blush > nervous+blush`, jauge GÊNE, flash orangé | `ep.json` `shots[S16].faces` ; `tl.overlays` ov01 (18.083–20.083) ; `tl.fx` fx07 flash #ff6a4d 18.708 | — |
| 7 | S18 20.708–23.125 | a/b (évoqué) | « Quand un égout déborde, l'odeur vous frappe… » | PARTICULE : vapeur `steam` sur Papa et zoom_punch. Pas d'égout ni de débordement | `tl.shots[S18].effects` pt01 steam (startFrame 10, 40 f) ; `tl.fx` fx08 20.792 | FLUIDE · AUTRE:plan imaginé (cutaway) |
| 8 | S23 29.417–31.417 · S24 31.417–33.208 | c | « Les yeux me brûlent, à une seconde de pleurer » | MONTRÉ (expression) : `sad > crying`, puis `crying` | `ep.json` `shots[S23].faces`, `shots[S24].faces` | — |
| 9 | S24 31.417–33.208 | a | Ellie attrape son sac et repousse sa chaise d'un coup | MONTRÉ : `hold sac` à la frame 2, `stand`, `chaise_ellie move` à la frame 12 avec `ease:out` | `mo/S24` `spec.char_a`, `spec.chaise_ellie` | — |
| 10 | S25→S33 (33.208–51.625) | b | Ellie reste debout, le sac à la main | RIEN : aucun `hold` après S24, le sac retourne au sol. S34 fait un `release{sac}` sans `hold` préalable | `mo/S25`, `mo/S30` `scene.props` : `sac at [-0.3,0.23,1.15]` ; `mo/S34` `spec.char_a` : `0:release{sac}` | CONSIGNE |
| 11 | S27 36.917–39.958 | a/b (évoqué) | « J'ai débouché tes toilettes trois fois » | CALQUE : flottant « x3 » rouge et un impact. Aucune image de toilettes | `tl.overlays` ov02 (39–40.417) ; `tl.fx` fx14 39.0 | AUTRE:plan imaginé (set toilettes) |
| 12 | S28 39.958–42.208 | c (explicite) | « Brinley devient toute blanche » | CALQUE partiel : étalonnage `cold`, expression `shocked > gloom` (lignes sombres). La peau ne pâlit pas | `ep.json` `shots[S28].faces` ; `tl.grades` gr05 cold f959–1013 | ETAT_PERSO · MAT_T |
| 13 | S30 43.833–46.042 | a | Brinley bondit de sa chaise | MONTRÉ : `stand` et `chaise_brinley move` (reprise ensuite avec `move{over:0}` en S31→S35) | `mo/S30` `spec.brinley`, `spec.chaise_brinley` | — |
| 14 | S32 48.708–50.417 | a | « Son voisin recule son bureau » | GESTE : main gauche de Théo posée sur `table_r2_d`, la table ne bouge pas (aucune clé `move` ou `push`) | `mo/S32` `spec.theo` : `pose{L:{on:table_r2_d}}`, `R:fist` ; aucune entrée `table_r2_d` dans `spec` | CONSIGNE |
| 15 | S35 53.708–56.417 | a/c | « C'est moi qui porte sa ventouse » | MONTRÉ : `hold` main droite et marche. La prise sur le bureau n'est pas montrée (`hold over:0`, la ventouse apparaît directement en main) | `mo/S35` `spec.char_a` : `0:hold{ventouse, over:0}` | — |
| 16 | S36 56.417–57.917 | c | « Je desserre sa cravate » | GESTE : mains ouvertes tendues vers Papa. Aucune cravate modélisée (à vérifier), aucun changement de tenue | `mo/S36` `spec.ellie` : `2:pose{hand:{L:open,R:open}}` ; `cast/cast.json` (aucun accessoire) | TENUE_IN · CONTACT |

Constat : épisode correct sur les objets tenus (`hold`, `place`, `move` des chaises) et sur les visages, grâce aux plaques blush et tears. Les manques :
- Les états ne persistent pas d'un plan à l'autre (ventouse au sol après S12, sac lâché après S24).
- Le costume et la cravate n'existent ni comme tenue propre au plan ni comme geste réel.
- Les deux évocations, l'égout qui déborde et les toilettes, sont réduites à une particule et à un calque.

### afno-kwxt7s — Ma tenue en papier craque devant tout le lycée

Preuves communes :
- **[CAST]** `cast/cast.json members.Camille` : un seul fichier `cast/camille.vrm`, une seule `recipe.outfit` (`tops clothing-tops-n00-023`, `bottoms clothing-bottoms-n00-initial_030`). Il n'y a pas de tenue en papier, ni de pull taché, ni de tenue de rechange.
- **[DÉCOR]** Décor fixe par set : `project.cclayproject scenes[set-*].objects`.
- **[CLIP]** `motions/<S>/clip.json` : `props` toujours statiques, aucun prop tenu.

Séquence de la tenue en papier, plan par plan (S01–S24) :

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S01 · 0–1.83 | c | Camille au couloir, la tenue en papier « commence à craquer », élèves qui la fixent | RIEN pour la tenue : uniforme du VRM unique, aucun objet papier dans le couloir. GESTE : bras rapprochés (main à ≥ 0,29 m de Spine2, mesuré) | [CAST] ; `scenes[set-couloir].objects` (aucune fiche ni papier) ; `motions/S01/clip.json` ; `fx01 crash_zoom` 0 s | TENUE_PLAN, CASSE |
| 2 | S02 · 1.83–4.25 | c | Gros plan sur les feuilles qui craquent, bras plaqués sur les côtes | GESTE + CALQUE : bras rapprochés dans le vide, `fx02 impact` à 2.54 s, visage `shocked+sweat_drop`. Pas de feuilles ni de déchirure | `timeline.json shots[S02].faces` ; `FX fx02` ; `motions/S02/clip.json` (main ≥ 0,29 m du thorax, aucun prop papier) | TENUE_PLAN, CASSE, TENUE_IN |
| 3 | S03 · 4.25–6.71 | c | Plan large : elle se recroqueville, la tenue de papier visible | GESTE (même pose) ; tenue = uniforme | `motions/S03/clip.json` ; [CAST] | TENUE_PLAN |
| 4 | S04 · 6.71–9.58 | c | Flash-back : « uniforme nickel », le contraste avec le papier | CALQUE : `ov01 title` « MA TENUE EN PAPIER », `ov02 chip` « 10 MIN PLUS TÔT », étalonnage `gr01 flashback`. Même tenue qu'en S01, donc aucun contraste | `OVERLAYS ov01/ov02` ; `GRADES gr01` ; [CAST] | TENUE_PLAN |
| 5 | S08 · 16.21–17.79 | a | Théo bouscule Camille et renverse son café glacé sur son pull | GESTE + CALQUE : Théo marche (hanches (1.07,−0.58)→(0.39,0.09)), mains à ≥ 0,62 m du corps de Camille (pas de contact). Gobelet non tenu, posé au sol dès l'image 0 (main de Théo à ≥ 0,75 m). `fx03 impact` 17.08 s | `motions/S08/clip.json` (calcul main→corps, main→`Gobelet_de_caf_glac_renvers`) ; `FX fx03` | CONSIGNE (hold gobelet), CONTACT, FLUIDE, PROP_ANIM |
| 6 | S08B · 17.79–19.25 | b | Gobelet renversé, café répandu | INSERT : gobelet et `Flaque de café glacé au sol` statiques, **déjà présents en S08 image 0, avant le choc** | `timeline.json shots[S08B]` kind insert ; `scenes[set-vestiaire].objects` (Gobelet…, Flaque…) ; `motions/S08/clip.json props` | PROP_VIS, DECAL |
| 7 | S08→S11 · 16.21–26.46 | c | Pull taché ou mouillé, la raison de courir se changer | RIEN : même tenue, aucune tache | [CAST] | ETAT_PERSO, DECAL, TENUE_PLAN |
| 8 | S09–S10 · 19.25–24.21 | b | Elle court au casier, l'ouvre : affaires « évaporées » | S09 MONTRÉ pour la course (hanches (−0.79,0.43)→(−0.4,−1.11)). S10 INSERT : casier ouvert vide statique, déjà ouvert dès S08. Pas d'ouverture | `motions/S09/clip.json` ; `shots[S10]` insert ; `scenes[set-vestiaire].objects` « Casier ouvert vide du vestiaire » | PROP_ANIM |
| 9 | S12 · 26.46–28.92 | a/b | Vide son sac sur le banc, attrape le ruban adhésif | GESTE : sac déjà ouvert et fiches déjà étalées dès S08 ; main à ≥ 0,67 m du sac et ≥ 1,09 m du ruban ; rien n'est tenu | `motions/S12/clip.json` (calcul main→`Sac_de_Camille…`, →`Rouleau_de_ruban…`) ; `motions/S08/clip.json props` | CONSIGNE, PROP_SWAP (sac plein→vidé), PROP_VIS |
| 10 | S13 · 28.92–31.96 | c | « Assemblé mes fiches une par une autour de ma taille » | INSERT : fiches et scotch statiques sur le banc | `shots[S13]` insert, focus « fiches de révision et rouleau de scotch » | TENUE_IN |
| 11 | S14 · 31.96–34.17 | c | Elle scotche les fiches autour de sa taille | GESTE : mains à ≥ 1,05 m des fiches, qui restent sur le banc ; la tenue ne change pas | `motions/S14/clip.json` (main→`Fiches_de_r_vision_tal_es…`) ; [CAST] | TENUE_IN, PROP_VIS |
| 12 | S15 · 34.17–35.88 | c | Elle ajuste fièrement sa tenue en papier devant le miroir | GESTE : uniforme ; fiches toujours sur le banc | `motions/S15/clip.json props` (fiches présentes) ; [CAST] | TENUE_PLAN |
| 13 | S16–S18 · 35.88–43.04 | c | Lucas ricane devant « mon bricolage en carton », Camille protège ses fiches | RIEN (pas de tenue en papier) ; GESTE S18 (bras rapprochés, ≥ 0,27 m) ; `fx05 zoom_punch` 38.67 s | `motions/S18/clip.json` ; [CAST] ; `FX fx05` | TENUE_PLAN |
| 14 | S24 · 53.04–54.67 | c | Lucas pointe « mes feuilles scotchées » | GESTE : il pointe des feuilles qui n'existent pas | `shots[S24].action` ; [CAST] | TENUE_PLAN |

Suite de l'épisode :

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 15 | S26–S28 · 56.58–62.58 | a | Elle saisit la fiole et verse le double de réactif bleu dans le bécher | GESTE : main à ≥ 0,70 m du portoir et ≥ 0,86 m du bécher, rien n'est tenu ni versé. S27 INSERT : bécher statique | `motions/S26/clip.json`, `motions/S28/clip.json` (main→`Portoir…`, →`B_cher…`) ; `shots[S27]` insert | CONSIGNE (hold fiole), FLUIDE |
| 16 | S29 · 62.58–64.50 | a/b | La mousse déborde d'un coup | PARTICULE + CALQUE : `pt01 burst`, `pt02 steam`, `fx06 impact` 63.25 s, `fx07 shake` 64.29 s. La « mousse » est une sphère statique (`Mousse_bleue_d_bordant_du_b_cher`, glow) **présente dans tous les plans du labo, de S21 (avant le versement) à S45 (après le ménage)** | `PARTICLES pt01/pt02` ; `motions/S21…S44/clip.json props` ; `scenes[set-labo].objects` « Mousse bleue débordant du bécher » | FLUIDE, PROP_VIS, PROP_SWAP |
| 17 | S30 · 64.50–66.21 | b | La mousse inonde la table | PARTICULE `pt03 steam` ; la table reste sèche | `PARTICLES pt03` ; `motions/S30/clip.json props` (aucun objet ajouté) | FLUIDE, DECAL |
| 18 | S32–S32B · 68.21–70.50 | a/b | Elle frotte le sol à toute vitesse avec le balai (sol sale → propre) | GESTE : hanches de Camille fixes (−0.64,0.84) ; balai statique contre le mur, à 3,44 m de ses mains ; pas de mousse au sol | `motions/S32/clip.json`, `motions/S32B/clip.json` (main→`Balai_de_m_nage_laboratoire`) | CONSIGNE (hold balai), DECAL |
| 19 | S35–S35B · 75.08–78.13 | a | Lucas attrape son poignet et la tire derrière l'armoire | GESTE : les deux hanches restent fixes à la paillasse (armoire à x 4.45). Main de Lucas à ≥ 0,87 m du corps de Camille. Le contrôle `reach:lucas:0` montre un geste vers une cible, pas un contact | `motions/S35/clip.json`, `motions/S35B/clip.json` (hanches, main→corps ; `stats.checks`) | CONTACT, AUTRE: personnage entraîné par l'autre |
| 20 | S37 · 80.92–83.54 | a | Il l'embrasse | PARTICULE + CALQUE : `pt04 magic`, `fx08 speed_ramp`. Les têtes restent à ≥ 1,25 m l'une de l'autre | `motions/S37/clip.json` (distance tête-tête) ; `PARTICLES pt04` ; `FX fx08` | CONTACT |
| 21 | S40–S41 · 88.58–96.00 | a/b | Ménage fini, Lucas range son balai ; salle propre | GESTE : balai statique à ≥ 2,48 m des mains de Lucas ; la sphère de mousse est toujours sur la paillasse | `motions/S40/clip.json`, `motions/S41/clip.json` ; `props` Mousse… présente | CONSIGNE, PROP_VIS |
| 22 | S49 · 113.88–116.04 | b | Les néons s'allument d'un coup | PARTICULE + CALQUE : `pt05 sparks`, `fx10 flash` 113.96 s, `tr08 flash`. Les néons (glow 3.2, lumières 5.8 et 4.8) sont **allumés à intensité fixe dès S46** (« pénombre ») | `scenes[set-gymnase].objects` « Barre néon… » glow, « Néon brutal… » light.intensity ; `PARTICLES pt05` | MAT_T |
| 23 | S50/S53 · 116.04–125.46 | b | Salle saccagée autour d'elle | MONTRÉ : tapis et cartons renversés déjà en place (cohérent : le piège était tendu avant). S53 INSERT | `scenes[set-gymnase].objects` « Tapis de sport renversé », « Carton renversé… » | — |
| 24 | S59 · 141.33–144.67 | a/b | Le proviseur referme le dossier d'un coup sec | GESTE + CALQUE : `reach:moreau:1`, main à ≥ 0,96 m de la « Chemise rouge dossier de bourse », dossier statique ; `fx13 impact` 142.04 s | `motions/S59/clip.json` (stats.checks, main→`Chemise…`) ; `FX fx13` | PROP_ANIM, PROP_SWAP |
| 25 | S65–S66 · 157.33–162.04 | a | Elle se lève, sort en claquant la porte | MONTRÉ pour le lever (hanches (−0.5,1.49)→(−1.11,2.19)). CALQUE pour la porte : « Porte bureau du proviseur » statique, `fx16 impact` 161.17 s, `tr10 smash_zoom` | `motions/S65/clip.json`, `motions/S66/clip.json` ; `FX fx16` | PROP_ANIM |
| 26 | S79 · 196.92–199.58 | b | Son téléphone vibre : convocation à 8 h | CALQUE : `ov06 toast` « 08:00 · CONVOCATION », `fx20 shake`. Aucun téléphone dans le set couloir | `OVERLAYS ov06` ; `scenes[set-couloir].objects` (pas de téléphone) | CONSIGNE, PROP_VIS, ECRAN |
| 27 | S82 · 206.54–209.42 | a | Elle pousse la porte du bureau | GESTE/RIEN : elle marche dans le bureau (hanches (−0.51,1.48)→(0.1,0.99)), « Porte du bureau du proviseur » statique | `motions/S82/clip.json` ; `scenes[set-bureau].objects` | PROP_ANIM |
| 28 | S87 · 221.83–224.63 | a | Il pose mon dossier sur le bois, la bourse est rétablie | GESTE + CALQUE : main à ≥ 0,85 m du dossier, qui ne bouge pas ; `ov07 tag` « BOURSE RÉTABLIE » | `motions/S87/clip.json` ; `OVERLAYS ov07` | CONSIGNE (hold/place) |
| 29 | S89–S90 · 226.42–232.38 | a | Lucas charge sa valise devant le portail | RIEN/INSERT : Lucas immobile en S89 (hanches fixes (0.89,−0.79)), valise au sol à 2,9 m de ses mains. S90 INSERT valise et berline | `motions/S89/clip.json` ; `shots[S90]` insert | CONSIGNE (hold/place), PROP_ANIM |
| 30 | S93 · 238.13–240.46 | c (objet porté) | Elle serre sa pochette de cours contre elle (image de fin) | RIEN : pas de pochette dans le set cour | `scenes[set-cour].objects` | CONSIGNE, PROP_VIS |
| 31 | S95 · 242.04–244.54 | a/b | Lucas monte dans la voiture (il disparaît) | GESTE partiel : il marche vers la berline (hanches (0.9,−0.78)→(2.21,−2.49), voiture à x 5.4) mais n'y monte pas et reste visible ; `pt07 dust` | `motions/S95/clip.json` ; `scenes[set-cour].objects` « Berline noire… » pos | PROP_VIS, PROP_ANIM |
| 32 | S16→S78 · 35.9–196.9 | c | Tenue en papier portée jusqu'au soir (labo S34 : « me filmer dans ma tenue de papier ») ; lendemain S79+ : tenue normale (à vérifier : le texte ne le dit pas) | RIEN : une seule tenue sur tout l'épisode | [CAST] | TENUE_PLAN |

**Constat** : le ressort de tout l'épisode, la tenue en papier, n'existe jamais : Camille porte du début à la fin l'uniforme de son VRM unique, et les plans 1 à 14 jouent la tenue par des bras rapprochés, des inserts sur le banc et des calques. Aucun objet n'est jamais tenu ni déplacé : café, ruban, fiole, balai, dossier, valise et téléphone sont tous mimés à 0,7–3,4 m de l'objet. Les états finaux sont posés dès le premier plan du set : mousse dans le labo dès S21, flaque et gobelet avant le choc, néons allumés avant de « s'allumer ».

### euhkkl4uvoa — Son maillot NFL en papier se déchire avant la photo

Toute la séquence du maillot est documentée plan par plan (S1 à S8), puis la fin.

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S1 · 0–2.21 | a + c | Le maillot en papier se déchire : un « 9 » se détache du t-shirt. | PARTICULE + CALQUE : fx_burst_cour visible de f24 à f36, plus shake et flash à 1,21 s. Aucun numéro en papier sur Brock : le décor cour ne contient aucun prop « 9 ». Brock porte ses mains ouvertes vers la poitrine. | `motions/S1.json spec.fx_burst_cour` et `scene.props` ; `fx02`, `fx03` | CASSE, TENUE_IN, DECAL |
| 2 | S2 · 2.21–4.46 | c | Toute la classe porte un vrai maillot JJ Watt, sauf Brock (t-shirt bleu uni). | À vérifier (pas de vidéo) : camarades en top n00-002 teinté rouge (#d43b3b, #cf3838), sans numéro 99. Brock en top n00-003 teinté bleu (#2f6fd6). | `cast/cast.json` (outfit) ; `motions/S2.json scene.characters` (tint) | TENUE_PLAN, DECAL |
| 3 | S3 · 4.46–5.75 | a | Il prend un simple t-shirt bleu. | Mauvais objet : hold R de `feuille_papier`. `T_shirt_bleu_plie` reste sur le bureau. | `motions/S3.json spec.char_a`, `scene.props T_shirt_bleu_plie` | CONSIGNE |
| 4 | S4 · 5.75–7.25 | a + b | Papier blanc, il dessine deux grands 9 et les découpe. | INSERT + CALQUE : insert statique du bureau (papier, feutre, ciseaux, t-shirt plié). `Chiffre_neuf_gauche/droit` sont déjà découpés sur la feuille dès S3. Tag « MAILLOT #99 FAIT MAIN ». | `shots[S4]` (kind insert) ; `overlays[ov01]` ; `motions/S3.json scene.props` | PROP_SWAP, PROP_VIS |
| 5 | S5 · 7.25–8.71 | a + c | Il épingle les 9 sur son torse, t-shirt bleu enfilé. | GESTE + PARTICULE : hold both de la feuille plaquée contre la poitrine, et magic (fx_magic_chambre, f10–34). Les 9 ne sont jamais attachés. Le t-shirt n'est jamais enfilé : tenue unique, top n00-003. | `motions/S5.json spec` ; `cast/cast.json` | TENUE_IN, DECAL, CONSIGNE (ride des `Chiffre_neuf_*` sur le buste) |
| 6 | S6 · 8.71–10.79 | a + c | Au moment de la photo, un des 9 craque à l'épingle. | PARTICULE + CALQUE : fx_burst_cour (f18–28), impact et glitch à 10,13 s. Brock serre les poings sur la poitrine. Aucun numéro qui pend ou qui tombe. | `motions/S6.json spec` ; `fx05`, `fx06` | CASSE, PROP_ANIM, TENUE_IN |
| 7 | S7 · 10.79–11.83 | c (continuité) | Brock se cache au dernier rang avec son maillot déchiré. | RIEN pour l'état : il marche vers le fond, t-shirt sans numéro, identique à S2. | `motions/S7.json spec.char_a` | TENUE_PLAN |
| 8 | S8 · 11.83–13.08 | a | La prof le ramène au milieu (main sur l'épaule). | GESTE : deux walk parallèles, mains ouvertes, aucun contact. | `motions/S8.json spec` | CONTACT |
| 9 | G1 · 13.08–16.0 | b | Elle poste la photo, tague Watt, Watt répond. | CALQUE : écran plein (ov02, screen phone thread). Aucun plan 3D. | `overlays[ov02]` | ECRAN |
| 10 | S10 · 17.75–19.96 | a + b | La porte de la classe s'ouvre d'un coup et Watt entre. | GESTE + PARTICULE : `Porte_classe` statique, aucune animation. Watt démarre déjà dans la salle (1.18,-1.35), près de la porte (1.88,-2.58), et marche. Magic à f24–48. | `motions/S10.json scene.props Porte_classe`, `scene.characters char_watt`, `spec.fx_magic_classe` | PROP_ANIM |
| 11 | S12 · 20.88–23.79 | a | Watt donne deux vrais maillots à Brock. | MONTRÉ en partie : Watt fait un hold both de `maillot_cadeau` et marche. Brock tend les mains (poses) sans jamais prendre le maillot (aucun hold char_a). Un seul maillot pour « deux ». Confetti et magic. | `motions/S12.json spec` | CONTACT, PROP_VIS |

Constat : le maillot en papier n'existe jamais sur le corps de Brock. Les 9 restent sur le bureau, le t-shirt bleu n'est jamais enfilé. La déchirure, cœur de l'épisode, n'est portée que par deux bursts de particules et des fx d'image.

### dd8f2vzcu3q — Mon ex piège mon copain pour l'envoyer en prison

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S1 · 0–2.21 | a (implicite) | Jacob a la montre : objet du piège. | MONTRÉ dans la spec (hold R montre_or f7), mais la montre n'apparaît pas à l'image. À 0,1, 0,6 et 1,9 s : visage et buste, mains hors cadre. | `motions/S1.json spec.jacob` ; `frames/dd8f2vzcu3q/S1_0.1/0.6/1.9.jpg` | CONSIGNE (cadrage sur la main) |
| 2 | S3 · 4.42–6.63 | a | Jacob recrute Ricky : il remet le dossier d'embauche au père. | MONTRÉ en partie : hold R dossier f12, release f44. À 1,9 s, Jacob tient le dossier jaune. Le père ne le prend jamais. | `motions/S3.json spec.jacob/pere` ; `S3_0.4.jpg`, `S3_1.9.jpg` | CONTACT |
| 3 | S10 · 19.75–21.46 | a | Le père « l'envoie nettoyer » : Ricky nettoie (balai, plateau, chariot). | RIEN : aucun plan de nettoyage. S10 : bras du père tendu, mains vides (1,3 s). En S14, Ricky ne tient rien alors que `chariot_service` est dans le couloir. | `motions/S10.json spec` ; `motions/S14.json spec.ricky` ; `S10_1.3.jpg` | CONSIGNE, PROP_VIS |
| 4 | S15 · 31.46–33.83 | b | Les musiciens annulent : l'estrade est vide. | CALQUE : toast « Les musiciens annulent ! » (31,54–32,96). Aucun musicien dans le décor, ni avant ni après. | `timeline.json overlays[ov02]` | PROP_VIS |
| 5 | S15 · 31.46–33.83 | a | Ricky prend la guitare et la tient sur le torse. | MONTRÉ en partie : hold R guitare_scene, `at` [0,0.38,0.04], sur 8 images. À 0,4 s, la guitare pend le long de la jambe. À 2,1 s, elle n'est plus dans le cadre : bras écartés, mains vides. | `motions/S15.json spec.ricky` ; `S15_0.4.jpg`, `S15_2.1.jpg` | CONSIGNE |
| 6 | S16 · 33.83–35.92 | a | Ricky joue (il gratte) et tout le monde hallucine. | GESTE + PARTICULE : à 1,0 s, guitare debout devant lui tenue par le manche, main basse, bras gauche écarté, aucun grattage. Particules magic sur sa tête (pt01). | `motions/S16.json spec.ricky` (poses de regard seulement) ; `shots[S16].effects` ; `S16_1.0.jpg` | AUTRE:cycle « jouer d'un instrument », CONSIGNE |
| 7 | S17 · 35.92–38.96 | c + b | La montre du maire disparaît : poignet nu. | GESTE + CALQUE : le maire pointe (L open, R point). À 0,6 et 2,4 s : gros plan visage, avant-bras en amorce, aucun poignet visible. Tag « MONTRE DU PRÉSIDENT » (ov03). La montre_or reste posée au même endroit [-1.52,1.168,0.95] en S1, S7, S16, S17, S18 et S19 : jamais au poignet, jamais disparue. | `motions/S17.json spec.maire` ; `scene.props montre_or` de S7/S17/S19 ; `overlays[ov03]` ; `S17_0.6.jpg`, `S17_2.4.jpg` | CONSIGNE (ride de la montre sur le poignet, puis hide), PROP_VIS |
| 8 | S18 · 38.96–40.17 | a + b | On force Ricky à vider ses poches : la montre sort de sa poche. | INSERT : montre seule, debout sur une surface grise, à sa place habituelle, guitare en fond. Ni Ricky, ni poche, ni main (0,3 et 1,0 s). Dans le final, l'insert tombe sur « disparaît! ». | `motions/S18.json spec.montre_or` (move sur place) ; `S18_0.3.jpg`, `S18_1.0.jpg` ; `final_38.9…40.1.jpg` | CONSIGNE (hold de la montre par Ricky), PROP_VIS |
| 9 | S19 · 40.17–42.21 | a (implicite) | « On l'a encore piégé » : la montre a été glissée dans ses poches. | RIEN : aucun plan du dépôt. Ricky montre des mains vides devant la poitrine (1,0 s). Le script ne montre pas le geste : à vérifier si c'est voulu. | `motions/S19.json` ; `S19_1.0.jpg` | CONTACT, CONSIGNE |

Constat : aucun objet ne change d'état dans tout l'épisode. Les seuls objets manipulés sont tenus (dossier, guitare tenue mollement). Le pivot de l'histoire (montre volée, retrouvée sur Ricky) repose sur une montre toujours posée au même endroit, un calque et un poignet jamais cadré.

### speed-pari — IShowSpeed pensait que ce pari était une blague

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S5 · 6.63–8.04 | a | Speed gagne le défi contre Nendi : c'est la cause de la marche. | GESTE : Speed seul, bras levés près d'un panneau stop (0,7 s). Nendi hors cadre, aucun duel montré. | `motions/S5.json` ; `frames/speed-pari/S5_0.7.jpg` | AUTRE:action à deux (duel/course) |
| 2 | S7 · 9.46–11.63 | c | Nendi part à pied, sac sur le dos. | MONTRÉ : sac orange en `ride` sur Spine2, visible derrière lui (1,0 s). Rupture de continuité : en S9, le sac flotte en l'air à côté de lui (`S9_crop.jpg`). Le ride n'existe qu'en S7. | `motions/S7.json spec.sac` ; `S7_1.0.jpg`, `S9_crop.jpg` | CONSIGNE (reporter le ride en S8–S11) |
| 3 | S8 · 11.63–12.79 | b | Il filme tout sur TikTok : téléphone tenu à bout de bras, écran qui filme. | MONTRÉ en partie : hold L du téléphone. À 0,9 s, le téléphone est collé à la tempe, pas à bout de bras. Écran invisible. | `motions/S8.json spec.char_a` ; `S8_0.9.jpg` | ECRAN |
| 4 | S9 · 12.79–14.54 | c + b | La pluie : Nendi trempé, route mouillée. | PARTICULE : pluie (pt01), fines stries dans le ciel (recadrage 1,0 s). Nendi reste sec, route sèche. S7, S8, S10 et S11 n'ont pas de pluie, alors que le set est décrit « sous la pluie » (grade cold seulement). | `timeline.json particles[pt01]` ; `S9_crop.jpg`, `final_13.5.jpg` | ETAT_PERSO, DECAL |
| 5 | S10 · 14.54–16.33 | c | La douleur, puis l'hôpital : blessé, bandage, lit d'hôpital. | GESTE : gros plan sur Nendi tête basse au bord de la route (1,0 s). Pas de décor hôpital, aucun bandage. | `motions/S10.json` ; `S10_1.0.jpg` | ETAT_PERSO, TENUE_PLAN, AUTRE:décor hôpital absent |
| 6 | S12 · 17.63–19.04 | b | Le chat de Speed explose : l'écran de stream défile. | GESTE + CALQUE : gros plan sur Speed, mains sur la tête, écrans hors cadre (0,8 s). En S13, l'écran du fond est éteint (1,5 s). Ensuite, dial « 45 jours » (ov02, 19,1–20,6). | `motions/S12.json` ; `overlays[ov02]` ; `S12_0.8.jpg`, `S13_1.5.jpg`, `final_18.3.jpg`, `final_19.8.jpg` | ECRAN |

Constat : le seul accessoire bien attaché (le sac) ne l'est que dans un plan. Pluie, hôpital et chat qui explose sont absents ou remplacés par une particule, un calque ou une pose.

### ep-7707761003336895775 — Mon premier jour dans mon nouvel établissement

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S01, S03 · 0–6.25 | a (objet central) | Théo à genoux lui tend un bouquet de roses | MONTRÉ : `bouquet_theo` ride sur la main droite de Théo, kneel ; S03 avec en plus la particule `fx_magic_s03` (show 10–48) | `motions/S01.json spec.bouquet_theo` ; `spec.theo` kneel ; `motions/S03.json spec.fx_magic_s03` | — |
| 2 | S04 · 6.25–8.17 | c | « Je rougis » | MONTRÉ par plaque visage `surprised > shy+blush+sparkle`. Les livres disparaissent (`livres_lina` hide) | `timeline.json shots[S04].faces` ; `motions/S04.json spec.livres_lina` | — |
| 3 | S06 · 10.33–12.92 | a | Chloé lui tape dans le dos (c'est là qu'elle colle la pancarte, révélé en S27) | MONTRÉ pour le contact : main droite de Chloé `on char_a Spine2` à l'image 18. Pancarte absente du plan (pas dans `scene.props`) : la cause du gag n'est pas posée | `motions/S06.json spec.chloe[1]` ; `motions/S06.json scene.props` (pas de pancarte) | CONSIGNE (ride pancarte, déjà utilisé dès S20), PROP_VIS |
| 4 | S06→S19 · 10.33–42.88 | b | Pancarte dans le dos de Lina pendant tous les couloirs (la raison de la ruée des garçons) | RIEN : pancarte absente des sets couloir_entree et couloir_course ; elle n'apparaît qu'en S20 (impasse), ride Spine2. Ce peut être un choix de révélation (à vérifier) | `motions/S06.json`, `S17.json`, `S19.json scene.props` (pas de pancarte) ; `motions/S20.json spec.pancarte` | CONSIGNE |
| 5 | S08–S10 · 14.79–22.13 | b | Un 2e garçon s'agenouille avec les mêmes roses, « puis tous les garçons du couloir » | MONTRÉ pour 3 garçons (walk + kneel, bouquets ride). CALQUE pour « tous » : `ov02 float` « +1 ROSE ! », `ov03 float` « x10 !! » | `motions/S08.json spec.lucas` ; `motions/S10.json spec.noah` ; `OVERLAYS ov02/ov03` | AUTRE: figurants (foule) |
| 6 | S11–S13 · 22.13–28.96 | a (objet tenu) | Elle recule en serrant ses livres contre elle | MONTRÉ en S11 (`livres_lina` ride Spine2). Les livres disparaissent en S12 et S13 (`hide`), alors que l'action de S12 dit « gripping livres_lina » | `motions/S11.json`, `S12.json`, `S13.json spec.livres_lina` | CONSIGNE |
| 7 | S15 · 32.29–34.79 | a | « Je les écarte pour passer » | GESTE : main balayée en l'air (pose R relative au corps, sans cible sur un garçon). Livres envoyés ailleurs (`move to [2.22,0.55,3.2]`), puis de nouveau en main en S16 | `motions/S15.json spec.char_a`, `spec.livres_lina` | CONTACT |
| 8 | S22 · 47.38–49.38 | c | Dos au mur, « les larmes aux yeux » | MONTRÉ par plaque visage `sad > crying+gloom` | `timeline.json shots[S22].faces` | — |
| 9 | S23 · 49.38–51.38 | b | « Quelque chose se froisse derrière moi » | INSERT sur la pancarte, présente dans son dos (ride Spine2 de char_a). Le froissement lui-même n'est pas visible | `shots[S23]` insert focus pancarte ; `motions/S23.json spec.pancarte` | — |
| 10 | S24 · 51.38–53.38 | a | Elle passe la main dans son dos et décolle la pancarte | MONTRÉ : `pancarte` ride Spine2 → ride RightHand à l'image 14 | `motions/S24.json spec.pancarte` | — |
| 11 | S25 · 53.38–56.13 | b | Inscription « Invite-moi à sortir » | INSERT + CALQUE : le texte est un `ov04 tag`, il n'est pas écrit sur l'objet | `shots[S25]` insert ; `OVERLAYS ov04` | AUTRE: texte imprimé sur un prop |
| 12 | S30 · 64.04–67.46 | a | Elle serre Chloé fort dans ses bras, pancarte en main | GESTE partiel : elle marche vers Chloé, bras en avant relatifs à son corps, sans cible `on chloe`. Pancarte en main : MONTRÉ | `motions/S30.json spec.char_a`, `spec.pancarte` | CONTACT |
| 13 | S31 · 67.46–69.29 | a/b | Elle lui tapote le dos et colle la pancarte entre ses épaules | MONTRÉ : `pancarte` ride main de Lina → ride Spine2 de Chloé à l'image 20 ; `pt06 sparks`. Pas de main posée sur le dos (pose relative) | `motions/S31.json spec.pancarte`, `spec.char_a` | — |
| 14 | S32 · 69.29–71.17 | b | Pancarte collée entre les épaules de Chloé | MONTRÉ : INSERT sur la pancarte, ride Spine2 de Chloé | `motions/S32.json spec.pancarte` | — |
| 15 | S35 · 77.67–80.54 | a | Chloé tourne en rond en essayant d'attraper son dos | MONTRÉ : 3 `turn`, mains derrière le corps (z −0.14), pancarte toujours sur son dos ; `pt08 sparks` | `motions/S35.json spec.chloe`, `spec.pancarte` | — |

**Constat** : c'est le meilleur élève du lot. La pancarte vit vraiment (dos de Lina → main → dos de Chloé, par ride), et rougir et pleurer passent par les plaques du visage. Restent trois manques : la pancarte est absente pendant tous les couloirs (S06–S19), donc la cause du gag n'est jamais montrée ; les étreintes et les « écarter » sont mimés sans contact ; les livres apparaissent et disparaissent (S04, S12, S13, S15).

### kwo-nz66ynq — J'ai voulu saboter le concert de Jay-Pop

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S4 · 11.54–14.13 | b | La porte de service finit de s'ouvrir | INSERT statique : b-roll. Le moteur l'écrit : « la porte de service est un objet composite : le battant ne peut pas être animé seul » | `timeline.json shots[S4]` broll ; `scenes[set-couloir] … lowvis.left.missing` | PROP_ANIM |
| 2 | S4–S5 · 11.54–17.13 | a | Un garde la plaque contre le mur | GESTE : mains du Vigile en pose relative à son corps (`L [0.27,0.26,0.25]`), sans cible sur char_a ; Lina garde les mains sur la sangle de son sac. Distance réelle : à vérifier (pas de clip) | `scenes[set-couloir] … lowvis.spec.Vigile`, `spec.char_a` | CONTACT |
| 3 | S8 · 21.21–26.33 | a (objet central) | Le porte-clé Demon Slayer sur son sac | MONTRÉ : `Porte_cle_vert` ride sur `Sac_bordeaux`, lui-même en ride sur les hanches de char_a ; INSERT | `lowvis.spec.Porte_cle_vert`, `.Sac_bordeaux` | — |
| 4 | S10 · 28.25–31.79 | b | Le boîtier déjà planqué sous le banc | MONTRÉ : INSERT sur `Boitier_sous_banc`, posé avant (état préexistant, cohérent) | `scenes[set-gymnase].objects` sculpt-6 ; `shots[S10]` | — |
| 5 | S11 · 31.79–33.71 | a | Chloé serre la télécommande dans sa paume | MONTRÉ : `hold Telecommande` à l'image 233, main sur l'objet à l'image 226 | `lowvis.spec.character_mxbrvo7w_155` | — |
| 6 | S14 · 39.46–42.88 | b | Les projecteurs s'abattent sur elle | CALQUE : `fx04 crash_zoom` 39.54 s. « Poursuite blanche » à intensité 22 fixe, visée (−2,0.9,0.7), déjà allumée dès l'image 0 (S3) | `scenes[set-gymnase].objects` spot-light.light ; `FX fx04` | MAT_T, AUTRE: lumière qui suit un personnage |
| 7 | S15 · 42.88–47.04 | a | Chloé appuie sur le bouton | GESTE partiel : télécommande tenue, l'appui n'est qu'un mouvement du poignet (« appui du pouce non articulé ») | `lowvis.spec.character_mxbrvo7w_155` images 509–558 ; `lowvis.left.missing` | AUTRE: doigts articulés |
| 8 | S16 · 47.04–50.33 | a/b | Pluie de beignets et de sodas depuis le plafond | MONTRÉ : `Beignet_1..4` et `Soda_1..4` passent de hide à show + `launch` (images 566–608) ; `fx05 impact` | `lowvis.spec.Beignet_*`, `.Soda_*` | — |
| 9 | S16 · 47.04–50.33 | b | Les sodas éclaboussent la scène | RIEN : les sodas sont des sphères cachées 22 images après leur lancement (hide aux images 592–630) ; pas d'éclaboussure ni de flaque (« effets d'éclaboussure non disponibles ») | `lowvis.spec.Soda_*` ; `lowvis.left.missing` | FLUIDE, DECAL |
| 10 | S17 · 50.33–53.21 | a/b | Jay ramasse un croissant écrasé, tombé avec la pluie | MONTRÉ pour le hold (image 684). Mais le croissant ne tombe pas : il est posé sur `Retour_bas` dès l'image 0 (pas de hide, absent de la pluie). Son état « écrasé » : à vérifier | `lowvis.spec.character_mxbrvo7x_156` image 684 ; `scenes[set-gymnase].objects` sculpt-2 « Croissant » | PROP_VIS, PROP_SWAP |
| 11 | S17–S19 · 50.33–61.04 | b | La scène salie après la pluie | Partiel : les beignets restent au sol (pas de hide après le launch) ; aucune trace de soda | `lowvis.spec.Beignet_*` | DECAL |
| 12 | S19 · 54.83–61.04 | a | Jay tend la main à Lina : « Tu m'accordes cette danse ? » | MONTRÉ : main gauche de Jay `world [1.09,1.96,−5.24]` et main droite de Lina `world [1.16,1.96,−5.26]`, mains jointes | `lowvis.spec.character_mxbrvo7x_156` image 819 ; `lowvis.spec.char_a` image 871 | — |

**Constat** : c'est l'épisode le plus avancé côté objets : télécommande tenue, pluie lancée avec show/launch, croissant ramassé, mains qui se rejoignent. Manques : éclaboussures et taches de soda, porte qui s'ouvre, projecteur qui « s'abat », plaquage contre le mur mimé. Le croissant écrasé est posé dès le début au lieu de tomber avec la pluie.

### 0jjs-00fzwo-v3 — Qui lui a appris à parler comme ça ?

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S2 · 3.13–6.25 | a/b | Un joueur rate sa cible (dans le jeu) | INSERT : b-roll sur le bureau et l'écran ; écran sans contenu (sculpt sans image) | `timeline.json shots[S2]` broll ; `project.cclayproject scenes[set-chambre_noe].objects` sculpt-16 « écran de jeu » | ECRAN |
| 2 | S8 · 19.08–23.08 | b | « Soudain » le père surgit et crie depuis la porte ouverte | RIEN pour l'irruption : Père présent dès l'image 0 de la prise chambre_lucas (`[0,"idle"]`) ; aucune porte dans le set. Visible ou non dans S1–S7 : à vérifier | `scenes[set-chambre_lucas].stage … lowvis.spec.Père` ; `scenes[set-chambre_lucas].objects` (pas de porte) | PROP_VIS, PROP_ANIM |
| 3 | S8, S10 · 19.08–27.13 | a (objet central) | Le père pointe le bulletin « 15 sur 20 » | MONTRÉ : main droite du Père `on bulletin_scolaire papier` (contact aux images 301–374 d'après le rapport). S10 INSERT bulletin. La note n'est pas lisible (sculpt sans texte, à vérifier) | `lowvis.spec.Père` images 279/288 ; `lowvis.left.report` ; `shots[S10]` insert | AUTRE: texte imprimé sur un prop |
| 4 | S11–S12 · 27.13–31.88 | a/b | « À gauche. Tire ! » → « Je l'ai eu ! » : l'ennemi tombe à l'écran | GESTE : Lucas pointe l'écran (`R on cran_de_jeu image`), Noé fait un geste de victoire (le poing fermé n'a pas pu être fait, d'après `director.json notes`). Écrans figés | `lowvis.spec.char_a` (chambre_lucas, images 441/510) ; `director.json notes[shoot:chambre_noe]` | ECRAN |

**Constat** : l'histoire est surtout dialoguée et les gestes sont bien ciblés (main posée sur le bulletin, doigt sur l'écran). Deux manques : l'écran de jeu ne montre jamais l'action (cible ratée, ennemi abattu), et l'irruption du père n'existe pas, puisqu'il est dans la pièce dès l'image 0 et qu'il n'y a pas de porte.

### f3e2vf9cr8m-v3 — Tu dors chez un pote qui a peu de moyens ?

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | s01, s03 · 0–2.67, 4.79–6.92 | a (objet central) | Arrivée avec un sac ; garder la bouffe chère ou le gros cadeau dans le sac | RIEN : ni sac ni cadeau ; spec limitée à pose / lean / nod | `motions/s01.json`, `motions/s03.json scene.props` ; `spec.char_a` | CONSIGNE (hold), PROP_VIS |
| 2 | s05 · 9.58–11.96 | b | « Le wifi rame ? » : il baisse son téléphone sans se plaindre | RIEN : aucun téléphone ; `lean −4` seulement | `motions/s05.json scene.props`, `spec.char_a` | CONSIGNE, ECRAN |
| 3 | s06 · 11.96–13.75 | b | « Pas d'eau chaude ? » : le visiteur près de l'évier | RIEN : pas d'évier dans la cuisine (Table_repas, Cuisinière, Meuble_cuisine…), pas d'eau | `motions/s06.json scene.props` | FLUIDE, PROP_VIS |
| 4 | s07–s08 · 13.75–18.46 | a | Le parent propose à manger, le visiteur dit oui | GESTE : trois hochements de tête (`nod`) ; `Table_repas` vide, aucun plat | `motions/s07.json`, `motions/s08.json spec` ; `scene.props` | CONSIGNE (hold/place assiette), CONTACT (tendre l'assiette) |

**Constat** : épisode de conseils joué uniquement par hochements de tête. Aucun des objets qui portent les exemples (cadeau, téléphone, évier, repas) n'existe dans les décors, alors que hold/place les permettait.

### h99oryz_7_g — Amoureuse de son garde du corps, elle le fait virer

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S5 7.375–9.333 | a/b | Katie reçoit une menace anonyme | INSERT et CALQUE : gros plan sur le prop `menace`, posé sur la table basse dès l'habillage. Puce « MENACE ANONYME », flash et shake. Katie ne la prend jamais (S6 : `sit` et geste) | `tl.shots[S5]` insert `focus:menace` ; `proj` `scenes[3]` `menace hidden:false` ; `tl.overlays` ov01 ; `mo/S6` `spec.char_a` | PROP_VIS · CONSIGNE |
| 2 | S15 27.375–30.208 · S16 30.208–33.083 | a | Jacob lui montre sa carte | MONTRÉ : `hold badge` main droite. Puis insert `badge_militaire` et puce « ACADÉMIE MILITAIRE » | `mo/S15` `spec.char_b` : `hold{badge}` ; `tl.shots[S16]` ; ov02 | — |
| 3 | S18 35.667–37.208 · S19 37.208–39 | a | Jacob fait fuir ses amis et l'isole | REMPLISSAGE : b-roll `tables_cafeteria` vide. Aucun ami n'est casté. S19 : geste stop dans le vide | `tl.shots[S18]` broll ; `cast` = Katie/Jacob/Alice ; `mo/S19` | AUTRE:figurants qui partent |
| 4 | S22 44.708–46.375 | a/b | Casser la serrure de la réserve | INSERT et PARTICULE : gros plan sur la serrure déjà cassée dès l'habillage (`poignee_cassee`, `verrou_tordu`), étincelles, flash. Personne ne la casse | `tl.shots[S22]` `effects` pt03 sparks ; `tl.fx` fx08 ; `jrnl` `video_dress_set` reserve (`poignee_cassee` rotZ 68, `verrou_tordu`) | CASSE · PROP_SWAP |
| 5 | S23 46.375–48.167 | a | L'attirer dans un piège et l'embrasser | GESTE : Katie avance, mains ouvertes vers l'épaule de Jacob. Ni contact ni baiser | `mo/S23` `spec.char_a` : `pose{hand:{L:open,R:open}}` | CONTACT |
| 6 | S24 48.167–50.75 | a | Elle prend une photo du baiser et l'envoie aux parents | MONTRÉ (téléphone tenu), plus CALQUE et PARTICULE : `hold phone`, flash à 48.708, `burst`, toast « Photo envoyée aux parents ». L'écran n'est jamais montré | `mo/S24` `hold{phone}` ; `tl.fx` fx09 ; pt04 burst ; `tl.overlays` ov03 | ECRAN |
| 7 | S27 54.792–57.5 · S28 57.5–59.708 · S29 59.708–61.5 | a | Alice lui offre un jus | INSERT : gobelet statique sur le comptoir (S28). Alice ne le tient jamais (S27). En S29 Katie le reçoit par un `hold over:0`, sans prise ni remise | `mo/S27` `spec.char_c` (pas de `hold`) ; `tl.shots[S28]` ; `mo/S29` `0:hold{gobelet_jus, over:0}` | CONTACT · CONSIGNE |
| 8 | entre S29 et S30 | a | Katie boit le jus (sinon le somnifère ne peut pas agir) | RIEN : aucun plan, aucun geste vers la bouche | `tl.shots` S29→S30 ; `mo/S29` | CONSIGNE |
| 9 | S30 61.5–63.042 · S31 63.042–65.708 | b | Le casier d'Alice est ouvert, avec dedans une brique, des menaces et des photos | Ouverture : RIEN. `casier_alice_porte_ouverte` est statique et ouvert sur tout l'épisode, aucun hide/show. Contenu : INSERT sur de vrais props (`preuves_casier`, `note_menace_casier`, `photos_katie_casier`). La brique est à vérifier | `proj` `scenes[1].objects[10]`, `[40]` `hidden:false` ; `jrnl` dress couloir ; `tl.shots[S31]` | PROP_ANIM · PROP_VIS |
| 10 | S34 69.583–71.292 | a/b | Le gobelet tombe et le jus se renverse (somnifère) | INSERT : gros plan sur `gobelet_sol`. `gobelet_sol` et `flaque_jus_sol` sont des props statiques posés dans le couloir dès l'habillage, donc présents dans tous les plans couloir depuis S1 (cadrage à vérifier). La chute n'est pas montrée. Le gobelet de S29 est un autre prop, dans la cafétéria | `proj` `scenes[1].objects[11]` `flaque_jus_sol`, `[35]` `gobelet_sol` (`hidden:false`) ; `mo/*` couloir : aucun `hide`/`show` | PROP_VIS · PROP_ANIM · FLUIDE |
| 11 | S35 71.292–73.083 | c | Ses jambes ne répondent plus et sa vue se trouble | Visage : MONTRÉ (`spiral_eyes+nervous`). Jambes : GESTE (main au front, aucune flexion ni chute). Vue : CALQUE (glitch, shake, puce SOMNIFÈRE) | `ep.json` `shots[S35].faces` ; `mo/S35` (seulement des `pose` de main) ; `tl.fx` fx13, fx14 ; ov05 | CONSIGNE · AUTRE:flou subjectif |
| 12 | S36 73.083–74.75 | a | Jacob intervient et la rattrape | GESTE et CALQUE : Jacob court, bras ouverts. Katie reste `idle`, aucun contact. Anneaux et impact | `mo/S36` `spec.char_b` `run`, `spec.char_a` `idle` ; ov06 ; fx15 | CONTACT |

Constat : les états « après » sont posés dès l'habillage et restent visibles tout l'épisode : serrure cassée, casier ouvert, gobelet renversé et flaque dans le couloir dès S1. Les trois actions-clés passent par un insert ou une particule : casser la serrure, boire le jus, laisser tomber le gobelet. Les specs ne contiennent aucune clé de prop (seulement des personnages).

### ep-7607928841037712671 — La photo prise à travers la fenêtre

Aucun prop n'est animé dans tout l'épisode. Aucune spec `mo/*` ne contient de clé de prop, ni `hold`, `place`, `move`, `hide` ou `show` (grep vide).

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S1 0–2.625 | a/b | Une photo est prise à travers la fenêtre (flash) | CALQUE : flash blanc d'image et impact à 1.333 | `tl.fx` fx01 flash #ffffff, fx02 | MAT_T |
| 2 | S3 4.708–6.333 | a/b | Léo claque son ordinateur, l'écran s'éteint | GESTE : Léo se fige puis recule. `Ordinateur Portable`, `Ecran Lumineux Laptop` et `Lueur Ecran Laptop` restent statiques et allumés | `mo/S3` `spec.Leo` ; `proj` `scenes[salon]` | PROP_ANIM · MAT_T |
| 3 | S4 6.333–8.292 | a/b | Il ferme tous les stores | GESTE : il court et regarde vers la fenêtre. `Stores Fenetre` reste au même état (scaleY 0.45) tout l'épisode | `mo/S4` `spec.Leo` ; `proj` `Stores Fenetre` | PROP_ANIM · PROP_SWAP |
| 4 | S5 8.292–9.458 | a/b | Il verrouille la porte d'entrée | INSERT : gros plan statique sur `Verrou Porte Entree`, Léo n'apparaît pas | `tl.shots[S5]` insert `focusAt` (2.6, 1.15, -2.4) ; S5 sans motion | PROP_ANIM |
| 5 | S7 12.042–14.833 | a/b | Lina ouvre l'ordinateur et voit une photo de la porte d'entrée | GESTE : elle marche et regarde. L'écran était déjà allumé. La première photo : RIEN | `mo/S7` `spec.Lina` ; `proj` `Ecran Lumineux Laptop` #6ec8ff | PROP_ANIM · ECRAN |
| 6 | S8 14.833–17.708 · S9 17.708–19.292 | b | Deuxième image (elle, vue par la fenêtre) et le message « Elle a l'air appétissante » | INSERT et CALQUE : gros plan sur l'écran (rectangle bleu uni), cadre « FENÊTRE · PHOTO_02.JPG », glitch, toast du message | `tl.shots[S8]` ; `tl.overlays` ov01 marquee, ov02 toast ; fx05 | ECRAN |
| 7 | S10 19.292–22.167 | a | Léo l'attrape par le bras | GESTE : deux `run` qui convergent, aucun contact | `mo/S10` | CONTACT |
| 8 | S12 25.417–28.25 | a | L'homme montre sa (fausse) plaque | RIEN : aucun prop badge dans le salon, l'homme marche et regarde | `proj` `scenes[salon].objects` (aucun badge) ; `mo/S12` | PROP_VIS · CONSIGNE |
| 9 | S15 33.458–36.292 | a | La directrice fait irruption dans la classe | La marche est montrée. Porte : RIEN (`Porte Classe` statique) | `mo/S15` `spec.Directrice` `walk` ; `proj` `Porte Classe` | PROP_ANIM |
| 10 | S20 45.167–46.833 | a | Il lui attrape le bras pour l'entraîner | GESTE : il marche vers elle, elle recule, aucun contact | `mo/S20` | CONTACT |
| 11 | S25 59.417–61.958 | a | Les hommes l'installent à l'arrière de la voiture | GESTE : marches près de la berline. Ni portière ouverte ni `sit` | `mo/S25` (seulement `walk`/`pose`) | CONTACT · CONSIGNE · PROP_ANIM |
| 12 | S26 61.958–64.167 · S27 64.167–66.375 | b/a | La portière n'a pas de poignée, elle tire dessus en vain | S26 : INSERT avec le bon état (`Portiere Arriere Sans Poignee`), plus le tag « POIGNÉE ARRIÈRE ✗ ». S27 : GESTE, seulement des `pose look`, aucune main sur la portière | `tl.shots[S26]` ; ov03 ; `mo/S27` `spec.Lina` | CONSIGNE |
| 13 | S27 · S29 64.167–70.333 | c | « En sueur », larmes aux yeux | MONTRÉ (expression) : `sweat_drop`, puis `crying+sweat_drop` | `ep.json` `shots[S27/S29].faces` | — |
| 14 | S30 70.333–72.792 | b | Des gyrophares apparaissent derrière eux | INSERT et CALQUE : b-roll de la voiture de police, flashes bleu et rouge. La voiture et les gyrophares sont déjà dans le set parking en S24 et S25, et dans le set voiture dès S26 (cadrage à vérifier). Ils n'apparaissent pas à ce moment-là | `tl.shots[S30]` broll ; fx12 #2b6cff, fx13 #ff2b3a ; `proj` parking `Voiture de Police Gyrophares` z -7.5, voiture `Voiture Police Arriere`, `Reflet Gyrophare *` | PROP_VIS · MAT_T |
| 15 | S33 77.125–80.083 | a | Un des hommes appuie un couteau contre son ventre | GESTE et prop statique : `Lame Couteau` flotte à (0.04, 1.05, 0.36) entre les sièges, présent dans tous les plans voiture S26–S40b. Aucun `hold`, le ravisseur n'a que des `pose` de main | `proj` `scenes[voiture]` `Lame Couteau` ; `mo/S33` `spec.Ravisseur` | CONSIGNE · PROP_VIS |
| 16 | S35 · S37 · S39 (83.25–95.75) | c | Elle pleure | MONTRÉ (expression) : `crying+nervous`, `gloom+crying+sweat_drop`, `crying+gloom` | `ep.json` `shots[S35/S37/S39].faces` | — |
| 17 | S37 88.25–90.25 | c | « Le couteau lui entaillait déjà la peau » | RIEN : expression et shake, aucune blessure ni tache | `ep.json` `shots[S37].faces` ; fx15 | ETAT_PERSO · DECAL |
| 18 | S41 100.167–101.917 | a | Ils ouvrent la portière et la jettent dehors | GESTE : Lina fait 2 pas dehors. Portière statique, aucun contact | `mo/S41` `spec.Lina` `walk steps:2`, `spec.Ravisseur` `pose` | PROP_ANIM · CONTACT |
| 19 | S42 101.917–104.167 | c | Elle repart en courant, les mains liées | RIEN : `run` avec `pose` sans cible, ni lien ni mains jointes | `mo/S42` `spec.Lina` | AUTRE:accessoire attaché (liens) · CONSIGNE |

Constat : c'est l'épisode le plus statique. Tous les objets d'état (laptop, stores, verrou, portières, gyrophares, couteau) sont des décors figés, et tous les contacts physiques sont des gestes dans le vide. Autre problème : des éléments sont présents avant leur apparition, dans `proj` sans `hidden` :
- les gyrophares ;
- le couteau ;
- le Ravisseur, placé dans le set salon en (2.35, -1.75) pendant S1–S11 ;
- le Policier, placé dans le set voiture dès S26.

Le cadrage de ces éléments reste à vérifier.

### e3re6gma6ky — Une punition qui ressemble à une clôture

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S1 0–1.5 | a | Elle rend (tend) sa feuille de punition | GESTE : les deux mains vides tendues. `Punishment Sheet` (cube-9) reste sur la table | `mo/S1` `spec.Isabelle` L/R ~[±0.2,0.25,0.35] ; `proj` cube-9 (-0.35, 0.756, 0.02) ; `mo/S12` `scene.props` = seulement `Dining_Table` | CONSIGNE · CONTACT |
| 2 | S2 1.5–2.792 | b | La feuille « ressemble à une clôture » | RIEN : la feuille est un cube uni. Anneaux et zoom_punch | `proj` cube-9 ; ov01 rings ; fx02 | DECAL (contenu du papier) |
| 3 | S4 4.292–6.167 | a | Maman lui donne la feuille à remplir | GESTE : regard et pointé vers la table, la feuille y est déjà | `mo/S4` | CONSIGNE |
| 4 | S5 6.167–8.583 · S6 8.583–10.542 | a/b | Elle écrit lentement 5 lignes | GESTE et CALQUE : la main droite va et vient au-dessus de la table, `Yellow Pencil` n'est jamais tenu, la feuille ne change pas. Chronomètre « 0→5 lignes » et toast de la phrase | `mo/S6` `spec.Isabelle` (R alterne x 0.04↔0.22) ; `proj` `Yellow Pencil` ; ov03, ov04 | CONSIGNE · DECAL |
| 5 | S8 13.542–17.25 | a/b | Elle trace de longs traits verticaux sur la page | CALQUE : schéma 2D (barres, compteur 5→30 lignes). Pas de plan 3D | `ep.json` `shots[S8].kind:schematic` ; `tl.overlays` ov06 | DECAL |
| 6 | S9 17.25–19.167 | a/b | Elle glisse les lettres courbes entre les traits | GESTE et CALQUE : main droite en va-et-vient sans crayon, puce « MODE TURBO », shake | `mo/S9` ; ov07 ; fx05 | CONSIGNE · DECAL |
| 7 | S12 23.333–25.875 | a | Maman lit la feuille de haut en bas | GESTE : mains tenues devant elle à vide, regard vers [0.9,1.55,0.5] alors que la feuille est sur la table en (-0.35, 0.756, 0.02) | `mo/S12` `spec.Maman` L/R [±0.14,0.24,0.32] | CONSIGNE |
| 8 | S13 25.875–27.75 | b | La feuille est complète, sans un mot manquant | CALQUE : tag « 100% COMPLET ✓ » | ov09 | DECAL |

Constat : tout l'épisode repose sur un objet, la feuille, qui n'est jamais tenue, jamais tendue, et dont le contenu ne change pas. La progression de l'écriture passe entièrement par des calques (chronomètre, schéma, tags).

### xnlyioidv-e — Comment mon dessin de poulet est devenu un skin Fortnite

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S3 · 2.83–5.0 | a + b | Léo écrit et dessine sa lettre : feuille blanche, puis dessin. | GESTE : assis, index pointé sur `feuille_dessin`, aucun crayon tenu. Le contenu passe en calque plein écran en S4 (ov01 paper, 5,0–7,33). | `motions/S3.json spec.char_a` ; `overlays[ov01]` | CONSIGNE, PROP_SWAP |
| 2 | S5–S7 · 7.33–13.71 | a | Le père récupère la lettre pour la poster. | RIEN : Léo garde la lettre (hold both) en S1, S2, S5 et S6. Le père ne la prend jamais. La lettre est marquée « gone » en S11 et cachée (hide) en S13. | `motions/S5.json`, `S6.json spec.char_a` ; `shots[S11].gone` | CONTACT |
| 3 | S7 · 11.63–13.71 | b | Il poste la lettre sur Facebook : écran du laptop. | GESTE : père assis, index pointé vers le laptop. L'écran du laptop ne change pas. | `motions/S7.json spec.char_a` | ECRAN |
| 4 | S8 · 13.71–15.13 | b | 40 000 joueurs votent pour. | CALQUE : laptop en plein écran (ov02, heart 40000) et float « +40 000 ». | `overlays[ov02]`, `overlays[ov03]` ; `segments[seg08]` (kind screen) | ECRAN |
| 5 | S9 · 15.13–16.79 | b | Epic lui envoie un mail. | CALQUE : toast « Nouveau mail : Studio du jeu » et flash. Le père porte la main près du visage, le laptop ne change pas. | `overlays[ov04]`, `fx03` ; `motions/S9.json` | ECRAN |
| 6 | S11 · 18.46–20.13 | b | Il ouvre la boutique du jeu à la TV : la TV s'allume sur la boutique. | INSERT : `ecran_tv` statique, pas de fichier motion pour S11. Contenu de la boutique à vérifier. | `shots[S11]` (kind insert, focus ecran_tv) | ECRAN, MAT_T |
| 7 | S12 · 20.13–21.79 | b | Compte à rebours du reset. | CALQUE : dial 3→0 (ov05). La TV ne change pas. | `overlays[ov05]` | ECRAN |
| 8 | S13 · 21.79–24.92 | b | Le poulet apparaît dans la boutique. | PARTICULE + CALQUE : confetti (pt01), rings (ov06), chip « POULET PANÉ · BOUTIQUE » (ov07). L'écran de la TV ne change pas. | `particles[pt01]`, `overlays[ov06]`, `overlays[ov07]` ; `motions/S13.json` | ECRAN |

Constat : tous les changements d'état de l'épisode se passent sur un écran (laptop, TV) et sont rendus par des calques plein écran. La lettre ne passe jamais de Léo au père.

### fbi-found-me — Ma classe a découvert mon secret

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S1 · 0–0.92 | b | Le téléphone vibre sur le bureau. | INSERT sans objet : aucun prop téléphone dans le décor classe (seulement pupitres et trousse). Impact fx02. | `motions/S1.json scene.props` ; `shots[S1].focus` | PROP_VIS, PROP_ANIM, ECRAN |
| 2 | S2 · 0.92–2.13 | b | Lina lit le message « Ne le fais pas » sur son téléphone. | GESTE : regard vers [0.9,1,0], mains au repos, aucun téléphone tenu, aucun écran. | `motions/S2.json spec.lina` | CONSIGNE, PROP_VIS, ECRAN |
| 3 | S3 · 2.13–3.38 | a | La poignée tourne. | INSERT statique sur `poign_e_de_porte`. | `shots[S3]` ; `motions/S3.json scene.props` | PROP_ANIM |
| 4 | S4 · 3.38–5.04 | a + b | La porte s'ouvre brutalement, un homme entre. | GESTE : `porte_de_la_classe` reste fermée (prop statique). Le tireur fait 6 pas depuis la zone de la porte. | `motions/S4.json scene.props`, `spec.le_tireur` | PROP_ANIM |
| 5 | S5 · 5.04–6.21 | a | Arme levée. | GESTE : bras droit tendu, main vide. Aucun prop arme dans aucun décor. | `motions/S5.json spec.le_tireur` | PROP_VIS, CONSIGNE |
| 6 | S6–S7 · 6.21–8.33 | a + b | Lina tourne le poignet : tous les bureaux décollent. | PARTICULE + CALQUE : magic (pt01, pt03), burst (pt02), chip « TÉLÉKINÉSIE », impact et zoom_punch. Le décor `classe_lev` ne contient aucun pupitre (8 en `classe`, 0 en `classe_lev`) : les bureaux disparaissent au lieu de léviter. | `motions/S7.json scene.props` (32 props, aucun pupitre) contre `motions/S4.json` (pupitre_1…8) | PROP_ANIM, PROP_VIS |
| 7 | S8 · 8.33–9.71 | a | Les bureaux plaquent l'homme contre le mur et l'ensevelissent. | PARTICULE : dust (pt04) et impact. Le tireur recule vers le mur (walk facing -90). Aucun bureau dans le décor. | `motions/S8.json spec`, `scene.props` | PROP_ANIM |
| 8 | S9 · 9.71–10.92 | b | Après : pile de bureaux contre le mur. | MONTRÉ par changement de décor : `classe2` = `pile_de_bureaux` + 3 `bureau_de_la_pile_*` à x=3.9. Dust (pt05) et shake. | `motions/S9.json scene.props` | PROP_SWAP (aujourd'hui simulé par 3 décors) |
| 9 | S9 · 9.71–10.92 | a | Son arme glisse sur le sol. | RIEN : aucun prop arme. Le plan est un broll de la pile. | `motions/S9.json scene.props` | PROP_VIS, PROP_ANIM |
| 10 | S16 · 21.29–23.71 | a | Elle déplace des objets par la pensée (crayon en lévitation). | PARTICULE : l'insert « crayon en lévitation » n'a aucun prop crayon (seulement la trousse). Magic (pt06). | `motions/S16.json scene.props` ; `shots[S16].focus` | PROP_VIS, PROP_ANIM |
| 11 | S21 · 29.54–31.25 | a | La prof appelle les secours, téléphone à l'oreille. | GESTE : main droite près de l'oreille (R [-0.15,0.7,0.12]), aucun téléphone. | `motions/S21.json spec.mme_roche` | CONSIGNE, PROP_VIS |
| 12 | S22 · 31.25–32.79 | a | Des voitures noires s'arrêtent devant le collège. | MONTRÉ en partie : `SUV_noir_1/2` statiques, déjà garés. Les agents marchent. | `motions/S22.json scene.props`, `spec` | PROP_ANIM |
| 13 | S27 · 39.04–41.21 | a | Des crayons jaillissent de la trousse et fusent vers les agents. | PARTICULE : sparks (pt07), burst (pt08) et impact. Trousse statique, aucun crayon. | `motions/S27.json` ; `particles[pt07]`, `particles[pt08]` | PROP_ANIM, PROP_VIS |
| 14 | S28 · 41.21–43.75 | a | Maman se place devant Lina et la serre contre elle. | GESTE : deux poses face à face, mains en avant (R/L [±0.2,0.4,0.4]). Contact réel à vérifier (pas de vidéo). | `motions/S28.json spec.maman/lina` | CONTACT |
| 15 | S29 · 43.75–45.21 | c | Maman en larmes (écrit dans l'action du plan, pas dans le script). | MONTRÉ ? : expression « sad > crying ». Larmes visibles à vérifier. | `shots[S29].faces` | ETAT_PERSO |
| 16 | S31 · 47.25–48.92 | b | L'homme est sous les bureaux. | GESTE : Reyes pointe la pile. Le tireur est à genoux à côté (x=3.3, pile à x=3.9), ni dessous ni enseveli. | `motions/S31.json scene.characters`, `scene.props` | AUTRE:personnage pris sous un tas d'objets |
| 17 | S36 · 55.33–56.83 | a | Des enfants font flotter des objets au-dessus de leurs mains. | INSERT + PARTICULE : `balle_flottante_au_dessus_d_une_main` posée en l'air, statique. Magic (pt10). | `motions/S36.json scene.props` ; `particles[pt10]` | PROP_ANIM |

Constat : l'épisode le plus causal du lot (télékinésie). Tout passe par des particules. Le seul vrai état « après » (pile de bureaux) est obtenu en changeant de décor. Pendant la lévitation, les bureaux disparaissent purement (0 pupitre dans `classe_lev`). Aucun téléphone ni arme n'existe. Continuité de porte à vérifier dans `classe2` : `porte_ouverte` en S9/S16, `porte_de_la_classe` en S21/S27/S28.

### ujwhn9ajzkk — À 10 ans, il découvre une faille sur Instagram

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S4–S5 · 5.08–8.54 | a + b | Il tape une ligne de code, et le commentaire d'un inconnu disparaît. | GESTE + CALQUE : index pointé sur le laptop, aucune frappe. S5 = schematic « UNE LIGNE DE CODE » (ov08), tag « Commentaire supprimé » (ov02), glitch fx03. L'écran du laptop ne change pas. | `motions/S4.json spec.char_1` ; `overlays[ov02]`, `overlays[ov08]` | ECRAN |
| 2 | S9–S11 · 12.88–16.21 | a + b | L'entreprise désigne un commentaire, il l'efface en quelques secondes. | GESTE + CALQUE : l'employée pointe le monitor. Gianni a les mains ouvertes sur le laptop. Dial chronomètre 0→4 s (ov04). L'employée porte la main à la joue, avec shake. Écrans du laptop et du monitor inchangés. | `motions/S9.json`, `S10.json`, `S11.json` ; `overlays[ov04]` | ECRAN |
| 3 | S12 · 16.21–18.33 | b | Il reçoit 10 000 $ (chèque, virement, notification). | CALQUE : float « +10 000 $ » et impact. Poings levés, aucun objet. | `overlays[ov05]` ; `motions/S12.json` | PROP_VIS, ECRAN |
| 4 | S13 · 18.33–20.5 | b | Paiement ou reconnaissance d'Instagram, vu sur le téléphone. | MONTRÉ en partie : hold L du téléphone, il le regarde. Aucune overlay d'écran, contenu à vérifier. Note : en S7 et S13, l'action dit « main droite », le hold est en main gauche. | `motions/S13.json spec.char_1` | ECRAN |

Constat : histoire purement « écran ». Chaque effet (commentaire effacé, chrono, paiement) est un calque. Les écrans du décor restent figés.

### 7708080951171026207 — Mon petit ami m'a accusée à cause de mon médecin

Rappel : plan seul. Aucun `motions/`, aucun clip. Le statut vient de `timeline.json shots[].action/props/faces`.

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S6 · 15.75–20.38 | a | Charles prend la carte et la jette à travers la cuisine. | GESTE : « tient la carte à bout de bras ». Aucun lancer prévu. | `shots[S6].action`, `shots[S6].props` | PROP_ANIM, CONSIGNE |
| 2 | S7 · 20.38–23.42 | b | La carte jetée est au sol, heure du rendez-vous lisible. | INSERT : « la carte et son heure imprimée ». Position (frigo ou sol) à vérifier. | `shots[S7].focus` | PROP_VIS |
| 3 | S10 · 28.5–31.29 | a | Emma prend ses clés, il les lui arrache et les met dans sa poche. | GESTE : « tient les clés dans sa main fermée près de sa hanche ». Ni arrachage, ni poche. | `shots[S10]` | CONTACT, CONSIGNE (hide = poche) |
| 4 | S12 · 35.04–40.08 | b | Elle ouvre Facebook : photo de famille du docteur Patel. | INSERT : téléphone d'Emma « affichant la photo ». Aucune overlay screen : contenu à vérifier. | `shots[S12].focus` ; `overlays` absent | ECRAN |
| 5 | S15 · 44.83–47.96 | a | Il lui prend son téléphone et le jette sur le canapé. | MONTRÉ en partie : « pose le téléphone d'Emma sur le canapé ». Pas de prise des mains d'Emma, pas de jet. | `shots[S15]` | CONTACT, PROP_ANIM |
| 6 | S17 · 49.67–53.54 | a + b | Son téléphone vibre. Il le retourne si vite qu'il tourne sur lui-même. | INSERT statique : « le téléphone de Charles sur le comptoir ». | `shots[S17].focus` | PROP_ANIM, ECRAN |
| 7 | S19 · 58.83–62.5 | c | Les larmes coulent sur son visage. | Expression « gloom ». Pas de larmes. | `shots[S19].faces` | ETAT_PERSO |
| 8 | S23 · 71.96–74.21 | a | Elle retourne le téléphone de Charles. | GESTE : « pose sa main sur le téléphone ». | `shots[S23].action` | PROP_ANIM, CONSIGNE |
| 9 | S24 · 74.21–79.5 | b | Nouveau message de Julie ♥ sur l'écran verrouillé. | INSERT : téléphone « avec le message de Julie et le cœur ». Aucune overlay screen : contenu à vérifier. | `shots[S24].focus` | ECRAN |
| 10 | S25 · 79.5–82.17 | c | Charles devient tout pâle. | Expression « nervous ». Teint inchangé. | `shots[S25].faces` | ETAT_PERSO |
| 11 | S27 · 83.38–86.08 | a | Il sort les clés de sa poche et les dépose dans sa paume. | MONTRÉ en partie : « tend les clés vers la paume ouverte d'Emma ». Sortie de poche et passage de main à main non prévus. | `shots[S27]` | CONTACT, PROP_VIS |
| 12 | S29 · 94.29–96.5 | a | Elle reprend son téléphone sur le canapé. | MONTRÉ (plan) : « prend le téléphone posé sur le canapé ». Exécution non vérifiée. | `shots[S29]` | — |
| 13 | S33 · 101.58–106.38 | a + b | Elle raye la portière avec sa clé : longue ligne blanche. | GESTE : « passe sa main tenant les clés le long de la portière ». Aucune trace prévue. | `shots[S33]` | DECAL |
| 14 | S36 · 110–115 | a + b | Elle barre le nom de Charles et écrit celui de sa mère sur le formulaire. | GESTE : « pose la main sur le formulaire déjà rempli ». Le prop `stylo` existe mais n'est pas utilisé. | `shots[S36].action` ; `project.cclayproject` (stylo, formulaire) | CONSIGNE, DECAL, PROP_SWAP |

Constat : 14 moments cause→effet ou d'état dans un script très concret, aucun n'est mis en scène au niveau du plan. Les 4 inserts sur téléphone (S12, S17, S24) et sur la carte (S7) sont statiques et n'ont aucun contenu d'écran. Cet épisode n'a jamais été tourné en motions.

### vs3gvytwbbo — Six glaçons pour sécher les cours

| # | Plan · t (s) | Type a/b/c | Ce que l'histoire demande | Ce qui a été montré | Preuve | Fonction qui débloquerait |
|---|---|---|---|---|---|---|
| 1 | S1 · 0–2.25 | a + b | Il balance six glaçons dans les toilettes et tire la chasse (eau qui tourbillonne). | GESTE + PARTICULE : 5 poses sans hold, aucun glaçon tenu. Burst (pt01, f16) et sparks (pt02, f38). Glaçons, éclats et brume sont déjà dans la cuvette dès f0 (`Gla_ons_brillants_1/2`, `clats_gla_ons_WC`, `Brume_glac_e_WC`, tous statiques). | `motions/S1.json spec.char_a`, `scene.props` | CONSIGNE, PROP_VIS, FLUIDE |
| 2 | S4 · 5.38–7.42 | b | Une tempête arrive : premiers flocons, pas encore de neige au sol. | PARTICULE + décor « après » déjà présent : snow (pt03). Le décor `matin_neige` porte déjà les congères géantes et la voiture ensevelie (props vus en S15). Le broll S4 n'a pas de fichier motion : à vérifier à l'image. | `shots[S4]` (set matin_neige) ; `motions/S15.json scene.props` | PROP_SWAP, PROP_VIS |
| 3 | S6 · 9.25–11.71 | c | Il enfile son pyjama à l'envers. | GESTE : 4 poses « ajuste son haut ». Tenue unique : top n00-012, teinte #3b78d8 identique dans tous les plans. | `motions/S6.json` ; `cast/cast.json` (Léo outfit) | TENUE_IN, TENUE_PLAN |
| 4 | S9 · 17.21–19.42 | a | Sami claque son cahier de calcul sur la table. | GESTE : char_b fait seulement des poses. `Cahiers_calcul_Sami` reste statique sur le pupitre. | `motions/S9.json spec.char_b`, `scene.props` | CONSIGNE |
| 5 | S12 · 24.33–26.58 | a + b | Ils achètent toute la glace, soulèvent les sacs : stock vide. | GESTE + PARTICULE + CALQUE : poses sans hold. `Sac_de_glace_1..3` statiques. Burst (pt07). Float « STOCK VIDE ! » (ov06) alors que le coffre reste garni. | `motions/S12.json` ; `overlays[ov06]` | CONSIGNE, PROP_VIS |
| 6 | (après S12) | a | Chacun rentre avec ses sacs. | RIEN : aucun plan de transport. | — | CONSIGNE |
| 7 | S13 · 26.58–29.25 | a + b | Il renverse un énorme sac de glaçons dans la cuvette, les chasses partent. | GESTE + PARTICULE : poses seules, `Gros_sac_de_gla_ons` statique. Burst (pt09), steam (pt10), shake. | `motions/S13.json spec`, `scene.props` | CONSIGNE, FLUIDE, PROP_ANIM |
| 8 | S14 · 29.25–30.67 | b | Le lendemain, le collège est enseveli sous la neige. | MONTRÉ par le décor : congères géantes et voiture ensevelie, plus snow (pt11). Mais c'est le même décor qu'en S4 : pas d'avant/après. | `shots[S14]` ; `motions/S15.json scene.props` | PROP_SWAP |

Constat : aucun objet n'est manipulé (0 hold dans tout l'épisode, que des `pose`), alors que tous les objets sont dans le décor (glaçons, sacs, cahier). L'état final (neige) est déjà visible avant la cause, parce que S4 et S14 partagent le même décor.

Les totaux par lot et la méthode de mesure (géométrie pour afno, images pour dd8f2vzcu3q et speed-pari) sont détaillés dans les tableaux bruts, hors dépôt.

---

## 2. Inventaire : ce que le pipeline sait faire aujourd'hui

Légende utilisation : nombre d'usages relevés dans les 17 épisodes (specs `motions/*.json`, `timeline.json`).

| Capacité | Où (fichier:ligne) | Ce que ça fait | Utilisé dans les 17 épisodes |
|---|---|---|---|
| Prendre / tenir / porter / poser / lâcher un objet | `src/lowvis/engine-simple/engine.js:91-130` (`carry`, `hold`, `release`, `place`) | Attache un prop à une ou deux mains ; `place {prop, at}` le pose à un point du monde ; `release {roll:true}` le laisse tomber et rouler (`engine.js:112-116`, `:386`) | `hold` 33 (7 ép.), `place` 2 (1 ép.), `release` 2 (2 ép.) |
| Passer un objet à un autre personnage | `engine.js:95-97` (« hands of other characters that hold it hold on too ») | B prend l'objet que A tient, puis A `release` | 0 |
| Toucher un autre corps | `engine.js:69-70` (`{joint, of: characterId}`), `:77` (`{on: characterId, part}`) | Main sur l'épaule, le bras, le torse d'un autre | 1 (plombier) |
| Objet qui bouge seul (glisser, tourner) | `engine.js:131-133` (`move {to, axis, deg}`), `src/lowvis/engine-simple/prop-keys.js:24-27` | Déplacement / rotation par clés | `move` 28 (4 ép.), surtout des recalages de chaise |
| Objet qui bascule (renverser, ouvrir une porte, un couvercle) | `engine.js:132` (`tip {pivot, axis, deg}`), `prop-keys.js:26` | Rotation autour d'un pivot : verre renversé, porte sur ses gonds, poubelle qui tombe | **0** |
| Objet lancé / qui tombe et rebondit | `engine.js:134-137` (`launch {vel, bounce, friction}`), `engine.js:395-396` | Vol balistique, rebond sur sol et props, roulement | **0** (prop) ; 1 `launch` de personnage |
| Objet attaché au corps (chapeau, serviette, numéro épinglé) | `engine.js:138-144` (`ride {joint, of}`), `src/lowvis/engine-simple/ride.js:1-12` | Le prop suit une articulation (Spine2, Head, main…) jusqu'à une autre clé | 139 (2 ép.), surtout bouquet et effets en main. Le README est en retard : `src/lowvis/README.md:181` dit encore « Attaching a prop to a body point… not done » |
| Faire apparaître / disparaître un objet dans le plan | `engine.js:145` (`hide`/`show`), `prop-keys.js:11,40` | Le prop n'est plus dessiné à partir de cette image | 146 `hide` / 14 `show`, **presque tous sur des émetteurs `fx_*`** ; 1 objet réel (`livres_lina`) |
| Apparition / disparition d'un objet entre deux plans | `bin/video-studio/presence.mjs:27-35,100-122,185` (`shots[].appears` / `gone`), `bin/video-studio/presence-vis.mjs:37`, `bin/video-studio/manual.mjs:43` | Piste de visibilité écrite sur tout le décor, inserts compris | **2 plans sur 468** (`dd8f2vzcu3q` S18 `appears montre_or`, `xnlyioidv-e` S11 `gone lettre`) |
| Un objet caché le reste | `bin/video-studio/motion-objects.mjs:50`, `manual.mjs:43` | « An object hidden with hide stays hidden in following shots of the same set » | — |
| Échange d'état (avant → après) | combinaison `hide` A + `show` B à la même image, ou `gone` A + `appears` B | Seul moyen actuel de montrer cassé/plein/ouvert/allumé : deux objets | **0** |
| Cordes, câbles, sangles | `engine.js:146-150`, `src/lowvis/engine-simple/line.js`, `README.md:132-147` | Chaîne à gravité, `tie`/`untie` | 0 dans les épisodes |
| Particules | `src/effects/effect-record.js:26-42` (13 préréglages : smoke, exhale, steam, fire, sparks, dust, rain, snow, magic, confetti, burst, embers, trail), `:45` (bornes), `src/effects/simulate.js:36-52` ; consigne `bin/video-studio/video-cues.mjs:12,46-62` | Émetteur posé comme objet, montré/caché par la motion, réglable (rate, gravity, color, speed, spread, area) | 55 émetteurs : magic 17, burst 11, sparks 7, confetti 6, snow 5, steam 4, dust 4, rain 1. **Aucun préréglage eau / liquide / éclaboussure / goutte / mousse / papier déchiré**, mais les champs (`color`, `gravity` +9.8, `speed`, `spread`) permettent de fabriquer des gouttes bleues qui tombent |
| Objet lumineux dont l'intensité varie | `src/studio-elements.js:56` (`object.glow` : « a take level track scales it »), `src/object-travel.js:111-115` (piste `lvl` 0..4) | Écran, lampe, enseigne qui s'allume | La piste `lvl` n'est écrite que par l'ancien moteur (`src/motion3/take.js:39-43`). **Aucun verbe `level` dans la spec lowvis** (`engine.js:131-145`) |
| Texte 3D dans la scène | `src/studio-elements.js:57` (`object.text`) | Lettrage posé ou porté (un « 99 » sur un maillot) | non relevé |
| Calques 2D | `bin/video-studio/overlay-cues.mjs:9` (title, chip, dial, gauge, tag, float, marquee, toast, rings, schematic, screen, paper) ; `manual.mjs:31` (screen avec `view: off|lock|…`) | Écran de téléphone, papier, jauges, étiquettes | 70 calques : chip 17, tag 15, toast 9, float 7, rings 6… |
| Effets d'image | `bin/video-studio/fx-spec.mjs:8-21` (flash, shake, zoom_punch, freeze, impact, glitch, vhs, handheld, push_in, crash_zoom, slowmo, speed_ramp), transitions `:24-26` | Énergie de montage, pas de changement dans la scène | 172 fx : impact 56, zoom_punch 35, shake 27, flash 21, crash_zoom 9… |
| Expressions du visage (y compris rougeur, larmes, sueur, mine sombre) | `bin/video-studio/cast-skins.mjs:120` (`FACES` : blush, crying, sweat_drop, gloom, anger_vein…), `src/vrm-face.js:1-8` (calques FX_blush, FX_tears, FX_sweat du VRM) | Changement d'état **du visage** clé par clé dans le plan (`shots[].faces: "sad > crying"`) | Bien utilisé : blush 34, crying 19, sweat_drop 56, gloom 36 |
| Tenue des personnages VRoid | `bin/agent/video-cast-tool.mjs:11` (recette : tops, bottoms, onepiece, shoes, glasses, hat, neck, makeup) ; `bin/video-studio/cast.mjs:1-4` (une figure par nom) | **Une tenue par personnage et par épisode.** Pas de garde-robe par plan, pas d'habit qu'on enlève | — |
| Changer de figure d'un plan à l'autre | `bin/video-studio/presence.mjs` (`shots[].present`), `cast-skins.mjs:1-7` (skin par `subject`) | Contournement possible : deux membres du cast (« Brock », « Brock déchiré ») au même endroit, `present` qui bascule. Pas prévu, pas documenté, il faut animer les deux | 0 |
| Cheveux et vêtements souples | `cast-skins.mjs:5,171` (springs), vent `manual.mjs:63` | Mouvement secondaire seulement | — |
| Matériau / couleur qui change dans le temps | pistes d'objet = `pos`, `quat`, `vis`, `lvl` seulement (`src/object-travel.js:72-115`) | **Rien** : pas de piste couleur, matériau ou taille | — |
| Décalcomanies (flaque, tache, trace) | recherche `decal` dans `src/` et `bin/` : 0 résultat | **Rien.** Contournement : une primitive plate colorée posée au sol + `appears` | — |
| Plans d'insert | `bin/video-studio/shot-kind.mjs:1-6`, `bin/video-studio/motion-shots.mjs:149` | Insert = caméra sur un objet, **sans animation** (pose figée de l'image animée la plus proche) | 63 plans sur 468 (35 inserts, 28 broll) |
| Règle qui pousse au geste dans le vide | `bin/video-studio/manual.mjs:31` (« one visible physical action… a verb with a hand, an object or a direction ») et `:37` (« An action the engine cannot play is said before the shot is animated, with the nearest one it can play (an open hand or a point) ») | L'agent est invité à remplacer l'effet par un geste ; aucune consigne ne parle d'état avant/après | — |

---

## 3. Classement des manques et fréquence

Un moment peut porter plusieurs tags.

Les 199 moments se répartissent en 67 dans le lot A (afno, ep-7707, 0jjs, f3e2, kwo), 55 dans le lot B (plombier, h99, ep-76079, e3re6) et 77 dans le lot C (dd8f, speed-pari, euhkk, xnlyi, fbi, ujwhn, 7708080, vs3g).

Classes :
- **(i)** le moteur sait le faire, l'agent ne l'utilise pas : problème de consigne ;
- **(ii)** le moteur sait presque : petit ajout ;
- **(iii)** il manque une vraie fonction.

| Manque | Moments | Classe | Pourquoi | Preuves typiques |
|---|---|---|---|---|
| **CONSIGNE** : objet présent mais jamais tenu, posé, passé ou déplacé ; accessoire non attaché | **55** | (i) | `hold`, `carry`, `place`, `release` existent (`engine.js:91-130`), tout comme `move` (`:132`) et `ride {joint}` (`:138`) | vs3 : glaçons, sacs, cahier jamais tenus. e3re6 : la feuille et le crayon. fbi : pas de téléphone ni d'arme. Plombier S32 : le bureau que Théo devait reculer |
| **PROP_VIS** : objet qui apparaît ou disparaît, ou état « après » posé trop tôt | **39** | (i) pour l'essentiel | `shots[].appears`/`gone` (`presence.mjs:27-35`) et `hide`/`show` (`engine.js:145`) existent : 2 plans sur 468 s'en servent. Il manque aussi un **contrôle** qui repère un objet d'état visible avant sa cause : c'est de la classe (ii) | h99 : flaque et serrure cassée dès S1. afno : mousse dès S21. vs3 : neige dès S4. ep-76079 : couteau et gyrophares |
| **PROP_ANIM** : porte, couvercle, objet renversé, lancé, qui tombe | **35** | (i) dans la plupart des cas, (ii) pour les portes de bibliothèque | `tip` (pivot, axe, angle), `launch` (vol et rebond) et `move` existent : `tip` n'a jamais servi. Limite relevée par le moteur dans kwo : « la porte de service est un objet composite : le battant ne peut pas être animé seul » | fbi S4 : porte fermée pendant l'irruption. ep-76079 : laptop, stores, portière. 7708080 S6 : la carte jetée. afno S66 : la porte claquée |
| **ECRAN** : écran qui s'allume ou dont le contenu change | **25** | (ii) | Le calque `screen` existe (`overlay-cues.mjs:9`) mais il est 2D. L'écran 3D du décor reste figé. `object.glow` suit une piste `lvl` (`studio-elements.js:56`, `object-travel.js:111`), mais seul l'ancien moteur l'écrit (`motion3/take.js:39-43`). Une partie relève de (i) : des inserts de téléphone **sans calque `screen`** (7708080 S12, S17, S24 ; ujwhn S13) | xnlyi : TV et laptop figés. ujwhn : commentaire effacé. speed-pari S12-S13 : écran éteint |
| **CONTACT** : prendre le bras, serrer dans ses bras, tendre un objet, embrasser | **25** | (i) environ 15, (iii) environ 10 | (i) : une cible de main sur le corps d'un autre existe (`{joint, of}`, `engine.js:69`), mais elle n'a servi qu'une fois. Passer un objet de main en main existe aussi (`engine.js:95-97`). (iii) : entraîner, tirer ou rattraper un corps, ou le faire tomber sous des objets, ce qui n'est pas fait (`README.md:180`) | ep-76079 S10, S20 : le bras attrapé. afno S35 : tiré derrière l'armoire. h99 S36 : rattrapée. euhkk S12 : maillot jamais reçu |
| **DECAL** : flaque, tache, trace, écriture qui avance | **18** | (iii), avec un contournement (i) | Aucun code de décalque (`decal` : 0 résultat dans `src/` et `bin/`). Contournement : une primitive plate posée au sol, ou un `object.text` (`studio-elements.js:57`), plus `appears` | 7708080 S33 : rayure sur la portière. e3re6 : les lignes écrites. kwo : éclaboussures de soda. afno : pull taché, sol sale |
| **TENUE_PLAN** : tenue différente selon le plan | **14** (afno : 9) | (ii) | Une recette VRoid par nom (`cast.mjs:1-4`) offre tops, onepiece, hat, glasses, makeup (`video-cast-tool.mjs:11`). Contournement : un deuxième membre du cast (« Camille papier ») et `shots[].present` pour basculer. Il faut une **garde-robe** : variantes d'un même personnage, choisies par plan | afno : la tenue en papier. Plombier : le costume. speed-pari : l'hôpital. euhkk : un t-shirt bleu contre un vrai maillot |
| **PROP_SWAP** : objet intact → cassé, plein → vide, fermé → ouvert | **12** | (i) | Les paires `hide` A / `show` B, ou `gone` A / `appears` B, existent, et une version « après » se construit en primitives. Aucun épisode ne s'en sert ; fbi change de **décor** à la place | fbi S9 : pile de bureaux obtenue par 3 décors. euhkk S4 : feuille → 9 découpés |
| **FLUIDE** : verser, déborder, éclabousser, eau qui tourbillonne | **10** | (ii) pour les gouttes et les éclaboussures, (iii) pour une nappe qui coule | Les particules sont réglables (`effect-record.js:26-45` : `gravity`, `color`, `speed`, `spread`), mais il n'y a aucun préréglage d'eau. Pour une flaque qui s'étend, il n'existe pas de piste de taille (pistes : `pos`, `quat`, `vis`, `lvl`, cf. `object-travel.js:72`) | Plombier S18 : l'égout. afno S28-S30 : mousse et versement. vs3 S1, S13 : chasse d'eau. kwo : soda |
| **TENUE_IN** : mettre, enlever ou déchirer un vêtement dans le plan | **8** | (iii), avec un contournement (i) | Un VRM ne peut pas enlever un habit. Contournement : un accessoire en objet attaché au corps (`ride {joint:"Spine2"}`), qu'on lâche ou qu'on cache. C'est le cas du « 9 », de la cravate et des fiches | euhkk S5-S6 : le 9 épinglé puis qui craque. Plombier S36 : la cravate desserrée. afno S14 : les fiches scotchées |
| **ETAT_PERSO** : pâle, mouillé, blessé, larmes visibles | **8** | (iii) pour la peau et les habits, (i) pour un bandage attaché au corps | Le visage est couvert par les plaques (`cast-skins.mjs:120`). Rien ne change la teinte de la peau ou des habits dans le temps | Plombier S28 « toute blanche » : `gloom` et étalonnage froid. speed-pari S9 : Nendi sec sous la pluie. ep-76079 S37 : la coupure |
| **MAT_T** : lumière qui s'allume, flash, néons | **7** | (ii) | Les pistes `lvl` de `glow` et des lumières existent, mais aucun verbe `level` n'est prévu dans la spec lowvis (`engine.js:131-145`) | afno S49 : néons. kwo S14 : projecteur. ep-76079 S3 : écran du laptop |
| **CASSE** : objet qui se brise ou se déchire | **5** | (ii) | Faisable aujourd'hui en échangeant l'objet contre ses morceaux (`hide`, `show`, puis `launch` des morceaux), mais à construire à la main à chaque fois. Il manque un outil « casser » | h99 S22 : la serrure. euhkk S1, S6 : le papier |
| **AUTRE** : continuité entre plans, scène imaginée, foule, instrument, doigts, texte sur un objet | **16** | variable | Continuité d'un objet posé ou attaché (ventouse, sacs, montre) : (ii). Texte sur un objet : (i) avec `object.text`. Scène imaginée (« un égout déborde », « tes toilettes ») : (i), un plan de coupe dans un décor court. Instrument, doigts, foule : (iii) | Plombier S13-S34. speed-pari S9. ep-7707 S25 |

**Bilan par classe.** On compte des moments distincts, de façon approximative, en gardant la classe la moins coûteuse quand un moment a plusieurs tags.

| Classe | Moments débloqués | Part |
|---|---|---|
| (i) consigne seule | environ 110 | 55 % |
| (ii) petit ajout | environ 55 | 28 % |
| (iii) vraie fonction | environ 35 | 17 % |

Ce qui débloque (i) : CONSIGNE, la majorité de PROP_VIS, PROP_ANIM avec `tip`/`launch`, PROP_SWAP, le contact simple, et les accessoires attachés au corps.
Ce qui débloque (ii) : la garde-robe par plan, le verbe `level`, les préréglages d'eau, l'écran 3D, la continuité, le contrôle de l'état « après » posé trop tôt, l'outil « casser ».
Ce qui relève de (iii) : décalques, liquide qui coule, vêtement retiré, teint de la peau, corps entraîné.

## 4. Lots proposés, du meilleur rapport impact/effort au moins bon (sans code ici)

Rappels de la mémoire projet appliqués aux lots :
- toute consigne doit exister **côté MCP** (manuel MCP, `motion_manual`, SKILL), pas seulement dans le prompt Studio ;
- les contrôles restent des **conseils**, jamais bloquants ;
- les plans de coupe et la variété des cadrages restent permis ; un insert doit simplement **montrer le changement**.

| Ordre | Lot | Contenu | Moments débloqués | Effort | Classe |
|---|---|---|---|---|---|
| 1 | **C1 Consigne « cause → effet visible »** | Dans `manual.mjs` (PLAN, KEY_MOMENT, PRESENCE), `video-cues.mjs`, `director-messages.mjs`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md` et les descriptions MCP, cinq règles :<br>1. Chaque changement que dit le texte a un objet qui change à l'écran : tenu, posé, passé, lancé, basculé, caché ou montré.<br>2. On ne pose jamais l'état « après » au décor avant sa cause : on le déclare avec `appears` au plan qui le montre, et l'état « avant » avec `gone`.<br>3. Un insert sur un écran porte un calque `screen`.<br>4. Un accessoire porté (badge, numéro, cravate, sac) est un objet attaché au corps, et il le reste dans les plans suivants.<br>5. On retire de `manual.mjs:37` la phrase qui renvoie au « geste le plus proche » quand un objet existe.<br>Ajouter au manuel de mouvement un exemple court par verbe sous-utilisé : `tip` pour une porte, un gobelet, un ordinateur qu'on referme ; `launch` pour un objet jeté ; une paire `hide`/`show` pour un échange d'état ; `{joint, of}` pour une main sur l'épaule | environ 110 (CONSIGNE 55, PROP_VIS environ 30, PROP_SWAP 12, PROP_ANIM environ 25, CONTACT environ 15 ; les tags se recouvrent) | S (texte seul) | (i) |
| 2 | **C2 Continuité et contrôle de l'état « après »** | (a) Un objet posé (`place`) ou attaché (`ride`) garde sa place dans les plans suivants du même décor, comme un objet tenu (`heldFromBefore`).<br>(b) Un conseil dans `video_check_shots` repère un objet d'état visible avant le plan qui le cause : son nom contient renversé, cassé, flaque, ouvert, allumé, ou bien un insert le cadre plus tard.<br>(c) Un champ de plan `shots[].changes: [{ object, becomes, at }]`, compilé en `gone`/`appears` ou `hide`/`show` | environ 45 | M | (ii) |
| 3 | **C3 Garde-robe par plan** | Dans `cast.json`, des variantes d'un personnage (même visage et mêmes cheveux, tenue ou maquillage différents) choisies par `shots[].wear` ou par plage de plans. Un seul animé : la figure (skin) change selon le plan, sans dupliquer la motion. Coût : environ 45 s de génération VRoid par variante | 14 (afno : 9), plus une partie de TENUE_IN et d'ETAT_PERSO (bandage, tenue d'hôpital) | M | (ii) |
| 4 | **C4 Lumière, écran et eau** | (a) Un verbe `level` dans la spec lowvis pour `glow` et les lumières, qui écrit la piste `lvl` existante : écran qui s'allume, néon, gyrophare, flash.<br>(b) Des préréglages de particules `water`, `splash`, `drip` et `foam` à partir des champs existants.<br>(c) Un calque `screen` projeté sur l'écran 3D du décor, en texture, par plage de temps | MAT_T 7, FLUIDE environ 6, ECRAN environ 20 | (a, b) S ; (c) M | (ii) |
| 5 | **C5 Objets « kit d'état »** | Variantes « après » prêtes à poser à côté de l'objet intact : cassé, renversé, ouvert, plein ou vide, déchiré en 2 ou 3 morceaux. Plus un outil « casser » qui échange l'objet contre ses morceaux avec un petit lancer | CASSE 5, PROP_SWAP 12, une partie de PROP_ANIM (portes composites de bibliothèque : battant séparé) | M | (ii) |
| 6 | **C6 Décalques** | Un objet « marque » plat qui épouse une surface (sol, mur, portière, papier, vêtement), avec une couleur et une forme ; son apparition ou sa croissance se fait par paliers `hide`/`show`, ou par une piste de taille. Écriture progressive : `object.text` par paliers | 18 | M-L | (iii) |
| 7 | **C7 Corps contre corps** | Entraîner, tirer, rattraper, porter un autre personnage (le moteur ne fait que des cibles de main aujourd'hui) | environ 10 | L | (iii) |
| 8 | **C8 Vêtement et peau dans le temps** | Teinte ou humidité des habits et de la peau par plage de temps (mouillé, pâle, sale) ; vêtement retiré dans le plan | ETAT_PERSO environ 6, TENUE_IN environ 5 | L | (iii) |

Ordre conseillé : C1 d'abord. Il n'y a pas de code moteur et la moitié des moments en dépend. On refait ensuite un épisode d'essai, plombier ou euhkkl4uvoa, pour mesurer avant de lancer C2 à C4.

## 5. Remarques annexes

- Dans `dd8f2vzcu3q-final.mp4`, l'insert de la montre (S18) arrive avec environ 0,5 s d'avance. Il tombe sous le mot « disparaît! » au lieu de « vider ses poches ». Cause probable : le mp4 est plus court que la timeline d'environ 0,875 s, soit la somme des transitions. À vérifier dans le master.
- `src/lowvis/README.md:181` dit encore que l'attache d'un objet au corps n'est pas faite. Or `ride {joint, of}` existe (`engine.js:138-144`, `ride.js`). Il faut aussi mettre à jour la ligne « doors », puisque `tip` permet une porte à battant séparé.
- Pour `afno-kwxt7s` (ancien pipeline), aucun objet n'est jamais tenu dans les 95 plans. La main reste à 0,7–3,4 m des objets, d'après les mesures sur les `clip.json`.
- `7708080951171026207` n'a jamais été animé (aucun `motions/`). Ses 14 moments sont jugés sur le plan, et aucun n'y prévoit le changement.

Fichiers de travail, hors dépôt : `/private/tmp/claude-502/s/394124409802/scratchpad/causalite/`. On y trouve les extraits par épisode (`dumps/`), les tableaux bruts (`tables-A.md`, `tables-B.md`, `tables-C.md`) et les images (`frames/`).
