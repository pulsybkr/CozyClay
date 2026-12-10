# Analyse des 5 nouveaux projets — 2026-12-10

Analyse courte, sans rendu. Elle porte sur le temps passé par épisode, les blocages, la prise en compte des lots 1 à 8 et les écrans. Le parallélisme et la mémoire sont traités dans `audit-parallelisme-memoire-2026-12-10.md`.

Les 5 projets utilisent tous le moteur actuel (prises `cozyclay.shot-motion.v1`, outil `video_animate_shot`). Deux d'entre eux ont été faits **avant les lots**, par une version plus ancienne du serveur (voir la section 2).

## 1. Temps par épisode (journal `log/journal.jsonl`, calculé par `bin/video-studio/timing.mjs`)

| Projet | Date | Durée totale | Dans les outils | Appels | Échecs | Remarque |
|---|---|---:|---:|---:|---:|---|
| `ujwhn9ajzkk` | 8 déc. 22:23 | 31 min | 24 min (76 %) | 89 | 7 | le plus rapide ; fait avant les lots |
| `xnlyioidv-e` | 10 déc. 09:45 | 46 min | 28 min (62 %) | 93 | 8 | le plus récent ; utilise les lots |
| `euhkkl4uvoa` | 9 déc. 21:13 | 62 min | — | 0 | — | **journal incomplet** : seules les phases du rendu final sont notées |
| `ep-7708760859559955743` | 9 déc. 21:27 | 74 min | 33 min (44 %) | 60 | 11 | **non terminé** : ni clips ni master ; pause de 26 min |
| `e3re6gma6ky` | — | — | — | — | — | **aucun journal** |

### Où va le temps
- **`video_animate_shot`** : 3 à 19 min par épisode, et **la plupart des échecs** (8 sur 21, 5 sur 27, 7 sur 17, soit environ un appel sur trois refusé).
- **Rendus** (`video_render_clips` + `video_stills`) : 7 à 13 min.
- **`video_cast`** : 2 à 8 min (8,1 min pour 2 appels sur `ep-7708760859559955743`).
- **Master** : 2,6 à 3,2 min.
  - Sur `euhkkl4uvoa`, le rendu sur Modal prend 3,3 min, dont 40 à 121 s de GPU par part et environ 30 s de démarrage par part.
  - L'assemblage final prend 2,4 min (segments 41 s, assemblage 48 s).
- **Temps de l'agent** entre les appels : 24 à 56 % du total. Deux longues pauses : 26 min sur `ep-7708760859559955743`, 56 min avant le rendu sur `euhkkl4uvoa`.

### Échecs et blocages relevés
1. **Corps « dans » un petit objet**, avec un conseil faux : « char_a's body is 52 mm inside lettre … To sit on it ». Même cas avec `laptop`, `suspension_salon`, `bureau_leo` et `table_cuisine`.
   - La dispense du lot « objets tenus » ne joue que si l'objet est tenu.
   - Pour une lettre posée, un ordinateur ou une lampe suspendue, le message propose de s'asseoir dessus.
   - C'est la première cause de refus. Source : `bin/video-studio/motion-gate.mjs:169`.
2. **`video_stills` bloqué** : « No CozyClay Studio built in ~/.cache/cozyclay/mcp-runtime/3.3.7/dist/app/index.html and http://127.0.0.1:5180/app/ is not reachable » (`xnlyioidv-e`). Le commit `aa5973e5` (« harden MCP runtime dist/deps ») vise ce cas : à confirmer au prochain épisode.
3. **`video_plan` refusé** : « Non-monotonic cue on edit[5] (S6, at="Il") : frame 13 <= previous 169 ».
   - Un repère par mot (« Il ») tombe sur la première occurrence du mot, avant le plan précédent.
   - C'est un piège classique pour l'agent (`ujwhn9ajzkk`, avant les lots).
4. **Torse plié à 58° par l'aide à l'atteinte**, et « sit at frame 0: no prop » (`ujwhn9ajzkk`).
5. **`video_mixcheck` à `ok: false`** sur 3 épisodes : pas de détail dans le journal.
6. **Journal absent ou incomplet** (`e3re6gma6ky`, `euhkkl4uvoa`). Le minutage du master ne voit donc pas la construction. Cause probable : l'épisode a été construit par une autre voie ou sur une autre machine que celle du master. Non vérifié.

## 2. Prise en compte des lots 1 à 8 (lecture des fichiers, sans rendu)

| Projet | Lampes ponctuelles à ombre | Projecteur (spot) | `present` par plan | Écrans / feuilles | Verdict |
|---|---:|---:|---|---:|---|
| `xnlyioidv-e` | 0 | 3 | 11/11 | 2 | **lots pris en compte** |
| `euhkkl4uvoa` | 0 | 2 | 11/12 | 1 | **lots pris en compte** |
| `ep-7708760859559955743` | 0 | 2 | 6/37 | 0 | en partie (`present` sur 6 plans seulement) |
| `ujwhn9ajzkk` | 0 | 0 | 0/11 | 0 | avant les lots |
| `e3re6gma6ky` | 0 | 0 | 0/12 | 0 | avant les lots |

- Couleurs : plus aucune lampe ponctuelle à ombre. Les épisodes récents ont un projecteur comme lumière principale.
- Présence : les deux épisodes récents remplissent `present` presque partout.
- Écrans : utilisés dans `xnlyioidv-e` (une lettre en S4 et l'écran d'un ordinateur portable en S8) et dans `euhkkl4uvoa`.

## 3. Écrans : à améliorer

1. **Retirer le refus des marques** (décision de Pulsy) : des interfaces reconnaissables valent mieux qu'un faux nom.
   - Aujourd'hui, `bin/video-studio/overlay-brands.mjs` refuse 32 marques (WhatsApp, Instagram, TikTok, YouTube…), et `overlay-cues.mjs:55` bloque le plan.
   - Effet visible dans `xnlyioidv-e` : l'histoire parle de Fortnite, et l'écran dit « Forum Communauté » et « À l'équipe du jeu ».
   - À faire :
     - supprimer `assertNoRealBrands` et sa liste ;
     - ajouter des styles reconnaissables : messagerie verte, fil de réseau vidéo, profil, page de jeu ;
     - retirer la consigne « interfaces fictives » du manuel MCP et de SKILL.md.
2. **Temps de lecture trop court** : l'écran de S8 reste 34 images (1,4 s) pour deux lignes. Le plancher `minReadDurationSec` existe, mais il ne bloque pas ce cas : à relever ou à rendre bloquant.
3. **Défauts vus à la vérification**, encore ouverts : téléphone en plein cadre vide aux deux tiers ; sur l'écran de jeu, les messages débordent sur le dessin.

## 4. Sur quoi travailler, par ordre

1. **Parallélisme, mémoire et blocages** : voir `audit-parallelisme-memoire-2026-12-10.md`.
2. **Les refus de `video_animate_shot`**, à cause du corps dans un petit objet. Un tiers des appels environ est refusé.
   - Pour une lettre, un ordinateur ou une lampe : conseiller de déplacer l'objet ou de le tenir, jamais de s'asseoir dessus.
   - Éventuellement, dispenser les objets posés que la main touche normalement : une lettre sur une table, un clavier.
   - C'est le plus gros gain de temps par épisode.
3. **Écrans** : marques reconnaissables, temps de lecture, mise en page du téléphone.
4. **Journal** : noter la construction dans tous les cas, pour que le minutage soit complet.
5. **Repère par mot dans `video_plan`** : prendre l'occurrence du mot qui suit le plan précédent, au lieu de refuser.

Puis, selon le résultat : retravailler le style ou les animations.

## Non vérifié
- Le rendu des 5 projets : les archives n'ont pas de médias.
- Que `aa5973e5` corrige bien le blocage « No CozyClay Studio built ».
- La cause du journal absent sur `e3re6gma6ky` et incomplet sur `euhkkl4uvoa`.
- Le détail des `mixcheck` à `ok: false`.
