# Azylouis (TikTok) — ce que disent les analyses vidIQ (18/12/2026)

Source : export vidIQ fourni par Pulsy le 18/12 (19 vidéos TikTok de @azylouis_ analysées une par
une par l'IA de vidIQ), croisé avec l'export TikTok des vues, likes, commentaires et partages
(relevé du 18/12 à 11 h). Les deux exports restent hors du dépôt. Pas de rétention.

## 1. Les vidéos

19 vidéos, de 50 s à 1 min 44. La plupart durent environ une minute ; quatre dépassent 1 min 20
(la danse du père 1:44, le procès « 4 millions ou la prison » 1:42, le garde du corps 1:27, les roses 1:21).

## 2. Les accroches : c'est le point fort de la chaîne

vidIQ juge l'accroche efficace sur presque toutes les vidéos. Les meilleures suivent le même modèle :
**une confession à la première personne, avec un retournement dans la même phrase.**

- « J'ai pleuré au concert de mon fils. Et il a cru que c'était de fierté. »
- « Le cache-cache a failli me tuer. Et le pire, c'est que j'ai même pas gagné. »
- « J'ai bouché leurs toilettes dès mon premier repas de famille. »
- « Cette cliente a les grains de beauté de ma fille disparue. »
- « L'alerte dit de rentrer chez soi… mais mon chez-moi, c'est un carton. »
- « Il a filmé sa honte pour faire du buzz. Elle a filmé sa vengeance. »

Les accroches jugées plus faibles :
- **Nuit au lycée / la Jeep broyée** : ça démarre sur un dialogue, sans phrase qui dise le sujet ;
  vidIQ conseille un bandeau « Tout le monde pensait que mon frère était mort… ».
- **Le magicien** : une à deux secondes sur un gâteau immobile avant l'action.

## 3. Les reproches qui reviennent

| Reproche | Nombre | Exemples |
|---|---|---|
| Gestes raides, poses qui ne collent pas au texte, bouches robotiques | 9 | danse du père, garde du corps (bisou joué par une pose debout), toilettes, magicien, uniforme, Jeep |
| Peu de bruitages sur les moments clés | 9 | danse (le faux pas), toilettes (ventouse, eau), concert (le couac), cache-cache (explosion), ouragan, tatoueur, nachos |
| Pas de question aux spectateurs à la fin | 6 | danse, garde du corps, concert, ex et maire, procès, plombier |
| Objet clé illisible | 4 | pancarte jaune sans texte (roses), plateau gris au lieu de nachos, ravin invisible sous le tuyau (cache-cache), écran de surveillance gris (Jeep) |
| Mannequins en bois à la place de vrais personnages | 3 | procès (bureau et tribunal), nachos (serveuse), « la gamine est chez toi » (figurant blanc) |
| Une seule voix pour tous les rôles | 1 | « frappe le plus costaud » : vidIQ demande des voix distinctes pour le père, la prof et le géant |
| Fin coupée trop sec | 2 | « frappe le plus costaud », Jeep |

## 4. Erreurs à corriger (ce sont des défauts, pas des goûts)

| Défaut | Vidéo | Origine probable |
|---|---|---|
| **Balises de voix affichées dans les sous-titres** (`</emphasis>` à 0:39, `</slow>` à 0:48) | le père plombier | **Bug CozyClay déjà corrigé** : `stripAudioTags` retire `<…>` et `[…]` des mots depuis le commit `4c941b6e` (10/12, 23 h 11) ; la vidéo a été publiée le 10/12 à 13 h 37. Reste ouvert : les textes à l'écran ne sont pas nettoyés |
| Texte à l'écran ≠ voix (« Montre du président » écrit, « maire » dit) | l'ex et le maire | Overlay écrit à la main |
| Heure du téléphone incohérente (barre 14:20, écran 17:42) | l'ouragan | Overlay de téléphone |
| « Une mère que je connais pas » au lieu de « une policière » | le magicien | Texte de la voix |
| Caméra et trépied visibles dès le début, ce qui évente la chute | « la gamine est chez toi » | Mise en scène (aussi relevé par l'audit des projets) |
| Père et fils trop ressemblants | le bras manquant | Casting |

## 5. Lien avec Khachelby et l'audit des projets

Les mêmes défauts reviennent sur les deux chaînes et dans l'audit
(`docs/notes/audit-projets-2026-12-18.md`) : gestes et visages raides, bruitages absents au bon
moment (et trop forts ailleurs), objet clé illisible, mannequins de blocs, fin coupée sans respiration.
Ils viennent donc du pipeline et des consignes, pas d'une chaîne en particulier.

## 5 bis. Les vues : ce qui a vraiment marché

19 920 vues au total sur 19 vidéos (du 8 au 18/12), médiane 442.

| Vues | Likes | Taux de like | Durée | Vidéo |
|---|---|---|---|---|
| 4 088 | 260 | 6,4 % | 1:42 | Elle a donné son rein : il l'a remerciée avec un licenciement |
| 3 209 | 129 | 4,0 % | 0:54 | Son père le force à frapper le plus costaud |
| 3 168 | 169 | 5,3 % | 0:58 | Elle pleure au concert de son fils… mais pas pour la raison qu'il imagine |
| 1 875 | 90 | 4,8 % | 0:57 | Le policier infiltré à l'anniversaire |
| 1 380 | 88 | 6,4 % | 0:55 | Elle est venue en uniforme, j'ai voulu disparaître |
| 950 | 77 | **8,1 %** | 1:06 | Les grains de beauté de sa fille disparue |
| 729 | 41 | 5,6 % | 1:00 | La serveuse et le faux pourboire |
| 620 | 47 | 7,6 % | 0:50 | Les toilettes bouchées chez la belle-famille |
| 605 | 42 | 6,9 % | 0:52 | Il choisit Fortnite à la place de son bébé |
| 399 à 442 | — | — | — | Le bras manquant, le père plombier, les trois messages, le scout |
| 232 à 323 | — | 2,4 à 5,6 % | — | Le garde du corps, les roses, le cache-cache, la danse du père, l'ouragan, l'ex et la montre |

Ce que ça montre :
- **Le sujet compte plus que la durée.** La vidéo la plus vue dure 1:42 (le rein), alors que trois
  des quatre plus longues sont en bas du classement (danse 1:44, garde du corps 1:27, roses 1:21).
- **Ce qui marche : une injustice ou une honte en famille ou au travail, avec un enjeu moral
  clair.** Le rein et le licenciement, le père qui pousse à la violence, la mère au concert, la mère
  en uniforme. Ce sont aussi des sujets « adulte » plus que « lycée ».
- **Ce qui ne marche pas : l'aventure et la survie** (ouragan 246 vues, cache-cache 266), **la
  romance de lycée** (garde du corps 323, roses 279) et **l'intrigue compliquée** (l'ex et la montre
  232). Le père qui danse fait aussi partie du bas du classement (266).
- **Une bonne accroche selon vidIQ ne garantit rien.** Le cache-cache avait une accroche jugée
  excellente et fait partie des moins vues. vidIQ juge la forme ; le choix du sujet décide d'abord.
- **Les titres qui marchent disent l'injustice en une ligne** (« Elle a donné son rein : il l'a
  remerciée avec un licenciement »). Ceux du bas sont longs, sur deux ou trois lignes de description.
- **Taux de like élevé mais peu de vues** pour les grains de beauté (8,1 %) et les toilettes
  (7,6 %) : les gens qui les voient aiment, mais TikTok les a peu poussées. Elles valent une
  deuxième chance (nouveau titre, nouvelle accroche, ou autre heure de publication).
- Presque aucun commentaire (6 au total) : la question finale proposée plus bas manque vraiment.

## 6. Ce que je propose

1. **Balises dans les sous-titres** : déjà corrigé le 10/12 au soir ; il reste à nettoyer de la
   même façon les textes à l'écran (voir `docs/notes/ce-qu-il-faut-changer-ecriture-et-cozyclay-2026-12-18.md`).
2. **Garder le modèle d'accroche** « confession + retournement dans la même phrase », et toujours
   l'écrire dans les deux premières secondes, même quand la scène commence sur un dialogue.
3. **Choisir d'abord le sujet** : injustice ou honte en famille ou au travail, enjeu moral clair,
   que le spectateur peut juger (« et toi, tu aurais fait quoi ? »). Laisser de côté la survie,
   l'aventure et la romance de lycée.
3 bis. **Viser 45 à 60 s**, sauf pour une histoire à fort enjeu, qui peut aller plus loin (le rein
   tient 1:42).
3 ter. **Titre en une ligne** qui dit l'injustice, sans description en dessous.
4. **Plusieurs voix pour les répliques jouées** (le format « drame joué » déjà prévu), au lieu d'une
   narratrice qui fait tout.
5. **Une question courte à la fin** (« Et toi, tu aurais dit la vérité ? »), après une seconde de
   respiration.
6. **Relire les textes à l'écran contre la voix** avant le rendu : nom, objet, heure.

## 7. Limites

- Pas de rétention : on ne sait pas à quelle seconde les gens décrochent.
- 19 vidéos, c'est peu : les tendances ci-dessus sont des indices, pas des certitudes. Les vidéos
  publiées le 17 et le 18/12 ont eu moins de temps pour monter.
- Les analyses sont écrites par l'IA de vidIQ : ce sont des avis, pas des mesures.
- Durées relevées dans les analyses vidIQ ; trois manquent (le bras manquant, l'ouragan, l'ex).
