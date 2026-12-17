# Actions des personnages — ce que chaque correction change à l'écran

**Palier** P0 (cadrage, aucun code). Date : 2026-12-08.
Remplace la liste de lots A à E de `audit-actions-2026-12-08.md`, que Pulsy n'a pas trouvée convaincante : elle était rangée par zone de code, pas par résultat à l'écran.

## L'objectif

**Un spectateur sans le son comprend ce que fait le personnage.**

Pour cela, quatre conditions doivent être réunies sur chaque plan d'action. Aujourd'hui aucune n'est garantie.

| # | Condition | Aujourd'hui | Exemple vu |
|---|---|---|---|
| 1 | Le personnage est **au bon endroit** : à portée de bras de l'objet, tourné vers lui | Rien ne place le personnage par rapport à l'objet. Trop loin, le moteur plie le buste pour compenser | `nr8` S2 : buste plié à 63° |
| 2 | Le geste **touche le vrai objet**, et l'objet existe | Par MCP, plus de 99 % des gestes sont des mimes dans le vide. Le téléphone, les cartons ne sont pas dans le décor | `ep-767` S20 (pas de téléphone), S14 (pas de carton), S6 (40 cm du plan de travail) |
| 3 | Le **moment clé est à l'image** : dans le cadre, tôt dans le plan, tenu assez longtemps | Le contact arrive à 77 % du plan ; la caméra est cadrée sur une seule image | `nr8` S2 : hors cadre sur le dernier tiers |
| 4 | La **pose se lit** : visage et main visibles, corps hors des meubles, main expressive | Visage caché, corps dans le canapé, main en bloc | `nr8` S2 et S5, `ep-767` S20 |

## Ce qui améliore, et ce qui n'améliore rien tout seul

Il y a deux sortes de corrections, et je les avais mélangées :

- **Celles qui donnent les moyens** de faire une action juste : placer le personnage à portée, connaître la forme des meubles, faire tenir un objet, cadrer sur toute la durée. Ce sont elles qui changent l'image.
- **Celles qui contrôlent** : elles ne changent rien à l'image par elles-mêmes. Elles renvoient le plan à l'agent. Si l'agent n'a pas les moyens de mieux faire, il refait la même chose. Un contrôle sans moyens coûte un tour de correction pour rien.

L'ordre logique est donc : d'abord les moyens, ensuite les contrôles qui obligent à s'en servir.

## Par exemple vu : ce qu'il faut, et ce qu'on verrait après

| Plan | Aujourd'hui | Ce qu'on devrait voir | Ce qu'il faut |
|---|---|---|---|
| `ep-767` S20 « assis sur le canapé, regarde son téléphone » | accroupi dans le canapé, bras en l'air, rien en main | assis sur l'assise, dos contre le dossier, un téléphone tenu devant lui, le regard dessus | forme du canapé connue par MCP ; l'objet « téléphone » créé et tenu ; le plan qui liste ses accessoires |
| `ep-767` S14 « arrive avec ses cartons » | avant-bras tendus, rien dans les bras | un carton porté à deux mains pendant la marche | objets tenus assemblés par MCP (aujourd'hui ignorés) ; accessoire créé |
| `ep-767` S6 « s'agrippe au plan de travail » | bras en croix à 40 cm | les deux mains sur le bord du plan de travail, corps penché vers lui | personnage placé à portée ; main posée sur l'objet ; alerte quand la main est loin |
| `nr8` S2 « pose la main sur son carnet » | main dans le vide, puis plié en deux, hors cadre | debout près du carnet, main posée dessus dès le début, visage visible, dans le cadre jusqu'à la fin | placement à portée ; moment clé tôt et tenu ; caméra cadrée sur tout le plan |
| `nr8` S4 « tend la main vers le carnet » | main contre le ventre | bras tendu vers le carnet, paume ouverte | cible de main sur l'objet ; contrôle qui refuse 60 cm d'écart |

## Ce que je ne sais pas encore, et comment je le saurai

Je ne peux pas te promettre le résultat de la colonne « ce qu'on devrait voir » : personne n'a encore essayé de faire ces plans correctement avec le moteur tel qu'il est. Il se peut qu'il sache déjà tout faire et que seules les consignes manquent. Il se peut aussi qu'il bute sur une vraie limite : bras de la figure plus courts que ceux du squelette, doigts raides, coude.

**J'ai donc lancé un prototype, hors du dépôt, sans aucun code modifié** : un sous-agent refait ces quatre plans avec ce que le moteur sait déjà faire, et les rend en local. Il en sortira :

- une planche **avant / après** par plan, et un clip ;
- la liste de ce qu'il suffisait de demander (donc un problème de consignes) ;
- la liste de ce qu'il a dû contourner à la main (donc les vrais trous du pipeline) ;
- ce qui reste faux malgré tout (donc les limites du moteur ou de la figure).

Les lots seront définis à partir de ces images, et chacun sera rattaché au plan qu'il corrige. Tu décideras en voyant.

Dossier des résultats : `CozyClay-rendus/2026-12-08-actions-avant-apres/`.

## Vocabulaire

- **Moyens** : ce que l'agent peut demander au moteur (placer, asseoir, faire tenir, cadrer).
- **Contrôle** : une mesure qui renvoie un plan à l'agent quand l'action n'est pas réalisée.
- **Moment clé** : l'instant où l'action se lit (la main sur l'objet, le personnage assis).
- **Mime** : un geste défini par rapport au corps, sans lien avec un objet du décor.

## Ce qu'on sait déjà sans attendre le prototype (lu dans le code par l'audit)

### 1. Ce que le moteur ne sait pas faire — limites de code
| Limite | Preuve |
|---|---|
| Doigts : ouverts ou poing, rien d'autre. Pas d'index qui pointe | `src/lowvis/README.md:177`, `src/lowvis/studio/take.js:13-17` |
| Il ne fait pas un pas vers une cible trop loin : il plie le buste (jusqu'à 80° environ) | notes du moteur ; mesuré 63° sur `nr8` S2 |
| Aucun évitement de collision avec les meubles ou les autres personnages | notes du moteur |
| La figure a les bras 16 à 23 % plus courts que le squelette : main visible à 4–8 cm de la main visée ; un objet tenu suit la main invisible | `src/character-playback.js:22-45`, mesuré |
| Le coude se pince à forte flexion | vu ; mécanisme non établi |

### 2. Ce que le moteur sait faire, mais que la voie MCP empêche — trous du pipeline
| Trou | Preuve |
|---|---|
| Les formes des meubles ne sont pas transmises : un canapé est une boîte pleine, s'asseoir dessus est faux | `bin/video-studio/motion-shots.mjs:46` |
| Les objets ne sont pas animés à l'assemblage : tenir ou porter un objet est impossible | `motion-shots.mjs:135` (`objects: {}`) |
| Aucune alerte « main loin de sa cible » | `motion-shots.mjs:188` (variante « base ») |
| Une traversée de meuble est signalée, puis installée quand même | 16 cas dans `ep-767` |
| Chaque plan est compilé seul : pas de continuité d'un plan au suivant | 76 sauts sur 120 coupes × personnage dans `ep-767` |

### 3. Ce que le moteur sait faire et que rien ne demande ni ne vérifie — consignes et contrôles
| Constat | Preuve |
|---|---|
| Main posée sur un objet, objet tenu, porté, posé, assise sur un siège : moins de 2 % des gestes | mesures sur 5 épisodes |
| Aucune consigne ne place le personnage à portée de l'objet de son action | `director-messages.mjs:79` |
| Aucun contrôle ne vérifie l'action ; une seule image par plan, à 35 % | `director-gate.mjs:165-173`, `stills.mjs:41` |
| La caméra est cadrée sur une seule image du plan | `src/studio-frame-subject.js:21-22` |
| Les consignes promettent « pointer » et « s'asseoir sur un vrai siège » | `director-messages.mjs:20` |

### Ce que seul le prototype dira
- La qualité à l'image quand tout est bien demandé : une assise, un objet tenu, une main posée sont-ils crédibles sur la figure ?
- Si les 4 à 8 cm d'écart de la main se voient ou non.
- Les trous que la lecture du code n'a pas montrés.

## Résultat du prototype (2026-12-08) — les quatre plans refaits

Fait hors du dépôt par un sous-agent Opus, sans aucun code modifié : il a réécrit la spec de mouvement de chaque plan avec les moyens existants du moteur, et contourné par script ce que la voie MCP ne permet pas. J'ai regardé moi-même les planches de S20 et S2.

Dossier : `CozyClay-rendus/2026-12-08-actions-avant-apres/` (une planche avant / après et un clip par plan).

| Plan | Avant | Après | L'action se lit ? |
|---|---|---|---|
| `ep-767` S20 | accroupi dans le canapé, bras en l'air, rien en main | assis sur le canapé, une main sur la cuisse, téléphone tenu devant le visage, regard dessus | **oui** |
| `ep-767` S6 | un genou au sol, bras en croix à 40 cm | une main sur les reins, l'autre agrippée au bord du plan de travail, visage face caméra | **oui** |
| `nr8` S2 | main dans le vide, puis plié en deux hors cadre | devant le bureau, paume à plat sur le carnet dès 26 % du plan, dans le cadre jusqu'à la fin | **en partie** : la main se lit très bien, le visage reste caché par les cheveux |
| `ep-767` S14 | avant-bras tendus, pas de carton, hors cadre à la fin | il traverse l'allée en portant deux cartons empilés | **en partie** : la pile cache son visage |

### Ce que ça prouve

**Le moteur sait faire ces actions.** Assise, objet tenu, main posée sur une partie nommée d'un objet, regard, marche avec un objet : tout existait. Le résultat médiocre d'aujourd'hui ne vient pas d'une limite du moteur.

**Ce qui l'empêchait, par ordre d'effet à l'écran** (chaque point a dû être contourné par script) :

| # | Trou | Preuve | Étape du plan |
|---|---|---|---|
| 1 | Par MCP, un objet tenu ne bouge pas (`motion-shots.mjs:135`, `:149`) | S20, S14 : sans cela, ni téléphone ni cartons | 1 (en cours) |
| 2 | Par MCP, pas de forme des meubles ni d'alerte d'atteinte (`motion-shots.mjs:46-50`, `:188`) | S20, S2, S14 | 1 (en cours) |
| 3 | Les petits objets plats sont cachés à l'agent : le téléphone de 2 cm de haut était exclu (`src/lowvis/studio/scene.js:21`, `:175`) | S20 | **nouveau** |
| 4 | Aucun outil vidéo ne règle la caméra d'un plan (rail, hauteur, visée) ; rien ne contrôle le cadre sur la durée | S2 recadré à la main | **nouveau** pour le réglage ; étape 3 pour le contrôle |
| 5 | La prise est cousue avec une mauvaise échelle et une mauvaise place quand le personnage n'est pas à l'origine : 4,5 cm d'écart (`motion-shots.mjs:114`, `:136`, `:148`) | S2 | **nouveau** |
| 6 | La planche d'images que le moteur renvoie à l'agent est vide dans une pièce fermée (on n'y voit que les murs) | S6 | **nouveau** |
| 7 | Consignes : « canapé dessiné comme une boîte → `sit {height}` » ; « porter un carton → `hold both`, pas `carry` » | S20, S14 | 2 (en cours) |

### Ce qui reste faux malgré tout (limites réelles)

- **Les mains de la figure arrivent 3,5 à 9 cm à côté** de celles du squelette. À l'image, la main paraît posée ou agrippée ; l'écart se voit surtout sur un petit objet tenu (le téléphone dépasse du poing).
- **Les bras sont courts** : toucher un bureau demande encore 20 à 29° de buste (contre 63° avant), et un carton porté entre de 5 cm dans le buste.
- **Le visage caché** par la coiffure quand la tête est penchée (S2) ou par l'objet porté (S14) : c'est de la mise en scène, à régler par le placement, la caméra ou l'action elle-même. Le contrôle du visage le signalera.
- **Pas de doigts** : le geste de faire défiler l'écran a été abandonné.
- Un objet tenu se redresse sur les 5 premières images du plan au lieu d'être en place dès la première.

### Conséquence pour le plan

Les étapes 1 et 2 en cours couvrent les trous 1, 2 et 7. Les trous 3, 4, 5 et 6 sont à ajouter : ils sont petits et leur effet est prouvé par ces images. L'étape 4 (figure aux proportions du moteur) n'est pas urgente : sans elle, trois actions sur quatre se lisent déjà.
