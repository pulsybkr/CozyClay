# Ce qu'il faut changer : écriture, usage de CozyClay et code (18/12/2026)

Sources : l'audit des 46 projets (`docs/notes/audit-projets-2026-12-18.md`), les fiches vidIQ de
Khachelby et d'Azylouis (`docs/contenu-chaines-2026-12-14/`), les vues TikTok du 18/12, et une
lecture du code (sans test lancé, ni reproduction sur un épisode réel).

Deux précautions :
- **Écriture** : les règles posées le 17/12 (grille sujets et hooks d'Azylouis, style « on l'a jugé
  trop vite », méthode micro-drama, appel à réagir au milieu, Shorts de 17 à 27 s) ne sont pas
  encore jugeables : seules deux vidéos les appliquent (le gâteau, les lunettes). Je ne liste
  ci-dessous que **ce qui n'était pas encore noté**.
- **CozyClay** : les épisodes audités vont du 12 au 18/12, le dernier correctif de code date du
  16/12 à 21 h 34. Chaque problème est classé : **corrigé** (vu seulement sur des épisodes
  antérieurs au correctif), **ouvert** (revient sur les épisodes des 17-18/12 ou confirmé dans le
  code), **à vérifier**. Hypothèse : la machine Linux tourne avec le code à jour de la branche.

## 1. Écriture : les points nouveaux

1. **Écrire pour ce que CozyClay sait montrer.** L'objet de la révélation doit être gros et simple
   à l'image, ou passer par un écran ou un papier avec du texte (CozyClay les fait bien). Les petits
   objets ratent : la bague de l'alliance (trois agents n'ont pas réussi un anneau fin), les lunettes
   de kh-lunettes (invisibles), le rein de rein-patron (jamais montré), la pancarte des roses (sans
   texte), la carte d'invitation (plateau gris). Avant de garder une histoire : « l'objet clé
   existe-t-il dans la bibliothèque, ou peut-on le remplacer par un écran ou un papier ? »
2. **Une fiche d'identité par vidéo** : prénoms, objets, lieux, heures, écrits une fois et repris à
   l'identique par la voix, les sous-titres et les textes à l'écran. Erreurs relevées : « Brock »
   écrit et « Vincent » dit (maillot), « président » écrit et « maire » dit (l'ex), « boîte de
   céréales » dite et brique de lait montrée (Switch), 14:20 et 17:42 sur le même téléphone
   (ouragan), « une mère que je connais pas » au lieu de « une policière » (magicien).
3. **Deux décors et trois personnages parlants au plus** pour un Short de 25 s. La copie a trois
   décors (`classe`, `classe_soir`, `classe_3sem`) : trois fois les contrôles, les cadrages et les
   refus. Un changement de moment peut passer par la lumière ou un carton, pas par un nouveau décor.
4. **Ne pas couper sur la dernière syllabe.** vidIQ le reproche sur 5 vidéos Khachelby et 2
   d'Azylouis. Ce n'est pas la « coupe nette » de la méthode micro-drama (l'histoire s'arrête sur
   une question) : c'est garder environ une seconde de plan sur le visage après la dernière phrase.
   À écrire dans le texte comme un silence final.
5. **Légende TikTok en une ligne qui dit l'injustice**, sans description en dessous. Le haut du
   classement : « Elle a donné son rein : il l'a remerciée avec un licenciement ». Le bas : deux ou
   trois lignes de résumé.
6. **Durée sur TikTok** : 45 à 60 s par défaut, mais une histoire à fort enjeu peut durer plus (le
   rein, 1:42, est la plus vue). Sur YouTube Shorts, la règle des 17 à 27 s tient (aucun Short à plus
   de 25 000 vues ne dépasse 30 s).
7. **Deuxième chance** pour les vidéos qui plaisent mais n'ont pas été poussées : grains de beauté
   (8,1 % de likes, 950 vues) et toilettes (7,6 %, 620 vues). Nouvelle légende, nouvelle accroche,
   autre heure de publication.
8. **Deux pistes de sujets** : une série « tu fais quoi ? » de prévention en histoire jouée (l'AVC
   fait 29 000 vues, 16 fois la moyenne de la chaîne, et ce format perce ailleurs : 250 000 à
   1,4 million de vues), et les cadeaux de Noël échangés, à publier avant le 25.
9. **Question finale** : vidIQ la demande à la fin. Ta règle du 17/12 la met au milieu, dans
   l'histoire. Je propose de garder ta règle et d'ajouter seulement le commentaire épinglé, déjà
   prévu dans les fiches Khachelby.

## 2. CozyClay : ce qui est déjà corrigé

| Problème | Correctif | Pourquoi on le voit encore dans les retours |
|---|---|---|
| Balises de voix (`</emphasis>`, `</slow>`) dans les sous-titres | `4c941b6e`, 10/12 23 h 11 : `stripAudioTags` retire `<…>` et `[…]` des mots | La vidéo du père plombier a été publiée le 10/12 à 13 h 37, avant le correctif. Reste ouvert : les textes à l'écran (overlays) ne sont pas nettoyés |
| Une seule voix pour tous les rôles | mode dialogue, `a3409968`, 16/12 21 h 34 | « Frappe le plus costaud » date du 13/12. Les six vidéos Khachelby sont faites en dialogue |
| Gros plan sur un bloc brut sans modèle | `69fdf1f4`, 13/12 : c'est une correction bloquante | Épisodes du 12/12. Les objets importés mais illisibles restent un problème d'écriture et de choix d'objet |
| Images perdues au montage, coupes décalées | `1e08e135` (11/12), `c7e522f4` (13/12) | Plus vu depuis |
| `video_mixcheck` refusait sans dire quoi baisser | `47ca0a22`, 10/12 : il nomme les sons fautifs et propose des gains | Le refus au premier passage, lui, reste ouvert (voir 3.3) |

**À vérifier** : la barrière avant rendu (`CHECKS_OPEN`, 13/12) existe, mais 11 épisodes des 15-16/12
ont fini le montage avec des corrections ouvertes. Soit les agents ont utilisé `skipChecks`, soit la
barrière ne couvre pas leur cas. À lire dans leur journal avant de corriger quoi que ce soit.

## 3. CozyClay : ce qui reste ouvert, et la correction proposée

Classement par gain et par effort. « Bug » = comportement faux, dans le cadre du gel du pipeline.
« Amélioration » = à décider par Pulsy.

| # | Problème (preuve) | Cause dans le code | Correction proposée | Taille | Type |
|---|---|---|---|---|---|
| 3.1 | **`video_animate_shot` refuse, l'agent réessaie à l'identique** : 509 échecs sur 647 ; encore sur kh-gateau (12 sur 74), kh-lunettes, kh-alliance (18/12) | `bin/video-studio/motion-gate.mjs` : seuils 50 mm (`inside`), 150 mm (`hand`), 45° (`hinge`). Le message donne l'objet et la profondeur, mais aucune direction ni distance pour `inside`. Rien ne repère une spec renvoyée à l'identique. Un objet sans `parts` (primitive, mesh mal lu) est mesuré comme une seule boîte : une chaise importée fait croire à 25 cm de pénétration d'un personnage assis. Le siège n'est exclu qu'avec `sit {on:id}` | (a) refuser une spec identique à la précédente refusée, avec « change ceci » ; (b) donner une direction et une distance pour `inside` ; (c) conseiller `sit {on:id}` d'après la posture, pas d'après le nom de l'objet | ~12 + ~20 + ~10 lignes | (a) et (b) améliorations à fort gain ; (c) bug |
| 3.2 | **Attente du rendu en rafale** : 3 à 17 appels de `video_job_status` de suite, sur tous les épisodes | Pas d'attente côté serveur, ni durée restante ; le texte dit juste « about every 30 s » | `waitS` (le serveur attend jusqu'à N s) et `retryAfterS` dans la réponse | ~30 lignes | amélioration (forte économie de jetons) |
| 3.3 | **Mixage refusé au premier passage** : 37 épisodes sur 46, encore le 18/12 | Gains par défaut 0,18 pour les sons ponctuels, 0,06 pour les nappes et la musique ; atténuation sous la voix de 3 dB pour les sons ponctuels, alors que le contrôle exige 3 dB de marge : le premier mixage est pile à la limite (déduit des constantes, pas mesuré) | Baisser le gain par défaut des sons ponctuels, ou passer leur atténuation à 6 dB | ~3 lignes | bug |
| 3.4 | **Le storyboard n'envoie que la page 1** : fins jamais vues sur 6 épisodes | `bin/video-studio/board.mjs` : `PAGE_TILES = 40`, seule la page 1 est jointe | Paramètre `page`, et « page 1/N » dans la réponse | ~10 lignes | bug |
| 3.5 | **`video_plan` efface les cadrages ; on ne peut pas relire les pages graphiques** : bloqué la copie (S7, S14, S15) | `video_plan` réécrit `timeline.json` (le verrou de cadrage et le `planPatch` sont perdus). Le storyboard écrit « GRAPHIQUE · page » sans le texte | Écrire le texte de l'overlay sur la vignette du storyboard | ~15 lignes | amélioration |
| 3.6 | **Écran vide ; consigne en anglais affichée à l'écran** : 4 épisodes et 2 épisodes (dont un du 16/12) | Aucune validation des overlays : un écran sans texte lisible passe, et tous les champs lisibles sont affichés tels quels. `CHECKS_OPEN` ne regarde pas les overlays | Refuser un écran sans texte lisible, et repérer un texte d'écran qui ressemble à une consigne (anglais, impératif) | ~8 + ~10 lignes | bug |
| 3.7 | **Figurants en mannequins de blocs au rendu** : rein-patron (15/12, après la barrière), 2 autres | Non signalés par la barrière ; les personnages sans peau ne figurent que dans la réponse de `video_cast {apply}` | Les ajouter à `CHECKS_OPEN` (contournable par `skipChecks` avec raison) | ~25 lignes | bug |
| 3.8 | **Personnage sans haut** : manque-pas, pi-savant-bxt5zvsqfgw (15/12) | Probable : `bin/video-studio/cast.mjs` envoie la tenue au service VRoid sans vérifier qu'il y a un haut ou une robe (à confirmer dans `cast/cast.json` de ces deux épisodes) | Refuser une tenue sans haut ni robe | ~6 lignes | bug |
| 3.9 | **Ordre `video_plan` / `video_cast`** : 5 à 7 épisodes | `video_plan` enregistre ses champs puis échoue (overlay trop court) sans écrire de timeline ; `video_cast` répond alors « Timeline missing » | Message qui dit quoi raccourcir ou allonger, et `planned: false` dans la réponse | ~6 lignes | amélioration |
| 3.10 | **Journal du master vide** (« sans construction ») : tous les épisodes | Non trouvé. Pistes : un autre `rootDir`, ou le journal qui avale une erreur quand `episode.json` manque | Regarder `episodes/<slug>/log/` d'un épisode réel avant de toucher au code | — | à vérifier |
| 3.11 | **Coiffure ou tenue qui change** en cours de vidéo : 4 épisodes | Non cherché | Comparer `cast/cast.json` et les décors d'un épisode touché | — | à vérifier |
| 3.12 | **Visages et gestes figés** : le reproche le plus fréquent de vidIQ (16 vidéos sur 36) | Moteur d'animation | Hors gel | — | décision de Pulsy |

## 4. Consignes aux agents (manuel et skill, sans toucher au moteur)

Toute consigne doit exister côté MCP (`video_manual` et le skill), puisque les vidéos sont faites
par des agents (agy, Claude Code, Codex).

1. **Après un refus `inside`** : déplacer le personnage d'au moins la profondeur annoncée plus
   10 cm, à l'opposé de l'objet, ou retirer l'objet de la scène passée à `video_animate_shot`.
   Jamais trois fois la même spec. L'agent de la copie a réussi tous ses clips en passant **une
   scène réduite par plan** (positions de départ du plan, seulement les objets utiles) : à mettre
   dans le manuel.
2. **Pour asseoir quelqu'un** : `sit {on:id}` ; si l'objet importé refuse encore, un simple bloc à
   44 cm de haut (astuce de la copie).
3. **Ne jamais relancer `video_plan` après des `video_frame_shot`** sans refaire les cadrages
   ensuite.
4. **`video_cast` avant tout**, et aucun rendu tant qu'un figurant est en blocs.
5. **Objet clé** : un gros plan lisible au moins une fois ; texte et voix nomment la même chose.
6. **Sons** : deux ou trois gestes qui comptent, au gain proposé par `video_mixcheck` dès le premier
   passage.

## 5. Ce que je propose de faire, dans l'ordre

1. **Bugs, dans le cadre du gel** : 3.3 (mixage), 3.4 (pages du storyboard), 3.6 (écran vide et
   consigne affichée), 3.7 (mannequins), 3.8 (tenue sans haut), 3.1 (c) (conseil pour s'asseoir).
   Environ 60 lignes en tout, chacune avec son test.
2. **Consignes du manuel** (section 4) : texte seulement, aucun risque.
3. **À décider par Pulsy** (améliorations) : 3.1 (a) et (b) et 3.2, qui donnent le plus gros gain
   de temps et de jetons ; puis 3.5 et 3.9.
4. **À vérifier avant de coder** : la barrière contournée (section 2), 3.10, 3.11.

## 6. Limites

- La partie code vient d'une lecture du code (seuils, constantes, absence de validation, vérifiés
  à la main pour 3.1, 3.2, 3.3, 3.4 et pour les balises) ; rien n'a été testé ni reproduit.
- Les tailles en lignes sont des estimations.
- Les visages figés et les plans fades ne sont pas traités ici : le premier touche au moteur, le
  second est déjà signalé par le master (`colorWarning`) et dépend surtout de la lumière choisie par
  l'agent.
