# Bibliothèques three.js pour causes et changements d'état (2026-12-11)

Dépôt : three ^0.187.0, three-bvh-csg, three-mesh-bvh, three-stdlib, @pixiv/three-vrm. Rendu image par image, déterministe, toon maison (`src/stage-finish*.js`).
Légende : [V] vérifié via registre npm / docs ce jour ; [C] connaissance non revérifiée (à confirmer avant adoption).

## Tableau

| Besoin | Bibliothèque / technique | Licence | Maintenance / compat three 0.187 | Déterminisme | Effort | Recommandation |
|---|---|---|---|---|---|---|
| Fumée, vapeur, éclaboussures, confettis | three.quarks 0.18.0 [V] | MIT [V] | peer three >=0.182 [V] : OK. Maintenu [V] | `update(delta)` manuel [V] ; graine non documentée [V] : Math.random interne probable, à patcher | Moyen | Non en première intention : trop lourd, aléatoire non maîtrisé |
| idem | three-nebula 13.3.0 [V] | MIT [V] | peer three >=0.122 <1 [V] : OK | pas de graine documentée ; hasard interne | Moyen | Non (même raison) |
| idem | **Système de particules maison** : tableau de sprites, PRNG à graine (mulberry32) par émetteur, position = f(t) analytique (pas de pas incrémental), InstancedMesh + flipbook/atlas | n/a | n/a | Total : état = f(temps, graine) | Faible à moyen | **OUI** (rec. 1) |
| Sol mouillé, flaque qui s'étend | Shader maison : masque de mouillé (texture bruit + rayon = f(t)) qui assombrit l'albédo et ajoute un palier de spéculaire ; flaque = disque/CircleGeometry dont le rayon est animé | n/a | n/a | Total | Faible | **OUI** (rec. 2) |
| Eau qui déborde, liquide versé | Plan/ruban animé (déformation sinusoïdale à phase = f(t)), cylindre/tube de flux avec UV animés ; pas de fluide | n/a | n/a | Total | Faible | OUI, même lot que 2 |
| Eau réaliste | Exemples three `Water` / `Water2` / `Reflector` | MIT [C] | dans three, suivent la version | Temps = uniform : déterministe | Faible | Non : look réaliste, réflexions, ne s'aplatit pas facilement en toon |
| Taches, salissures sur sol/personnage | `DecalGeometry` (examples/jsm/geometries) | MIT [C] | suit three | Déterministe (géométrie pure) | Faible | Oui pour sol et objets rigides ; sur VRM skinné : à éviter (le décal ne suit pas les os) |
| Taches sur VRM | Texture de masque (canvas 2D dessiné à graine) mixée dans le matériau MToon (onBeforeCompile ou deuxième couche), amount = f(t) | n/a | n/a | Total | Moyen | **OUI** (rec. 3) |
| Placement de taches/éclats | `MeshSurfaceSampler` | MIT [C] | suit three | Accepte un RNG fourni (`setRandomGenerator`) [C] | Faible | Oui, avec RNG à graine |
| Vêtement mouillé/sale/déchiré, changement de tenue VRM | three-vrm 3.6.1 [V] (MIT [V], peer three >=0.137 [V]) : swap de matériaux/maillages par nom, expressions et morph targets ; MToon : paramètres modifiables (shadeColor, uniform) | MIT | OK | Total (pas d'aléatoire) | Faible à moyen | **OUI** (rec. 3) : tenue = groupes de maillages cachés/affichés + texture alternative ; déchiré = texture à trous (alphaTest) ou morph target |
| Objet qui tombe et rebondit | Formule analytique (gravité + restitution, hauteur = f(t)) ; ou pré-calcul physique | n/a | n/a | Total | Très faible | **OUI** (rec. 4) pour objets simples |
| Physique multi-corps | Rapier `@dimforge/rapier3d-deterministic-compat` 0.21.0 [V] | Apache-2.0 [V] | Actif ; indépendant de three | Déterministe cross-plateforme documenté [V] (même version, même ordre de création ; éviter Math.sin/cos dans les entrées) ; snapshots hashables [V] | Moyen | Réserve (rec. 5) : WASM base64 ~15 Mo non compressé [V], à pré-calculer hors rendu |
| idem | cannon-es 0.20.0 [V] | MIT [V] | peu actif [C] | Pas de garantie cross-plateforme (flottants JS, mais pas de hasard) | Moyen | Alternative légère si Rapier trop lourd |
| idem | jolt-physics 1.1.2 [V] | MIT [V] | Actif [C] | Jolt annonce le déterminisme [C] | Moyen | Alternative à Rapier, plus gros |
| idem | ammo.js | zlib [C] | peu actif [C] | non | Élevé | Non |
| Casser un objet | ConvexObjectBreaker (examples) | MIT [C] | suit three | Déterministe si RNG fourni [C] (utilise Math.random par défaut) | Moyen | Possible, mais préférer le « cassé » pré-modélisé |
| idem | three-pinata 0.1.1 [V] | MIT [V] | peer three 0.150–0.164 [V] : incompatible avec 0.187, peu maintenu | non vérifié | — | Non |
| Casser/déchirer (papier, tenue) | Deux états + échange (entier -> morceaux pré-découpés), ou texture alpha de déchirure animée | n/a | n/a | Total | Faible | **OUI** (rec. 4) |
| Tissu | Verlet maison (grille de points, pas fixe, graine inutile) | n/a | n/a | Oui si pas fixe depuis l'image 0 (rejouer depuis 0) ou pré-calcul | Moyen | À éviter : peu de valeur en toon ; le lot « cheveux » (K1) couvre déjà le besoin secondaire |
| Fluides SPH / 3D | MarchingCubes (exemples three) | MIT [C] | suit three | Déterministe (positions = f(t)) | Moyen | Non : inutile en toon ; métaballes possibles pour une flaque épaisse, secondaire |
| Écran qui s'allume, lumière qui change | Uniform émissif + intensité de lumière = f(t) ; texture d'écran animée (flipbook) | n/a | n/a | Total | Très faible | **OUI** (rec. 2) |
| Idées drei (sans React) | `Sparkles`, `Cloud`, `MeshWobble`, `Decal` : à lire comme références de shaders seulement | MIT | React obligatoire | — | — | Pas de dépendance |
| GPUComputationRenderer | exemples three (flocage, eau par texture) | MIT [C] | suit three | Possible mais fragile (ping-pong, dépend du GPU T4 vs local) | Élevé | Non |

## Ce qui se fait mieux à la main

Style toon + déterminisme : tout ce qui est « effet » (fumée, vapeur, confettis, éclaboussures, flaque, mouillé, lumière, écran) gagne à être **une fonction pure de (t, graine)** plutôt qu'une simulation. Sprites pré-dessinés plats (3 à 4 tons, trait épais) en flipbook sur billboards instanciés : look cohérent avec le trait Sobel, zéro dépendance, rejeu à n'importe quelle image sans rejouer l'historique. Les bibliothèques de particules apportent surtout de l'éditeur et du réalisme dont on n'a pas besoin.

## Recommandations (ordre de priorité)

1. **Module `fx-particles` maison** (`src/fx/`) : PRNG à graine (mulberry32), émetteurs {fumée, vapeur, confettis, éclaboussure, étincelles}, position analytique f(t), InstancedMesh + atlas plat, branché au rendu image par image via le temps de la scène. Risques : le passe trait/profondeur peut dessiner un contour parasite sur les sprites (les exclure comme les plaques d'expression VRM, cf. p76) ; tri de transparence ; atlas à dessiner (peut être généré en canvas).
2. **Shaders d'état de surface** : masque « mouillé » (assombrir + palier spéculaire), flaque à rayon animé, ruban d'eau/débordement, écran émissif, lumière animée. Tout en uniforms pilotés par le temps ; étend `src/material-look.js` / `material-noise.js`. Risques : cohérence avec l'ombrage à paliers (quantifier après le mouillé) ; coût de variantes de shader.
3. **États de personnage VRM** : tenues = groupes de maillages visibles/cachés + jeux de textures (propre/mouillé/sale/déchiré) ; masque de taches (canvas à graine) fondu dans le matériau MToon avec amount = f(t) ; déchirure = alphaTest + morph target éventuel. Risques : les VRoid exportent souvent un matériau par maillage mais pas toujours de découpage par vêtement (à vérifier sur les modèles réels) ; MToon est patché, `onBeforeCompile` fragile entre versions de three-vrm ; les décals ne suivent pas les os (donc masque texture, pas DecalGeometry).
4. **Chute, rebond, casse** : trajectoire analytique (gravité, restitution, nombre de rebonds fixé) ; casse = permutation entier -> fragments pré-modélisés (ou CSG via three-bvh-csg déjà présent, avec graine) avec éjection analytique. Risques : fragments à fabriquer ; CSG coûteux, à pré-calculer au chargement.
5. **Réserve : Rapier déterministe** uniquement si des empilements/collisions multi-objets deviennent nécessaires. Pré-calculer la trajectoire (pas fixe 1/60, entrées sans Math.sin/cos) en tampon d'images, puis rejouer. Risques : 15 Mo de WASM, ordre de création strict, montée de version Rapier = résultats différents (figer la version).

## À vérifier avant adoption [C]

Licences et compat des exemples three (MIT, suivent la version 0.187), `setRandomGenerator` de MeshSurfaceSampler, déterminisme annoncé de Jolt, maintenance de cannon-es, présence de graine dans three.quarks (non documentée, lire le code).

## Sources

- https://registry.npmjs.org/three.quarks/latest
- https://registry.npmjs.org/three-nebula/latest
- https://registry.npmjs.org/@dimforge/rapier3d-deterministic-compat/latest
- https://registry.npmjs.org/cannon-es/latest
- https://registry.npmjs.org/jolt-physics/latest
- https://registry.npmjs.org/three-pinata/latest
- https://registry.npmjs.org/@pixiv/three-vrm/latest
- https://rapier.rs/docs/user_guides/javascript/determinism
- https://github.com/Alchemist0823/three.quarks
- https://github.com/mrdoob/three.js/tree/dev/examples (Water, Water2, Reflector, DecalGeometry, MeshSurfaceSampler, ConvexObjectBreaker, MarchingCubes, GPUComputationRenderer) [non ouvert]
