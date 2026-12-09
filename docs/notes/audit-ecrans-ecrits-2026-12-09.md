# Audit : écrans et écrits à l'image (2026-12-09)

Lecture seule. Aucun rendu. Branche `feat/video-studio`.

Vocabulaire :
- **calque 2D (overlays)** : couche d'éléments dessinés en SVG par Chrome sans écran (headless), posée sur le montage par ffmpeg au master.
- **plan graphique** : plan sans clip 3D (`kind: "schematic"` ou `"title"`) ; le master lui donne un fond uni, le calque 2D le remplit.
- **insert** : très gros plan d'un objet (`kind: "insert"` + `focus`).
- **OTS** : plan par-dessus l'épaule. **POV** : vue subjective.

Constat principal : **le sujet n'est pas vierge.** Un calque 2D complet existe, avec accents, sans libass. Les plans d'insert existent aussi. Il manque l'élément « écran » et l'élément « écrit ». Aujourd'hui, les 11 inserts déjà prévus dans les 4 épisodes montrent un objet vide.

---

## 1. Existant (fichier:ligne)

### 1.1 Calque 2D : en place, utilisé
| Élément | Où |
|---|---|
| Types acceptés : `title chip dial gauge tag float marquee toast rings schematic` | `bin/video-studio/overlay-cues.mjs:8` |
| Plans graphiques (`schematic`, `title`), sans clip 3D | `overlay-cues.mjs:10-11` |
| Repères `at`/`until`/`dur` (mot, `S3+4`, `f:96`…) | `overlay-cues.mjs:17-24`, `:37-62` |
| Texte coupé à 240 caractères par prop (coupe en UTF-16) | `overlay-cues.mjs:30` |
| Palette, polices `CCMono` / `CCTitle`, `caps()` à la française (accents gardés) | `overlay-svg.mjs:5-12`, `:26` |
| Positions nommées ; bas = y 0.78 | `overlay-svg.mjs:48-53` |
| Espace de dessin 1080×1920 en 9:16, petits éléments ×0,8 (`u`) | `overlay-frame.mjs:13-16` |
| Rendu PNG par Chrome sans écran, polices du dépôt intégrées hors ligne | `overlay-render.mjs:12-21`, `:77-112` |
| Cache par empreinte, manifeste `out/overlays/` | `overlay-episode.mjs:36-59`, `overlay-composite.mjs:14-16` |
| Pose au master par le filtre `overlay` (pas libass) | `overlay-composite.mjs:38-55`, `master.mjs:156`, `:180` |
| Fond uni d'un plan graphique | `overlay-composite.mjs:19-21` |
| `toast` : une ligne, police 32 px, sans retour à la ligne | `overlay-marks.mjs:56-64` |
| `tag` : texte + croix ou coche | `overlay-marks.mjs:5-20` |
| `marquee` : cadre de sélection + étiquette | `overlay-marks.mjs:39-54` |

### 1.2 Texte en 3D dans le Studio
| Élément | Où |
|---|---|
| Objet `text` : à plat (toute écriture) ou en relief (ASCII seulement) | `src/text/text-record.js:1-15` |
| Limites : 200 caractères, 8 lignes, taille 0,02 à 10 m | `text-record.js:32-33` |
| Texture canvas (`CanvasTexture`), blanc multiplié par `object.color` | `src/text/text-object.jsx:25-46`, `:70-85` |
| Police à plat : Inter puis polices système (varie selon la machine) | `text-object.jsx:15` |
| Matériau éclairé (`meshStandardMaterial`), pas émissif | `text-object.jsx:83` |
| Schéma agent `object.text` | `src/studio-agent-protocol.js:133` |
| Lueur d'objet `object.glow` (couleur, intensité, halo) | `studio-agent-protocol.js:131` |

Accès MCP : `place_object` n'offre que le catalogue de primitives (`src/scene-objects.js:72`), pas `text` (`TEXT_ENTRY` ajouté seulement au menu, `scene-objects.js:173`). `apply_batch` non plus. `studio_run` (`mcp/tool-handlers.mjs:1790`) peut sans doute lancer `object.add` kind `text` : non vérifié (pas d'éditeur connecté).

### 1.3 Plans d'insert et accessoires
| Élément | Où |
|---|---|
| `insert` = « l'écran du téléphone, la tasse… » | `bin/video-studio/shot-kind.mjs:1-8` |
| Caméra posée sur le `focus` par son nom | `focus.mjs:1-5` |
| Distance réglée sur la taille (téléphone 0,15 m, ECU à 0,3 m) | `framing.mjs:158-159` |
| Consigne « un insert quand la narration parle d'un objet » | `director-kinds.mjs:8-9` |
| `shots[].props` (« téléphone » trouve « Phone ») | `action-props.mjs:1-4` |
| OTS existant (règle des 180°) | `axis-reverse.mjs:18` |
| Bibliothèque d'assets : externe (Polyfork, Poly Pizza), aucun téléphone ni papier intégré | `mcp/asset-library.mjs:1` |

### 1.4 Sous-titres
- Générateur ASS : `bin/video-studio/subtitles.mjs:1`.
- Le master exige le filtre `ass` : `master.mjs:152`, message `preflight.mjs:39`.
- Sur ce poste : `ffmpeg -filters` ne liste ni `ass`, ni `subtitles`, ni `drawtext`. Il liste `overlay` et `perspective`.

### 1.5 Consignes
| Consigne | Où |
|---|---|
| Calque 2D décrit en détail, « No speech bubbles, no captions of the voice » | `plugins/cozyclay/skills/cozyclay-video/SKILL.md:98-104` |
| SKILL dit « le texte 3D du Studio est ASCII seulement » : vrai pour le relief, faux pour le plat | `SKILL.md:99` vs `text-record.js:9-11` |
| Côté MCP : seule la liste des types, dans la description de `video_plan` | `mcp/video-studio.mjs:121` |
| `video_manual` ne nomme que le champ `overlays`, pas les types | `bin/video-studio/manual.mjs:20` |
| Directeur Studio : calque 2D « avec parcimonie » | `director-messages.mjs:63` |
| Récit long : « chaque phrase se lit dans un plan sans texte à l'écran » | `director-long.mjs:21` |
| Agent de l'app : « there is no 2D overlay layer » | `bin/agent/main-prompt.mjs:22` |

Incohérence : les messages citent un outil `video_overlays` (`overlay-composite.mjs:28`, `master.mjs:156`). Il n'est pas enregistré dans `mcp/`. Seul `video_render_clips` dessine le calque (`render-clips.mjs:202`).

---

## 2. Besoins par épisode

Les 4 épisodes demandés sont en français (`lang: fr`).

### 2.1 Tableau
| Épisode | Moment (script) | Plans | Objet aujourd'hui | Traitement de l'info |
|---|---|---|---|---|
| ep-7707761003336895775 | Pancarte « Invite-moi à sortir » trouvée et lue | S23 insert ECU, S24, S25 insert CU | `pancarte` : cube jaune pâle, sans texte | Voix + `tag` 2D « INVITE-MOI À SORTIR » (S25→S26) |
| ep-7707761003336895775 | Pancarte recollée dans le dos de Chloé | S30, S31, S32 insert ECU, S35 | même cube vide | Voix seule |
| h99oryz_7_g | Katie brandit son téléphone (accroche) | S1 | `phone` (mesh importé) | Rien |
| h99oryz_7_g | Menace anonyme reçue | S5 insert ECU | `menace` : cube + `sceau_menace` + `ligne_menace_2` (fausses lignes en cubes) | Voix + `chip` « MENACE ANONYME » |
| h99oryz_7_g | Affiche des sélections de cheerleading | S11, S12 insert ECU | `affiche_cheerleading` : cube vide | Voix seule |
| h99oryz_7_g | Carte de l'académie militaire | S15, S16 insert | `badge_militaire` | Voix + `chip` « ACADÉMIE MILITAIRE » |
| h99oryz_7_g | Photo du baiser prise puis envoyée aux parents | S24 | `phone` | Voix + `toast` « Photo envoyée aux parents » |
| h99oryz_7_g | Casier d'Alice : menaces et photos de Katie | S30, S31 insert ECU | `preuves_casier`, `note_menace_casier`, `photos_katie_casier` : cubes vides | Voix seule |
| 0jjs-00fzwo-v3 | La partie en cours sur l'écran de jeu | S1, S2, S3, S5, S6, S11, S13 | `écran de jeu` : sculpt, boîte bleu-vert, sans contenu ni lueur | Dialogue seul |
| 0jjs-00fzwo-v3 | Chat vocal entre coéquipiers | S9 insert (casque) | casque sculpté | Dialogue seul |
| 0jjs-00fzwo-v3 | « Encore un 15 sur 20 ? » (copie notée) | aucun plan | aucun | Voix seule |
| 7708080951171026207 | Carte de rendez-vous sur le frigo, heure, Dr Patel | S3, S4, S6, S7 insert « son heure imprimée » | `carte de rendez-vous médical` : sculpt sans texte | Voix seule |
| 7708080951171026207 | Page Facebook du Dr Patel, photo de famille | S12 insert « affichant la photo », S13 | `téléphone d'Emma` : sculpt, écran bleu-vert uni | Voix seule |
| 7708080951171026207 | Tentative d'appeler un Uber | aucun plan dédié | — | Voix seule |
| 7708080951171026207 | Le téléphone de Charles vibre, retourné | S17 insert | `téléphone de Charles` : sculpt, écran uni | Voix seule |
| 7708080951171026207 | Message de Julie avec un cœur, écran verrouillé (pivot) | S23, S24 insert « le message de Julie et le cœur » | même écran uni | Voix seule |

### 2.2 Comptes
| Épisode | Moments d'histoire | Inserts prévus sur l'objet | Proxy 2D actuel | Écrits de décor vides |
|---|---|---|---|---|
| ep-7707761003336895775 | 2 | 3 (S23, S25, S32) | 1 `tag` | 7 (3 tableaux, 4 affiches) |
| h99oryz_7_g | 6 | 4 (S5, S12, S16, S31) | 3 (`chip` ×2, `toast`) | 10 (8 posters, menu, tableau) |
| 0jjs-00fzwo-v3 | 3 | 0 (+1 B-roll S2 sur l'écran) | 0 | 1 affiche |
| 7708080951171026207 | 5 | 4 (S7, S12, S17, S24) | 0 | — |
| **Total** | **16** | **11** | **4** | **18** |

Lecture : 12 moments sur 16 passent par la voix seule. Les 4 autres ont un proxy 2D (pastille ou bandeau), pas l'objet. Les 11 inserts filment un objet vide : le plan existe, l'information manque.

### 2.3 Autres épisodes (survol par mots-clés)
| Épisode | Moment | Traitement |
|---|---|---|
| ep-7607928841037712671 | Photo prise par la fenêtre sur l'ordinateur, message « Elle a l'air appétissante » | S8 insert « écran lumineux » + `marquee` « FENÊTRE · PHOTO_02.JPG » + `toast` du message |
| fbi-found-me | SMS de maman « Ne le fais pas » ; appel aux secours | S1 insert téléphone, S2 ; rien à l'écran |
| afno-kwxt7s | Le téléphone vibre : convocation à 8 h | S79 + `toast` « 08:00 · CONVOCATION — BUREAU DE M. MOREAU » |

Les agents détournent déjà `toast`, `tag` et `marquee` pour faire passer un message. Le besoin est réel et récurrent.

---

## 3. Possibilités comparées

### 3.1 Tableau
| Piste | Gain histoire | Gain variété | Lisibilité 9:16 | Coût / palier | Risque principal |
|---|---|---|---|---|---|
| (a) Texture sur la surface 3D | Fort | Fort (OTS, POV, insert, objet en main) | Bonne en ECU/CU seulement | Élevé, P2 | Écran sombre sous la lumière, taille de l'écran d'un asset inconnue |
| (b) Insert 2D plein cadre (ou carte sur l'insert 3D) | Fort | Moyen (un plan nouveau, plat) | La meilleure : taille maîtrisée | Faible à moyen, P2 | Rupture de l'image 3D si abusé |
| (c) Bulle flottante près du personnage | Moyen (réaction + info dans le même cadre) | Nul | Bonne si la bulle est grande | Faible, P1 | Contredit « No speech bubbles » ; cache le visage ; position du perso inconnue du calque |
| (d) Insert 3D sur l'objet texturé | Fort | Fort | Bonne | Faible **après** (a) | Dépend de (a) |
| (e) Texte 3D à plat existant sur les écrits | Moyen | Moyen (les écrits lus dans le décor) | Bonne en CU | Faible, P1 | Une seule police grasse, pas de fond, rendu selon la machine |
| (f) Écran allumé par `object.glow` | Faible (« l'écran s'allume ») | Faible | Rien à lire | Nul (consigne) | Lueur sur tout l'objet (non vérifié) |
| (g) Remplacement d'écran au master (`perspective` + `overlay`) | Fort | Fort | Bonne | Élevé, P3 | Coins de l'écran à suivre à chaque image ; fragile si la caméra ou la main bouge |

### 3.2 Détail

**(a) Texture générée sur l'objet 3D**
- Idée : un enregistrement `object.screen` (ou `object.text` étendu) : fond, lignes, style `phone|page|card|sign`, émissif pour un écran.
- Gain : l'information vit dans le monde. Un même objet se lit en OTS, en POV, en insert, et suit la main (`parent` et `attach` existent).
- Lisibilité : en ECU, l'écran couvre la moitié du cadre (environ 600 px de large) : 5 lignes de 40 px passent. En plan moyen ou en OTS, l'écran fait 60 à 120 px : rien ne se lit, seul l'effet « écran allumé » reste. Estimation, non mesurée.
- Fichiers : `src/text/text-record.js`, `src/text/text-object.jsx` (ou un nouveau `src/text/screen-object.jsx`), `src/studio-agent-protocol.js`, `src/scene-objects.js`, `mcp/tool-handlers.mjs` (exposer `text`/`screen`), `bin/video-studio/dress-set.mjs` et `manual.mjs` (consigne).
- Palier : **P2** (modèle d'objet, plusieurs couches, plus de 3 fichiers).
- Demande MCP : `place_object { kind: "screen", parent: "téléphone d'Emma", screen: { style: "phone", lines: ["Julie ♥", "Est-ce qu'elle est déjà partie ?"] } }`.
- Risques : matériau éclairé, il faut un matériau non éclairé (`toneMapped: false`) ; repli des polices système ; crénelage ; la main cache l'écran ; la face écran d'un GLB importé est inconnue, donc il faut poser un plan enfant.

**(b) Insert 2D composé hors 3D**
- Idée : deux éléments du calque 2D :
  - `phone` : écrans `lock` (notification), `thread` (fil de messages), `call` (appel entrant), `photo`, `page` (profil fictif) ;
  - `paper` : styles `note`, `letter`, `card`, `sign`, `grade` (copie notée), `poster`.
- Deux modes :
  - plan graphique plein cadre (`kind: "screen"` ou `"page"` ajouté à `GRAPHIC_KINDS`) ;
  - carte posée sur l'insert 3D existant : on voit l'objet en 3D, puis la carte entre au centre.
- Gain : couvre 14 des 16 moments, dans les 4 épisodes. Variété : un vrai plan d'insert lisible. Il remplace les proxys `toast`/`chip`.
- Lisibilité : on maîtrise tout. Téléphone dessiné sur environ 860 px de large. Corps ≥ 48 px dans l'espace 1080. 28 caractères par ligne au plus, 4 lignes au plus. Zone y 0,12 à 0,75 : le bas est réservé aux sous-titres. Durée ≥ max(1,5 s ; 0,6 s + caractères ÷ 15). Le message de Julie (49 caractères) tient donc environ 3,9 s. À comparer : `toast` affiche 32 px × 0,8 ≈ 26 px, trop petit pour un message.
- Fichiers : nouveaux `bin/video-studio/overlay-phone.mjs` et `overlay-paper.mjs` (moins de 250 lignes chacun) ; `overlay-frame.mjs:8-10` (ELEMENTS, LAYER) ; `overlay-cues.mjs:8-14` (types, durées, plans graphiques) ; `mcp/video-studio.mjs:121` (description) ; `manual.mjs` ; `SKILL.md:98-104` ; `test/verify-video-studio-p42.mjs`.
- Palier : **P2** (UX visible, plus de 3 fichiers). Risque technique faible : fonctions pures, testables par `describeFrame` sans rendu.
- Demande MCP :
  ```json
  { "type": "phone", "at": "S24", "until": "S25", "screen": "lock",
    "clock": "17:42", "items": [{ "from": "Julie", "heart": true, "text": "Est-ce qu'elle est déjà partie ? Je suis dehors." }] }
  { "type": "paper", "at": "S25", "style": "sign", "text": "Invite-moi à sortir", "full": true }
  ```
- Risques : un aplat casse l'immersion si on l'enchaîne. Il faut un fond qui ne soit pas un dégradé sombre en bord de cadre (pas de vignette). Le mode « carte sur insert 3D » ne s'aligne pas sur l'objet : il le couvre.

**(c) Bulle flottante**
- Idée : un `toast` stylé « message reçu » placé près du personnage.
- Gain : la réaction et l'information dans le même cadre, comme dans le genre. Variété nulle.
- Lisibilité : bonne avec une bulle de 700 px et un texte de 48 px.
- Fichiers : `overlay-marks.mjs` (ou un nouveau fichier), `overlay-frame.mjs`, `overlay-cues.mjs`. **P1**, mais consigne à changer.
- Demande MCP : `{ "type": "bubble", "at": "w:120", "position": { "x": 0.7, "y": 0.3 }, "from": "Maman", "text": "Ne le fais pas" }`.
- Risques : contredit `SKILL.md:100` (« No speech bubbles »), donc **décision produit**. Le calque ne connaît pas la position du personnage à l'écran : placement à la main. Peut cacher un visage.

**(d) Insert 3D sur l'objet texturé**
- Ne coûte presque rien une fois (a) fait. Le cadrage d'un petit focus existe (`framing.mjs:158`). L'OTS existe (`axis-reverse.mjs`).
- À ajouter : la vérification que la face écran regarde la caméra, et une consigne POV (« caméra à hauteur des yeux du personnage, derrière l'épaule »).
- Palier : P1 après (a).

**(e) Texte 3D à plat sur les écrits** (déjà dans le Studio)
- Pancarte, affiche, tableau noir (lettres blanches sur fond sombre), panneau, carte.
- Le texte prend `object.color` : du texte sombre sur une pancarte pâle est possible.
- Manque : l'accès MCP (`place_object` ne propose pas `text`) et la consigne dans `dress-set`.
- Fichiers : `mcp/tool-handlers.mjs` (kind `text` + champ `text`), `bin/video-studio/dress-set.mjs` ou `director-props.mjs` (consigne), `manual.mjs`. **P1/P2.**
- Demande MCP : `place_object { kind: "text", parent: "pancarte", text: { value: "INVITE-MOI\nÀ SORTIR", size: 0.04 }, color: "#1a1230" }`.
- Risques : police unique en gras (Inter 700), pas d'écriture manuscrite ; polices système en repli ; matériau éclairé.

**(f) Écran allumé** : une consigne seulement. « Un écran qui porte l'histoire reçoit `object.glow` pendant le plan. » Ça signale l'écran en plan large. Non vérifié sur un sculpt à plusieurs pièces.

**(g) Remplacement d'écran au master** : `perspective` et `overlay` existent dans ce ffmpeg. Il faudrait les 4 coins de l'écran projetés à chaque image depuis la caméra du Studio. Envisageable seulement pour un insert à caméra fixe. À écarter au début.

---

## 4. Contraintes

| Contrainte | Conséquence |
|---|---|
| Aucune vraie marque | Interfaces génériques, sans logo. Pas les couleurs signature : bulle bleue et verte d'iMessage, vert et fond beige de WhatsApp. Le script 7708 cite « Facebook » et « Uber » : la voix peut les dire, l'image montre un « profil » et un « VTC » fictifs. Ajouter une liste de marques refusées dans le texte des éléments (erreur au plan, testable). |
| Licence des polices | Dans le dépôt, toutes en OFL 1.1 : Inter, JetBrains Mono, IBM Plex Sans, Instrument Serif (`public/fonts/README.md`). Le calque n'intègre que Inter et JetBrains Mono (`overlay-render.mjs:14`). Pour une lettre manuscrite : Instrument Serif italique, déjà là, ou ajouter une police OFL avec son fichier de licence et une ligne au README. Jamais SF Pro ni Apple Color Emoji (licence Apple, absentes du worker Linux). |
| Langue | Le texte suit `episode.lang` (fr partout). Pas de mot d'interface figé (« maintenant », « Glisser pour déverrouiller ») sans table fr/en. Mieux : des icônes, et seulement le texte écrit par l'agent. Les messages en minuscules, sans `caps()`. |
| Accents et Unicode | Le calque 2D rend les accents (`SKILL.md:99`). Les woff2 sont des sous-ensembles « latin » : couverture de « » ’ œ probable, non vérifiée. Les émojis (❤, 😂) ne sont dans aucune police : dessiner le cœur en SVG, refuser ou remplacer les émojis. Coupe à 240 caractères en UTF-16 (`overlay-cues.mjs:30`) : elle peut casser une paire. 3D : relief ASCII seulement, plat selon les polices système. |
| ffmpeg sans libass | Confirmé : ni `ass`, ni `subtitles`, ni `drawtext`. Le seul chemin du texte au master est le PNG de Chrome + `overlay`. Les pistes (b) et (c) passent ; un `drawtext` ne passerait pas. |
| Pas de vignette | Le fond d'un plan plein cadre est uni ou texturé, jamais assombri sur les bords. |
| Consigne côté MCP | Tout nouveau type va dans `manual.mjs` (`video_manual`) **et** dans la description de `video_plan` (`mcp/video-studio.mjs:121`), pas seulement dans `SKILL.md`. Corriger au passage : `video_overlays` cité mais absent ; « No speech bubbles » à préciser (une carte de message n'est pas une bulle de parole) ; `SKILL.md:99` sur l'ASCII. |
| 250 lignes | `plan.mjs` (272) et `mcp/video-studio.mjs` (252) dépassent déjà : ne pas les allonger. Le nouveau code va dans de nouveaux fichiers `overlay-*.mjs`. |
| Tests | p1 à p41 sont pris. Prochain : `test/verify-video-studio-p42.mjs`. |
| Zone des sous-titres | Le bas du cadre 9:16 (un cinquième) appartient aux sous-titres (`SKILL.md:100`). |

---

## 5. Ordre recommandé

**Lot 1 (minimal, le plus rentable) : (b) écran et écrit en 2D. P2.**
- `overlay-phone.mjs` : `lock`, `thread`, `call` d'abord ; `photo` et `page` ensuite.
- `overlay-paper.mjs` : `note`, `card`, `sign`, `grade`.
- Deux modes : plan graphique (`kind: "screen"` / `"page"`) ou carte sur l'insert 3D.
- Liste de marques refusées, cœur en SVG, émojis refusés.
- Consigne dans `manual.mjs`, `video_plan`, `SKILL.md`. Test p42 sur `describeFrame` (état, durées, refus).
- Couvre 14 des 16 moments. Remplace les `toast` et `chip` détournés.

**Lot 2 : écrits dans le décor (e) + écrans allumés (f). P1/P2.**
- Exposer `text` à `place_object`. Consigne `dress-set` : « un écrit qui porte l'histoire reçoit un objet texte enfant, de couleur sombre ».
- Consigne `glow` pour un écran qui porte l'histoire.

**Lot 3 : écran texturé en 3D (a) + inserts, OTS et POV (d). P2.**
- À lancer quand le lot 1 a prouvé le besoin d'OTS et de POV.

**Hors plan, sauf décision de Pulsy :**
- (c) bulle : décision produit, elle contredit la consigne actuelle.
- (g) remplacement d'écran au master : trop fragile.

---

## 6. Non vérifié

- Aucun rendu : toutes les tailles et durées de lecture sont des estimations.
- Contenu des textures des GLB importés (le téléphone de h99, les posters `mesh-eb00…`) : il peut y avoir du texte ou une marque.
- `studio_run` accepte-t-il `object.add` kind `text` ? Pas d'éditeur connecté.
- `object.glow` sur un objet texte ou sur une seule pièce d'un sculpt.
- Couverture « » ’ œ des woff2 « latin ».
- Existence de l'objet `badge_militaire` dans le décor de h99 (vu seulement dans le plan S16).
- Les épisodes autres que les 4 demandés : survol par mots-clés seulement.
- Rendu des objets texte par le Studio sans écran (polices de repli sur le worker).

## 7. Complément : télé, écran de PC, tablette (2026-12-09)

- Recommandation révisée : le lot 1 livre un élément `screen` générique, avec un style par appareil, au lieu d'un élément `phone` seul. Le `paper` reste à part.
  - `phone` : vertical. Message, appel, notification, photo.
  - `laptop` / `monitor` : 16:10. E-mail, document, page web, appel vidéo, photos, jeu.
  - `tv` : 16:9. Journal avec bandeau, match, émission, jeu, neige, éteint.
  - `tablet` : les deux orientations.
- Besoins réels couverts en plus : l'écran de jeu de 0jjs-00fzwo-v3 (S1, S2, S3, S5, S6, S11, S13 ; aujourd'hui une boîte bleu-vert, dialogue seul) et l'ordinateur de ep-7607928841037712671 S8.
- Technique : la même chaîne que le calque 2D. Le SVG est dessiné par Chrome sans écran, avec du HTML et du CSS dans un `foreignObject` pour les retours à la ligne. Un seul dessin sert au plein cadre et à la texture 3D.
- Particularités :
  - Écran horizontal en vidéo 9:16 : en plein cadre, zoomer sur la zone utile (la ligne de l'e-mail, le score), pas l'écran entier en petit.
  - Image animée (télé, jeu) : simple en 2D, image par image. En 3D, il faut renouveler la texture à chaque image (lot 3).
  - Lueur de l'écran sur le visage dans une pièce sombre : `object.glow` existe déjà (`src/studio-agent-protocol.js:131`).
  - Plans possibles : par-dessus l'épaule sur l'écran du PC, contrechamp écran → visage, télé allumée au fond d'un plan large.
- Plus tard : un écran qui montre une autre scène 3D (présentateur), par une cible de rendu. Coûteux.
- Outils : aucune nouvelle dépendance. `troika-three-text` est déjà présent par `@react-three/drei` pour le texte 3D avec accents. Les polices libres (OFL) s'ajoutent dans `public/fonts` : une manuscrite (Caveat ou Kalam) et Noto Emoji. Ni `satori` ni `resvg`, puisque Chrome est déjà là.
- Premier test du lot : vérifier que les polices couvrent « » ’ œ.
