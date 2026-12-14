# Khachelby : pourquoi les vidéos longues plafonnent sous 400 vues (2026-12-14, révisé avec YouTube Studio)

Données :
- l'export YouTube Studio de Pulsy : `docs/Contenu 2025-12-14_2026-12-14 Khachelby Art.zip`, du 14/12/2025 au 14/12/2026. Il couvre 204 vidéos : 22 longues (150 s ou plus) et 182 Shorts. Le fichier utilisé est « Informations relatives aux tableaux.csv » ;
- l'API de suivi, dans la première version de cette note.

> **Correction de la première version.** J'avais signalé des titres anglais. Dans Studio, tous les titres sont en français : l'API (yt-dlp) récupère une version anglaise du titre, sans doute une traduction de titre. Le point « langues mélangées » est retiré.

## 1. Les vidéos longues : le problème, c'est le clic, puis la rétention

Taux de clics = taux de clics sur la miniature. % vu = durée moyenne d'une vue rapportée à la durée de la vidéo.

| Publiée | Durée | Vues | Impressions | Taux de clics | % vu | Abonnés gagnés | Titre |
|---|---|---|---|---|---|---|---|
| 16/04 | 5:25 | **24 050** | 217 399 | **8,2 %** | **32 %** | **+134** | Le piège de la FriendZone |
| 08/04 | 3:16 | **3 873** | 25 952 | **10,0 %** | **47 %** | +40 | L'art de la drague |
| 06/05 | 3:39 | 204 | 2 886 | 4,5 % | 42 % | 0 | Pourquoi la Gen Z ne trouve plus de travail en 2026 |
| 23/11 | 7:30 | 393 | 21 768 | 1,3 % | 17 % | 0 | J'ai humilié la reine du bal devant tout le lycée |
| 14/11 | 3:10 | 353 | 15 419 | 1,9 % | 32 % | 2 | Pour entrer dans leur groupe, j'ai livré mon pire secret |
| 28/11 | 7:28 | 345 | 12 996 | 1,7 % | 23 % | 0 | Une cliente entre dans mon salon… et je reconnais ma fille |
| 26/11 | 5:56 | 318 | 14 449 | 1,4 % | 25 % | 0 | Ma belle-mère m'offre le même cadeau humiliant à Noël |
| 11/11 | 3:12 | 296 | 16 180 | 1,4 % | 30 % | 3 | Pour venger ma meilleure amie, j'ai tout risqué |
| 06/12 | 4:05 | 160 | 6 540 | 1,4 % | 22 % | 2 | J'ai passé toute la journée habillée en papier |
| 12/12 | 3:18 | 150 | 5 575 | 1,9 % | 16 % | 1 | J'ai pris 5 kg à cause de mon idole |
| 18/11 | 3:35 | 123 | 7 900 | 1,0 % | 16 % | 1 | Le casier 114 cachait le pire secret du lycée |

Les 11 autres longues (mars à août) ont fait moins de 130 vues, avec entre 44 et 5 238 impressions.

**Ce que le tableau montre :**
1. **YouTube montre bien tes longues** : 6 500 à 22 000 impressions pour celles de novembre et décembre. Ce n'est donc pas un problème de diffusion.
2. **Presque personne ne clique : de 1,0 % à 1,9 %.** Tes deux succès sont à 8 % et 10 %. À impressions égales, passer de 1,4 % à 5 % multiplierait les vues par environ 3,5. Le défaut principal est donc **la miniature et le titre**.
3. **Ceux qui cliquent partent vite** : ils regardent 16 à 32 % de la vidéo, contre 32 à 47 % pour les deux succès. Les vidéos de 7 min 30 tiennent le moins bien (17 % et 23 %).
4. **Tes succès longs ne sont pas des histoires.** « Le piège de la FriendZone » et « L'art de la drague » sont des **explications sur le couple et la séduction**, avec un titre court qui nomme un sujet que tout le monde connaît. Le premier a rapporté +134 abonnés : c'est la vidéo de la chaîne qui en a gagné le plus. Les drames de lycée et les vengeances au « je », publiés depuis novembre, sont tous sous 2 % de clics.
5. **Tes Shorts qui marchent sont des histoires de famille touchantes**, avec un objet au centre. Tes longues récentes ne sont ni l'un (le couple expliqué), ni l'autre (la famille touchante).

## 2. Les Shorts : le taux de « continué de regarder » fait tout

| « Ont continué de regarder » | Shorts | Vues (médiane) |
|---|---|---|
| < 55 % | 66 | 1 016 |
| 55 à 65 % | 43 | 1 876 |
| 65 à 75 % | 41 | environ 2 200 |
| **≥ 75 %** | 24 | **8 114** |

- Tes 8 meilleurs Shorts (35 k à 161 k vues) sont tous entre 69 et 82 %.
- La médiane de la chaîne est de 59 %. **L'objectif est 75 %** : il se joue dans la première image et la première phrase. C'est ce que règle le profil `khachelby` du prompt (personnage, manque et objet dès la première phrase).
- La durée pèse peu : la médiane reste entre 1 000 et 3 000 vues quelle que soit la tranche de 10 s, de 10 à 110 s.

## 3. Ce que je propose (à tester 4 semaines, une longue par semaine)

1. **Revenir au format qui a marché** : une explication sur le couple, la séduction ou la vie sociale, de 3 à 5 min, avec un titre de 2 à 5 mots qui nomme un phénomène connu (« Le piège de la FriendZone »). Par exemple : « Le syndrome du sauveur », « Pourquoi on court après ceux qui nous fuient », « Le test du dernier message ». Ce terrain recoupe celui de Maya : réutilise ses sujets en version longue et expliquée.
2. **Ou la version longue d'un Short qui a percé** (Léa, le banc, le cahier), reliée au Short avec la fonction « Vidéo associée » de YouTube Studio.
3. **Miniature d'abord, pour viser 5 % de clics au moins** :
   - un visage, une émotion lisible, l'objet ou le sujet en 1 à 3 mots ;
   - teste 2 ou 3 miniatures avec l'outil « Tester et comparer » de Studio, s'il est disponible sur ta chaîne ;
   - écarte les titres longs en forme de phrase de storytime (« Une cliente entre dans mon salon… et je reconnais ma fille ») : ils font tous moins de 2 %.
4. **Durée : 3 à 5 min.** Les 7 min 30 sont les moins regardées.
5. **Les drames de lycée et les vengeances au « je » vont sur Azylouis**, où le format court les porte.
6. **Écriture : le profil `khachelby_long`** du prompt de l'agent. Il prévoit d'ouvrir sur le moment fort et de tenir la promesse du titre en 15 s, une relance toutes les 45 à 60 s, et un retournement au milieu.

## 4. Ce que je n'ai pas pu voir

- **La courbe de rétention seconde par seconde** n'est pas dans l'export. Il faudrait l'onglet « Rétention de l'audience » de 2 ou 3 longues pour voir où ça décroche : intro, milieu, ou chute régulière.
- **Les sources de trafic** (accueil, suggestions, recherche) ne sont pas dans l'export non plus.
- Les deux succès datent d'avril : on ne peut pas exclure qu'une part du résultat tienne à cette période.

## 5. Fichiers modifiés

- `docs/contenu-chaines-2026-12-14/prompt-agent-profils-traduction-2026-12-14.md` : profil `khachelby_long` et passage obligatoire du profil dans le chemin « vidéo longue ».
