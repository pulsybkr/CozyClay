# Audit des projets récents — 18/12/2026

Périmètre : les 47 épisodes donnés par Pulsy (du week-end du 13/12 au 18/12). 46 audités en entier ;
kh-copie est encore en correction (jamais rendu, pas audité).
Méthode : quatre agents en lecture seule, chacun sur 11 ou 12 épisodes, avec `video_journal`,
`video_job_status` et `video_storyboard` (planche des plans). Aucune vidéo n'a été regardée en entier :
le jugement visuel repose sur les planches, et souvent sur la page 1 seulement (voir « Limites »).

## 1. Chiffres d'ensemble

| Mesure | Valeur |
|---|---|
| Appels d'outils | 8 454 |
| Échecs | 647 (7,7 %) |
| dont `video_animate_shot` | **509 échecs, dans 44 épisodes sur 46** (79 % de tous les échecs) |
| `video_mixcheck` refusé au premier passage | 37 épisodes sur 46 (`mix_masking`) |
| `video_plan` en échec | 39 fois, dans 23 épisodes |
| Vidéos masterisées mais pas finies (corrections ouvertes) | 11 (+ kh-alliance, arrêtée exprès avant le rendu) |
| Épisodes avec des plans fades (`colorWarning`) | environ 25 |
| Temps passé dans les outils | médiane 21 min par épisode, max 1 h 40 |
| Durées des vidéos | 17 s à 4 min 13 ; 33 épisodes sur 46 dépassent 30 s |

**Ce qui ralentit vraiment, ce n'est pas le temps des outils** (20 h au total pour 46 épisodes),
mais les essais répétés : mêmes paramètres relancés 4 à 10 fois sur `video_animate_shot`, et
`video_job_status` rappelé 3 à 17 fois de suite en attendant un rendu.
Les « temps morts » de 40 à 146 h relevés par les agents sont surtout le temps écoulé entre la fin
de la séance et l'audit : ils ne mesurent pas une lenteur.

## 2. Ce qui bloque ou fait perdre du temps (par fréquence)

### 2.1 `video_animate_shot` refuse, et l'agent réessaie à l'identique — 44 épisodes
- Refus le plus courant : `inside` (le personnage est placé dans un objet du décor) ; aussi `hand`,
  `hinge`, et 6 fois `rejected / engine error` (motion non compilée).
- Séries de 6 à 10 refus de suite **avec les mêmes paramètres** : agy-8rmircljh30 (19 refus),
  ep-7676994687076486430 (19, dont 10 d'affilée), lea-porte-long (50 sur 168 appels),
  pi-savant-khachelby-8b8e7caf9983 (23 sur 53), sonnet-7681525011458428190 (21 sur 54).
- Aucune vidéo n'a été bloquée pour de bon, mais c'est la première perte de temps et de jetons.
- Piste : le message de refus doit dire quoi changer (déplacer le personnage de combien, ou
  dans quel sens) et la consigne MCP doit interdire un troisième essai identique.

### 2.2 `video_mixcheck` : les bruitages couvrent la voix — 37 épisodes
- Premier passage refusé (`mix_masking`), de 0,2 à 7,7 dB au-dessus de la marge.
  Ex. : ep-7681495656648756511 (+6,8 dB, 15 passages), ep-koiazzgg80m (39 passages).
- Toujours corrigé au deuxième passage. C'est un aller-retour systématique, pas un blocage.
- Paradoxe avec vidIQ, qui reproche le **manque** de bruitages : quand il y en a, ils sont trop
  forts, et ils manquent sur les gestes qui comptent (ciseaux, porte, notification).

### 2.3 Attente du rendu en boucle — presque tous les épisodes
- `video_job_status` appelé 3 à 17 fois de suite (sonnet-7689281963873570061 : 17 ;
  ep-7710406751769611551 : 17). L'agent ne sait pas combien de temps attendre.

### 2.4 Erreurs d'ordre des étapes — 5 à 7 épisodes
- `video_cast` : « Timeline missing, run video_plan first » ; `video_plan` : durée d'overlay
  trop courte pour le nombre de mots. Ex. : ep-7681495656648756511, ep-7676994687076486430.

### 2.5 Journal du master « sans construction » — tous les épisodes rendus
- `timing.incomplete` partout : le master travaille dans une copie temporaire, son travail n'est
  pas journalisé. Conséquence : on ne sait ni combien de temps prend le montage, ni qui a
  construit l'épisode (agent, surface).

## 3. Ce qui est mal fait à l'image

### Bugs probables (à corriger malgré le gel du pipeline)
| Défaut | Épisodes |
|---|---|
| Personnage **sans haut** sur de nombreux plans | manque-pas (jupe noire, au moins 6 plans) ; pi-savant-bxt5zvsqfgw (fils torse nu tout l'épisode) |
| **Texte de consigne en anglais** affiché à la place du texte parlé (S1) | sonnet-7674101527392341279, vid-7690461049392319774 |
| Overlay `screen` affiché **sans image** (écran vide) | ep-7703753163030940942 et sa v2, ep-koiazzgg80m, ep-7691901635886468383 |
| Figurants en **mannequins de blocs blancs** (`video_cast` sauté ou incomplet) | rein-patron, sonnet-7682448240364621086, agy-7684669988229205262 |
| **Lunettes de soleil** sur des personnages qui ne devraient pas en avoir | ep-koiazzgg80m (vigile), première version de kh-copie (prof) |
| **Coiffure ou tenue qui change** en cours de vidéo | ep-7681409442239515935, ep-7681495656648756511, ep-7689003328147066143, ep-7717903549572631822 |
| Sous-titre ≠ voix (« Brock » écrit, « Vincent » dit) | vidéo du maillot (Zy-SqZ5idYg, relevé par vidIQ) |
| `video_job_status` renvoie un vieux master après un nouveau travail | grains-de-beaute (à vérifier) |

### Problèmes de contenu (consignes du skill, pas le pipeline)
- **Objet clé illisible ou absent** — environ 15 épisodes. Les lunettes de kh-lunettes ne se voient
  nulle part ; l'écran du portable de pi-savant-khachelby est toujours noir ; la carte
  d'invitation-lucas est un plateau gris ; le rein de rein-patron n'est jamais montré ; les bols de
  sonnet-5iykhzhawmw sont des disques ; la balance d'ep-koiazzgg80m est un pavé blanc ; l'avatar
  d'ep-kt0zud_ug4i n'apparaît jamais.
- **Plans vides ou abstraits** : plans pleins d'orange, de mur, de ciel ou de feuille blanche ;
  gobelet ou horloge à une échelle géante (sonnet-7681525011458428190, sonnet-7682448240364621086).
- **Accroche qui ne dit pas le sujet sans le son** : écran vide, décor ou gâteau seul
  (agy-8rmircljh30, ep-7678559454081633567, ep-koiazzgg80m).
- **Plans fades** : environ 25 épisodes ; le pire est ep-7703753163030940942 (18 plans), puis
  lea-porte-long (14) et ep-7681409442239515935 (11, image grise).
- **Vidéos trop longues pour le format** : 33 sur 46 dépassent 30 s, et quatre dépassent 2 min 50
  (lea-porte-long 4 min 13, ep-koiazzgg80m 3 min 18, ep-7703753163030940942 et sa v2 2 min 54).
  Les Shorts de Khachelby qui marchent font 18 à 30 s.

## 4. Classement

**Les plus réussis** : ep-z8nvytvrw5c (17 s, le fauteuil vide raconte l'histoire),
ep-7716596844691836173 et sa copie v1-vivant-7716 (46 s, propre), sonnet-nbwviqbuede (27 s, aucun
avertissement), ep-7660002773689224478 (variée et colorée), kh-gateau (29 s, une seule étiquette
illisible et un plan fade en S9).

**Les plus ratés** (gravité 4 sur 5) : lea-porte-long (253 s, 57 échecs, 14 plans fades, non fini),
manque-pas (personnage sans haut), pi-savant-bxt5zvsqfgw (enfant torse nu, 8 corrections ouvertes),
sonnet-5iykhzhawmw (11 corrections ouvertes), sonnet-7684669988229205262 (82 s, 38 corrections),
sonnet-7681525011458428190 (72 s, 33 corrections), sonnet-7682448240364621086 (caissier en blocs).

Constat : les épisodes « sonnet-* » ont presque tous fini avec des
corrections ouvertes (8 sur 9). Les épisodes « ep-* » et « kh-* » finissent mieux.

## 5. Ce que je propose, dans l'ordre

1. **Bug d'habillage sans haut** (manque-pas, pi-savant-bxt5zvsqfgw) : chercher la cause, c'est le
   défaut le plus visible et le plus gênant pour une publication.
2. **Texte anglais affiché en S1** : bug de texte à l'écran, facile à repérer et à corriger.
3. **Refus d'`video_animate_shot`** : message qui dit quoi changer, et consigne MCP « jamais trois
   fois les mêmes paramètres ». C'est le plus gros gain de temps.
4. **Overlay `screen` sans image** et **figurants en blocs** : les ajouter au contrôle avant rendu
   (`CHECKS_OPEN`). C'est une amélioration : à décider par Pulsy, vu le gel du pipeline.
5. **Côté contenu (skill et prompts)** : objet clé montré en gros plan au moins une fois, accroche
   lisible sans le son, durée visée de 20 à 30 s, bruitages sur les deux ou trois gestes qui comptent,
   une seconde de respiration à la fin. Ces points recoupent ceux de vidIQ
   (`docs/contenu-chaines-2026-12-14/khachelby-vidiq-retention-2026-12-18.md`).

Les points 1 et 2 sont des bugs : ils restent dans le cadre du gel. Les points 3 et 4 touchent au
pipeline : c'est à Pulsy de dire s'ils passent comme exceptions.

## 6. Limites
- Les planches de storyboard n'attachent que la page 1 : pour lea-porte-long, rein-patron,
  ep-koiazzgg80m, ep-7703753163030940942 (et v2) et sonnet-7684669988229205262, la fin n'a pas été vue.
- Les cartes « graphique » (texte à l'écran) sont vides sur les planches : non vérifiées.
- Qui a construit chaque épisode (agy, Claude Code, Codex) : le journal ne le dit pas ; seuls les
  préfixes des slugs le suggèrent.
- La couleur finale d'ep-koiazzgg80m n'est pas mesurée ; le contrôle visuel final de
  vid-7690461049392319774 a échoué (`no_stills`).
- Les comptes viennent des rapports des agents ; je n'ai pas revérifié chaque épisode à la main.
