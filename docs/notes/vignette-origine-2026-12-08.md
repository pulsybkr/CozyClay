# D'où vient la vignette, et combien elle assombrit

**Palier** P0 (enquête, aucun code modifié). Date : 2026-12-08.
Méthode : lecture du code, puis mesure réelle avec ffmpeg sur une image grise unie (luminosité 160 sur 255, format 1080 × 1920), avec les réglages exacts trouvés dans tes épisodes. Je n'ai vu aucune de tes vidéos.

## Réponse courte

La vignette est ajoutée **au master**, après le rendu 3D, par trois mécanismes distincts. Deux sont attendus, le troisième contient un défaut qui noircit l'image.

| # | Source | Quand | Où dans le code |
|---|---|---|---|
| 1 | La « finition film » | **sur toute la vidéo, par défaut** | `bin/video-studio/fx-spec.mjs:50` (`FINISH_DEFAULT = { grain: 0.5, vignette: 0.5 }`), appliquée dans `master-fx.mjs:10` |
| 2 | Les étalonnages `flashback` et `dread` | sur les plans où l'agent pose cet étalonnage | `bin/video-studio/fx-grades.mjs:19-20` |
| 3 | Le look `vignette` d'un segment | sur demande de l'agent, rare | `master-fx.mjs:16` (`vignette=PI/4`) |

## Mesures

### 1. La finition film (toute la vidéo)

| Réglage | Épisode | Luminosité moyenne | Coins |
|---|---|---|---|
| 0,12 | `nr8` | −5 % | −13 % |
| 0,35 | `ep-767` | −10 % | −25 % |
| 0,40 | `afno` | −11 % | −28 % |
| 0,50 (valeur par défaut) | si l'agent ne règle rien | −14 % | −35 % |
| 1,00 (maximum) | | −30 % | −68 % |

Tes trois épisodes avaient un réglage choisi par l'agent, plus doux que le défaut. Un épisode où l'agent ne précise rien perd 14 % de luminosité et un tiers dans les coins.

### 2. Les étalonnages `flashback` et `dread` — défaut dans le code 🔴

La force d'un étalonnage va de 0 à 1. La vignette de ces deux-là est écrite **à l'envers** : plus la force est faible, plus la vignette est forte.

Le code calcule un angle qui va de 1,4 (force 0) à 0,6 (force 1). Or pour ffmpeg, un angle plus grand donne un bord plus sombre. Le commentaire du même dépôt le dit d'ailleurs pour la finition : « a larger angle is a darker edge ».

| `flashback` à la force | Luminosité moyenne | Coins |
|---|---|---|
| 1,0 (pleine force) | −23 % | −55 % |
| 0,55 (valeur de `afno`) | **−48 %** | **−95 %** |
| 0,2 (léger) | −64 % | −100 % (noir) |

Dans `afno`, deux passages sont touchés, et la finition s'y ajoute :

| Passage de `afno` | Durée | Luminosité moyenne | Coins |
|---|---|---|---|
| `flashback` force 0,55 + finition | 27 s | **−52 %** | −99 % |
| `dread` force 0,7 + finition | 22 s | **−46 %** | −87 % |

Soit 49 secondes de vidéo à moitié noires, avec des coins presque éteints. Un agent qui veut un effet « léger » obtient l'effet le plus sombre.

### 3. Le look `vignette`

−36 % en moyenne, −78 % dans les coins. Aucun de tes trois épisodes ne l'utilise.

## Pourquoi mes corrections de lumière ne le voyaient pas

Le contrôle « trop sombre » (bloc 2) et le nouveau « trop clair » mesurent les images **sorties du Studio**, avant le master. Tout ce que le master ajoute (vignette, étalonnage, grain) n'est mesuré nulle part. Un plan peut être jugé assez clair et sortir à moitié noir.

## Ce que tu peux faire tout de suite, sans code

Dans le plan d'un épisode (`video_plan`), régler la finition :

- `finish: { grain: 0.3, vignette: 0 }` : plus de vignette, le grain reste. Recommandé.
- `finish: false` : ni grain ni vignette, mais cela coupe aussi l'éclaircissement automatique des plans sombres. Déconseillé.

Et éviter les étalonnages `flashback` et `dread` tant que le défaut n'est pas corrigé, ou les mettre à la force 1.

Sur un épisode existant, il suffit de refaire `video_plan` avec ce réglage puis `video_master` : les clips ne sont pas à rendre de nouveau.

## Ce que je propose de corriger

| # | Correction | Effet |
|---|---|---|
| 1 | Remettre la vignette de `flashback` et `dread` dans le bon sens : nulle à la force 0, pleine à la force 1 | à la force 0,55, moins de −10 % au lieu de −48 % (estimation à partir des mesures voisines, à mesurer après correction) |
| 2 | Baisser la vignette par défaut de la finition, de 0,5 à une valeur douce | de −14 % à environ −5 % ; **la valeur est ton choix** |
| 3 | Ne pas cumuler : sur un passage dont l'étalonnage a sa propre vignette, la finition n'en rajoute pas | plus de double assombrissement |
| 4 | Adoucir le look `vignette` | de −36 % à environ −15 % |
| 5 | Mesurer la luminosité **après** le master, plan par plan, et signaler un plan trop sombre dans le rapport et dans `video_mixcheck` ou un contrôle voisin | le contrôle voit enfin ce que tu vois |

Palier P2 (image visible, plusieurs fichiers : `fx-grades.mjs`, `fx-spec.mjs`, `master-fx.mjs`, `master.mjs`, tests). Petit lot.

## Question

Pour la vignette par défaut, trois options :

- **Douce** (réglage 0,12, celui de `nr8`) : −5 % en moyenne, −13 % dans les coins. Ma recommandation.
- **Aucune** par défaut : l'agent en ajoute une seulement s'il la demande.
- **Inchangée** (0,5) : −14 % et −35 %.

## Vocabulaire

- **Vignette** : assombrissement progressif des bords et des coins de l'image.
- **Master** : assemblage final des clips en une vidéo, avec sous-titres, son et effets.
- **Finition film** : léger grain et vignette posés sur toute la vidéo pour lui donner un aspect « caméra ».
- **Étalonnage (`grade`)** : teinte posée sur un passage (souvenir en sépia, angoisse, nuit…).
- **Force** : de 0 à 1, intensité d'un étalonnage.

## Résultats de la correction (2026-12-08)

Décision de Pulsy : retirer les vignettes, sauf éventuellement en flash-back.

- **Finition** : plus de vignette, quelle que soit la valeur écrite dans un plan (`fx-spec.mjs`, `master-fx.mjs`). Le grain reste. Un plan ancien reste valide, sa valeur est ignorée.
- **`flashback`** : vignette remise dans le bon sens et douce (`FLASHBACK_EDGE = 0.45` dans `fx-grades.mjs`). **`dread`** : plus de vignette.
- **Look `vignette`** : retiré, sans erreur pour un plan ancien.
- **Consignes aux agents** : la vignette n'est plus proposée nulle part.
- **Mesure après le master** : nouveau `master-luma.mjs`. Luminosité par plan dans `out/report.json`, avertissement `lumaWarning` dans la réponse de `video_master` (MCP et Studio) et dans la porte `finish` du réalisateur. Un plan sombre sous `night` ou `noir` est signalé comme peut-être voulu et ne compte pas comme défaut.

### Mesure refaite par moi, avec les filtres produits par le code corrigé

Image grise unie, luminosité 160, étalonnage complet (sépia comprise).

| Cas | Avant, moyenne | Avant, coins | Après, moyenne | Après, coins |
|---|---|---|---|---|
| Finition par défaut | −14 % | −35 % | 0 % (hors grain) | 0 % |
| `flashback` force 0,55 | −41 % | −90 % | +7 % | 0 % |
| `flashback` force 1 | −6 % | −40 % | +6 % | −17 % |
| `dread` force 0,7 | −36 % | −68 % | −7,5 % | −7 % |

Les colonnes « avant » sont celles du sous-agent ; les colonnes « après » sont les miennes. Le `flashback` éclaircit un gris parce que la sépia le relève ; `dread` garde un assombrissement uniforme, qui est son sujet.

### Changement de sens à connaître

`finish: { grain: 0 }` garde maintenant l'éclaircissement automatique des plans sombres. Seuls `finish: false` et `lift: false` le coupent.

### Validation

- 35 tests ciblés relancés par moi → 35 verts ; `check-loc` 69/69, `check-knip` 40 (0 nouveau), `check-eslint` 295 (référence 298).
- Mutations (sous-agent) : 16 sur 16 sur le nouveau test, plus 2 sur les tests adaptés.
- Assertions existantes changées : 4, chacune remplacée par son contraire de même précision.
- **Non exécuté** : suite complète ; aucun vrai master d'épisode. La mesure après master décode la vidéo une fois de plus (quelques secondes sur un long épisode, non mesuré).
- Commit : `18dad419` (avec le journal et la bouche, qui touchent les mêmes fichiers).
