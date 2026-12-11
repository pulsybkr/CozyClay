# Lot V2b : assets variés et objet proche (2026-12-11)

Palier P2 (outil MCP et outil agent, plusieurs couches, consigne). Branche `feat/video-studio`. Pas de commit ni de push.

## Fait

1. **Répétition.** `asset_library_search` (MCP et agent Studio) prend maintenant `slug`, `set` et `alternatives` (tous optionnels). La réponse marque `used: { inSet, inEpisode, recentPlacements, recentEpisodes }` sur chaque modèle déjà posé dans le décor courant, dans les autres décors de l'épisode ou dans les 6 épisodes les plus récents du même dossier `episodes/`. Ces modèles passent après les modèles non utilisés de pertinence proche : une pénalité de 6 places s'ils sont dans le décor courant, de 4 places sinon, sans jamais quitter leur palier (exact, puis partiel). Sans `slug`, les épisodes récents sont quand même comparés.
   - Lecture des `project.cclayproject` (100 à 180 Mo) : lecture en flux par morceaux de 1 Mio, avec une regex, sans parser le JSON. Le Polyfork id se lit dans l'en-tête de chaque GLB embarqué (`asset.copyright` : `… by Polyfork (https://polyfork.dev/asset/<id>)`). Chaque objet pointe vers son GLB par `assetId`, et la scène d'un objet se repère à son id `"set-<id>"` suivi de `name`/`objects`. Une variante cuite ou un modèle Poly Pizza n'a pas d'URL source dans son en-tête : il est repéré par son titre (nom de fichier embarqué). Un cache mémoire évite de relire un fichier inchangé (chemin, taille, mtime).
   - Mesure sur ce poste : dd8f2vzcu3q (97 Mo) est lu en 129 ms, fbi-found-me (182 Mo) en 240 ms. La première recherche sur 7 épisodes prend 0,9 s, les suivantes passent par le cache.
   - Constat chiffré : `framed-wall-art-d2c8a2` compte **16 objets** dans dd8f2vzcu3q (bureau 4, couloir 5, gala 7). L'audit en annonçait 10. Il est aussi présent dans 4 des 6 épisodes récents.
2. **Variantes.** `normalizePolyforkAsset` ajoute `parametric: true` quand Polyfork renvoie `remixable: true`. Vérifié : `remixable` vaut true pour framed-wall-art (fichier params présent), false pour bush-8bb596 (params en 404). Pour les 3 premiers modèles paramétrables exacts ou substituts, la réponse ajoute `variants: { colorway: [...], knobs: [...] }` (une requête CDN `-params.json` chacun). Le conseil renvoie à `params { colorway }` ou à `want`.
   - **Transmission jusqu'au GLB vérifiée en réel** avec `downloadGlb` sur `framed-wall-art-d2c8a2` :

     | Appel | Couleur moyenne des sommets (RVB) |
     |---|---|
     | sans params | 0,643 / 0,432 / 0,249 |
     | `params { colorway: "walnut-ink" }` | 0,309 / 0,258 / 0,202 (cuit) |
     | `want: "dark walnut frame"` | résolu en `{ colorway: "walnut-ink" }`, même GLB |

   - Chemins relus dans le code : l'outil MCP `asset_library_import`, l'outil agent `asset_library_import` (couvert par le test p81), `video_dress_set libraryAssets` (dress-set.mjs l.126 transmet `params`/`want`) et la composition de kit transmettent tous `params`/`want` à `downloadGlb`.
3. **Objet proche.** Le palier « exact » vient du `strong_matches` de Polyfork : les premières lignes qui contiennent tous les mots dans le titre, conservé par `searchPolyfork` sous le nom `strongMatches`. Sans cette valeur, la règle est « tous les mots dans le titre ». La réponse ajoute `alternatives: { reason, strong, queries, items }` quand il y a moins de 3 résultats exacts (`none`/`few`) ou quand tous les résultats exacts sont déjà utilisés (`allUsed`). Le module lance alors au plus 3 requêtes voisines (`limit 5`, sans kits) et garde leurs résultats exacts, au plus 3 par requête et 6 au total. Chaque résultat est marqué `substitute: { for, via }` et reste marqué `used` s'il l'est. Les requêtes voisines viennent d'une table de synonymes et de familles plus larges (≈65 entrées, ajustées sur de vraies réponses Polyfork), d'une table français → anglais (≈80 mots) et du nom principal de la requête. Exemples : « buffet » → sideboard, dresser, cabinet ; « fontaine de gala » → fountain, planter, vase ; « wall art » → poster, picture frame, wall clock.
4. **Extérieurs.** Ajouté au manuel : « For an exterior, look at Polyfork kits and buildings first », avec 4 kits (`generic-world-city-and-8242ad`, `neighborhood-pathways-kit-a992cf`, `nyc-city-kit-fbca88`, `coast-and-boardwalk-d883fd`) et 4 requêtes (« apartment », « corner shop », « street lamp », « street tree », assetClass building). Rien sur le ciel ni sur le fond.
5. **Consigne côté MCP.**
   - Nouveau paragraphe `ASSETS` dans `bin/video-studio/manual.mjs`, servi aux deux surfaces (MCP et agent). Il remplace la phrase sur les assets du paragraphe DECOR ; le reste de DECOR n'a pas bougé.
   - Descriptions des deux outils `asset_library_search` (MCP et agent).
   - Une puce « Library assets, varied and close » dans `cozyclay-video/SKILL.md`.
   - `cozyclay-mcp/SKILL.md` ne parle pas des assets : il n'a pas été modifié.
   - Tout reste au stade du conseil : rien n'est caché ni refusé.

## Fichiers

- Nouveaux :
  - `bin/agent/asset-library/asset-usage.mjs` (138 lignes pures)
  - `bin/agent/asset-library/search-advice.mjs` (≈120)
  - `bin/agent/asset-library/substitutes.mjs` (≈97)
  - `test/verify-video-studio-p81.mjs`
- Modifiés :
  - `bin/agent/asset-library/polyfork.mjs` (`parametric`, `strongMatches`)
  - `bin/agent/asset-library/client.mjs` (transmet `strongMatches`)
  - `bin/agent/asset-library/studio-tools.mjs` (238 lignes pures)
  - `mcp/asset-library.mjs` (211)
  - `bin/video-studio/manual.mjs`
  - `plugins/cozyclay/skills/cozyclay-video/SKILL.md`
- Fichiers de V2a non touchés.

## Commandes et résultats

Variables : `COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9`.

| Commande | Résultat |
|---|---|
| `node test/verify-video-studio-p81.mjs` | ok |
| `node test/verify-asset-library.mjs` | ok |
| `node mcp/verify-tool-annotations.mjs` | PASS (58 outils) |
| `node test/verify-tool-handlers.mjs` | PASS |
| `node test/verify-video-studio-smoke.mjs` | PASS (23 outils, 8 artefacts) |
| p77, p27, p42, p43, p45, p47, p65, p66 (ils importent `manual.mjs`) | 8/8 PASS |
| p6 (importe `manual.mjs` et `studio-tools`) | **échec préexistant** : `Module Python « Pillow » manquant` (étape mock stills, l.105), avant la partie manuel. J'ai reproduit à part sa vérification « le manuel ne cite que des outils de sa surface » : mes ajouts ne citent que des outils enregistrés. Seul reste `crash_zoom`, qui vient de `HOOKS` (hook-catalogue, déjà présent à HEAD), pas de V2b. |
| `node tools/check-loc.mjs` | 0 violation (69 = base) |
| `node tools/check-knip.mjs` | 0 nouveau venant de V2b. Le seul « new » (`surface-advice.mjs#surfacesForPlace`) est un fichier de V2a. |
| ESLint ciblé (9 fichiers V2b) | 0 |

**Mutations** (test p81, fichier restauré après chaque essai) : 6 sur 6 tuées.

| Mutation | Échec du test |
|---|---|
| `PENALTY_USED = 0` | « used in a recent episode… after the unused ones » |
| `PENALTY_IN_SET = 0` | ordre « wall art » |
| `parametric` retiré dans polyfork.mjs | « Polyfork remixable -> parametric » |
| substituts coupés quand il n'y a aucun résultat exact | `alternatives.reason` |
| `KEEP = 0` (pas de recouvrement entre morceaux de lecture) | « GLB record across a chunk boundary » : la fixture place exprès un enregistrement à cheval sur la limite de 1 Mio |
| paragraphe `${ASSETS}` retiré du manuel | « mcp manual: asset_library_search { query, slug, set } » |

**Appels réels.** Environ 80 requêtes Polyfork (API et CDN `params`/`.mjs`/`.glb`) et 24 vignettes chargées pour la planche. Aucune clé : `env: {}` dans tous les scripts ; POLYFORK_API_KEY et POLYPIZZA_API_KEY sont absentes. Aucune clé affichée ni écrite. Scripts hors dépôt dans `/private/tmp/claude-502/s/394124409802/scratchpad/v2b/`.

## Images

`/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-11-visuel/V2-assets/` : 00-comparaison.png, planche.html (source de la planche).

La planche compare, pour « wall art » puis « buffet », les 6 premiers résultats bruts et la réponse V2b dans le décor set-gala de dd8f2vzcu3q.

- **« wall art »** : un seul vrai résultat, framed-wall-art, suivi d'immeubles Art déco. La réponse V2b marque framed-wall-art « ×7 dans ce décor, 4 épisodes » et propose comme substituts deux panneaux d'affiche, un cadre et des horloges murales.
- **« buffet »** : le buffet exact reste en tête. Les substituts sont, dans l'ordre : sideboard, chest of drawers (tous deux déjà utilisés), puis trois armoires de labo.

**Limite visible** : « cabinet » ramène surtout du mobilier de laboratoire ; « serving table » et « console table » ne donnent rien chez Polyfork.

Aucune image dans le dépôt.

## Non vérifié

- `video_dress_set libraryAssets` avec `params` : vérifié seulement en relisant le code. dress-set.mjs appartient à V2a, et p6 (le seul test qui l'appelle avec un faux client) s'arrête avant, faute de Pillow.
- L'import MCP dans un éditeur connecté (pas de Studio ouvert pendant ce lot).
- Le repli Poly Pizza (pas de clé).
- Le quota anonyme Polyfork (40 remix par heure, 100 par mois d'après `access`) : je ne sais pas si `want` (appel `/variant`) le consomme ; la cuisson elle-même est locale.
- Un projet enregistré dans un autre ordre de clés (scène sans `name`/`objects` juste après `id`) : ses objets comptent alors pour l'épisode, mais pas pour le décor courant.
- Quand l'agent travaille en direct, la recherche lit le fichier enregistré : un objet importé depuis le dernier `save_project` n'est pas encore marqué.

## Pour V2a (non fait, hors de mon périmètre)

`set-quality.mjs` / `dress-set.mjs` pourraient ajouter un conseil quand le même tableau, la même affiche ou la même enseigne apparaît deux fois dans un décor, avec le même repérage par titre que `asset-usage.mjs`. Aujourd'hui, seule la consigne le dit.

## À commiter (Pulsy)

```
bin/agent/asset-library/asset-usage.mjs
bin/agent/asset-library/search-advice.mjs
bin/agent/asset-library/substitutes.mjs
bin/agent/asset-library/polyfork.mjs
bin/agent/asset-library/client.mjs
bin/agent/asset-library/studio-tools.mjs
mcp/asset-library.mjs
bin/video-studio/manual.mjs   (seulement le hunk ASSETS si V2a l'a touché entre-temps)
plugins/cozyclay/skills/cozyclay-video/SKILL.md   (seulement la puce « Library assets »)
test/verify-video-studio-p81.mjs
```

Message proposé :

```
feat(video-studio): mark used assets, flag variants and propose close substitutes in asset search (V2b, p81)
```
