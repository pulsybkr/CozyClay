# Khachelby Art : à qui YouTube montre les vidéos longues, et quoi changer (vidIQ, 18/12/2026)

Données analysées :
- **reponses-brutes.zip** : 87 réponses vidIQ au format JSON, sur la période du 11/11 au 18/12/2026
  (du 23/11 au 18/12 pour « J'ai humilié la reine du bal »). Elles contiennent les statistiques de
  la chaîne vidéo par vidéo : sources de trafic, pays, appareils, abonnés, courbes de rétention, vues
  par jour, et les 25 premières vidéos sources de chaque vidéo.
- **khachelby-sources-439-essentiel.zip** : 5 fichiers. `relations_cible_source_450.csv` (450 couples
  « ta vidéo ← vidéo source », avec les vues apportées), `sources_khachelby_439.json` et `.csv`
  (titre, chaîne, durée, vues, langue des 439 vidéos sources), `erreurs.csv` et `rapport_final.md`.
- **Impressions et taux de clic** : ils ne figurent dans aucune des deux archives. Le rapport vidIQ
  `thumbnail_ctr` a échoué (« extension_not_connected », fichiers `52432_…_extended.json` et
  `52532_vidiq_connect_extension.json`). Je reprends donc les chiffres de la fiche
  `khachelby-videos-longues-2026-12-14.md`, tirés de l'export YouTube Studio arrêté au 14/12. Je ne les
  ai pas recalculés.

Les 9 vidéos longues étudiées sont celles publiées du 11/11 au 15/12. Les 7 plus anciennes (mai à août)
ont fait 47 vues au plus sur la période (« Le photographe », les autres moins de 10) et ne sont pas
analysées.

**Quatre mots utilisés partout :**
- **Impression** : ta miniature s'affiche à l'écran de quelqu'un (accueil, colonne de droite, fin
  d'une vidéo…). Une impression n'est pas une vue.
- **Taux de clic** : sur 100 impressions, combien de personnes cliquent. 1,4 % = 14 clics pour
  1 000 affichages.
- **Rétention** : la part des spectateurs encore là à un moment de la vidéo. Le « % regardé » est la
  durée moyenne regardée rapportée à la durée de la vidéo.
- **Vidéo suggérée** : ta vidéo proposée à côté ou à la fin d'une autre vidéo, la « vidéo source ».
  YouTube l'appelle `RELATED_VIDEO`.

---

## 1. La réponse en dix lignes

1. **Le problème n'est ni le pays ni la langue.** Tous les pays visibles sont francophones : France
   24 % des vues, Côte d'Ivoire 9 %, puis Sénégal, RDC, Congo et Gabon.
2. **Le problème, c'est la place où YouTube montre tes longues.** 88 % des vues viennent des vidéos
   suggérées. L'accueil n'en apporte que 5 %, la recherche 1,4 %, et les Shorts aucune.
3. **YouTube colle tes longues à côté de vidéos sans rapport avec elles.** On compte 699 vues
   attribuées à 439 vidéos sources de 352 chaînes, et aucune source n'apporte plus de 7 vues. Le plus
   gros fournisseur, c'est les défis et vlogs de famille (MrBeast, Multi DO, Jordan Matter) : 25 % des
   vues, avec des vidéos sources de 24 min en médiane.
4. **Le taux de clic de 1 à 1,9 % (médiane 1,4 %) est donc surtout un clic de passant.** Ta miniature
   apparaît à côté d'un défi ou d'un Roblox, devant des gens qui ne cherchent pas une histoire.
5. **Les spectateurs venus de vidéos-histoires restent deux fois plus longtemps** : 100 s par vue
   contre 52 s pour les autres sources. Ces vidéos-histoires, ce sont Journal intime, Le club TIN et
   les films de famille africains. Elles n'apportent que 28 % des vues attribuées.
6. **Deuxième problème : le début de la vidéo.** La moitié du public est partie à 26 s (médiane). Sur
   les premiers 10 % de la vidéo, tes longues font moins bien que 76 à 89 % des vidéos YouTube de même
   durée.
7. **Chaque longue vit 2 à 4 jours, puis s'éteint.** YouTube la teste. Le clic et la durée regardée
   sont faibles, alors il arrête de la proposer.
8. **Côté sujets, les écarts sont faibles.** Les deux meilleures font 3 min et ont un enjeu clair
   (« Pour entrer dans leur groupe… », « Pour venger ma meilleure amie… ») : 30 à 32 % regardé,
   5 abonnés à elles deux. Les pires sont le mystère de lycée (« Le casier 114 ») et les situations
   absurdes (« 5 kg », « habillée en papier »).
9. **À faire en premier :** relier chaque longue au Short le plus proche avec « Vidéo associée ». Les
   Shorts font 650 000 vues en 30 jours et ne transmettent aujourd'hui aucune vue mesurée aux longues.
   En même temps, faire dire la même histoire au titre, à la description et aux 10 premières secondes.
10. **Ensuite :** tester 4 longues de 3 à 5 min sur la famille et l'injustice, le terrain des sources
    qui retiennent et des Shorts qui marchent. Objectif : plus de 2,5 % de clic et plus de 55 % du
    public encore là à 30 s.

---

## 2. L'état réel, vidéo par vidéo (question 1)

### 2.1 Tableau

| Publiée | Durée | Titre | Vues publiques (18/12) | Impressions* | Taux de clic* | Durée moy. regardée | % regardé | Encore là à 30 s | Moitié partie à | Part suggérées | Part accueil | Abonnés gagnés |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 11/11 | 3:12 | Pour venger ma meilleure amie, j'ai tout risqué | 296 | 16 180 | 1,4 % | 57 s | 30,2 % | 49 % | 31 s | 85,8 % | 4,1 % | 3 |
| 14/11 | 3:10 | Pour entrer dans leur groupe, j'ai livré mon pire secret | 353 | 15 419 | 1,9 % | 60 s | 31,9 % | 50 % | 32 s | 94,6 % | 2,0 % | 2 |
| 18/11 | 3:35 | Le casier 114 cachait le pire secret du lycée | 123 | 7 900 | 1,0 % | 35 s | 16,4 % | 31 % | 15 s | 83,7 % | 4,1 % | 1 |
| 23/11 | 7:30 | J'ai humilié la reine du bal devant tout le lycée | 393 | 21 768 | 1,3 % | 75 s | 16,7 % | 32 % | 22 s | 91,1 % | 1,3 % | 0 |
| 26/11 | 5:56 | Ma belle-mère m'offre le même cadeau humiliant à Noël | 318 | 14 449 | 1,4 % | 89 s | 25,1 % | 48 % | 28 s | 84,9 % | 5,0 % | 0 |
| 28/11 | 7:28 | Une cliente entre dans mon salon… et je reconnais ma fille | 348 | 12 996 | 1,7 % | 101 s | 22,6 % | 61 % | 49 s | 87,0 % | 9,0 % | 0 |
| 06/12 | 4:05 | J'ai passé toute la journée habillée en papier | 161 | 6 540 | 1,4 % | 54 s | 22,3 % | 44 % | 24 s | 78,8 % | 19,4 % | 2 |
| 12/12 | 3:18 | J'ai pris 5 kg à cause de mon idole | 290 | 5 575 (au 14/12) | 1,9 % | 32 s | 16,5 % | 29 % | 14 s | 91,0 % | 5,6 % | 1 |
| 15/12 | 4:14 | Pourquoi son père scie-t-il cette porte ? | 249 | — | — | 77 s** | 30,5 %** | 52 %** | 33 s** | 96,9 %** | 3,1 %** | 0 |

\* Impressions et taux de clic : fiche du 14/12 (export Studio au 14/12), pas dans les archives
vidIQ. \*\* « Porte » : les statistiques ne couvrent que son premier jour (32 vues sur 249), à cause du
retard habituel des données YouTube. Elle est exclue des médianes.

« Part accueil » = la source que YouTube appelle `SUBSCRIBER`, c'est-à-dire « fonctionnalités de
navigation » : page d'accueil, fil des abonnements, « à regarder plus tard ».

Fichiers : vues publiques et durées dans `52419_vidiq_user_videos.json` ; durée regardée, % regardé et
abonnés dans `52447_vidiq_channel_analytics.json` (reine du bal : `52379`) ; sources de trafic dans
`52448` à `52455` et `52369` ; rétention dans `52436` à `52443` et `52368`.

### 2.2 Médianes et totaux

| Mesure | Valeur | Plage |
|---|---|---|
| Vues publiques (9 longues) | **médiane 296**, total 2 531 | 123 à 393 |
| Impressions (8 longues, au 14/12) | médiane 13 723, total 100 827 | 5 575 à 21 768 |
| Taux de clic (8 longues) | **médiane 1,4 %** | 1,0 % à 1,9 % |
| Durée moyenne regardée (8) | médiane 58,5 s | 32 à 101 s |
| % regardé (8) | médiane 22,4 % | 16,4 à 31,9 % |
| Encore là à 30 s (8) | médiane 46 % | 29 à 61 % |
| Moment où la moitié du public est partie (8) | médiane 26 s | 14 à 49 s |
| Abonnés gagnés (9) | 9 au total | 0 à 3 |
| J'aime, commentaires, partages (9) | 13, 0, 2 | — |
| Vues de non-abonnés | 99,6 % (2 298 sur 2 308) | — |

### 2.3 Tes chiffres sont confirmés

- **« Jusqu'à 2 % de clic »** : oui. Les 8 longues mesurées sont toutes entre 1,0 % et 1,9 %. Tes deux
  longues à succès d'avril étaient à 8,2 % et 10 % (même fiche du 14/12).
- **« Jusqu'à 15 000 impressions »** : oui. Cinq longues ont entre 12 996 et 21 768 impressions.
- **« 250 à 300 vues »** : oui. La médiane est de 296 vues publiques.

### 2.4 Clic, volume ou rétention ?

- **Le volume d'impressions n'est pas le frein.** 100 827 impressions pour 8 vidéos, alors que les
  11 longues de mars à août avaient entre 44 et 5 238 impressions chacune (fiche du 14/12). YouTube
  essaie bien de les montrer.
- **Ces impressions sont presque toutes dans la colonne des suggestions.** 88,3 % des vues viennent des
  vidéos suggérées (2 038 sur 2 308). Pour « la reine du bal », la seule vidéo où l'emplacement est
  mesuré, 392 vues sur 393 se font sur la page de lecture d'une autre vidéo, et 1 seule depuis
  l'accueil (`52376`). Un taux de clic de 1,4 % veut donc dire : sur 1 000 personnes qui regardaient
  autre chose, 14 ont cliqué. Ce n'est pas comparable au clic d'une page d'accueil ou d'une recherche,
  où la personne cherche quelque chose à voir.
- **La rétention est le deuxième frein, et YouTube la compare.** La courbe de rétention donne pour
  chaque instant une note de 0 à 1 par rapport aux vidéos YouTube de même durée (0,5 = dans la
  moyenne). Sur les premiers 10 % de la vidéo, tes longues ont entre 0,11 et 0,24 : elles retiennent
  moins bien que 76 à 89 % des vidéos comparables.
- **Le résultat : une vidéo vit 2 à 4 jours.** Entre 33 % et 85 % des vues arrivent dans les deux
  premiers jours actifs : 85 % pour « la cliente », 76 % pour « le groupe », 68 % pour « venger ».
  À partir du 5e jour actif, aucune longue ne dépasse 6 vues par jour (fichiers `52477` à `52484` et
  `52367`).

**Conclusion :** le clic est faible surtout parce que YouTube montre tes vidéos à côté de contenus
dont le public ne cherche pas tes histoires (partie 4). La rétention faible au début confirme ce
mauvais signal, et YouTube arrête la diffusion.

---

## 3. À qui les vidéos sont montrées (question 2)

### 3.1 Pays

| Pays | Vues | Part de toutes les vues | Secondes regardées par vue |
|---|---|---|---|
| France | 555 | 24,0 % | 66 s |
| Côte d'Ivoire | 209 | 9,1 % | 78 s |
| Sénégal | 61 | 2,6 % | 63 s |
| RD Congo | 33 | 1,4 % | 35 s |
| Congo | 23 | 1,0 % | 39 s |
| Gabon | 10 | 0,4 % | 48 s |
| **Pays non indiqué** | 1 417 | 61,4 % | — |

Fichiers `52494` à `52501` et `52370`. YouTube ne donne un pays que s'il y a assez de vues. Pour
61 % des vues, il ne le donne pas.

- **Ce qui est visible est entièrement francophone.** Je ne vois aucun pays non francophone. Le
  décalage géographique n'est donc pas démontré, et je ne peux pas chiffrer de « coût » géographique.
- L'Afrique francophone pèse 336 vues : 15 % de toutes les vues, 38 % de celles dont le pays est connu.
  La Côte d'Ivoire regarde plus longtemps que la France (78 s contre 66 s). La RDC et le Congo
  regardent moins (35 à 39 s), mais sur 56 vues seulement.

### 3.2 Langue des vidéos sources

| Langue déclarée de la source | Sources | Vues apportées | Secondes regardées par vue* |
|---|---|---|---|
| Français | 297 | 475 (68 %) | 60 s |
| Anglais | 74 | 119 (17 %) | 83 s |
| Autre (arabe, russe, espagnol, chinois…) | 38 | 56 (8 %) | 38 s |
| Non indiquée | 30 | 49 (7 %) | 96 s |

\* Calculé seulement sur les 25 premières sources de chaque vidéo, celles dont YouTube donne les
minutes regardées (429 vues).

Les sources dans une langue autre que le français ou l'anglais apportent 8 % des vues, et ces
spectateurs restent peu (38 s). C'est le seul « décalage de langue » visible. Il est petit.

### 3.3 Âge et sexe

La demande « âge et sexe » pour « la reine du bal » est revenue vide (`52380`) : YouTube ne donne pas
cette répartition quand il y a trop peu de vues. Les chiffres connus (60 % de femmes ; 13-17 ans 24 %,
35-44 ans 25 %) concernent toute la chaîne, donc surtout les Shorts (fiche
`khachelby-vidiq-retention-2026-12-18.md`). **On ne sait pas qui regarde les longues.**

### 3.4 Appareils

| Appareil | Vues | Part | Secondes regardées par vue |
|---|---|---|---|
| Téléphone | 852 | 37,1 % | 50 s |
| Télévision | 805 | 35,0 % | 94 s |
| Tablette | 425 | 18,5 % | 47 s |
| Ordinateur | 217 | 9,4 % | 66 s |

Fichiers `52486` à `52493` et `52371`. Pour « la reine du bal », le % regardé tombe à 12,4 % sur
téléphone et à 11,0 % sur tablette, contre 28,5 % sur télévision.

La télévision et la tablette font 53 % des vues. C'est beaucoup pour une chaîne dont le public des
Shorts est sur téléphone. **Hypothèse, non mesurée** : une partie de ces vues vient d'écrans
familiaux et d'enfants, cohérente avec les sources pour enfants (défis, Roblox, dessins animés) de la
partie 4.

---

## 4. D'où viennent les impressions : les 439 vidéos sources (question 3)

### 4.1 Le constat principal : une diffusion éparpillée

- **699 vues** sont attribuées à une vidéo source. Je les ai recomptées deux fois, par
  `relations_cible_source_450.csv` et par `sources_khachelby_439.json` : même total.
- Ces 699 vues ne font que **34 % des 2 038 vues suggérées**. YouTube ne détaille que les plus
  grosses sources, et le reste se répartit sur encore plus de vidéos.
- Elles viennent de **439 vidéos de 352 chaînes**. La plus grosse source apporte **7 vues**, et les
  10 premières ensemble 7 % du total. 234 sources n'ont apporté qu'une seule vue.
- **Les sources ne ressemblent pas à tes vidéos** :
  - durée médiane 19,5 min, et 80 % dépassent 10 min, alors que tes longues font 3 à 7 min ;
  - vues médianes de 378 711, et 29 % dépassent un million : ce sont de grosses vidéos ;
  - 48 % ont été publiées depuis le 1/11/2026 ;
  - catégories : « People & Blogs » (250 vues apportées), « Entertainment » (168), « Film &
    Animation » (140), « Gaming » (50).

YouTube n'a pas trouvé de « voisinage » stable pour tes longues. Il les essaie à côté de tout : défis
MrBeast, Roblox, mini-séries chinoises, contes, films nigérians, clips de musique.

### 4.2 Les sources regroupées par thème

J'ai classé les 439 sources en 11 thèmes d'après leur titre et leur chaîne (règles par mots-clés,
vérifiées à la main chaîne par chaîne). Le tableau est classé par vues apportées.

| Thème | Sources | Chaînes | Vues apportées | Part | Secondes regardées par vue* (vues mesurées) | Durée médiane de la source | Part des vues venues de sources en français |
|---|---|---|---|---|---|---|---|
| Défis, vlogs famille, YouTubeurs (MrBeast, Jordan Matter, Multi DO, CodFamilya, squishy…) | 108 | 77 | 177 | 25,3 % | 57 s (108) | 23,6 min | 50 % |
| Dessins animés et vidéos enfants, musique, films, divers | 54 | 52 | 82 | 11,7 % | 65 s (57) | 5,8 min | 44 % |
| Humour, sketchs, mèmes, réactions | 54 | 48 | 78 | 11,2 % | **29 s** (48) | 11,3 min | 83 % |
| **Drames de famille et de couple en film** (Afrique, Nollywood, belle-mère, héritage) | 40 | 35 | 76 | 10,9 % | **102 s** (48) | 33,3 min | 83 % |
| **Histoires de vie au « je » ou à leçon** (Journal intime, MSA, AniMatters, Dhar Mann…) | 49 | 31 | 69 | 9,9 % | **86 s** (37) | 15,6 min | 78 % |
| **Animation ado « Fille vs »** (Le club TIN et chaînes sœurs) | 22 | 8 | 48 | 6,9 % | **111 s** (38) | 39,0 min | 83 % |
| Jeux vidéo (Roblox, Minecraft, GTA) | 35 | 33 | 46 | 6,6 % | **32 s** (24) | 19,0 min | 74 % |
| Horreur, légendes, créatures | 21 | 18 | 40 | 5,7 % | 71 s (32) | 12,1 min | 57 % |
| Mini-séries asiatiques doublées et anime (PDG, réincarnation) | 28 | 23 | 38 | 5,4 % | **27 s** (11) | 109,3 min | 74 % |
| « Et si… » (animations hypothétiques) | 20 | 19 | 28 | 4,0 % | 55 s (13) | 13,3 min | 93 % |
| Psychologie, quiz, culture, spiritualité | 8 | 8 | 17 | 2,4 % | 42 s (13) | 14,9 min | 100 % |
| **Total** | **439** | — | **699** | 100 % | — | — | 68 % |

\* Minutes regardées : seulement pour les 25 premières sources de chaque vidéo (fichiers `52457` à
`52464` et `52373`, 222 couples, 429 vues). Les minutes y sont arrondies à l'entier.

### 4.3 Quelles sources amènent des gens qui restent

- **Les trois thèmes d'histoires** (drames de famille en film, histoires au « je », Le club TIN)
  donnent **100 s par vue** (123 vues mesurées). **Tous les autres thèmes réunis** donnent **52 s**
  (306 vues). C'est deux fois moins.
- Ces trois thèmes n'apportent que **193 vues sur 699 (28 %)**.
- **Les thèmes où l'on part vite** : humour et mèmes (29 s), mini-séries asiatiques (27 s), jeux vidéo
  (32 s). Dans le relevé détaillé, 62 % des vues venues de l'humour et 67 % de celles venues des jeux
  ont 0 minute regardée, c'est-à-dire moins d'une trentaine de secondes. Tous thèmes confondus,
  45 % des vues du relevé détaillé (193 sur 429) ont 0 minute.
- **Les défis et vlogs** sont le plus gros fournisseur (25 %), avec une durée moyenne (57 s).
- **Les meilleures sources une par une** (minutes apportées) :
  - « L'Arrivée de la Femme du Village | La Belle Fille » (Les histoires incroyables de Mel et
    Roméo) : 18 min pour « la cliente » ;
  - « Le Grand Voyage de Lili » (film de famille) : 18 min ;
  - « Rich Sister Kicks Poor Sister Out On Thanksgiving » (Dhar Mann) : 18 min pour « la belle-mère » ;
  - « Personne à l'Hôpital ne connaît mon Secret » (Le club TIN) et « Je Suis La Rebelle La Plus
    Folle Du Lycée » (Mon Journal Animé) : 15 min chacune pour « la reine du bal ».
- **Une impression perdue type** : pour « la cliente », la première source est une vidéo réservée aux
  adultes (`dqCGNrQ6N_o`, inaccessible sans connexion) : 6 vues, 0 minute.

### 4.4 Le « coût » du décalage, avec ce qu'on peut mesurer

On ne connaît pas les impressions par source, donc on ne peut pas dire quelles sources « gaspillent »
des impressions. Ce qu'on mesure :
- 72 % des vues attribuées (506 sur 699) viennent de thèmes hors histoires, où les spectateurs
  restent en moyenne 52 s ;
- 28 % viennent de thèmes d'histoires, où ils restent 100 s.

Si YouTube plaçait tes longues surtout à côté d'histoires, la durée regardée par vue pourrait doubler.
C'est une **hypothèse** : ces spectateurs sont peut-être différents pour d'autres raisons.

### 4.5 Le lien entre sources et vidéos

| Vidéo | Vues attribuées | Part venue de sources d'histoires | Durée moy. regardée |
|---|---|---|---|
| Ma belle-mère m'offre le même cadeau humiliant à Noël | 113 | **56 %** | 89 s |
| J'ai humilié la reine du bal | 91 | 42 % | 75 s |
| Pour venger ma meilleure amie | 59 | 27 % | 57 s |
| Une cliente entre dans mon salon | 108 | 20 % | 101 s |
| Pour entrer dans leur groupe | 78 | 19 % | 60 s |
| Habillée en papier | 75 | 19 % | 54 s |
| 5 kg à cause de mon idole | 88 | 19 % | 32 s |
| Le casier 114 | 58 | **7 %** | 35 s |

**La belle-mère de Noël** est la vidéo que YouTube a le plus placée à côté d'histoires de famille.
C'est aussi la deuxième qui retient le plus longtemps. **Le casier 114**, presque jamais placé à côté
d'histoires, est la pire. Sur 8 vidéos, c'est une tendance, pas une preuve (« la cliente » retient bien
avec seulement 20 %).

---

## 5. Les sujets (question 4)

| Famille de sujet | Vidéos | Taux de clic* | % regardé | Durée moy. regardée | Vues |
|---|---|---|---|---|---|
| Trahison ou loyauté entre amies, enjeu posé dans le titre, 3 min | groupe, venger | 1,9 % et 1,4 % | 31,9 % et 30,2 % | 60 et 57 s | 353 et 296 (+5 abonnés) |
| Famille : belle-mère, mère et fille | belle-mère de Noël, cliente | 1,4 % et 1,7 % | 25,1 % et 22,6 % | **89 et 101 s** | 318 et 348 |
| Humiliation au lycée, 7 min 30 | reine du bal | 1,3 % | 16,7 % | 75 s | 393 |
| Situation absurde ou défi | papier, 5 kg | 1,4 % et 1,9 % | 22,3 % et 16,5 % | 54 et 32 s | 161 et 290 |
| Mystère de lycée sans famille | casier 114 | **1,0 %** | **16,4 %** | **35 s** | **123** |

\* fiche du 14/12.

- **Le taux de clic ne départage pas les sujets** : tous sont entre 1,0 et 1,9 %. Le titre seul ne
  sauve pas une vidéo placée au mauvais endroit.
- **La rétention les départage un peu** :
  - en % regardé, ce sont les vidéos courtes à enjeu clair (amies) qui gagnent ;
  - en secondes regardées, ce sont les histoires de famille (89 et 101 s) ;
  - les vidéos de famille sont aussi celles que YouTube place le plus à côté d'histoires (56 % pour
    la belle-mère).
- **Les sujets portés par les sources rentables** : belle-mère, héritage, couple trahi, sœur riche
  et sœur pauvre, mère qui rejette sa fille, rebelle ou rejetée au lycée qui prend sa revanche. C'est
  exactement le terrain des Shorts qui marchent : injustice en famille ou à l'école, « on l'a jugé trop
  vite ».
- **À abandonner** :
  - le mystère de lycée sans enjeu familial (casier 114) ;
  - les situations absurdes au « je » (5 kg, papier) : la moitié du public part avant 15 et 24 s ;
  - les formats de 7 min 30, qui gardent 16,7 % et 22,6 % du public.
- **Pas de quoi abandonner** : la famille. C'est le seul sujet qui a à la fois les bonnes sources et
  la plus longue durée regardée.

---

## 6. Ce qu'il faut faire (question 5)

### 6.1 Leviers pour être montré aux bonnes personnes sans changer de sujet

| # | Levier | Donnée sur laquelle il s'appuie | Mesuré ou hypothèse |
|---|---|---|---|
| 1 | **Relier chaque longue à un Short** avec « Vidéo associée » dans Studio : le Short le plus proche par le sujet, ou un Short qui perce | Les Shorts font 650 000 vues en 30 jours (fiche du 18/12). Aucune vue ne vient des Shorts vers les 9 longues (source absente des fichiers de trafic). Écrans de fin : 2 vues ; playlists : 1 vue. | Le manque est mesuré. Le gain est une hypothèse. |
| 2 | **Réécrire les 10 premières secondes** : ouvrir sur le moment fort et l'injustice, avec une phrase-paradoxe comme dans les Shorts qui marchent | Moitié du public partie à 26 s (médiane), à 14-15 s pour les pires. Note de rétention de 0,11 à 0,24 sur le début. | Mesuré |
| 3 | **Faire dire la même histoire au titre, à la description et aux mots-clés** | « 5 kg à cause de mon idole » a une description et des mots-clés d'une autre histoire (une garde, un maillot de bain, un licenciement). 3 longues sur 9 n'ont aucune description (porte, groupe, venger), 6 sur 9 aucun mot-clé. La description de « la reine du bal » est sans accents. (`52431_vidiq_get_videos_by_ids.json`, `52419`) | Le défaut est mesuré. L'effet sur le placement est une hypothèse : YouTube s'appuie sur le titre, la description et ce qui est dit pour comprendre le sujet. |
| 4 | **Titres et miniatures qui annoncent une histoire de famille**, lisibles à côté de vidéos de 20 min aux miniatures chargées | 72 % des vues attribuées viennent de sources hors histoires. Les sources font 19,5 min en médiane. Les vidéos placées à côté d'histoires retiennent deux fois plus. | Hypothèse appuyée par les mesures |
| 5 | **Durée de 3 min 30 à 5 min** | 3 min : 30-32 % regardé. 7 min 30 : 16,7 et 22,6 %. Mais en secondes, les 7 min 30 retiennent plus longtemps (75 et 101 s). | Mesuré, avec un résultat mitigé |
| 6 | **Une playlist « Histoires de famille »** et un écran de fin vers la meilleure longue | Aujourd'hui, playlist 1 vue, écran de fin 2, page de la chaîne 26. Il n'y a presque pas d'enchaînement. | Le manque est mesuré |
| 7 | **Vérifier la langue dans Studio** (vidéo et titre en français, aucune traduction de titre active) | La fiche du 14/12 signale que l'API renvoie un titre anglais. 8 % des vues viennent de sources dans d'autres langues, où l'on reste 38 s. | Faible enjeu, à vérifier une fois |
| 8 | **Heure de publication** | 9 vidéos publiées entre 9 h et 21 h (UTC), sans écart visible. | Rien à conclure |

### 6.2 Dix idées de sujets longs

Ces idées sont alignées sur les sources qui retiennent (drames de famille, histoires au « je »,
Le club TIN) et sur ce qui marche en Short (injustice en famille ou à l'école, objet au centre, « on
l'a jugé trop vite »). Les titres sont courts, avec un objet et un conflit.

| # | Titre | Idée de miniature |
|---|---|---|
| 1 | Ma belle-mère me servait les restes… jusqu'au testament | La fille devant une assiette vide, la belle-mère souriante derrière, une enveloppe « TESTAMENT » en gros plan |
| 2 | Toute la classe riait de ses chaussures trouées | Les chaussures trouées en très gros plan, des doigts pointés, le visage du garçon qui baisse les yeux |
| 3 | Mon père a vendu ma console le jour de mon anniversaire | Un carton de console vide, l'ado en larmes, le père de dos avec un billet à la main |
| 4 | Maman donnait tout à ma sœur. 10 ans plus tard… | Deux sœurs côte à côte : l'une couverte de cadeaux, l'autre les mains vides, une flèche « 10 ANS APRÈS » |
| 5 | La prof m'a accusée de tricher devant tout le monde | Une copie à 20/20 barrée en rouge, l'élève bouche ouverte, la prof qui pointe |
| 6 | Chassée du mariage de son fils, personne ne savait qui elle était | Une mère en tenue simple refoulée à l'entrée d'une salle décorée, la mariée qui détourne la tête |
| 7 | Le carnet que ma mère cachait sous son lit (version longue du Short « Le cahier de sa mère », 43 000 vues) | Le carnet ouvert, l'ado à genoux près du lit, le visage choqué |
| 8 | Il a déplacé le banc avant la photo de classe : l'histoire complète (Short à 115 000 vues) | La photo de classe avec un banc vide entouré en rouge |
| 9 | Les marques de taille de Léa : ce que son père n'a jamais dit (Short à 164 000 vues) | Le mur avec les traits de taille, une main d'adulte qui en efface un |
| 10 | Maman a mélangé nos cadeaux de Noël, et j'ai eu celui de ma sœur (à publier avant le 25/12) | Deux paquets ouverts échangés, une poupée dans les mains du frère, une console dans celles de la sœur |

Les chiffres des Shorts (164 000, 115 000, 43 000) viennent de la fiche
`khachelby-vidiq-retention-2026-12-18.md`.

### 6.3 Plan de test sur les quatre prochaines longues

**Ce qui est commun aux quatre** : 3 min 30 à 5 min ; sujet de famille ou d'injustice ; titre,
description et mots-clés qui racontent la même histoire ; une phrase-paradoxe et l'action forte dans
les 5 premières secondes ; une « Vidéo associée » posée sur au moins deux Shorts proches dès la
publication ; ajout à une playlist « Histoires de famille ».

| Vidéo | Ce qui change | Pourquoi |
|---|---|---|
| 1 | Histoire de famille inédite (idée 1 ou 4), miniature visage et émotion | Point de comparaison du nouveau format |
| 2 | Histoire de famille inédite (idée 3 ou 6), miniature objet et texte de 2 à 3 mots. Si « Tester et comparer » est disponible dans Studio, mettre les deux styles en test. | Mesurer le style de miniature à sujet égal |
| 3 | Version longue d'un Short qui a percé (idée 8 ou 9), reliée à ce Short | Tester l'effet de la passerelle depuis les Shorts |
| 4 | Explication sur le couple ou la vie de famille, format de « Le piège de la FriendZone » (8,2 % de clic en avril, fiche du 14/12) | Tester l'autre piste de sujet |

**Quoi mesurer, au 7e jour** (les longues s'éteignent avant) :

| Mesure | Où la trouver | Aujourd'hui | Seuil qui dit « ça marche » |
|---|---|---|---|
| Taux de clic | Studio, Couverture | médiane 1,4 %, max 1,9 % | **≥ 2,5 %** |
| Encore là à 30 s | Studio, rétention | médiane 46 %, max 61 % | **≥ 55 %** |
| Vues à 7 jours | Studio | médiane 296 (total à ce jour), max 393 | **≥ 450** |
| Part des vues venues des Shorts | Studio, sources de trafic | 0 % | **≥ 10 %** |
| Part de vidéos-histoires parmi les 10 premières sources suggérées | Studio, Vidéos suggérées | 28 % des vues attribuées | **≥ 50 %** |

Règle de décision :
- un format qui passe **trois seuils sur cinq** est gardé pour les quatre suivantes ;
- s'il n'en passe aucun, on arrête les longues d'histoires et on met l'effort sur les Shorts et sur la
  vidéo 4 (explication).

---

## 7. Limites (question 6)

### 7.1 Ce qui est mesuré

- Vues, durée regardée, % regardé, abonnés, sources de trafic, appareils, pays visibles et rétention
  des 9 longues : réponses vidIQ, période du 11/11 au 18/12.
- Les 450 couples source → vidéo et les métadonnées publiques des 439 sources.

### 7.2 Ce qui est repris d'ailleurs

- **Impressions et taux de clic** : fiche du 14/12, export Studio arrêté au 14/12. « 5 kg » avait alors
  150 vues contre 290 aujourd'hui.
- **Shorts** : 650 000 vues, public à 60 % féminin, chiffres des Shorts qui percent (fiche du 18/12).

### 7.3 Ce qui est une hypothèse

- Que les sources d'histoires amènent « les bonnes personnes ». On voit qu'elles restent plus
  longtemps, pas qui elles sont.
- Que des métadonnées cohérentes et la « Vidéo associée » changent le placement.
- Que la télévision et la tablette signalent des enfants.
- Que doubler la durée regardée relancerait la diffusion.

### 7.4 Ce que les données ne permettent pas de conclure

- **Pas d'impressions ni de taux de clic par source** : impossible de dire quelle source « gaspille »
  des impressions. On ne voit que les vues et les minutes.
- **34 % seulement des vues suggérées** sont attribuées à une source (699 sur 2 038). Les minutes ne
  sont connues que pour 429 vues, arrondies à la minute. Les petits thèmes reposent sur 11 à 13 vues
  mesurées.
- **Pays** : 61 % des vues n'ont pas de pays. **Âge et sexe** : absents pour les longues.
- **Petits nombres** : 9 vidéos sur 5 semaines. « Porte » n'a qu'un jour de données. Les liens entre
  sujet, source et rétention sont des corrélations sur 8 vidéos, pas des causes.
- **Fichiers non étiquetés** : les réponses vidIQ ne disent pas à quelle vidéo elles se rapportent.
  J'ai attribué chaque série par l'ordre des appels, puis vérifié :
  - les totaux de vues par source de trafic, par jour et par statut d'abonné sont identiques, au
    chiffre près, à ceux de `52447` ;
  - l'aire de chaque courbe de rétention retombe sur le % regardé de sa vidéo, à 1,7 point près.
- **Thèmes** : le classement en 11 thèmes est le mien (titre et chaîne). Quelques sources sont à la
  frontière entre deux thèmes. La langue d'une source est celle que déclare sa chaîne (30 inconnues).
- **Erreurs de collecte** : 4 sources sur 439 n'ont pas pu être lues (restriction par pays, compte
  supprimé, réservée aux adultes, retirée pour droits d'auteur, `erreurs.csv`). Elles comptent dans
  les vues mais pas dans les durées ni les langues.

### 7.5 Vérifications faites

- **Total des vues des 9 longues** : 2 308 par `52447`, et 2 308 en additionnant les sources de trafic.
- **Vues attribuées** : 699 par le fichier des relations, et 699 par le JSON des sources.
- **Thèmes** : la somme des 11 thèmes redonne 439 sources et 699 vues.
- **Médianes** (296 vues publiques, 1,4 % de clic, 26 s) : recalculées à la main à partir des listes
  triées.
