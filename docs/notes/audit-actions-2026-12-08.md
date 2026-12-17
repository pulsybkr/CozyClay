# Audit des actions, des placements et des interactions

**Palier** P0 (lecture seule, aucun code modifié). Date : 2026-12-08.
Source : audit d'un sous-agent Opus (prises recompilées avec le moteur du dépôt, mesures sur 7 épisodes, 4 images rendues en local). J'ai regardé moi-même 4 de ses images et le clip S2 ; je n'ai pas refait ses mesures.
Images : `CozyClay-rendus/2026-12-08-audit-actions/` et `…/2026-12-08-nr8/`.

## Réponse courte

Les actions paraissent bâclées pour quatre raisons, par ordre d'effet :

1. **Rien ne vérifie qu'une action est réalisée.** Les contrôles regardent si une prise existe, les caméras, les objets, et une seule image par plan. Jamais la main sur l'objet, jamais une traversée de meuble, jamais le cadre sur la durée du plan.
2. **Par MCP, le moteur de mouvement travaille en aveugle.** Il ne connaît pas la forme des meubles, ne dit pas quand une main est loin de sa cible, et ne sait pas faire tenir un objet. C'est ta voie principale.
3. **Les consignes promettent ce que le moteur ne sait pas faire** (pointer du doigt, s'asseoir sur n'importe quel siège), donc des plans impossibles sont écrits.
4. **La figure n'a pas les proportions du squelette qui l'anime** : ses bras sont 16 à 23 % plus courts, donc la main visible arrive à côté.

## La chaîne, maillon par maillon

| Maillon | Aujourd'hui | Ce qui se perd |
|---|---|---|
| Plan | `action` est un texte libre (`plan.mjs:234`) : ni main, ni objet, ni moment | La consigne (`director-messages.mjs:20`) annonce « pointer » et « s'asseoir sur un vrai siège » ; la main est d'un bloc (`src/lowvis/README.md:177`) |
| Mouvement, voie Studio | Un second modèle écrit la spec, le moteur la compile, avec les formes des meubles et les lignes « main loin de sa cible » (`bin/agent/motion-run.mjs:25`) | Le modèle voit des corps-cubes en vue générale, jamais la caméra du plan ni la figure. Règle d'arrêt : « Stop when the action reads » ; les chiffres « are information, not a gate » (`src/lowvis/pi/prompt.mjs:116-132`) |
| Mouvement, voie MCP (`video_animate_shot`) | L'agent externe écrit la spec, plan par plan | Variante « base » (`motion-shots.mjs:188`) : **aucune ligne « main loin de sa cible »** ; meubles lus comme des boîtes pleines (`motion-shots.mjs:46`) ; **objets non animés** (`objects: {}`, `motion-shots.mjs:135`) ; installé même avec des traversées signalées |
| Placement | « À l'endroit de sa première action, à 0,8 m des autres » (`director-messages.mjs:79`) | Rien ne vérifie la distance à l'objet de l'action. Le moteur ne fait pas un pas vers une cible trop loin |
| Interactions | Le moteur sait : main sur un objet, `hold`, `carry`, `place`, `sit {on}`, `look` | Presque jamais utilisées (tableau plus bas) |
| Figure | Rotations recopiées du squelette (`src/character-playback.js:22-45`) | Bras VRM 0,470 m contre 0,562 m (−16 % ; figures féminines −23 %) : main visible à 43–76 mm de la main visée. Un objet tenu suit la main invisible du squelette. Doigts : ouverts ou poing, rien d'autre |
| Contrôles | Une image par plan, à 35 % de sa durée (`stills.mjs:41`), jugée par le juge d'image | **Aucun contrôle de l'action.** Les « non réalisé » partent en notes (`director.mjs:147`) |

## Constats

### Forts

**F1 — `nr8` S2, « pose la main droite sur son carnet » : flexion complète, puis hors cadre.**
- Le personnage s'arrête à côté de la chaise, qui occupe la place devant le carnet. Le carnet est à 0,72 m de l'épaule, pour un bras de 0,53 m.
- Le moteur compense en pliant le tronc : **poitrine à 63° de la verticale des images 50 à 64**, tête descendue de 28 cm et avancée de 56 cm.
- L'outil n'a rien signalé : la main arrive, et l'alerte de pliage ne s'affiche qu'au-delà de 45° dus à l'aide (ici environ 40°, `src/lowvis/pi/held-rows.mjs:23`).
- La « main dans le vide » de l'image fixe est une pose intermédiaire (image 22). Le contact n'arrive qu'à l'image 50, soit 77 % du plan.
- Il sort du cadre parce que la caméra est cadrée sur une seule image (`src/studio-frame-subject.js:21-22`) et vise une hauteur fixe de 1,32 m.

**F2 — `nr8` S4, « tend la main ouverte vers le carnet » : main contre le ventre, coude pincé.**
- Les cibles écrites sont collées au corps. Le poignet reste **à plus de 608 mm du carnet** pendant tout le plan. Le modèle a écrit un geste de présentation, pas une extension vers l'objet.
- Coude plié à 81°, torsion de l'avant-bras mesurée à 0° : le pincement ne vient pas du mouvement mais de la peau de la figure, qui n'a pas d'os correctif. Mécanisme exact non établi.

**F3 — Voie MCP (`ep-767`) : interactions mimées ou corps dans les meubles.** Vu par moi sur les images.
- S20, « assis sur le canapé, regarde son téléphone » : accroupi dans le canapé, bras tendus au-dessus de la tête, pas de téléphone.
- S14, « arrive avec ses cartons » : il marche les avant-bras tendus, sans carton.
- S6, « s'agrippe au plan de travail » : bras en croix, à 38–41 cm du plan de travail.
- 16 traversées de plus de 5 cm installées : un personnage dans le canapé de 19 à 27 cm sur 7 plans.

**F4 — La figure ne tombe pas où le squelette a visé** : 43 à 76 mm d'écart au poignet ; le bouclier du gardien est à 4–8 cm de sa main visible.

### Moyens
- **M1** Doigts : « pointer » est promis, aucune pose de doigts n'existe.
- **M2** Le visage est caché par l'action elle-même (regard vers l'objet + flexion).
- **M3** Une seule image juge le plan, à 35 % : avant ou pendant l'approche, jamais au contact.
- **M4** Faux raccords par MCP : chaque plan est compilé seul. Dans `ep-767`, 76 coupes × personnage sur 120 ont un saut du bassin de plus de 20 cm (le chiffre compte aussi les personnages hors champ et les ellipses voulues).

### Faibles
- Les poses figées touchent les figurants, jamais le sujet du plan.

## Mesures par épisode

| Épisode, voie | Plans avec action | Cibles de main : objet / monde / corps | Objet tenu | Assise | Traversées > 5 cm | Paires figées |
|---|---|---|---|---|---|---|
| `nr8`, Studio | 5 | 1 / 6 / 9 | 1 | 0 | 0 | 7 sur 13 |
| `ep-767`, MCP | 45 | 0 / 3 / 436 | 0 | 0 | 16 | 62 sur 129 |
| `kwo`, Studio | 14 | 4 / 2 / 61 | 2 | 0 | non établi | 40 sur 83 |
| `ep-7607`, MCP | 40 | 0 / 0 / 265 | 0 | 0 | 0 signalée | 81 sur 144 |
| `vs3`, MCP | 11 | 0 / 0 / 126 | 0 | 0 | 8 lignes | 4 sur 29 |

Sur les épisodes faits par MCP, plus de 99 % des gestes sont définis par rapport au corps : ce sont des mimes, sans lien avec les objets du décor.

## Ce qui existe déjà et ne sert pas

- Main posée sur un objet, objet tenu, transporté, posé, assise sur un siège : dans le moteur, utilisés dans moins de 2 % des gestes.
- Les alertes « main loin de sa cible » : présentes dans la voie Studio, absentes par MCP.
- Les alertes « dans un meuble » : produites (72 dans `ep-767`), lues par aucune porte.
- Le calcul « sujet hors cadre » à chaque image : il existe dans l'éditeur (`src/stage-canvas-rigs.jsx:62-73`), pas dans les contrôles.
- `createShotSubjectBodies(frame)` (`src/camera-direction.js:114`) et `buildShotCameraTracks` donnent les articulations et la caméra à n'importe quelle image : tout ce qu'il faut pour un contrôle par calcul.

## Lots proposés

| Lot | Contenu | Coût | Ce que ça change à l'écran |
|---|---|---|---|
| **A** Consignes vraies | Retirer « pointer » tant que les doigts n'existent pas ; « s'asseoir » seulement sur un siège connu ; image de contrôle prise au moment du contact | petit (P1, ~3 fichiers) | moins de plans impossibles ; le contrôle regarde le bon moment |
| **B** Contrôle « action réalisée », par calcul | Sur 8 à 12 images par plan : distance main–objet, tronc plié à plus de 45°, visage, profondeur dans un meuble, tête et mains dans le cadre, coude à moins de 70°. Phrases de correction pour le réalisateur et `video_check_shots` | moyen (P2, 250 à 400 lignes) | les défauts F1, F2, F3 sont renvoyés à l'agent au lieu de passer |
| **C** Voie MCP au niveau de la voie Studio | Formes des meubles, alertes de main, objets animés, erreur sur une traversée sauf acceptation explicite | moyen (P2, `motion-shots.mjs`, `mcp/lowvis-motion.mjs`) | par MCP : s'asseoir, tenir un objet, toucher un meuble deviennent possibles |
| **D** Cadrage sur tout le plan, poses de main | La caméra cadre la tête et les mains sur toute la durée ; mots `point`, `open`, `relaxed` pour la main | moyen (P2) | plus de personnage hors cadre ; un index qui pointe |
| **E** Figure aux proportions du moteur | Corps construit aux mesures de la figure, ou correction des mains sur les images de contact ; un pas vers une cible trop loin au lieu de plier le tronc ; coude | gros (P3) | la main arrive sur l'objet ; plus de flexion à 63° |

A, B et C se règlent par des consignes et des contrôles. D et E demandent du code de mouvement.

Le contrôle du visage visible, en cours, est une partie du lot B : je l'étendrai plutôt que d'en faire un second.

## Décisions à prendre

1. **Ordre.** Ma recommandation : C et A d'abord (tu fabriques par MCP, et c'est là que le moteur est aveugle), puis B, puis D, puis E.
2. **Lot B : bloquer ou noter ?** Bloquer coûte un tour de correction de plus par décor, mais un défaut seulement noté passe, comme aujourd'hui.
3. **Lot D : la liste des poses de main** (pointer, paume ouverte, main détendue, autre ?).

## Non établi

- Le temps passé par action (pas de journal sur ces épisodes).
- Pourquoi le modèle a posé la clé de main à l'image 13 dans S2.
- Le mécanisme de peau exact du coude pincé.
- Si les paires figées sont dans le champ.
- Si une IK posée par MCP serait appliquée au rendu.

## Vocabulaire

- **Squelette** : le corps invisible à 17 articulations que le moteur anime.
- **Figure** : le personnage VRM affiché, qui recopie les rotations du squelette.
- **Cible de main** : le point où l'action envoie la main : par rapport au corps, à un point du monde, ou sur un objet.
- **Spec** : la description d'un mouvement écrite par le modèle (ou l'agent), que le moteur compile en prise.
- **Aide à l'atteinte** : le moteur plie les hanches et le tronc quand la main n'atteint pas sa cible.
- **Traversée** : une partie du corps à l'intérieur d'un meuble.
