# Banc `video_animate_shot` sur Modal (2026-12-11)

Question : `animate` (Modal CPU) prend ~50 s par plan réussi sur dd8f2vzcu3q (audit, défaut 3). Faut-il lui donner `cpu=2` ou plus ?

**Réponse courte : non. Le CPU de Modal n'est pas en cause.** Sur Modal, le travail lui-même (compilation lowvis + planches) prend **1 à 1,5 s**. Un appel Modal complet, vu du poste, prend **~5 s**. Le reste (~45 s sur dd8f2) part **sur le poste, avant et après l'appel Modal**. On relit et décode deux fois le projet de 97 Mo, dont 84 Mo d'assets en base64, puis on le réencode et on le réécrit. Le décodage base64 de `src/project.js` est écrit en JavaScript pur. Il prend à lui seul ~25 s par lecture sur cette machine.

## Conditions

- Poste : `nproc` = 4, 7 Go de RAM (~1 Go libre). **Toutes les mesures locales sont faites sous charge** : load average de 6,6 à 16 pendant tout le banc (rendu Chrome d'un autre agent). Les chiffres locaux absolus sont donc pessimistes. Les rapports entre postes restent valables : le profil CPU montre où part le temps.
- Copie de l'épisode : `episodes/dd8f2vzcu3q-bench-animate/` (sans `out/`, slug et chemins réécrits ; l'original n'a pas été modifié). Specs rejouées : `motions/<plan>.json` (`spec` enregistrée), avec `accept: true` pour toujours passer par l'installation (comme une réussite).
- App de banc : `cozyclay-bench-animate`, une copie de `modal_app.py` dans `/tmp` réduite à l'image CPU et à `animate`. Elle embarque les mêmes fichiers que l'image CPU de prod (`bin/video-studio`, 3 fichiers `bin/agent`, `src`, `public/fonts`). Elle est déployée avec `COZYCLAY_MODAL_VERSION` = l'empreinte locale du moment (`777a646c5fca50bb`), figée dans le banc (`version:` passée à `compileShotOnModal`). Elle a 4 fonctions identiques : `animate` (sans cpu, comme en prod), `animate_c2` (`cpu=2`), `animate_c4` (`cpu=4`) et `animate_c2m4` (`cpu=2, memory=4096`). S'y ajoute un test `with_options(cpu=2)`, la voie de `COZYCLAY_MODAL_CPU`. Le pont (`modal_bridge.py`) est copié dans `/tmp` avec le nom d'app, un Dict de méta séparé (`cozyclay-bench-meta`) et des horodatages. L'app `cozyclay` de prod n'a pas été touchée.
- Scripts : `/tmp/bench-animate/` (`bench.mjs`, `bench2.py`, `bridge_bench.py`, `modal_app_bench.py`, résultats `results*.jsonl`, `e2e.log`).

## Plans choisis

| Plan | Décor | Images | Personnages / objets animés | Charge envoyée | Retour (clip + planches) |
|---|---|---:|---|---:|---:|
| S18 | gala (47 props) | 29 | 1 objet (montre), insert | 14,3 ko | 318 ko |
| S2 | couloir | 53 | 2 personnages | 14,2 ko | 413 ko |
| S3 | bureau | 53 | 2 personnages, prise d'objet | 12,5 ko | 422 ko |
| S16 | gala | 50 | 6 personnages | 16,8 ko | 633 ko |

La charge envoyée est minuscule (12 à 17 ko : scène ~8 ko, formes ~4 ko, figure 6 octets). Elle n'est pas en cause.

## Temps de Modal seul (pont réel, un processus Python par appel, comme `compileShotOnModal`)

Médianes « chaud » sur 12 appels par configuration (4 plans × 3) ; « froid » = premier appel de la fonction. `compileS` = `node modal-animate-job.mjs` dans le conteneur (lancement de Node, compilation et planches). `remoteS` = l'aller-retour `.remote()` vu du poste. « pont » = tout le processus Python (import de `modal`, contrôle de version, appel).

| Config | compileS chaud | remoteS chaud | pont chaud | remoteS froid | pont froid |
|---|---:|---:|---:|---:|---:|
| défaut (sans cpu, comme en prod) | **1,24** | 2,50 | 4,9 | 4,97 | 6,6 |
| `cpu=2` | 1,52 | 2,68 | 4,5 | 5,70 | 8,8 |
| `cpu=4` | 1,45 | 3,05 | 6,3 | 7,30 | 8,8 |
| `cpu=2, memory=4096` | 1,54 | 2,60 | 5,0 | 7,45 | 11,7 |
| `with_options(cpu=2)` (6 appels) | 1,33 | 3,25 | 6,5 | 8,16 | 11,7 |

compileS par plan (défaut, chaud) : S18 0,94 s, S2 1,15 s, S3 1,29 s, S16 1,46 s. Avec `cpu=2` : 1,06 / 1,42 / 1,55 / 1,71 s.

À lire :
- **Plus de CPU ne gagne rien.** C'est même un peu plus lent (dans le bruit : hôte différent). La compilation tourne sur un seul fil Node. Le conteneur « sans cpu » voit 17 cœurs (`os.cpu_count()`), et la réservation de 0,125 cœur n'est qu'un plancher : le fil unique en prend un entier.
- Le froid coûte +2,5 à 5 s, une fois par fenêtre de 300 s. Sur dd8f2, les appels arrivent toutes les ~50 s : le conteneur reste chaud. `with_options` garde bien le même conteneur d'un processus du pont à l'autre (`warm: true` dès le 2e appel).
- Coût fixe du pont, par appel : import de `modal` 0,4 à 3 s (poste chargé), contrôle de version par `modal.Dict` ~0,5 s, `from_name` + hydratation ~0,12 s. S'y ajoutent ~0,6 s côté Node pour `computeModalVersion` (hachage de 1 369 fichiers). Soit ~2 à 3 s, et le transfert retour d'environ 1 s (300 à 630 ko).
- Pour comparer en local (même script de conteneur, `node modal-animate-job.mjs` sur le poste chargé) : 1,4 / 2,6 / 4,4 / 4,5 s pour S18 / S2 / S3 / S16.

## Temps d'un appel complet (`animateEpisodeShot`, sous charge 7 à 12)

| Mode | S18 | S2 | S3 | S16 | médiane | dont Modal (`onModal`) |
|---|---:|---:|---:|---:|---:|---:|
| Modal défaut, 1re série (1er appel froid) | 98,5 | 103,3 | 88,0 | 73,4 | — | 10,3 / 7,8 / 5,1 / 4,9 |
| Modal défaut, 2e série (chaud) | 74,2 | 63,5 | 85,6 | 72,2 | **~74** | 4,1 / 4,9 / 4,9 / 4,9 |
| local (`remote: false`), 2 séries | 72,7 / 74,3 | 86,4 / 78,1 | 78,7 / 74,1 | 61,9 / 72,5 | **~74** | — |

Modal et local donnent le même total : la partie Modal (~5 s) est noyée dans le reste.

Décomposition mesurée à part, sous la même charge :
- `lowvisSceneForShot` seul (lecture du projet + scène du plan, ce que fait `shotScene` au début de chaque appel) : 19,7 à 34,1 s, 8 mesures.
- `stitchSceneMotions` seul (relecture du projet, réencodage, réécriture de 97 Mo) : 32,4 à 41,8 s, 4 mesures.
- Compilation + planches : 1 à 4,5 s (voir plus haut).

Somme : ~25 + ~5 + ~37 ≈ 67 à 75 s, cohérent avec les totaux. Sur un poste non chargé, on retombe sur le profil du journal de dd8f2. Réussite ≈ 49 s, soit lecture + compilation + couture. Refus ≈ 15 à 19 s, soit lecture + compilation, sans couture. **Les durées du journal s'expliquent sans faire intervenir Modal.** Elles ne permettent d'ailleurs pas de dire si dd8f2 a tourné sur Modal ou en local.

### Profil CPU de `lowvisSceneForShot` (S18, `node --cpu-prof`, 31,9 s au total)

| Fonction (inclusif) | s |
|---|---:|
| `loadProjectAndShot` (`motion-shots.mjs`) | 28,0 |
| `readProjectDocument` (`src/project.js:359`) | 25,0 |
| `readEmbeddedAssets` → `base64ToBytes` (`src/project.js:202`) | 24,6 |
| … dont propre à `base64ToBytes` (`atob` + `Uint8Array.from(binary, c => c.charCodeAt(0))`) | 15,8 |
| … dont `bytesToBase64` (contrôle « encodage canonique » : réencode chaque asset pour le comparer) | 6,8 |
| … dont `base64Shape` | 1,6 |
| lecture du fichier (`readFileUtf8`) | 2,7 |
| `withDrawnParts` + `studioScene` + GLTF | < 0,3 |

Le projet contient 52 assets embarqués, soit 84 Mo de base64 (63 Mo binaires ; les plus gros font 10 à 15 Mo chacun). Pour comparer, j'ai fait la même chose avec les primitives natives de Node, sous la même charge : `Buffer.from(b64, "base64")` + contrôle canonique `buf.toString("base64") === b64` sur les 52 assets. Ça prend **0,19 à 0,21 s** (0 asset non canonique), le réencodage 0,06 s, `JSON.parse` 0,3 à 0,4 s et `JSON.stringify` 0,7 à 1,0 s, contre ~25 s pour le décodage actuel.

## Coût Modal approximatif

Ce calcul repose sur des tarifs Modal publics que je n'ai pas revérifiés aujourd'hui : CPU ~0,0000131 $ par cœur-seconde avec un minimum facturé de 0,125 cœur, mémoire ~0,00000222 $ par Gio-seconde. Pendant l'épisode et les 300 s de fenêtre chaude, le conteneur est facturé sur sa réservation. Pour un épisode comme dd8f2 (~30 min de conteneur vivant) :

| Config | Estimation par épisode |
|---|---:|
| défaut (0,125 cœur réservé, plus l'usage réel en pointe) | ~0,003 à 0,01 $ |
| `cpu=2` | ~0,05 $ |
| `cpu=4` | ~0,09 $ |
| `cpu=2, memory=4096` | ~0,06 $ |

Tout cela reste faible, mais `cpu=2` et plus coûtent 10 à 30 fois le réglage actuel sans rien gagner. Le banc lui-même a utilisé quelques minutes de conteneur CPU, bien en dessous du budget d'une heure.

## Recommandation

1. **Ne pas mettre `cpu=` ni `memory=` sur `animate`.** Gain mesuré : nul ; `cpu=2` et `cpu=4` sont même légèrement plus lents (+0,2 à 0,3 s, dans le bruit). Pas de redéploiement nécessaire pour cette question.
2. **Corriger le décodage et l'encodage base64 de `src/project.js`** (`base64ToBytes` l. 202, `bytesToBase64` l. 174). En Node, passer par `Buffer` quand il existe (`Buffer.from(value, "base64")`, contrôle canonique par `toString("base64")`), et garder `atob` pour le navigateur. Le gain mesuré est de 25 s à ~0,2 s pour le décodage de ce projet. Ce code sert aussi à toute lecture de projet (stills, rendu, master côté poste) : les autres outils devraient en profiter aussi (non mesuré).
3. Dans `animateEpisodeShot`, **lire le projet une seule fois** : `shotScene` puis `stitchSceneMotions` le relisent et le redécodent chacun. Mieux encore : la couture ne touche que les scènes et n'a pas besoin de décoder les assets du tout, elle peut les recopier tels quels. On peut aussi garder en cache, dans le processus MCP qui vit longtemps, le projet décodé indexé sur `mtime` et taille.
4. Mineur (~2 à 3 s par appel) : pont Python lancé à chaque appel (import de `modal`), contrôle de version par `modal.Dict` à chaque appel, `computeModalVersion` à chaque appel côté Node. On pourrait mettre la version en cache par processus et garder un pont résident. À faire seulement après les points 2 et 3.

**Gain attendu sur un épisode comme dd8f2** (22 plans, 30 réussites et 10 refus en 40 appels, 27,9 min) : c'est une estimation, pas une mesure de bout en bout après correctif. Avec les points 2 et 3, il reste par appel ~5 s de Modal et ~2 à 3 s de lecture, couture et écriture du projet en natif. On arrive à ~7 à 8 s par réussite et ~6 s par refus, soit **~4 à 5 min au lieu de ~28** (~23 min de gagnées). Avec `cpu=2` seul, le gain attendu est de **0 min**.

## Ce qui n'a pas été vérifié

- Mesures locales faites sous forte charge (load 7 à 16 sur 4 cœurs) : je n'ai pas pu les refaire au calme. Les valeurs absolues locales sont gonflées ; la répartition (≥ 85 % du temps dans `base64ToBytes`/`bytesToBase64` et la réécriture) vient du profil CPU.
- Je n'ai pas vérifié si dd8f2 a vraiment tourné sur Modal : son journal est antérieur à 0637a6d9, donc sans `provider` ni `warm`. Ça ne change pas la conclusion : le temps est le même dans les deux cas.
- Je n'ai pas codé ni mesuré le correctif `Buffer` dans `src/project.js`, ni une version de `animateEpisodeShot` qui ne lit le projet qu'une fois. Seul le micro-banc `/tmp/bench-animate/b64.mjs` a été mesuré. Je n'ai rien modifié dans le dépôt.
- Le passage de 4 appels en parallèle (`max_containers=4`) n'a pas été testé : les appels du banc sont séquentiels, comme ceux de l'agent.
- Les tarifs Modal sont des estimations ; aucune facture n'a été consultée.
- Pendant le banc, d'autres agents modifiaient des fichiers de `bin/video-studio/`. Le conteneur exécutait le code figé au déploiement (19:11), et le poste exécutait le code vivant. Aucun `MODAL_VERSION_STALE` ni aucune erreur n'est apparu (tous les appels `ok: true`).
- L'app `cozyclay-bench-animate` est arrêtée (`modal app stop`, 19:52) et le Dict `cozyclay-bench-meta` est supprimé. La copie `episodes/dd8f2vzcu3q-bench-animate/` (~190 Mo, ignorée par git) peut être effacée.
