# Inventaire Polyfork / Poly Pizza pour les extérieurs (V3, étape 1) — 2026-12-11

Lecture seule. Mesuré avec le client du dépôt (`createAssetLibraryClient` : `search`, `kit`, `params`, `matching`, `layout`), environ 90 requêtes sur polyfork.dev, pause 0,4 s. Scripts dans `/private/tmp/claude-502/s/394124409802/scratchpad/` (`harvest.mjs`, `kits2.mjs`, `params.mjs`). Aucun import, aucun appel au Studio.

Vignettes et planche : `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-11-visuel/V3-exterieurs/` (47 PNG `<categorie>-<id>.png` + `00-apercu.jpg`, 8x6, ordre alphabétique des fichiers).

## 0. État des services

| Service | État sur ce poste | Conséquence |
|---|---|---|
| Polyfork | OK sans clé (`hasPolyforkKey=false`). Tous les modèles low poly sont gratuits ; `/cdn/<id>.glb` et `.mjs` sans compte. | Source principale utilisable telle quelle. |
| Polyfork, composition de kit (`layout`) | **Refusé sans clé** : `POLYFORK_API_KEY` absente (note de l'API : clé gratuite via polyfork.dev/account). | Les plans de placement des kits (207 placements pour NYC) ne sont pas lisibles. À obtenir : clé gratuite. |
| Poly Pizza | **Non testé** : `POLYPIZZA_API_KEY` absente (pas de `.env` dans le dépôt, rien dans l'environnement). `search` renvoie `missingKey`. | Secours indisponible tant que la clé n'existe pas. Aucune mesure ici, ne rien affirmer sur son contenu. |
| Journal speed-pari | 0 appel `asset_library_*` dans `episodes/speed-pari/log/journal.jsonl` (246 lignes) ; les décors passent par `video_dress_set` avec `primitives` (cube, sphère). | La bibliothèque n'a jamais été utilisée pour ce décor : le problème est l'usage, pas le manque de contenu. |

Vérifié sur vignettes : style cohérent (low poly lisse, ombre douce, couleurs unies), fenêtres, portes, stores, balcons et escaliers **modélisés en géométrie** (pas de textures). Qualité nettement au-dessus de cubes. Les bâtiments font 1 000 à 4 000 triangles (plafond 15 000 de `search` par défaut : suffisant, il faut passer `maxTriangles` plus haut seulement pour les terrains).

## 1. Paramétrage (params / want)

`client.params({id})` donne des "knobs". Tous les bâtiments, véhicules et mobiliers testés en ont, sauf buissons simples (`bush-8bb596` : `hasParams=false`).
- `colorway` (choix de palettes) quasi partout : maison `cream-green|ochre-blue|brick-slate|stone-timber`, tour de bureaux `limestone-teal|slate-cobalt|ivory-smoked|sandstone-teal`, taxi `tokyo-black|cream-green|company-two-tone|hire-maroon`, fourgon 6 livrées, arbre `civic-green|deep-linden|galvanized-maple|heritage-blue`, pompe/station 4 schémas, route `town-grey|fresh-tarmac|sun-bleached|amber-lines`, terrain `saturday-green|august-dry|wet-winter|frosted-morning`.
- Réglages structurels : `roofStyle` (gable/hip/flat), `floors` (tour de bureaux 12 à 40 étages), `storeys` (immeuble 2 à 4, angle commercial 3 à 5), longueur de fourgon, `edges` (terrain island/tile), plus des couleurs libres (`body`, `foliage`, `bark`, `asphalt`, `kerb`…).
- Passage dans `downloadGlb` : `params` (objet) ou `want` (texte, résolu par `resolvePolyforkVariant`) ; le GLB est alors cuit depuis le `.mjs` et mis en cache. Aucune variante testée en téléchargement ici (hors périmètre).
- `has_night` vrai sur les bâtiments (fenêtres allumables), `remixable` vrai ; `matching(id)` renvoie des pièces compatibles (même kit, palette proche, tailles cohérentes) : utile pour assembler un décor sans tâtonner.

## 2. Résultats par catégorie

Compte = `total` renvoyé par l'API pour la requête (recherche textuelle, donc avec bruit : "pertinents" est mon estimation sur les titres affichés). Taille : triangles, `size_m` en mètres quand c'est utile.

| Catégorie | Requêtes testées -> compte | Pertinent | Identifiants représentatifs (tous Polyfork) | Triangles | Paramétrable | Qualité |
|---|---|---|---|---|---|---|
| Façades / immeubles | building 644 ; apartment 11 ; skyscraper 105 ; office building 668 ; tower 104 ; facade 59 | Très fort (>100) | `apartment-block-6445af`, `low-apartment-block-18d65d`, `mid-rise-apartment-slab-4b252b`, `glass-office-tower-948312`, `mixed-use-corner-building-a68480`, `art-deco-setback-skyscraper-da3482` | 1 700 à 3 700 | oui (colorway, floors/storeys) | Bonne : fenêtres, balcons, rez-de-chaussée commerçant avec stores |
| Maisons | house 187 ; suburban house 212 ; cottage 7 ; villa 0 | Fort | `small-detached-house-36b4fa` (8x8x7,5 m), `larger-detached-house-006295`, `split-level-house-40fe1a`, `single-storey-ranch-house-3880ea`, `porch-front-cottage-620c29`, `two-storey-family-house-c63c4a` | 1 000 à 2 300 | oui (colorway, roofStyle) | Bonne |
| Magasins / vitrines | shop 359 ; store 357 ; storefront 4 ; supermarket 2 ; cafe 90 | Fort | `corner-shop-5aec8c`, `main-street-storefront-4eb8f7`, `single-storey-shop-row-53d3b9`, `supermarket-95c320`, `convenience-store-c30e1d`, `village-shopfront-d3088e`, `department-store-c5bdd3`, `cafe-storefront-unit-443728` | 400 à 3 600 | surtout colorway | Bonne ; "bakery" ne donne presque rien (2), chercher "shop", "corner shop", "storefront" |
| Enseignes | sign 117 ; shop sign 448 ; neon sign 122 ; billboard 3 | Moyen | `hanging-shop-sign-18d2b0`, `projecting-shop-sign-aa1867`, `motel-neon-sign-bde547`, `roadside-billboard-c3c053`, `rooftop-billboard-48a23e`, `vertical-kanji-signboard`, `shop-awning` (NYC) | 330 à 900 | partiel | Correcte ; texte lisible non garanti (pas de texte réel), plutôt des silhouettes/panneaux vierges |
| Rues / trottoirs / passages piétons | road 167 ; sidewalk 47 ; asphalt 33 ; crosswalk 1 ; intersection 0 ; road tile 281 | Fort pour dalles de route, faible pour carrefours | `two-lane-road-tile-7fa838`, `residential-street-tile-f07dda`, `asphalt-road-tile-f6593c` (20 tri), `sidewalk-slab-tile-428214`, `pavement-tile-39fb9a`, `two-lane-street-tile-8d1c14`, `rolled-kerb-run-*`, `curb-strip` | 20 à 700 | oui (colorway, asphalt, kerb) | Bonne ; tuiles à poser côte à côte. Passage piéton : pas de pièce dédiée (1 résultat, la tuile résidentielle) |
| Mobilier urbain | bench 116 ; street lamp 26 ; trash can 31 ; traffic light 6 ; bus stop 5 ; street sign 233 ; hydrant 4 ; mailbox 4 | Fort | `park-bench-3059dc`, `street-lamp-29f365`, `avenue-street-light-b7000e`, `street-litter-bin-005526`, `traffic-light-b217a2`, `bus-stop-shelter-60dc63`, `street-sign-post-c621b4`, `fire-hydrant-b68b17`, `mailbox-8e36e8`, `parking-meter-e9cf71` | 240 à 900 | oui (finition, couleurs) | Très bonne |
| Véhicules garés | car 73 ; taxi 9 ; bus 18 ; truck 47 ; van 18 | Fort | `city-taxi-eefa91`, `delivery-van-84f155`, `single-deck-city-bus-397d79`, `yellow-school-bus-0fd3b6`, `box-truck-7ac56a`, `family-crossover-suv`, `family-minivan`, `suburban-pickup-truck`, `landside-car-7958aa` | 1 600 à 4 200 | oui (livrée, longueur) | Bonne ; "parked car" ramène des parkings : chercher "car", "taxi", "suv", "minivan", "pickup" ; classe `vehicle` |
| Végétation | tree 107 ; bush 30 ; hedge 8 ; grass 66 ; flower bed 164 ; palm tree 131 | Fort | arbres : `street-tree-with-guard-cb930a`, `ginkgo-street-tree-ca98a4`, `broadleaf-oak`, `maple-tree`, `birch-tree`, `tall-pine-tree`, `palm-tree-a307da`, `date-palm-657fdb` ; buissons : `bush-8bb596`, `round-bush-cd2ac0` ; haies : `clipped-hedge-run-6b1e58`, `hedgerow-run` ; herbe : `meadow-grass-plant-7085e0`, `grass-tuft`, `flower-bed-708e73` | 250 à 1 500 | arbres de rue oui, buisson simple non | Bonne, arbres lisibles (houppes facettées) |
| Plage / bord de mer | beach 82 ; boardwalk 87 ; pier 57 ; lifeguard 3 | Fort via kit | kit `coast-and-boardwalk-d883fd` (62 pièces) : `beach-hut`, `lifeguard-tower-183c37`, `beach-cafe-kiosk-9e8f6d`, `beach-parasol`, `sun-lounger`, `boardwalk-deck-run`, `dune-fence-run`, `sea-wall-run`, `wet-packed-sand-tile`, `dry-soft-sand-tile`, `shingle-tile`, `marram-dune-tile`, `rock-pool`, `sandcastle` | 250 à 1 900 | partiel | Bonne ; **pas de mer** en pièce (sable, jetée et rochers oui, eau non listée) |
| Parc | park 110 ; playground 7 ; fountain 12 ; gazebo 1 | Moyen | `slatted-park-bench-24b90b`, `playground-slide-8b764c`, `playground-roundabout-e4d43b`, `campus-plaza-fountain-a0cab1`, `twin-stair-park-fountain-11802b`, `park-picnic-shelter`, `flower-bed-708e73` | 400 à 3 000 | partiel | Bonne |
| Parking | parking 29 ; garage 12 ; barrier 23 | Fort | `parking-garage-6e4f2c`, `open-deck-car-park-7129fd`, `multi-storey-car-park-021465`, `parking-lot-tile-227439`, `car-park-tile-0fddaa`, `parking-meter-e9cf71`, `detached-garage-38a178` | 320 à 2 200 | oui sur tuiles | Bonne |
| Station-service | gas station 7 ; petrol 2 ; fuel pump 43 | Moyen | `petrol-station-9f44f3`, `pump-island-canopy-c3aa62`, `globe-gas-pump-b8e80d`, `price-sign-pylon`, `service-bay-garage` (kit Roadside Americana) | 900 à 3 500 | oui (4 schémas de couleurs) | Bonne |
| École | school 85 ; school bus 55 | Fort | `public-school-19ade5`, `school-teaching-block-db1772`, `toy-town-school-fa7bb1`, `yellow-school-bus-0fd3b6`, kit `school-456eda` (60 pièces : terrain de jeu, panier, portail, vélo-abri) | 600 à 3 400 | partiel | Bonne |
| Hôpital (extérieur) | hospital 66 ; ambulance 6 ; clinic 57 | Moyen | `toy-town-hospital-81dd0c`, `emergency-entrance-block`, `entrance-canopy`, `multi-storey-ward-block`, `ambulance-van-29919a`, `rooftop-helipad-deck`, `clinic-annexe-0f56d1` (kit `hospital-kit-2ebfcb`, surtout intérieur) | 480 à 2 800 | partiel | Correcte ; l'essentiel du kit est de l'intérieur, l'extérieur tient en 6 à 8 pièces |
| Stade | stadium 78 ; bleachers 1 ; goal 10 ; grandstand 2 | Moyen | `stadium-terrain-a09f73` (25 328 tri, terrain), `grandstand-seating-run-fc9023`, `stand-roof-run`, `terrace-step-run`, `floodlight-mast`, `match-goal-a98b60`, `match-scoreboard`, `main-entrance-gate` (kit `stadium-5db167`, 71 pièces) | 340 à 25 300 | oui (terrain : saison, bord) | Bonne, tribune à assembler en tronçons |
| Campagne | fence 62 ; barn 13 ; windmill 5 ; farm 103 ; hay 13 ; tractor 18 | Fort | `red-barn-d41683`, `gabled-field-barn-cc6dd2`, `windmill-3aad49`, `split-rail-fence-run-87da39`, `post-and-rail-fence`, `round-hay-bale`, `farm-tractor-45750f`, `farmhouse`, `grain-silo`, kits `cozy-farm-cc979f`, `generic-world-city-and-8242ad` | 400 à 3 500 | partiel | Très bonne |
| Montagne / rochers | rock 135 ; boulder 134 ; cliff 18 ; mountain 66 ; hill 8 ; cave 23 | Fort pour rochers, faible pour grands reliefs | `rock-outcrop-158ac3`, `limestone-boulder-60c5ca`, `sandstone-outcrop-75800b`, `basalt-column-outcrop-f1339d`, `boulder-field-cluster`, `rock-spire`, `mesa-backdrop-cbadea` (857 tri, falaise rouge), `mountain-refuge-hut` | 200 à 1 000 | non | Bonne pour décor proche ; "hill" : 8 résultats sans colline |
| Ciel / skybox / fond | sky 76 ; skybox 0 ; cloud 10 ; backdrop 4 ; horizon 1 | **Quasi nul** | `painted-cyclorama-backdrop-a50fc3` (1 185 tri : toile courbe en dégradé bleu vers vert, utilisable en fond), `mesa-backdrop-cbadea`, `towering-cloud-2e00f1` (500 tri, nuage blanc), `summit-cloud-bank-c93c6b` | 500 à 2 650 | non | Le cyclorama est le seul "fond" ; pas de skybox, pas de dôme |
| Terrains (bonus) | classe `terrain` : 22 | Moyen | un terrain 25 000 tri par kit : `neighborhood-pathways-terrain`, `campground-lake-terrain-b5f899`, `nature-forest-terrain`, `frontier-town-terrain`, `stadium-terrain-a09f73`, `countryside-railway-terrain-421c5b` | 17 000 à 27 500 | oui (colorway, edges) | Bonne ; lourds (25 000 tri), pas de pièce "sol générique" |

## 3. Kits Polyfork (listPolyforkKits / kit)

64 kits au total (`kit({limit:50})` plafonne à 50 : pour les voir tous, interroger avec `query`). Pertinents pour des extérieurs, vérifiés pièce par pièce :

| Kit (id) | Pièces | Contenu extérieur | Intérêt |
|---|---|---|---|
| `generic-world-city-and-8242ad` Generic World City and Countryside | 50 | 23 bâtiments (appart., bureaux, commerces, supermarché, station, école, parking, maisons, fermes), voiture/bus/fourgon, lampadaire, banc, poubelle, route, trottoir, arbre, clôture | **Meilleur point de départ ville + campagne** (cohérent en style) |
| `neighborhood-pathways-kit-a992cf` | 61 | Quartier résidentiel : maisons (ranch, split-level, cottage, townhouse), garage, clôtures, haies, boîte aux lettres, lampadaire, rue, trottoir, bordure, arbres, voitures (SUV, minivan, pickup), jeux d'enfants, terrain | **Meilleur pour rue de banlieue** |
| `nyc-city-kit-fbca88` New York | 90 | 30 bâtiments (brownstone, tours, banque, tenements, magasins, garage, cinéma, école, pompiers), abribus, bouche d'incendie, plaque d'égout, stores (`shop-awning`), enseigne en saillie, escaliers de secours, taxis | **Meilleur pour ville dense / commerces** |
| `japanese-suburban-city-street-baa482` Little Tokyo | 57 | shophouses, supérette, immeubles, enseignes, noren, distributeurs, tramway, lampions | Rue commerçante asiatique |
| `contemporary-tokyo-downtown-da1b75` | 23 | tours, grands magasins, abribus, viaduc, passages | Centre-ville moderne |
| `coast-and-boardwalk-d883fd` | 62 | cabanes de plage, kiosques, jetée, promenade, dunes, sable (5 tuiles), parasols, tour de sauvetage | **Plage et bord de mer** (sans eau) |
| `mediterranean-island-village-4ac936` | 60 | maisons cubes blanches, chapelle, port, quais, bateaux, tavernes | Village côtier |
| `roadside-americana-50d40c` | 60 | station-service, motel, diner, panneaux, billboard, route, désert | Route américaine |
| `school-456eda` / `hospital-kit-2ebfcb` / `stadium-5db167` / `airport-43b137` / `construction-site-9e40b0` | 60 / 57 / 71 / 102 / 62 | voir lignes catégories | Lieux spécifiques |
| `campground-lake-ad32b0`, `nature-forest-kit-f29d6a`, `alpine-and-snow-092f66`, `cozy-farm-cc979f`, `countryside-railway-9b4c57`, `frontier-town-a0085b` | 59 à 103 | nature, forêt, lac, neige, ferme, voie ferrée | Campagne et nature, chacun avec son terrain |

Kits peu utiles ici : médiéval, spatial, pirates, donjon, casino, fêtes, personnages.

Compositions de kit (`layout`) : voir section 0 (clé gratuite requise) ; ces plans placent 56 pièces distinctes en 207 positions pour NYC : à récupérer avec la clé, ce serait le moyen le plus rapide d'obtenir une rue cohérente sans placer à la main.

## 4. Ce qui existe assez / ce qui manque

Suffisant pour des extérieurs crédibles (à poser avec `video_dress_set`) :
- Bâtiments avec fenêtres, portes, balcons, stores, avec 4 palettes chacun : villes, banlieue, village, commerces, stations, écoles, hôpital, stade, granges.
- Rues par tuiles (route, trottoir, bordure, parking), mobilier urbain, véhicules, arbres, buissons, haies, rochers, plage, parc, campagne.

Manque, à remplacer ou fabriquer :
1. **Ciel** : pas de skybox ni de dôme. Fabriquer un ciel en dégradé (couleur du ciel du `lighting`/fond de scène, ou grand plan/sphère inversée en dégradé) ; ajouter `towering-cloud-2e00f1` pour quelques nuages. `painted-cyclorama-backdrop-a50fc3` en fond derrière un décor fermé (dégradé bleu/vert, courbe).
2. **Fond lointain** (collines, skyline) : aucune colline, aucune silhouette de ville. Remplacer par `mesa-backdrop-cbadea` (désert), rochers groupés, ou fabriquer une rangée de plans de silhouettes peintes (dégradés) ; bruine de brouillard (`fog`) pour fondre.
3. **Eau / mer / piscine** : aucune pièce d'eau de surface nette dans les résultats (`water-blob` dans Nature & Forest, `lily-pads`, bassin de fontaine) ; la mer doit être fabriquée (plan bleu, éventuellement avec shader d'eau du Studio).
4. **Passage piéton, carrefour, lignes** : pas de pièce dédiée ; utiliser `residential-street-tile-f07dda` (marquage central) ou peindre des bandes blanches (primitives plates).
5. **Villa**, boulangerie : 0 à 2 résultats ; remplacer par `larger-detached-house`, `village-shopfront-d3088e`, `corner-shop-5aec8c`.
6. **Sol générique** : seuls des terrains de 17 000 à 27 500 tri liés à un kit ; sinon tuiles (`grass-tile`, `dirt-tile`, `pavement-tile`) ou un grand plan.
7. Lisibilité du texte sur enseignes : pas garantie (panneaux vierges ou stylisés).

## 5. Requêtes types pour le manuel MCP

Ordre recommandé : kit d'abord, pièces ensuite, une requête = un mot ou deux (la recherche exige TOUS les mots dans le titre/description : éviter les phrases).

| Besoin | Appel |
|---|---|
| Ville dense | `asset_library_search kit:"nyc"` puis `query:"tenement"`, `"brownstone"`, `"corner shop"`, `"shop awning"` |
| Ville + campagne cohérente | `kit:"generic-world-city-and-8242ad"` |
| Rue de banlieue | `kit:"neighborhood-pathways-kit-a992cf"` ; query `"ranch house"`, `"hedge"`, `"mailbox"` |
| Immeuble avec fenêtres | `query:"apartment"`, `"apartment tower"`, `"office block"`, `"skyscraper"`, assetClass `building` |
| Maison | `query:"house"`, `"suburban house"`, `"cottage"` + `want:"brick-slate"` / `roofStyle:"hip"` |
| Boutique / vitrine | `query:"corner shop"`, `"storefront"`, `"shop row"`, `"supermarket"`, `"convenience store"` |
| Enseigne | `"hanging shop sign"`, `"projecting shop sign"`, `"neon sign"`, `"billboard"` |
| Rue | `query:"road tile"`, `"two-lane"`, `"sidewalk"`, `"kerb"` (classe `prop`) |
| Mobilier | `"street lamp"`, `"bench"`, `"litter bin"`, `"traffic light"`, `"bus shelter"`, `"hydrant"`, `"street sign"` |
| Véhicules | `"taxi"`, `"delivery van"`, `"bus"`, `"suv"`, `"pickup"`, assetClass `vehicle` |
| Arbres / buissons | `"street tree"`, `"oak"`, `"maple"`, `"pine"`, `"palm"`, `"bush"`, `"hedge"`, `"flower bed"` |
| Plage | `kit:"coast-and-boardwalk-d883fd"` ; query `"beach hut"`, `"parasol"`, `"boardwalk"` |
| Parc | `"park bench"`, `"playground"`, `"fountain"`, kit `neighborhood-pathways-kit-a992cf` |
| Parking | `"car park"`, `"parking garage"`, `"parking lot tile"` |
| Station-service | `"petrol station"`, `"gas pump"` |
| École / hôpital / stade | kits `school-456eda`, `hospital-kit-2ebfcb`, `stadium-5db167` + queries `"school"`, `"hospital"`, `"grandstand"` |
| Campagne | `"barn"`, `"fence"`, `"hay bale"`, `"windmill"`, kit `cozy-farm-cc979f` |
| Montagne | `"outcrop"`, `"boulder"`, `"rock spire"`, kit `alpine-and-snow-092f66` |
| Fond / nuages | `"backdrop"`, `"cloud"`, `"cyclorama"` |
| Compléter un décor | `matching(id)` sur la pièce principale (même kit, palette proche, tailles cohérentes) |
| Terrain d'un kit | assetClass `terrain` (maxTriangles >= 30 000) |

Rappels pour l'agent : (a) tous les modèles sont posés au sol (`origin_y` fourni) et leur taille en mètres est connue (`sizeM`) : lire `sizeM` avant de placer ; (b) utiliser le `colorway` d'un même kit pour garder une palette commune ; (c) ne pas demander de tuile "crosswalk" ni "skybox" (0 résultat) ; (d) viser 8 à 20 pièces pour un plan de rue (budget de triangles : 20 pièces x 2 500 = 50 000, hors terrain de 25 000).

## 6. Fichiers locaux, dans l'ordre de la planche

`00-apercu.jpg` plus les 47 PNG de `V3-exterieurs/`, rangés alphabétiquement par nom (campagne-*, ciel-*, ecole-*, enseigne-*, facade-*, hopital-*, magasin-*, maison-*, mobilier-*, montagne-*, parc-*, parking-*, plage-*, rue-*, stade-*, station-*, vegetation-*, vehicule-*).
