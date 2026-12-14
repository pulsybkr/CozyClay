# Plan : sélectionner 35 vidéos par chaîne pour les 7 prochains jours (2026-12-14)

Objectif de Pulsy : publier 3 à 5 vidéos par jour et par chaîne pendant 7 jours. Il faut donc 35 sujets par chaîne, choisis parmi 100 à 150 vidéos sources analysées par chaîne.

## Faisabilité : oui, aujourd'hui

L'API (`docs/contenu-chaines-2026-12-14/api-youtube-analyzer-2026-12-14.md`) contient déjà les vidéos des chaînes sources, avec leurs stats (vues, likes, commentaires), un titre traduit, un hook proposé (`ranking_hook_fr`), un palier (S/A/B/C), une durée, et la transcription quand elle existe. Les filtres utiles existent déjà : `sort_by`, `min_views`, `filter_unproduced`, `filter_transcript`, `max_duration`.

| Ma chaîne | Source | Vidéos dans l'API | Transcrites (sur les 50 premières) | Record de la source |
|---|---|---:|---:|---:|
| @khachelby_art (YouTube) | Rennrat (id 32) | 1 314 | 38 | 10,4 M vues |
| @azylouis_ (TikTok) | herytstory (id 41) + hisytstory (id 43) | 1 552 + 2 320 | 28 + 5 | 3,7 M / 2 M |
| @MayaTonAmie (YouTube) + @lenversdudetail (TikTok) | jbeinghonest_ (id 64) | 344 | 6 | 6,6 M |

Mes données de suivi servent de base de calibrage. Exemples : sur @azylouis_, 3 des 4 meilleures vidéos sont des reproductions de herytstory, rattachées à leur source ; @khachelby_art a eu 7 vidéos au-dessus de 40 k vues entre le 22 et le 25 novembre.

## Déroulé

1. **Collecte (lecture seule, quelques minutes).** Pour chaque source : les 150 meilleures vidéos par vues, sans celles déjà produites (`filter_unproduced`, liens source de `/api/tracking`, titres déjà publiés). Durée de short. Fichiers hors dépôt.
2. **Premier tri sans transcription (environ 450 vidéos).** Sur le titre, le titre traduit, le hook proposé, les stats (vues, ratio likes/vues, ancienneté), la durée et le palier. On garde environ 60 vidéos par chaîne.
3. **Transcriptions des 60 retenues** : lecture de celles qui existent (GET), et transcription des manquantes. Une transcription Deepgram passe par l'API (`POST …/deepgram/save`) : elle écrit dans ta base et coûte des crédits Deepgram, donc il faut ton accord.
4. **Analyse fine par un LLM** de chaque vidéo retenue. Une note sur 5 par critère, une justification courte et une sortie JSON :
   - **Hook** : les 2 premières secondes, et s'il tient en français.
   - **Sujet** : universel ou trop culturel, sujet sensible, sujet déjà publié chez moi.
   - **Viralité** : performance de la source rapportée à la taille de la chaîne source ; ce qui a marché chez moi sur un sujet voisin.
   - **Traduction** : jeux de mots, références américaines, noms, longueur.
   - **Faisabilité CozyClay** (chaînes produites en 3D) : nombre de décors ; actions que le moteur sait faire (prendre, poser, lancer, renverser, faire apparaître ou disparaître, objet attaché au corps, objet cassé ou ouvert, flaque, écran qui s'allume, eau, lumière) ; ce qu'il ne sait pas faire (contact corps contre corps, changement de tenue, foule, doigts fins, animaux) ; narrateur à la première personne.
   - **Narrateur** : l'histoire se raconte-t-elle au « je » ?
5. **Sélection et calendrier (moi).** Je relis les notes, j'équilibre les sujets pour ne pas publier deux fois le même thème le même jour, et je classe les vidéos. Par chaîne : 35 vidéos en 7 jours × 5, plus 10 en réserve. Pour chacune : lien source, hook français proposé, angle, décors et actions CozyClay, risque.
6. **Livrables** : `docs/notes/selection-<chaîne>-2026-12-14.md` (4 fichiers), plus un tableau récapitulatif.

## Choix du LLM pour l'analyse

| Option | Pour | Contre |
|---|---|---|
| **DeepSeek V4.1 Flash par script** (recommandé) | Très peu cher, en parallèle, sortie JSON stable, ne remplit pas mon contexte, se relance facilement | Il faut la clé, gardée dans une variable d'environnement, jamais écrite dans le dépôt ni affichée |
| Le modèle de CozyClay | Déjà branché | Je dois vérifier comment il s'appelle hors du Studio |
| Sous-agents Claude Haiku | Aucune clé à fournir | Environ 15 à 20 sous-agents par lots de 25, plus lent, plus cher en jetons, moins reproductible |

Dans tous les cas, c'est moi qui calibre la grille sur 10 vidéos d'abord, en les comparant à ce qui a vraiment marché sur tes chaînes, puis qui valide la sélection finale.

## Durée estimée

Collecte et premier tri : environ 30 min. Transcriptions : selon Deepgram, environ 200 vidéos. Analyse LLM : environ 20 à 40 min par script. Sélection et calendrier : environ 1 h. C'est faisable dans la journée si les transcriptions passent vite.
