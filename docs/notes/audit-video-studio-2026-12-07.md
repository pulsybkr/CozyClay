# Audit de la branche `feat/video-studio` — 2026-12-07

**Palier** P0 (lecture seule : aucun fichier du code modifié, aucun commit).
**Périmètre** : ce que la branche ajoute à `main` (35 commits, 157 fichiers, +14 683 lignes), surtout `bin/video-studio/`, plus les épisodes de `episodes/`.
**Limite de fond** : les médias manquent. Je n'ai vu **aucune image et entendu aucun son**. Tout ce qui suit vient du code et des données des épisodes (plans, projets 3D, rapports, notes du réalisateur). Un constat « visuel » est donc une déduction chiffrée, pas une observation.

---

## 1. Verdict

La chaîne tient debout : 8 vidéos sont sorties, à −14 LUFS, sans clip manquant. Le problème n'est pas la solidité, c'est que **presque rien de ce qui fait la qualité n'est bloquant**. Les contrôles mesurent, signalent, puis laissent passer. Six causes expliquent tes sept symptômes :

1. **Voix sans respiration.** 3,8 à 5,75 mots/s, 1 à 3 % de silence, 0 à 2 pauses par minute. Aucune coupe ne peut rendre dynamique un mur de paroles.
2. **Rythme mesuré mais jamais imposé.** Les alertes de rythme existent et ne bloquent rien ; la seule règle imposée (couper en fin de phrase) lie la durée des plans à la longueur des phrases.
3. **Deux règles de lumière qui se contredisent.** La consigne demande une image claire ; les contrôles pénalisent une image claire. Vérifié sur tes décors réels.
4. **Corps presque immobiles.** 73 % des images d'animation sont quasi figées, 15 à 17 os sur 65 bougent, les doigts jamais. Le moteur ne pilote que 17 articulations ; cheveux et vêtements ne sont pas simulés ; la bouche ne bouge jamais et une expression coupe le clignement.
5. **Le réalisateur corrige une fois, puis continue.** Décors « vides à 99 % », plans sans caméra, bruitages qui couvrent la voix : tout part en `notes` et la vidéo sort quand même.
6. **Effets et son pilotés par des consignes, pas par des contrôles.** Pas de musique demandée, particules prévues mais non posées, mouvements de caméra prévus mais perdus.

À part, hors qualité d'image : **une faille de sécurité** (exécution de code téléchargé, §3.L1) et **quatre chemins qui écrasent du travail sans prévenir** (§3.K1, §3.L).

Ordre de correction conseillé : §6.

---

## 2. Tes symptômes → causes

| Ce que tu constates | Cause principale | Preuve | Détail |
|---|---|---|---|
| Manque de dynamisme | Voix débitée d'un bloc ; caméras lentes (0,16–0,25 m/s) ; mouvements prévus perdus (7 sur 16 dans `kwo`) | mesures §3.A, §3.E | A, E |
| « Encore assez long » | Production : **138 min pour 61 s** (`kwo`). Vidéo : jusqu'à 59 s dans le même décor (`afno`), 33 % du temps en plans > 4 s (`kwo`) | `director.json`, `timeline.json` | A, H |
| Monotone | Pas de pause, pas de musique dans la vidéo faite par le réalisateur, ambiance qui redémarre à chaque coupe, 9–26 % de plans de coupe seulement | §3.A, §3.F | A, F |
| Décors faibles sur certains plans | Décors acceptés à « richesse 0,0/4, vide 99 % » après une seule correction ; un épisode fait à 100 % de cubes | `out/checks/*.decor.json`, projets | C |
| Images sombres | Contrôles de lumière contraires à la consigne ; baisser la lumière principale baisse aussi tout le reste ; figures anime converties en matière éclairée avec ombres dures ; cible de rattrapage basse ; étalonnages qui réassombrissent après | essai réel §3.B | B |
| Personnages rigides | 17 articulations pilotées sur 376 os ; mains d'un bloc ; cheveux et jupe non simulés ; pas d'animation de repos ; pas de mouvement de bouche ; clignement coupé par les expressions | mesure des os §3.D | D |
| SFX et effets limités | 4 à 8 bruits quelle que soit la durée ; effets 100 % en post-traitement 2D ; particules non vérifiées ; ralenti par duplication d'images | code + données | F, G |

---

## 3. Constats détaillés

Gravité : 🔴 plombe la qualité ou bug avéré · 🟠 limite nette · 🟡 fragilité.

### A. Rythme, dynamisme, longueur

- 🔴 **Voix trop dense, sans pause.** Réglage `tempo 1.3` × `speed 1.15` (≈ ×1,5). Mesuré dans `words.json` :

  | Épisode | mots/s | silence | pauses > 0,3 s | plus long silence |
  |---|---|---|---|---|
  | `ep-7607…` | 5,75 | 1 % | 0 | 0,17 s |
  | `fbi-found-me` | 4,9 | 2 % | 2 | 0,32 s |
  | `vs3gvytwbbo` | 4,5 | 1 % | 0 | 0,18 s |
  | `kwo-nz66ynq` | 4,35 | 3 % | 2 | 0,37 s |
  | `afno-kwxt7s` (long) | 3,84 | 2 % | 4 en 4 min | 0,56 s |

  Aucun temps mort = aucun moment pour un effet, un bruit seul, un regard. C'est la première cause de monotonie, avant le montage.
- 🔴 **Estimation de durée fausse.** `length.mjs:4` suppose `SPOKEN_WORDS_PER_SEC = 2.7`. Le débit réel est 1,4 à 2,1 fois plus élevé. Conséquence déduite (non testée) : un script calibré pour une durée cible donne une vidéo plus courte que prévu.
- 🔴 **Les alertes de rythme ne bloquent rien.** `auditPace` produit des avertissements (plans longs, monotonie, ouverture lente). L'étape `setup` du réalisateur ne les lit pas. `kwo` : 5 avertissements, livré tel quel — médiane 3,0 s, max 6,2 s, 4 plans > 4 s qui pèsent 33 % du temps, 18,7 coupes/min (contre 38 pour `fbi`, fait à la main).
- 🟠 **Coupe imposée en fin de phrase.** `director-gate.mjs:87-94` : coupe seulement sur `. ! ? … » :` et plan ≥ 29 images. Avec des phrases de 2,2 à 4,2 s, les plans ne peuvent pas être plus courts que les phrases. Impossible de couper sur une virgule ou un mot fort.
- 🟠 **Un plan = une utilisation.** Dans les 5 épisodes mesurés, segments = plans. Jamais de retour sur un plan, jamais de champ/contrechamp réutilisé. Chaque seconde de vidéo coûte un plan neuf à cadrer et à rendre.
- 🟠 **Longs séjours dans un décor.** 22 s (`fbi`), 33 s (`ep-7607`, `kwo`), **59 s** (`afno`). Rien ne plafonne.
- 🟠 **Peu de plans de coupe.** B-roll + inserts : 9 % (`ep-7607`), 12 % (`afno`), 14 % (`vs3`), 18 % (`fbi`), 26 % (`kwo`).
- 🟡 **Repères avec tiret refusés.** Essai réel de `resolveCue` : `"peut-être"` et `"est-ce"` → `Unsupported cue syntax` ; `"peutetre"` passe. La regex (`plan.mjs:48`) prend le tiret pour un décalage. `"homme"` ne trouve pas `l'homme`.

### B. Lumière

- 🔴 **Consigne et contrôles opposés.** La consigne (`director-light.mjs:8-10`) : `exposure 1,2–1,4`, `ambient 0,7–0,9`, lumière de face `range 0`, portée ≥ 1,5 × la distance. Les contrôles (`set-quality.mjs`) :
  - `:88` — intérieur avec `ambient ≥ 0,8` → « baisse-la vers 0,35–0,5 » ;
  - `:69-70` — lumière principale > 0,8 sans lampe de portée ≤ 4,5 m → « baisse à 0,6 ou moins, portée 2 à 4 m ».

  Le commit « brighter pictures » a changé la consigne, pas les contrôles. Le `SKILL.md` garde aussi l'ancienne règle. **Essai réel** (`assessSet` + `lightIssues` sur tes projets) :
  - `fbi` : les 4 décors intérieurs (les plus clairs : `ambient 0,8`, principale 1,35) sont signalés deux fois, pour « lumière plate » et « ambiance de studio » ;
  - `kwo` gymnase : signalé pour une principale à 0,9 ;
  - `afno` bureau et gymnase : lampes à 4,2–4,5 m (ce que demande le premier contrôle) signalées par le second comme « n'éclaire presque plus sa cible ».

  Il ne reste qu'une fenêtre étroite (portée 3,75–4,5 m, principale ≤ 0,8) que l'agent finit par viser.
- 🔴 **Troisième voix contraire : le prompt système de l'agent.** `bin/agent/studio-prompt.mjs:19` : « LOWER ambient (0.3-0.5) and exposure (0.65-0.9) », lampes d'intensité 3-6. Il arrive dans le même tour que la consigne du réalisateur (1,2–1,4 et 0,7–0,9, spots 10-20). C'est exactement ce que j'ai mesuré dans `custom-…-v8` : `ambient 0,40–0,43`, `exposure 0,85`.
- 🔴 **L'exposition n'est mesurée que sur 2 plans par décor.** `bin/agent/video-check-tool.mjs:34-42` : la mesure « trop sombre » ne tourne que dans le contrôle décor, sur les 2 plans les plus larges. Le contrôle plan par plan ne la fait pas, alors que son message parle de « plan trop sombre ». Un gros plan dans un coin sombre part au rendu sans alerte. Cela explique l'absence totale d'alerte « sombre » dans les fichiers de contrôle de tes épisodes.
- 🔴 **Baisser la lumière principale assombrit tout.** `src/stage-lighting.js:131-147` : l'ambiance et le débouchage sont multipliés par l'intensité de la principale. De 1,12 à 0,6 : débouchage −46 %, ambiance −30 %. Le conseil « baisse à 0,6 » ne crée pas du contraste, il éteint la scène.
- 🟠 **Résultat mesuré.** Fait par le réalisateur avant le correctif (`custom-…-v8`) : `ambient 0,40–0,43`, `exposure 0,85`, principale 0,5. Après (`kwo`) : `ambient 0,6`, `exposure 1,1`, principale 0,7 — encore sous la consigne. Faits à la main : `exposure 1,3`, `ambient 0,72`.
- 🟠 **Fond intérieur presque noir.** Preset `interior` : ciel `#2b2621` (`stage-lighting.js:74`). Tout trou dans le décor est une tache noire à l'image.
- 🟠 **Rattrapage timide et inégal.** `exposure-lift.mjs:9-10` : cible 105/255 (41 %), gamma ≤ 1,7, calculé **plan par plan** → la luminosité peut varier d'un plan à l'autre dans la même pièce. Le seuil « sombre » est à 80/255.
- 🟠 **On réassombrit après.** L'ordre est : rattrapage, puis étalonnages (`night` −0,09, `dread` −0,05, `noir`…), puis vignette et grain par défaut (`0,5`).
- 🔴 **Les figures anime perdent leur matière d'origine.** `src/imported-rig-root.js:17-25` : chaque matière VRM (style dessin animé, non éclairée) devient une matière standard éclairée. Perdus : couleur d'ombre, brillance des yeux, contour. Conséquence : le personnage dépend entièrement de la lumière de la scène — s'il fait sombre, il est sombre, là où un anime garderait un visage clair. Estimation de l'agent, non rendue : texture à ≈ 85 % côté lumière et 60 % côté ombre en preset `studio`, 28 % et 10 % en `night` ; cheveux quasi noirs.
- 🟠 **Ombres dures sur le visage.** `imported-rig-root.js:57-59` : toutes les mailles projettent et reçoivent des ombres, à bord dur. La frange projette donc une ombre sur le front et les yeux. Déduit du code, non vu.

### C. Décors

- 🔴 **Un décor vide passe.** Notes du réalisateur, après correction :
  - `kwo` gymnase : « richesse 0,0/4, vide 99 % » sur S3 et S10 ; contrôle suivant : 1,2 et 1,7/4, vide 37 % et 74 %. Livré.
  - `custom-…-v8` : salon 97 % vide, cuisine 99 % vide, personnages « restés au centre de la scène ».
- 🟠 **Qualité très variable selon qui construit.** Part de vrais modèles 3D (le reste = cubes et cylindres) : `fbi` **0 %** (194 primitives), `ep-7607` 41 %, `vs3` 54 %, `afno` 59 %, `kwo` 85 %. Le seul garde-fou (« toutes les surfaces sont en clay ») ne se déclenche que si **toutes** les primitives sont sans matière.
- 🟠 **Accessoires de jeu absents.** Le moteur de mouvement le dit lui-même dans les notes : pas de cadre, pas de robinet, assiette remplacée par un bloc, « table et chaises interprétées comme un bloc », porte qui ne s'ouvre pas.
- 🔴 **Juge en panne = contrôle réussi.** `judge.mjs:118-125` : si la clé existe mais que les appels échouent (clé expirée, limite de débit — tous les plans partent en parallèle —, délai de 20 s), chaque verdict vaut `{ error }`. Les deux fonctions qui en tirent des corrections ignorent les erreurs (`:160-168`). L'outil répond alors « jugé, aucun problème » et le réalisateur valide. Même trou si aucun plan de la scène n'est dans le plan de montage.
- 🟠 **Service de personnages lent = pas de personnages.** `bin/agent/video-cast-tool.mjs:33-36` : une sonde de 2 s sans réponse suffit à marquer le cast « indisponible » et à dire à l'agent de continuer. La vidéo sort avec les mannequins, sans nouvel essai. Une figure prend environ 45 s à produire : le service est souvent occupé.
- 🟠 **L'agent ne voit qu'une partie des images.** Storyboard : seule la page 1 (40 segments) lui est jointe ; sur `afno` (98 plans), la revue ne couvre pas les 58 derniers. Grilles de mouvement : toutes rendues, une seule jointe.
- 🟠 **Juge au mauvais référentiel.** `judge.mjs:22` décrit des « blocky mannequins made of boxes; a face is two short dark lines ». Le cast est en figures VRoid. Le juge note donc des images qu'on lui décrit mal. Sans `TYPESAFE_API_KEY`, pas de juge du tout.
- 🟡 **Mesure du vide grossière.** `view-fill` raisonne en boîtes englobantes ; tout objet > 6 m est classé « coquille ».

### D. Personnages

- 🔴 **Les mains sont un bloc.** `src/lowvis/README.md:177` : « Fingers and wrists: the hand is one piece ». Mesuré sur les prises : les 40 os de doigts ne bougent jamais (`ep-7607`, `afno`) ; les poignets non plus dans `ep-7607`. Notes : « l'ouverture des doigts est seulement suggérée », « la main est un bloc non articulé ».
- 🔴 **Peu d'os en mouvement.** Os qui bougent au moins une fois : 15/65 (`ep-7607`), 17/65 (`afno`), 31/65 (`kwo`). Jamais : épaules, `Spine1`, orteils.
- 🔴 **Pas d'animation de repos.** 73–74 % des images de prise ont tous les os à moins de 0,25° de l'image précédente ; 14–19 % seulement sont « vives ». Vitesse médiane du bassin : 0 m/s. Réserve : mesuré sur toute la prise, y compris quand le personnage est hors champ — le chiffre à l'écran est plus bas, non mesuré. Aucune respiration, aucun transfert de poids dans le code.
- 🟠 **Pose gelée dans les plans non animés.** `hold-pose.mjs` remplace la T-pose par la dernière pose : plus de T-pose (0 % mesuré), mais une statue. Jusqu'à 90 % d'images figées sur un personnage (`fbi`, « le tireur »).
- 🟠 **Contacts faux.** Notes : main à 147 mm, 259 mm, 4 cm de l'objet ; sac qui traverse le banc ; assise qui s'enfonce dans le canapé. `README.md:179-181` : collisions et accroche d'objet à la main « not done ».
- 🔴 **Cheveux, jupe, vêtements : aucune physique.** Le fichier VRM contient 26 chaînes souples (cheveux, jupe, poitrine, manches). Elles ne sont jamais simulées : `src/scene-mesh-cache.js:72-77` charge le fichier comme un simple modèle, la bibliothèque `@pixiv/three-vrm` n'est pas dans `package.json`. Sur 376 os, 52 sont pilotés, 324 restent figés. Cheveux et jupe suivent la tête et le bassin comme un bloc.
- 🔴 **La bouche ne bouge jamais.** Le fichier a les formes de bouche `aa/ih/ou/ee/oh`, mais la liste `FACES` (`cast-skins.mjs:12`) ne les contient pas et rien ne vient de l'audio ni des mots. Les yeux ne sont jamais orientés : regard fixe dans l'axe de la tête.
- 🔴 **Une expression coupe le clignement.** `src/vrm-face.js:78-83` applique la règle du fichier : 9 expressions bloquent le clignement, 11 le multiplient par `1 − poids`. Or `cast-skins.mjs:42` écrit toujours un poids de 1. Donc dès qu'un plan a une expression (86 plans sur 98 dans `afno`), le personnage ne cligne plus de tout le plan. Correctif simple.
- 🟠 **Taille des figures non compensée.** `src/character-playback.js:41` : seule la hauteur du bassin est mise à l'échelle. Les figures féminines ont un bassin à 90,9 cm contre 104,3 cm pour le squelette d'origine (rapport 0,87). Effets : pieds qui glissent d'environ 13 % de la distance parcourue, bassin trop bas sur une assise, mains qui n'arrivent pas où le mouvement a été calculé. Cohérent avec les écarts de contact des notes.
- 🟠 **Visages par paliers.** Une expression par plan à poids 1, avec un fondu de 6 images (0,25 s) qui démarre **après** la coupe : on voit l'expression du plan précédent se défaire au début de chaque plan. Figurants sans visage : 12 sur 39 dans `fbi`, 3 sur 13 dans `kwo`.
- 🟠 **Figure qui ne charge pas : aucun message.** `scene-mesh-cache.js:84-88` : en cas d'échec, le mannequin gris reste à l'image sans erreur ; côté rendu, attente de 240 s.
- 🟡 Si un plan est replanifié, la prise de mouvement n'est pas recalée (`sync-scene`).

### E. Caméras

- 🔴 **Mouvements prévus, caméras fixes.** Plans marqués « en mouvement » dans le plan mais fixes dans le projet : **7 sur 16** dans `kwo` (S2, S6, S7, S14, S15, S17, S19), 3 dans `fbi`, 1 dans `afno`. Aucun contrôle ne compare les deux. Cause probable (non prouvée) : un recadrage correctif réécrit une clé unique (`src/studio-agent-commands.js:400`) et le mouvement n'est jamais réappliqué. Note associée : « S11, S12, S13, S15, S18, S19 n'a pas de caméra » après deux corrections.
- 🔴 **Le rendu n'utilise pas la même interpolation que le Studio.** Rendu : `clip-frames.mjs:11-32`, linéaire, sans plus court chemin sur l'angle. Studio : `src/camera-move.js:117`, accélération/décélération douce et plus court chemin. Donc l'aperçu, les images de contrôle et le juge ne voient pas ce que rend le clip ; `shot.setKeyEase` est sans effet sur la vidéo ; un passage par ±180° ferait un tour complet (0 cas dans tes données).
- 🟠 **Mouvements faibles.** Vitesse médiane 0,16 à 0,25 m/s. `push` = 18 % plus près, `orbit` = 18°. `handheld` : amplitude 0,6 % de la distance (≈ 2 cm) — sous mon seuil de détection, d'où les 3 « perdus » de `fbi`.
- 🟠 **Trajets en ligne brisée.** 19 plans d'`afno` ont 3 à 12 clés ; en linéaire, la caméra change de vitesse à chaque clé.
- 🟠 **Cadrages illisibles livrés.** `kwo` gymnase : 2 plans sur 11 jugés sans problème ; lisibilité 1,5 à 3,2/4. Restés en note : corps devant l'objectif (S6, S8, S11), personnage de dos (S5, S7, S19).
- 🟡 Modal ne reçoit que les clés (`render-remote.mjs:58`) : un plan sur rail qui garderait des clés serait rendu différemment en local. 0 cas dans tes données.

### F. Son, SFX, musique

- 🔴 **La musique n'est jamais demandée.** Le message de l'étape finitions n'en parle pas. `kwo`, seule vraie vidéo faite par le réalisateur : **pas de musique**. Les épisodes faits à la main en ont une (gain 0,05–0,07).
- 🔴 **Bruitages trop forts, non bloquants.** Consigne : gains 0,7–1, « jamais moins de 0,5 ». Tes épisodes faits à la main : 0,03–0,22. `kwo` : `mixcheck ok: false`, 16 passages où un bruit est à moins de 3 dB de la voix. Or l'étape `finish` vérifie seulement que le MP4 existe (`director-gate.mjs:128-131`).
- 🔴 **L'ambiance redémarre à chaque coupe.** `sfx.mjs:181` crée une entrée par segment ; chacune repart du début du clip avec un fondu de 0,15 s. Boucles collées bout à bout sans fondu enchaîné (`sfx-mix.mjs:64,82`).
- 🟠 **« 4 à 8 bruits » fixe** (`director-messages.mjs:108`), pour 30 s comme pour 4 min. Mesuré : `kwo` 8 bruits/min ; `ep-7607` 17/min ; `fbi` 19/min.
- 🟠 **Écrêtage.** Chaque clip est normalisé à son pic (`sfx-mix.mjs:16`), puis la somme est coupée à ±1 sans limiteur (`:46`). Deux bruits simultanés saturent.
- 🟠 **Pas de baisse automatique sous la voix** (ducking). Clips ElevenLabs limités à 22 s.
- 🟡 **Alignement des mots.** `nouveau-voice.mjs:53` apparie par préfixe sur 6 mots : un mot court peut s'accrocher au mauvais voisin. Le « repli ElevenLabs direct » annoncé en tête du fichier n'existe pas : sans service `:8005`, erreur (`:243`).

### G. Effets spéciaux

- 🔴 **Particules prévues, non posées.** Un repère de particules n'est qu'une ligne dans le message à l'agent ; rien ne vérifie qu'un émetteur existe. Mesuré : `fbi` 10 prévues / **0** posée, `vs3` 13 / 7, `afno` 7 / 4.
- 🟠 **Tout est en 2D après rendu.** Zooms (`push_in` jusqu'à 60 %, `crash_zoom` 35 %) = recadrage, donc perte de netteté. Ralenti = images dupliquées, donc saccade. Pas de flou de mouvement, pas de profondeur de champ, pas de lueur (bloom) au rendu.
- 🟠 **Le réalisateur en met peu.** `kwo` : 5 effets, 2 transitions, 0 particule, 0 élément à l'écran. `fbi` (à la main) : 19 effets, 7 transitions, 22 étalonnages, 3 éléments à l'écran. `custom-…-v8` : rien.
- 🟡 **Triple encodage** : clip (crf 18) → segment (crf 16) → final (crf 18).
- 🟡 **Sous-titres en « DejaVu Sans »**, police absente par défaut sur macOS.

### H. Le réalisateur (processus)

- 🔴 **Une correction, puis on avance.** `director.mjs:21-23` : `MAX_FIXES = 1` (2 pour le tournage). Ensuite l'écart devient une note. `kwo` : 9 notes ; `custom-…-v8` : 7. Aucune ne remonte dans le rapport final.
- 🟠 **Lent.** `kwo` : 138 min du démarrage au master pour 61 s. `custom-…-v8` : 40 min pour 26 s. Rendu : ≈ 0,43 s par image sur T4, capture image par image avec pause fixe.
- 🟠 **Bible tronquée à 2 000 caractères** : sur un format long, le style et les personnages sont coupés.
- 🟡 Plusieurs réalisateurs restés à l'état `running` (essais abandonnés). Le volume Modal `cozyclay-render` n'est jamais nettoyé. `render-clips.mjs:68` réécrit le projet pendant le rendu.

### I. Fragilités techniques

- 🟡 **Désynchronisation possible au master.** `fx-filters.mjs:59` : un clip plus court que son segment de plus d'1 s raccourcit le montage et décale la voix. 0 cas dans tes données.
- 🟡 **Cache de clips.** L'empreinte d'un clip n'inclut pas le rail de caméra : changer un rail pourrait resservir l'ancien clip. Plausible, non reproduit.
- 🟡 **Projets lourds** : 43 à 182 Mo par épisode (prises encodées dans le JSON).

### K. Interface et tours d'agent (rapport de l'agent `src/`, points contrôlés par moi : K1)

- 🔴 **K1 — La synchro en direct remplace le projet ouvert sans garde.** `src/panels/VideoStudioPanel.jsx:28-61`, active par défaut, panneau ouvert ou non. Tout évènement `project.updated` ouvre le projet de l'épisode concerné : pas de filtre sur l'épisode, pas de test de modifications non sauvées, pas de confirmation, erreurs avalées. Scénario : tu édites A, un agent synchronise B, ton onglet bascule sur B et le travail non sauvé est perdu.
- 🟠 **K2 — Le tour d'agent n'est plus annulable en un bloc.** `src/command-bus.js:277` : un changement de scène pendant un tour valide ce qui précède. Après, « annuler le tour » ne défait plus les éditions antérieures. Touche tous les tours, pas seulement Video Studio.
- 🟠 **K3 — Panneau jamais rafraîchi pendant un run** (pastilles Voix/Timeline/3D/MP4 figées jusqu'à fermer et rouvrir) ; erreur de « Stills » effacée par l'étape suivante ; double clic = deux réalisateurs.
- 🟠 **K4 — Deux connexions permanentes par onglet** vers `/agent/video/events` : à 3 onglets, la limite du navigateur par site est atteinte. Bouton « Video Studio » visible même en version statique, où tout échoue.
- 🟠 **K5 — Textes en français codés en dur**, alors que le reste de l'application passe par `ko(en, ko, zh)`. « :8005 », voix `hugo`/`lea` codés en dur.
- 🟡 **K6 — Cliquet 250 lignes à marge nulle.** `command-bus.js`, `dualview.jsx`, `scenes.js` sont exactement à leur plafond, obtenu en accolant plusieurs instructions par ligne. Toute ligne ajoutée casse la CI. `check-loc` : 0 violation.
- 🟡 Requêtes sans délai maximal : un export qui ne répond pas grise tous les boutons jusqu'au rechargement.

Non prouvé, à tester : identifiant d'onglet dupliqué dans la fenêtre d'aide ; traits d'encre qui noircissent cheveux et visage en plan large ; figure reconstruite à chaque édition (coût non mesuré).

### L. Outils d'agent, MCP, sécurité (rapport de l'agent `bin/agent/` + `mcp/` ; relus par moi : L1, L2, L6, plus les points reportés en §3.B et §3.C)

- 🔴 **L1 — Faille : du code téléchargé s'exécute sur ta machine.** `bin/agent/asset-library/bake-mjs.mjs:134-148`. Importer un objet paramétrique Polyfork télécharge un fichier `.mjs` et l'exécute dans un « bac à sable » qui reçoit les objets de Node (`Object`, `Array`, `Error`…). On en sort en une ligne (`Object.constructor("return process")()`), puis on lit les variables d'environnement (clés ElevenLabs, TypeSafe, fournisseurs) et on lance des commandes. L'agent l'a reproduit sur le même schéma dans un script isolé. Aggravants : le fichier est gardé en cache sans empreinte ; le délai de 5 s ne couvre que la définition, pas l'appel — une boucle gèle tout le service. Même code côté MCP et dans l'habillage de décor. Tant que ce n'est pas corrigé : ne pas importer d'objet Polyfork paramétrique d'origine inconnue.
- 🔴 **L2 — Recréer un épisode l'efface.** `bin/video-studio/episode.mjs:178` écrit sans vérifier l'existence. Ressaisir le même identifiant de vidéo dans le panneau, ou un agent qui « reprend » une vidéo par l'étape 1, remet `episode.json` à vide (décors, plans, montage, son). Le plan de montage et le projet 3D restent, incohérents. Seul le réalisateur se protège.
- 🔴 **L3 — Sauvegarde dans le mauvais épisode.** `bin/agent/video-studio-live-bridge.mjs:64-70` : la garde ne refuse que si aucune scène n'est commune. Or les scènes s'appellent `set-<nom>` : mesuré, tous tes projets comparés partagent au moins `set-salon`. Studio ouvert sur A, outil appelé avec B → le projet de A écrase celui de B, sans copie de secours.
- 🔴 **L4 — Resynchroniser efface le travail non sauvé.** `bin/agent/video-studio-tools.mjs:140-142` : `video_sync_scene` relit le fichier et remplace le projet ouvert. Seuls deux outils sauvent avant. Le réalisateur l'évite par consigne, pas par le code.
- 🔴 **L5 — Tes projets dépassent la limite d'échange.** `mcp/live-hub.mjs:591` : trame limitée à 100 Mio par défaut. `fbi-found-me` pèse 173 Mo, trois autres 84–89 Mo. Conséquence attendue (non reproduite de bout en bout) : la connexion se ferme et tous les outils qui sauvent avant d'agir échouent — sauvegarde, images de contrôle, rendu, contrôle des plans.
- 🔴 **L6 — Accents abîmés et lenteur à l'enregistrement.** `bin/agent/video-studio-routes.mjs:32-39` : la taille est recalculée sur tout le texte à chaque morceau reçu (mesuré par l'agent : 18,7 s de calcul pour 52 Mo), et un caractère accentué coupé entre deux morceaux devient `��`, en silence, dans le projet enregistré. Chemin utilisé par le panneau et par le réalisateur à chaque étape de cast.
- 🟠 **L7 — Stop n'arrête rien.** Aucun outil vidéo n'écoute l'annulation. Le rendu Modal (payant, moteur par défaut, y compris depuis le bouton du panneau, sans confirmation) n'a ni délai ni arrêt. Le master, le storyboard et le contrôle de mixage bloquent tout le service pendant leur exécution : plus rien ne répond, pas même Stop.
- 🟠 **L8 — Corriger un plan par fusion empile les erreurs.** `video_plan { merge: true }` écrit avant de valider et ne fait qu'ajouter : un repère faux reste et fait échouer tous les appels suivants ; corriger un effet en crée un second au même endroit.
- 🟠 **L9 — Deux onglets : le second écrase le premier** à l'enregistrement complet du projet (le chemin HTTP ne fusionne pas scène par scène, contrairement à l'outil). Scénario déduit, non rejoué.
- 🟠 **L10 — Le prompt système décrit l'ancien parcours manuel** en 7 étapes, sans réalisateur ni contrôles, pour le même déclencheur. Selon ce que le modèle suit, les contrôles sont contournés. Chiffres figés : « 2-4 sets », « 6-10 props ».
- 🟠 **L11 — Version installée : deux dossiers `episodes/`.** Les outils MCP écrivent dans un cache par version, le service dans le dossier du paquet. Sans effet quand on travaille depuis les sources, ton cas actuel.
- 🟡 Un même identifiant de vidéo donne deux noms d'épisode (`ep-<id>` par le panneau, `<id>` par l'agent). Pas de verrou par épisode : export du panneau et rendu de l'agent peuvent tourner en même temps sur les mêmes fichiers. Identifiants de plan non validés avant de servir de nom de fichier. Lecture du MP4 sans avance rapide possible. Un type d'objet inconnu devient un cube, avec « ok ».

Ce qui tient : contrôle d'origine sur les routes, aucune injection de commande (arguments en tableau), aucune clé renvoyée ni journalisée.

### M. Tests

16 fichiers de test ajoutés. Lancés ici :

| Résultat | Nombre | Cause |
|---|---|---|
| Passe | 1 (`p7`) | — |
| Échec d'environnement | 14 | paquet `three` introuvable : `node_modules` non installé sur ce poste |
| Échec ffmpeg | 1 (`p11`) | ffmpeg 9.0.1 local sans filtres `ass`, `subtitles`, `drawtext` |

- 🟠 **Le master avec sous-titres ne peut pas tourner sur ce poste** (filtre `ass` absent) et rien ne le vérifie avant : erreur ffmpeg brute.
- 🟠 **Trous relevés par les agents** : l'évasion du bac à sable et son délai ; le juge en erreur ; l'écrasement d'un épisode ; la garde « autre projet » avec des scènes de même nom ; les gros projets ; l'annulation ; la fusion de plan après une erreur.
- 🟠 **Aucun test de bout en bout.** Tous passent par des doublures (`mock`) ; aucun ne pilote un vrai rendu, une vraie voix, un vrai juge. Les contrôles contradictoires de lumière sont chacun testés… séparément.
- Je ne peux donc pas dire si la suite est verte : **non exécuté**, faute de dépendances.

---

## 4. Mesures par épisode

| Épisode | Fait par | Durée | Plans | Médiane plan | Coupes/min | Séjour max | Musique | Caméras fixes | Modèles 3D |
|---|---|---|---|---|---|---|---|---|---|
| `fbi-found-me` | main | 59 s | 38 | 1,52 s | 38 | 22 s | oui | 8/23 (une salle) | 0 % |
| `ep-7607…` | main | 104 s | 44 | 2,27 s | — | 33 s | oui | 0 | 41 % |
| `vs3gvytwbbo` | main | 33 s | 14 | 2,21 s | — | — | oui | 0 | 54 % |
| `afno-kwxt7s` | main, long 16:9 | 245 s | 98 | 2,42 s | 24 | **59 s** | oui | 1 | 59 % |
| `kwo-nz66ynq` | réalisateur | 61 s | 19 | **3,0 s** | 18,7 | 33 s | **non** | 8/17 | 85 % |
| `custom-…-v8` | réalisateur | 26 s | 12 | 2,15 s | 27,7 | 10 s | non | **12/12** | — |

Lecture : les vidéos faites à la main sont plus nerveuses, plus claires et mieux sonorisées que celles du réalisateur. Le réalisateur fait de meilleurs décors (plus de vrais modèles) mais perd sur tout le reste.

---

## 5. Ce qui marche

- Calage sur les mots, sortie à −14 LUFS (mesuré −14,06 à −14,08), 0 clip trop court.
- Plus de T-pose (0 % mesuré sur 5 épisodes).
- Variété de cadres dans `afno` : 7 tailles, 8 angles, 11 mouvements.
- Reprise par étapes du réalisateur, rendu réparti sur Modal, cache par empreinte.

---

## 6. Ordre de correction conseillé

Classé par effet sur la vidéo rapporté à l'effort. Aucune n'est faite : à valider, chacune touche plusieurs fichiers (palier P2).

0. **Sécurité et pertes de travail, avant tout le reste.** Bac à sable Polyfork (L1) ; refus d'écraser un épisode existant (L2) ; garde par nom d'épisode et non par scène commune (L3) ; sauvegarde avant resynchronisation (L4) ; garde sur la synchro en direct (K1) ; lecture du corps HTTP (L6).
1. **Lumière — une seule règle partout.** Aligner sur la consigne claire : `set-quality.mjs:69-70` et `:88`, `studio-prompt.mjs:19`, le `SKILL.md`. Mesurer l'exposition sur tous les plans, pas sur 2. Peu d'effort, effet immédiat sur « sombre ».
2. **Son — trois réglages.** Demander la musique dans l'étape finitions ; rendre `mixcheck` bloquant ; ramener les gains de bruitage vers 0,1–0,25. Puis : une ambiance continue par décor, un limiteur.
3. **Rendre bloquant ce qui est déjà mesuré.** Un juge en erreur doit valoir « non jugé », pas « réussi ». Réessayer le service de personnages au lieu d'abandonner après 2 s. Alertes de rythme, « mouvement prévu = mouvement présent », « particule prévue = émetteur posé », décor vide. Passer `MAX_FIXES` à 2–3 sur décor et tournage. Écrire les notes restantes dans le rapport final.
4. **Voix — de l'air.** Baisser `tempo`/`speed`, insérer des pauses aux changements de scène, corriger `SPOKEN_WORDS_PER_SEC`.
5. **Caméra — une seule interpolation.** Faire calculer la caméra par le Studio au rendu (comme pour les rails) ou porter l'accélération douce dans `sampleFraming`. Augmenter les amplitudes.
6. **Montage — couper ailleurs qu'en fin de phrase**, autoriser le retour sur un plan, plafonner le séjour dans un décor.
7. **Personnages — par ordre d'effort.**
   - Immédiat : ne plus couper le clignement (poids d'expression < 1 ou règle ignorée) ; démarrer le fondu de visage avant la coupe.
   - Court : bouche pilotée par `words.json` (les formes existent déjà dans le fichier) ; regard vers l'interlocuteur.
   - Moyen : simuler cheveux et vêtements (`@pixiv/three-vrm`), en vérifiant que le résultat reste identique d'un rendu à l'autre ; garder la matière anime d'origine ou au moins sa couleur d'ombre ; compenser la taille des figures.
   - Long : animation de repos, mains articulées. C'est du moteur, pas du réglage.
8. **Effets au rendu** (flou de mouvement, lueur, vrai ralenti) et juge mis à jour (`judge.mjs:22`).

Question pour toi : « encore assez long » vise la **durée de fabrication** (138 min/min de vidéo) ou la **sensation à l'écran** ? Les points 3–4–6 traitent la seconde ; la première demande un chantier rendu à part.

---

## 7. Non vérifié

- **Aucun média vu ni écouté.**
- **Agent `src/`** : rapport reçu et intégré (§3.B, §3.D, §3.K). J'ai relu moi-même dans le code : chargement VRM sans simulation, règle de clignement, conversion des matières, ombres, synchro en direct, mise à l'échelle du bassin, liste `FACES`. Le reste de son rapport (K2 à K6, chiffres du fichier VRM) est repris sans contre-vérification.
- **Agent `bin/agent/` + `mcp/`** : rapport reçu et intégré (§3.B, §3.C, §3.L). J'ai relu moi-même : le bac à sable (L1), l'écriture d'épisode (L2), la lecture du corps HTTP (L6), le juge en erreur, la sonde de 2 s, le prompt système, la mesure d'exposition. Je n'ai **pas** rejoué l'évasion du bac à sable ni les mesures de temps : elles viennent de ses scripts (`/private/tmp/claude-502/s/627771434294/scratchpad/vmtest.mjs` et `/private/tmp/claude-502/s/627771434294/scratchpad/closure.mjs`). L3 à L5 et L7 à L11 sont repris sans contre-vérification.
- Non confirmé par les agents : format réel des fichiers Polyfork, délai de 30 s pour ouvrir un projet de 90–170 Mo, délai des clients MCP pendant un rendu long.
- Non lus : `overlay-*.mjs` (8 fichiers), `motiongrid.mjs`, `board.mjs`, `cli.mjs`, le détail des tests.
- Suite de tests : non exécutée (dépendances absentes).
- Rendu image par image : déterminisme des particules et des cheveux/vêtements VRM non vérifié.
- Cause exacte des mouvements de caméra perdus : hypothèse.
- Où les masters ont été fabriqués (ce poste n'a pas le filtre de sous-titres).
- `main` local identique à l'amont `HaD0Yun/CozyClay` : non comparé.

---

## 8. Vocabulaire

- **Réalisateur** : l'automate (`director*.mjs`) qui enchaîne préparation → décor → tournage → revue → finitions.
- **Gate** : contrôle en fin d'étape, fait sur le projet enregistré.
- **Prise (take)** : l'animation d'un personnage sur toute la durée d'une scène.
- **Clé de caméra** : position de caméra à une image donnée ; la caméra glisse d'une clé à la suivante.
- **Rail** : trajet de caméra tracé au sol, que le Studio parcourt lui-même.
- **B-roll / insert** : plan de coupe (décor, objet, détail) sans action principale.
- **Lumière pratique** : lampe visible dans le décor. **Principale (key)** : la source dominante. **Débouchage (fill)** : ce qui éclaircit les ombres.
- **Luma** : luminosité moyenne de l'image, de 0 à 255.
- **Étalonnage (grade)** : filtre de couleur appliqué au montage.
- **LUFS** : unité de volume perçu ; −14 est la cible des plateformes.
- **Ducking** : baisse automatique de la musique et des bruits quand la voix parle.
- **Mixcheck** : contrôle qui compare le niveau des bruits à celui de la voix.
- **VRoid / VRM** : format de personnages 3D de style anime.
- **Modal T4** : location de carte graphique à distance pour le rendu.

---

## 9. Fin de tâche

**Palier** P0 · **Fait** ce fichier, non suivi par git — ne pas le commiter. Aucun code modifié, aucun commit proposé.

**Validation** (commandes réellement lancées dans cette session) :
- Scripts de mesure sur `timeline.json`, `words.json`, `project.cclayproject`, `director.json`, `out/checks/`, `out/mixcheck.json`, `out/report.json` de 6 épisodes → chiffres des §3 et §4.
- `assessSet` + `lightIssues` sur 15 décors réels → 7 signalements de lumière contradictoires avec la consigne.
- `resolveCue` → 3 repères à tiret refusés sur 3.
- 16 tests de la branche → 1 passe, 14 échecs `three` introuvable, 1 échec ffmpeg.

**À surveiller** : la faille L1 et les écrasements (K1, L2 à L4) méritent d'être traités avant de continuer à produire ; la question du §6 attend ta réponse.
