# Actions des personnages — plan de mise en place

**Palier** P2 (mouvement, MCP, consignes, contrôles ; plus de 3 fichiers). **Validation Pulsy avant code.**
Date : 2026-12-08. Rien n'est codé. Sources : `audit-actions-2026-12-08.md`, `actions-ce-que-ca-ameliore-2026-12-08.md`.

## Ce qui manque pour démarrer

Rien de technique pour les deux premières étapes : leurs causes sont lues dans le code, elles ne dépendent pas du prototype. Il manque ton accord, et une décision (étape 3).

Le prototype en cours (quatre plans refaits, avant / après) sert à deux choses : te montrer le résultat visé, et dire si l'étape 4 est urgente.

## Les étapes, dans l'ordre

### Étape 1 — Donner les moyens par MCP
*Ce que ça change à l'écran : par MCP, un personnage peut s'asseoir sur un vrai canapé, tenir un téléphone, porter un carton, poser la main sur un meuble.*

| Correction | Fichier |
|---|---|
| Transmettre la forme des meubles au moteur (aujourd'hui une boîte pleine) | `bin/video-studio/motion-shots.mjs:46` |
| Assembler les objets tenus, portés, posés (aujourd'hui ignorés) | `motion-shots.mjs:135` |
| Signaler une main loin de sa cible, comme dans le Studio | `motion-shots.mjs:188`, `mcp/lowvis-motion.mjs:18` |
| Refuser d'installer une prise où le corps traverse un meuble, sauf acceptation explicite | `motion-shots.mjs`, `mcp/lowvis-motion.mjs` |

Preuve : recompilation de `ep-767` S6 et S20 ; un test de prise d'objet par MCP ; rendu local avant / après.

### Étape 2 — Des consignes qui mènent à une action lisible
*Ce que ça change : le personnage est placé à portée de l'objet, l'objet existe dans le décor, le moment clé arrive tôt et dure.*

| Correction | Fichier |
|---|---|
| Le plan liste les accessoires de chaque action (téléphone, cartons) ; le décor doit les contenir | `bin/video-studio/plan.mjs`, `director-messages.mjs` |
| Placer le personnage à portée de bras de l'objet de son action, visage et main vers la caméra | `director-messages.mjs:79`, manuel MCP |
| Le moment clé dans le premier tiers du plan, puis tenu | consignes de mouvement, manuel MCP |
| Retirer « pointer » tant que les doigts n'existent pas ; « s'asseoir » seulement sur un siège du décor | `director-messages.mjs:20`, `bin/video-studio/manual.mjs:56` |
| Demander la planche d'images du mouvement (`video_motion_grid`) avant de valider un plan d'action | manuel, réalisateur |

Preuve : tests sur les consignes ; le prochain épisode.

### Étape 3 — Contrôler que l'action est réalisée
*Ce que ça change : un plan où la main est à 40 cm de l'objet, où le corps est dans le canapé ou hors cadre est renvoyé à l'agent au lieu de passer.*

Calcul sans image, sur 8 à 12 images par plan, étendu à partir du contrôle du visage déjà fait (`bin/video-studio/face-view.mjs`) :
- distance de la main à l'objet de l'action ;
- buste plié à plus de 45° ;
- corps à plus de 5 cm dans un meuble ;
- tête et mains dans le cadre sur toute la durée ;
- image de contrôle prise au moment du contact, plus à 35 % du plan.

Sorties : `video_check_shots` (MCP et Studio) et la porte de tournage du réalisateur.

**Décision à prendre** : bloquer ou noter. Ma recommandation : bloquer les cas nets (main à plus de 15 cm de l'objet, corps à plus de 5 cm dans un meuble, personnage hors cadre plus d'un quart du plan), noter le reste. Coût : jusqu'à deux tours de correction de plus par décor.

### Étape 4 — Ce que le moteur ne sait pas faire
*Ce que ça change : la main arrive exactement sur l'objet ; un index qui pointe ; plus de buste plié à 63°.*

- La caméra cadre le personnage sur toute la durée du plan (`src/studio-frame-subject.js:21-22`).
- Un pas vers un objet trop loin, au lieu de plier le buste.
- Poses de main : pointer, paume ouverte, détendue.
- La main de la figure sur l'objet (bras 16 à 23 % plus courts que le squelette), objets tenus accrochés à la main visible.
- Le coude.

À cadrer avec les images du prototype : c'est lui qui dira ce qui se voit vraiment.

## Organisation

- Étapes 1 et 2 en parallèle, par deux sous-agents (fichiers disjoints), puis l'étape 3.
- Aucun recouvrement avec la correction des cheveux en cours (`src/spring-*.js`, `src/vroid-skin.jsx`).
- Chaque étape se termine par un rendu local avant / après des plans `ep-767` S6, S14, S20 et `nr8` S2, que je te soumets.

## Résultat — étape 2, consignes et accessoires (2026-12-08)

**Palier** P2 · **Fait** (sous-agent Opus, branchement et contrôle par moi). Non commité.

Fichiers : nouveaux `bin/video-studio/action-props.mjs`, `test/verify-video-studio-p27.mjs` ; modifiés `bin/video-studio/plan.mjs`, `director-messages.mjs`, `manual.mjs`, `director-gate.mjs` (une propriété), `bin/agent/video-studio-tools.mjs`, `mcp/video-studio.mjs`, `mcp/video-studio-check.mjs`, `bin/agent/video-check-tool.mjs`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`, `references/directing-3d.md`, `test/verify-video-studio-p25.mjs`.

**Ce qui change**
- **Accessoires** : un plan déclare `props: ["téléphone"]`. `video_check_shots` (MCP et Studio) signale un accessoire qu'aucun objet du décor ne porte ; le réalisateur le renvoie à l'agent et affiche les accessoires de chaque plan dans ses consignes.
- **Consignes honnêtes** : plus de « pointer » ni de geste de doigts ; « la main est d'un bloc : ouverte, ou en poing » ; s'asseoir seulement sur un siège du décor, nommé ; l'action s'écrit comme ce qu'on voit, pas comme une intention.
- **Placement** : à portée de bras de l'objet (moins de 0,5 m entre l'épaule et l'objet), visage et main qui agit vers la caméra ; déplacer le meuble qui occupe la place.
- **Mouvement** : viser l'objet par son nom ; moment clé dans le premier tiers du plan, puis tenu ; jamais de buste plié pour compenser une distance.
- **Planche** : `video_motion_grid` à regarder pour chaque plan d'action avant de le valider.
- **Action impossible** : à signaler avant de tourner, avec l'action voisine réalisable (« Remplacé : … → … »).

**Validation**
- Relancés par moi : `p27` et 12 tests voisins verts, puis après branchement `p25`, `p27`, `p6`, `p14`, `p17`, `p20`, `p22`, `verify-tool-handlers`, trois `verify-video-director*`, `mcp/verify-tool-annotations` → verts.
- Mutations : 23 sur 23 (sous-agent) ; branchement retiré côté MCP puis côté Studio → `p25` rouge dans les deux cas (moi).
- Cliquets : `check-loc` 0 violation, `check-knip` 0 nouveau. **ESLint complet : non relancé par moi** ; le sous-agent y a vu une erreur dans `bin/video-studio/motion-shapes.mjs:45`, fichier en cours d'écriture par l'étape 1.
- Sans test propre : l'affichage des accessoires dans les consignes du réalisateur en fabrication réelle (la ligne ajoutée à `director-gate.mjs`).

**Mesure sur tes épisodes** (sous-agent, non refaite) : en déclarant à la main les accessoires de 15 plans d'`ep-767` et de 5 plans de `nr8`, **aucun ne manque au décor**. Le téléphone et les cartons existaient déjà ; ils n'étaient pas tenus. Le contrôle des accessoires est donc un garde-fou pour la suite ; ce qui manquait à ces plans relève de l'étape 1.

**Coût** : les consignes grossissent de 6 à 28 % (tournage : 4 285 → 5 491 caractères ; manuel MCP : 8 717 → 10 012).

**Limites**
- La règle de noms est indulgente : un objet dont le nom contient le mot suffit (« table basse et téléphone » compte pour « téléphone »).
- « Remplacé : … » n'est lu par aucun code : il reste dans la réponse et le journal.
- Les consignes ne règlent ni les doigts, ni les bras courts de la figure, ni le pas vers un objet trop loin.

## Décisions de Pulsy (2026-12-08) et garde-fou de variété

- **Point 3, contrôle de l'action : bloquant** sur les cas nets (main loin de l'objet, corps dans un meuble, personnage hors cadre).
- **Points 4, 5, 6, 7 : accordés.** Le 5 est dans l'étape 1 en cours. Le 6 (caméra par MCP, cadre sur la durée) part au retour de l'étape 1, ses fichiers sont voisins.
- **Garde-fou demandé** : ne pas oublier ni écraser les consignes existantes. Le but reste d'éviter une vidéo faite seulement de plans centrés sur les personnages : plans de coupe, plans variés, prises de vue différentes.

**Vérifié sur l'étape 2** (moi, par comparaison avec le dernier commit) : aucune règle de variété n'a été retirée. Toujours présents : la règle des plans de coupe (« environ un plan sur trois ou quatre », `director-kinds.mjs:8-9`), « deux plans qui se suivent n'ont pas le même cadrage », « changent vraiment d'angle, de focale ou de sujet », « jamais tous au centre », les deux sortes de plans (`broll`, `insert`) dans les deux manuels.

**Règles imposées aux lots suivants**
- Un contrôle sur le personnage ne s'applique qu'aux plans de scène qui ont un sujet et une action ; jamais aux plans de coupe ni aux inserts ; il respecte la taille et la vue demandées par le plan (dos, profil, plongée, plan large).
- Une phrase de correction ne propose jamais « recentre » ou « resserre » comme seule issue : d'abord déplacer le personnage ou l'action, sinon changer d'angle en gardant la taille de plan prévue.
- Le cadrage sur la durée garde la taille, la vue et le mouvement prévus du plan : il déplace la caméra, il ne transforme pas tout en plan moyen de face.

## Résultat — étape 1, moyens par MCP, et point 5 (2026-12-08)

**Palier** P2 · **Fait** (sous-agent Opus, contrôlé par moi). Non commité.

Fichiers : nouveaux `bin/video-studio/motion-shapes.mjs`, `motion-objects.mjs`, `motion-gate.mjs`, `test/verify-video-studio-p26.mjs` ; modifiés `bin/video-studio/motion-shots.mjs`, `cli.mjs`, `mcp/lowvis-motion.mjs`, `mcp/video-studio-motion.mjs`, `bin/agent/video-studio-tools.mjs` (paramètre `accept`, ajouté par moi), `test/verify-video-studio-p3.mjs`.

**Ce qui change par MCP (`video_animate_shot`)**
- **Formes des meubles** transmises au moteur : un canapé a une assise, plus une boîte pleine. Comparé au Studio : 30 objets identiques sur 30 pour `ep-767`.
- **Objets tenus, portés, posés** : leur mouvement est écrit dans le projet ; l'objet suit la main pendant le plan et reste à sa place ailleurs.
- **Retours** : main loin de sa cible (avec la distance), corps dans un meuble (avec la profondeur), bassin plié par l'aide à l'atteinte.
- **Refus** : main à plus de 150 mm de l'objet visé, corps à plus de 50 mm dans un meuble, accessoire déplacé absent du décor. Rien n'est installé ; la réponse dit où se tenir (point et cap calculés) et comment viser l'objet. `accept: true` installe quand même.
- **Manuel MCP du mouvement** : sept lignes (viser par nom, portée de bras, `sit {on}`, `hold` / `carry` / `place`, moment clé tôt, lire les retours, refus).
- **Point 5, mouvement recalé** : la prise est cousue à la bonne échelle. Test : 0,00 mm d'écart pour un personnage hors de l'origine.

**Validation**
- Relancés par moi : `p26`, `p3`, `test/lowvis/verify-motion-edit`, `verify-agent-prompts`, `mcp/verify-tool-annotations`, `verify-tool-handlers`, `mcp/verify-live`, `p17` → 8 verts.
- Mutations (sous-agent) : 12 sur 12. Cliquets (sous-agent) : `check-loc` 0 violation, `check-knip` 0 nouveau, ESLint ciblé propre. **ESLint complet : non relancé**, d'autres lots écrivent encore.
- Sans test propre : `accept` côté agent du Studio (testé côté MCP).

**Preuve à l'image, par la voie normale** (moi : spec passée à `video_animate_shot`, aucun contournement, rendu local de 2 clips en 82 s). Dossier : `CozyClay-rendus/2026-12-08-actions-voie-normale/`.

| Plan | Spec d'origine | Spec corrigée, à l'image |
|---|---|---|
| `ep-767` S6 | **refusée** : « R hand ends 368 mm from its target… Stand papa within arm's reach: at [1.48, -0.49] heading 92 » | acceptée ; les deux mains sont posées sur le plan de travail, corps penché dessus. Se lit. |
| `ep-767` S20 | **refusée** : « papa's body is 189 mm inside Canap_familial… To sit on it: sit {on} » | acceptée ; assis sur l'assise du canapé, main gauche sur la cuisse, main droite levée qui tient le téléphone. **Le téléphone se voit à peine.** |

**Défauts vus sur ces rendus**
1. **Téléphone presque invisible (S20)** : dans le décor, l'objet « table basse et téléphone » a la matière `glass`. Il suit bien la main, mais on ne voit qu'un reflet. Le prototype avait changé sa matière à la main. À régler côté consignes de décor (un accessoire tenu a une matière opaque) ou par un contrôle.
2. **Téléphone à plat (S20)** : sans `aim`, l'écran n'est pas tourné vers le visage.
3. **Cheveux qui se dressent sur un geste brusque (S6, images 10 à 14)** : quand le personnage se jette sur le plan de travail, sa coiffure courte part à l'horizontale comme une queue-de-cheval. Défaut de la simulation des cheveux (commit `8ee804d3`, pas encore poussé). Correction lancée.
4. S6 est vu de dos : la caméra du plan n'a pas été touchée. C'est le point 6.

**À savoir sur tes épisodes existants** (mesure du sous-agent, non refaite, à confirmer au rendu) : dans `ep-767`, les prises déjà installées seraient décalées de 5 à 28 cm par rapport à ce que le moteur avait calculé (jusqu'à 48 cm pour un personnage parqué à 12 m), parce que l'ancienne voie compilait tous les corps à la même échelle. Refaire un mouvement par la nouvelle voie recale tout le décor.

**Limites**
- Un buste plié par l'aide à l'atteinte n'est pas refusé (une cible à 1,2 m donne 113° de pliage, la main arrive) : c'est une note du contrôle de l'action (point 3).
- Un objet porté suit une piste, il n'est pas accroché à l'os de la main.
- 8 à 10 s de plus par plan (lecture des modèles des meubles).
- `nr8` n'a pas été cousu par cette voie : le point 5 ne le concerne pas.

## Résultat — points 4 et 7, ce que l'agent voit (2026-12-08)

**Palier** P2 · **Fait** (sous-agent Opus, contrôlé par moi). Non commité.

Fichiers : nouveaux `src/lowvis/pi/cutaway.mjs`, `test/lowvis/verify-small-props-and-grid.mjs` ; modifiés `src/lowvis/studio/scene.js`, `src/lowvis/pi/render.mjs`, `src/lowvis/pi/compile-tool.mjs` (une ligne), `test/lowvis/verify-scene-take-props.mjs`.

**Point 4 — petits objets plats**
- La règle qui les cachait protège la marche : le dessus de tout objet sert de marche au pied, donc un tapis proposé comme objet changerait chaque pas.
- Maintenant : un objet plat de moins de 0,5 m dans son plus grand côté est proposé à l'agent (téléphone, lettre, carnet fin, feuille), marqué pour ne pas servir de marche. Les tapis et les sols restent écartés.
- Sur tes épisodes : le téléphone d'`ep-767` (12 × 2 × 22 cm) est pris ; le « Tapis de danse » (4,2 m) et le « Sol » de `nr8` sont écartés.
- La voie MCP en profite sans autre changement.

**Point 7 — planche vide en intérieur**
- Cause : la caméra de la planche recule jusqu'à tout cadrer, donc elle sort de la pièce et ne voit que la face extérieure d'un mur.
- Correction : un mur, un plafond ou un meuble immobile qui cache un personnage depuis cette caméra est dessiné en arêtes seules. Le décor n'est pas modifié.
- Vu par moi (`…/2026-12-08-actions-voie-normale/planche-agent-S20-avant-apres.png`) : avant, cinq vignettes d'un mur gris ; après, les deux personnages et les meubles du salon.
- Précision : `video_motion_grid` est une autre planche, rendue depuis la caméra du plan ; elle n'avait pas ce défaut.
- Non fait : dessiner aussi la planche du moteur depuis la caméra du plan (trois morceaux, dont un dans `motion-shots.mjs`).

**Validation** : 8 tests relancés par moi (le nouveau, `verify-scene-take-props`, `verify-lowvis-bridge`, `verify-attach-bone`, `verify-motion-run`, `verify-frame-jumps`, `verify-agent-prompts`, `p26`) → verts. Sous-agent : 25 tests du dossier `test/lowvis/` verts, mutations toutes détectées sauf un cas limite sans conséquence, `check-loc` 0 violation, ESLint ciblé 0.

**À savoir** : les sols et plafonds de 3 cm ou plus (« Tapis salon » 5 cm, « Sol » 6 cm) étaient déjà proposés comme objets et servent de marches sous les pieds. Non touché.

## Résultat — point 3, contrôle « action réalisée », bloquant (2026-12-08)

**Palier** P2 · **Fait** (sous-agent Opus, contrôlé par moi).

Fichiers : nouveaux `bin/video-studio/action-view.mjs`, `action-target.mjs`, `shot-body.mjs`, `test/verify-video-studio-p28.mjs` ; modifiés `face-view.mjs`, `stills.mjs`, `check-stills.mjs`, `mcp/video-studio-check.mjs`, `bin/agent/video-check-tool.mjs`, `manual.mjs`, `SKILL.md`.

| Règle | Seuil | Effet |
|---|---|---|
| Main loin de l'objet de l'action | 15 cm | bloquant |
| Corps dans un meuble (hors siège où il est assis) | 5 cm | bloquant |
| Tête hors cadre (au contact, ou plus d'un quart du plan ; entrée et sortie de champ excusées) | 25 % | bloquant |
| Buste plié | 45° | note |
| Contact après les deux tiers du plan | 2/3 | note |

- L'objet de l'action vient des accessoires du plan, sinon de ce que vise la prise, sinon du texte de l'action après un verbe de main.
- L'image de contrôle est prise au moment du contact quand il est mesurable.
- **Variété** : plans de coupe, inserts et plans sans sujet ne sont pas mesurés ; dos, profil, plan large et plongée ne déclenchent rien quand l'action est réalisée (test) ; aucune phrase ne dit de recentrer ou de resserrer ; le hors-cadre demande de déplacer la caméra « en gardant la taille, la vue et le mouvement prévus du plan ».

**Ce qu'il aurait bloqué sur les épisodes existants** (sous-agent, non refait) : `nr8` 1 plan sur 5 ; `ep-767` 12 sur 45 (27 %) ; `afno` 13 sur 86 ; `fbi-found-me` 10 sur 31 (32 %, surtout des hors-cadre non examinés, faux positifs possibles) ; `kwo` 1 sur 14. Aucun épisode au-dessus de la moitié.

**Plans témoins** : `nr8` S2 signalé (hors cadre au contact, buste 48°, contact à 73 %) ; `ep-767` S6 (main à 22 cm), S14 (hors cadre, pas de carton en main), S20 (34 cm dans le canapé) signalés.

**Validation** : relancés par moi, `p28`, `p25`, `p27`, `p14`, `p17`, `p20`, `p22`, `p6`, trois `verify-video-director*`, `verify-tool-handlers`, `mcp/verify-tool-annotations` → 13 verts. Sous-agent : 29 mutations sur 29.

**Limites** : les objets sont des boîtes (pas leurs formes dessinées) ; « tend la main vers… » n'est pas contrôlé ; les prises d'anciens formats ne sont pas mesurées ; les hors-cadre de `fbi-found-me` restent à examiner.

## Consigne ajoutée par moi

Un accessoire tenu doit être opaque (« un objet en verre tenu en main ne se voit pas ») : `director-messages.mjs` (construction du décor) et `manual.mjs` (plan). `p27` et `p17` verts.
