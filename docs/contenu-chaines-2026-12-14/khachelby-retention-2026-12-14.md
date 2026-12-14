# Khachelby : courbes de rétention des vidéos longues (2026-12-14)

Données : 11 exports « Rétention d'audience » de YouTube Studio (dans `~/Downloads`, extraits hors du dépôt), croisés avec l'export « Contenu » (durée, impressions, taux de clics).

Comment lire les colonnes :
- **à 30 s** et **à 50 %** : la part des spectateurs encore présents à ce moment-là ;
- **vs similaires** : l'écart avec la colonne « Par rapport à d'autres vidéos » de YouTube. D'après l'aide YouTube, cette zone « typique » compare la vidéo aux **10 dernières vidéos de ta chaîne** de durée proche, pas aux autres chaînes. Un chiffre négatif veut dire que la vidéo tient moins bien que tes vidéos habituelles.

## 1. Tableau

| Vidéo | Durée | Taux de clics | À 30 s | vs similaires (30 s) | À 50 % | vs similaires (50 %) | Fin |
|---|---|---|---|---|---|---|---|
| **L'art de la drague** | 3:16 | **10,0 %** | **69 %** | **+11** | **47 %** | +4 | 26 % |
| **Le piège de la FriendZone** | 5:25 | **8,2 %** | **63 %** | −12 | 27 % | +1 | 16 % |
| Une cliente entre dans mon salon… | 7:28 | 1,7 % | 58 % | −17 | 17 % | **−59** | 8 % |
| Pour entrer dans leur groupe… | 3:10 | 1,9 % | 49 % | −42 | 26 % | −45 | 15 % |
| Pour venger ma meilleure amie… | 3:12 | 1,4 % | 47 % | −34 | 23 % | −66 | 15 % |
| Ma belle-mère m'offre le même cadeau… | 5:56 | 1,4 % | 44 % | −32 | 22 % | **+29** | 13 % |
| J'ai passé toute la journée habillée en papier | 4:05 | 1,4 % | 42 % | −41 | 15 % | −53 | 12 % |
| J'ai humilié la reine du bal… | 7:30 | 1,3 % | 31 % | −55 | 13 % | 0 | 11 % |
| J'ai pris 5 kg à cause de mon idole | 3:18 | 1,9 % | 28 % | −25 | — | — | 3 % |
| Le casier 114… | 3:35 | 1,0 % | 27 % | **−76** | 10 % | −65 | 8 % |
| Le photographe a vu ce que la mariée cachait… | 1:16 | 4,1 % | 25 % | −45 | 21 % | −43 | 11 % |

Pour les 9 histoires de novembre et décembre, la médiane est de **44 % à 30 s**, contre 63 à 69 % pour les deux succès.

## 2. Ce que les courbes disent

1. **Tout se perd dans les 15 premières secondes.** Sur les deux succès, les départs les plus nombreux tombent entre 6 et 16 s. Sur les histoires, la moitié des spectateurs ou plus est déjà partie à 30 s.
   - Il y a deux causes possibles : la vidéo ne tient pas la promesse de la miniature, ou l'intro pose du contexte au lieu d'entrer dans l'action.
   - **Même tes succès sont sous la moyenne à 30 s** (FriendZone : −12). Il y a donc de la marge partout.
2. **Le milieu s'effondre sur les histoires longues.** « Une cliente entre dans mon salon » a la meilleure intro des histoires (58 % à 30 s), mais à la moitié de la vidéo elle est 59 points sous les vidéos comparables.
   - C'est le signe qu'aucune relance ne relance l'intérêt passé les 2 premières minutes, et que 7 min 30, c'est trop long pour cette histoire.
3. **« Ma belle-mère » est la seule histoire qui tient au milieu** (+29 à 50 %). L'intro est faible (44 %), mais une fois entrés, les gens restent. C'est l'histoire qui vaut la peine d'être retravaillée : une meilleure ouverture, une meilleure miniature.
4. **Les vidéos les plus récentes sont les pires** (« 5 kg » : 28 % à 30 s, 12 % à 60 s ; « Casier 114 » : 27 %). La tendance va dans le mauvais sens.
5. **Clic et intro vont ensemble.** Les deux vidéos qui ont plus de 8 % de clics sont aussi celles qui tiennent le mieux à 30 s. Une miniature qui promet un sujet clair attire des gens qui veulent ce sujet, et ils restent.

## 3. Quoi changer, dans l'ordre

1. **Les 15 premières secondes** :
   - ouvrir sur l'image de la miniature, la dire en une phrase, puis promettre ce qu'on va comprendre ;
   - zéro contexte avant 15 s. C'est ce que prévoit le profil `khachelby_long`.
2. **Une relance toutes les 45 à 60 s et un retournement au milieu**, et pas plus de 5 min tant que le milieu ne tient pas.
3. **La miniature et le titre** : un sujet nommé en 2 à 5 mots, un visage, une émotion, l'objet.
4. **Retravailler « Ma belle-mère »** (le milieu tient) et refaire des vidéos dans la veine de « L'art de la drague » (la meilleure courbe de la chaîne).

## 4. Les cibles, et où en est Khachelby

Détail et sources : `recherche-retention-ctr-2026-12-14.md`.

Seuls deux chiffres viennent de YouTube :
- la moitié des vidéos ont un taux de clics entre 2 et 10 % ;
- une intro est « au-dessus de la normale » si 50 % ou plus des spectateurs sont encore là à 30 s.

Les autres seuils sont des estimations, appuyées sur des chiffres d'éditeurs d'outils qui ne publient pas leur méthode.

| Mesure | Minimum | Bon | Viral | Khachelby, histoires (nov.-déc.) | Khachelby, succès |
|---|---|---|---|---|---|
| Taux de clics, vidéo longue | 3 % | 5-7 % | 8-10 % ou plus sur gros volume | **1,0-1,9 %** ❌ | **8,2 % sur 217 k impressions, 10 % sur 26 k** ✅ |
| Encore là à 30 s | 50 % | 60-65 % | 70 % ou plus | **médiane 44 %** ❌ | 63 % et 69 % ✅ |
| % vu, vidéo de 3 à 6 min | 35 % | 45 % | 55 % ou plus | **16-32 %** ❌ | 47 % (drague) ✅ ; 32 % (FriendZone) |
| % vu, vidéo de 6 à 10 min | 25 % | 35-40 % | 50 % ou plus | **17 % et 23 %** ❌ | — |
| Shorts, « continué de regarder » | 65 % | 75-80 % | 85 % ou plus | **médiane 59 %** ❌ | tes 8 meilleurs : 69-82 % |

À retenir :
- Le taux de clics baisse normalement quand les impressions montent : YouTube cite 9 % sur 10 000 impressions et 3,5 % sur 100 000. Garder **8,2 % sur 217 000 impressions**, comme « Le piège de la FriendZone », c'est très fort.
- **Tes histoires longues sont sous le minimum sur chacune des mesures.** Le format sur le couple et la séduction est au niveau « bon » à « viral ».
- Sur les Shorts, passer de 59 % à 75 % de « continué de regarder » correspond chez toi à un passage d'environ 1 800 à 8 100 vues en médiane.
- **Tester et comparer** (Studio, sur ordinateur, fonctionnalités avancées activées, pas pour les Shorts) : jusqu'à 3 miniatures ou 3 titres. Le gagnant est choisi sur le temps de visionnage, pas sur le clic. Utilise-le sur chaque longue.
