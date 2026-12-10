# Feuille de route — après l'analyse du 2026-12-10

Sources :
- `analyse-episodes-2026-12-10.md` : 5 projets, temps, échecs ;
- `audit-parallelisme-memoire-2026-12-10.md` : ressources partagées, mémoire, blocages ;
- `plan-modal-parallelisme-2026-12-10.md` : application Modal, rangement par slug ;
- `verification-lots-1-8.md` : écarts restés ouverts.

## Ordre décidé par Pulsy

| Étape | Contenu | Quand |
|---|---|---|
| 0 | Mesure de la mémoire sur la machine de travail | tout de suite, avant de coder |
| 1 | **Lot 8** (CI au vert) et **lot A** (temps perdu par épisode) | en parallèle |
| 2 | **Parallélisme local et Modal**, avec des tests de mémoire | après l'étape 1 |
| 3 | **Lot B** : écrans | après l'étape 2 |
| 4 | **Lot C** : écarts restés ouverts | après l'étape 3 |
| 5 | Vérification par Claude | à la fin |
| — | Style et animations | à décider ensuite |

Numéros de tests réservés, sans chevauchement (p56 est le dernier pris) :
- lot A : p57 à p59 ;
- parallélisme : p60 à p64 ;
- lot B : p65 à p68 ;
- lot C : p69 à p72.

## Lot 8 — CI au vert (hors lots)

Trois tests échouaient déjà avant les lots 1 à 8. La vérification l'a prouvé sur le commit de base `a4f8a78b`. Ils arrêtent `node tools/run-tests.mjs` et rendront la CI de la PR rouge.

1. `test/motion3/verify-motion3-repair.mjs` : seuil « under 10 s », alors qu'il faut 17 à 42 s sur la machine de travail.
   - Trouver ce qui est lent : profiler. Rendre le test rapide, ou rendre le seuil indépendant de la machine.
   - Élargir le seuil sans raison écrite est interdit.
2. `test/bus/verify-objects-metrics.mjs` et `test/bus/verify-parity-matrix.mjs` : `wind: 0.3` en trop dans le stage.
   - Trouver le commit qui a introduit ce `wind` : `git log -S "wind"`.
   - Décider qui a raison, le code ou l'attendu du test, et l'écrire.
- Terminé quand : `node tools/run-tests.mjs` passe en entier sur la machine de travail. Si la mémoire manque, `COZYCLAY_TEST_JOBS=2`.

## Lot A — temps perdu par épisode

1. **Refus « corps dans un petit objet »** (`bin/video-studio/motion-gate.mjs:169`). C'est environ un appel `video_animate_shot` sur trois.
   - Message : pour un petit objet (lettre, ordinateur, téléphone, lampe, suspension), conseiller de déplacer l'objet, de l'écarter ou de le tenir (`hold`). Ne jamais conseiller « To sit on it ». Ce conseil reste réservé aux sièges, lits et canapés.
   - Dispense : un objet posé que la main touche normalement (lettre ou feuille sur une table, clavier, téléphone posé), contact de la main ou de l'avant-bras ≤ 60 mm, accepté sans refus.
   - Preuve : rejouer les refus réels des journaux, sur des copies de `xnlyioidv-e`, `ujwhn9ajzkk` et `ep-7708760859559955743` (lettre, laptop, suspension_salon, bureau_leo, table_cuisine). Compter les refus avant et après. Les vrais défauts doivent rester refusés : un corps à 100 mm dans une table.
   - Test p57.
2. **Repère par mot dans `video_plan`** : « Non-monotonic cue on edit[5] (S6, at="Il") : frame 13 <= previous 169 ».
   - Prendre l'occurrence du mot qui suit le plan précédent.
   - Ne refuser que si aucune occurrence ne convient, avec un message qui cite les occurrences trouvées.
   - Test p58.
3. **Journal complet dans tous les cas**. `e3re6gma6ky` n'a aucun journal, et `euhkkl4uvoa` seulement les phases du master.
   - Trouver pourquoi : autre `rootDir`, autre voie (Studio, CLI) ou autre machine.
   - Journaliser chaque appel d'outil quelle que soit la voie.
   - Le minutage (`bin/video-studio/timing.mjs`) signale un journal sans construction au lieu d'afficher « 0 appel ».
   - Test p59.

## Étape 2 — Parallélisme local et Modal

Contenu complet : `plan-modal-parallelisme-2026-12-10.md`, sections 2 à 4.
- Rangement par slug, verrou par épisode, écriture atomique, runtime sans mise à jour sur place.
- Application Modal unique : chaque fonction déclare GPU ou processeur seul.
- Délais maximaux sur les commandes externes, nettoyage des processus.

**Tests de mémoire.** Un banc `tools/bench-memory.mjs`, hors CI, repris de la mesure de l'étape 0. Il relève, par famille de processus (node MCP, Chrome, ffmpeg, Python Modal), le pic et la moyenne de mémoire dans quatre scénarios :
- 1 épisode ;
- 2 épisodes en parallèle ;
- 3 épisodes en parallèle ;
- 30 appels de suite sur un même serveur, pour voir si la mémoire monte sans redescendre (fuite).

Lancé avant et après. Résultat en JSON et dans une note.

## Lot B — Écrans

Sources : `audit-ecrans-ecrits-2026-12-09.md` ; `analyse-episodes-2026-12-10.md` § 3 ; `verification-lots-1-8.md` § 9 et § 10.
1. **Retirer le refus des marques** (décision de Pulsy) :
   - supprimer `assertNoRealBrands` et sa liste dans `bin/video-studio/overlay-brands.mjs`, ainsi que son appel dans `overlay-cues.mjs:55` ;
   - retirer la consigne « interfaces fictives » du manuel MCP (`manual.mjs`), de la description de `video_plan` et de `SKILL.md` ;
   - ajouter des styles reconnaissables : messagerie, fil de réseau vidéo, profil, page de jeu, recherche, courriel.
   - Test p65.
2. **Temps de lecture** : un écran ou une feuille reste au moins le temps de lire. La base est de 3 mots par seconde, plancher compris (`minReadDurationSec`). Une durée plus courte est refusée avec la durée minimale à donner.
   - Cas réel : `xnlyioidv-e`, ov02, 34 images pour deux lignes.
   - Test p66.
3. **Mise en page** :
   - le téléphone en plein cadre ne reste plus vide aux deux tiers (taille du texte, nombre de bulles, cadrage sur la zone utile) ;
   - les messages ne débordent plus sur le dessin de l'écran de jeu (0jjs).
   - Preuve par image.
   - Test p67.
4. **Feuille** : texte par défaut dans la langue de l'épisode ; aucune note inventée (« 15/20 ») quand aucune n'est donnée (`overlay-paper.mjs:32-33,72,84`).
   - Test p68.

## Lot C — Écarts restés ouverts

1. Lampes ponctuelles à ombre **posées en direct dans le Studio** : les couvrir comme celles de `video_dress_set` et de la synchronisation (`3c1714ff`). Test p69.
2. **Pieds, voie Studio** : `studio-support-gap.js` et `DECK_LIFT_M`. Mettre à jour les chiffres du rapport du lot 4, périmés depuis le lot 7. Test p70.
3. **Consigne « Decor: no void in any shot »** (`manual.mjs:15`) : la reformuler pour qu'elle ne pousse plus à reculer les murs (cause de l'audit des décors).
4. **Occlusion** : l'exposer aussi dans les outils de l'agent Studio (`bin/agent/`), comme côté MCP.
5. **`director-gate.mjs:172`** : passer `aspect` à `roomIssues`, comme les outils de contrôle.
6. **`video_mixcheck` à `ok: false`** sans détail dans 3 épisodes : la réponse dit quoi corriger. Test p71.
7. **Baseline ESLint** : 298 → 295 erreurs sans `npm run lint:update`. Le mettre à jour dans le même commit qu'une baisse.

## Règles communes à toutes les étapes
- Toute consigne existe côté MCP. Variété des plans préservée. Pas de vignette.
- 250 lignes au plus par fichier. `node tools/check-knip.mjs`, `node tools/check-loc.mjs` et ESLint ciblé : 0 nouveau.
- Tout test neuf : mutation (il échoue sans la correction), et le résultat est noté.
- Un commit par point ou par lot, fichiers nommés un par un.
- Jamais `git reset`, `rebase`, `merge` ni push forcé. Pas de push sans accord de Pulsy.
- Preuve d'amélioration mesurée sur un épisode réel du dossier `episodes/`, sur une copie, jamais en place.
- Rapport par étape dans `docs/notes/` : fait, commandes et résultats chiffrés, non vérifié.
