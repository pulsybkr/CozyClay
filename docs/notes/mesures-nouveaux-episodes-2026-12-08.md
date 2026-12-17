# Les deux épisodes faits avec la nouvelle version — ce que disent leurs données

**Palier** P0 (lecture seule, aucun code modifié). Date : 2026-12-08.
Source : `episodes/cozyclay-deux-episodes-sans-medias.zip`, extrait dans le dossier temporaire. Pas de média : **je n'ai vu aucune image ni entendu aucun son**. Tout vient des fichiers de données (plan, projet 3D, son, contrôles, rapports).

| Épisode | Durée | Fait par | Plans | Décors |
|---|---|---|---|---|
| `nr8ztv7qdv8` — « Le souhait de Seth dans Hollow Knight » | 32 s | le réalisateur | 9 | 3 |
| `ep-7670745188280601886` | 104 s | sans le réalisateur | 49 | 3 |

## 1. Verdict

- **Le son est réglé** sur les deux épisodes : musique présente, bruitages nombreux et bas, contrôle de mixage propre.
- **Les réglages de lumière suivent la règle claire** sur les six décors, et aucun plan contrôlé n'a été mesuré trop sombre.
- **La caméra de `ep-767` bouge nettement plus** que dans tes anciens épisodes.
- **`nr8` garde trois défauts** : deux plans prévus en mouvement restent fixes à l'image, les trois décors sont jugés nus, et le rythme est lent. Le premier vient d'un trou dans ma correction d'hier.

## 2. Comparaison avec avant

`kwo` = dernière vidéo du réalisateur avant les corrections. `fbi` = une de tes vidéos faites à la main.

| Mesure | `kwo` (avant) | `nr8` (réalisateur) | `fbi` (avant, main) | `ep-767` |
|---|---|---|---|---|
| Musique | non | oui, gain 0,06 | oui | oui, gain 0,065 |
| Bruitages par minute | 4 à 8 au total | 18,7 | 17 à 19 | 19 |
| Gain des bruitages | 0,7 à 1 | 0,10 à 0,14 | 0,03 à 0,22 | 0,05 à 0,15 |
| Passages où un bruit couvre la voix | 16 | **0** | — | **0** |
| Volume final | — | −14,05 LUFS | — | −14,02 LUFS |
| `exposure` / `ambient` des décors | — | 1,3–1,4 / 0,8–0,9 | — | 1,3–1,38 / 0,72–0,85 |
| Plans prévus en mouvement mais fixes dans le projet | 7 sur 16 | 5 sur 8 | 0 sur 32 | 3 sur 47 |
| … dont rattrapés au rendu | 0 | **3** | — | 0 (les 3 sont restés fixes) |
| Vitesse médiane de la caméra | 0,05 m/s | 0,02 m/s | 0,18 m/s | **0,31 m/s** |
| Coupes par minute | — | 16,8 | — | 28,2 |
| Plan le plus long | — | 7,5 s | — | 3,3 s |
| Particules prévues / émetteurs posés | prévues / 0 | 1 / 1 | 10 / 0 | 11 / 11 |
| Temps de fabrication | 138 min pour 61 s | 45 min pour 32 s | — | inconnu |

Autres preuves que la nouvelle version a tourné sur `nr8` : le projet porte le nom de son épisode, un `.bak` existe, le rapport `out/director-report.md` est écrit, le master ne signale aucun problème de mixage.

## 3. Ce qui ne va pas encore

### 3.1 `nr8` : deux plans restent fixes à l'image — trou dans ma correction 🔴

Cinq plans de `nr8` sont sur une caméra « rail ». Trois de ces rails ne font que quelques centimètres :

| Plan | Prévu | Durée | Trajet du rail |
|---|---|---|---|
| S3 (plan large) | `push` | 4,5 s | 7 cm |
| S6 (gros plan) | `creep` | 2,6 s | 1 cm |
| S2 | `creep` | 2,7 s | 12 cm |

La fonction qui redonne un mouvement perdu ignore toute caméra sur rail, même immobile. Elle a bien rattrapé S4, S5 et S9 ; S3 et S6 sont restés fixes dans le clip final. Un plan large fixe de 4,5 s, c'est exactement ce que tu décris comme « pas assez dynamique ».

C'est l'agent qui pose ces rails dans le Studio. Je n'ai pas établi pourquoi il choisit un rail aussi court.

### 3.2 `nr8` : les trois décors jugés « nus », et laissés tels quels 🔴

Le rapport du réalisateur liste 6 plans « nus » (« vide » de 71 à 97 %) sur les 3 décors. Chaque décor n'a eu droit qu'à un tour de correction, puis le défaut est parti en note. Trois causes possibles, que les données ne départagent pas :

1. **Les décors sont vraiment pauvres là où la caméra regarde.** Ils ont pourtant 19 à 28 objets, dont 6 à 11 venus de la bibliothèque.
2. **Le contrôle juge des plans trop serrés.** Il prend les 2 plans les plus larges du décor. Dans la chambre, ce sont un plan moyen et un plan rapproché (S2) : un visage devant un mur sera toujours jugé « vide à 97 % », et aucun meuble n'y change rien. Le tour de correction est gaspillé.
3. **Le juge est devenu plus sévère à cause de mon changement d'hier.** J'ai changé la description des personnages donnée au juge (figures anime au lieu de mannequins). Avant : 7 images sur 25 jugées nues dans tes anciens contrôles. Maintenant : 6 sur 6. L'échantillon est trop petit pour conclure, mais le soupçon est sérieux.

### 3.3 Rythme de `nr8` 🟠

16,8 coupes par minute, trois plans de plus de 4 s (jusqu'à 7,5 s), voix à 4,1 mots par seconde. Les alertes de rythme existent (3 dans le rapport de master) mais ne bloquent rien. C'est le lot H, pas encore fait. `ep-767`, lui, est bien rythmé (28 coupes par minute, aucun plan au-dessus de 3,3 s) mais la voix y est encore plus dense : 4,8 mots par seconde.

### 3.4 `ep-767` : aucun contrôle d'image 🟠

Pas de dossier `out/checks` : ni la luminosité ni le cadrage n'ont été contrôlés sur cet épisode. Soit il a été fait avant l'arrivée de `video_check_shots` côté MCP, soit l'agent ne l'a pas appelé. Rien ne l'y oblige hors du réalisateur.

### 3.5 Rien ne mesure une image trop claire 🟡

Le contrôle ne connaît que « trop sombre ». Le décor « sanctuaire » de `nr8` cumule `exposure` 1,4, `ambient` 0,9 et trois lampes d'intensité 10 à 15 (2 à 4 dans les autres décors). Je ne peux pas dire si l'image est brûlée ; à regarder.

### 3.6 Plans passés malgré un doute du juge 🟡

Dans `nr8`, le juge classe S5, S9 et S2 « personnage vu de dos » (confiance 52 à 71 %) sans qu'aucune correction soit demandée. À vérifier sur les images : soit le juge se trompe sur les figures anime, soit le seuil laisse passer de vrais défauts.

### 3.7 Déjà connus, confirmés par l'agent lui-même

Notes « non réalisé » du rapport : doigts non articulés, ouverture de la paume et pointage de l'index impossibles. C'est le lot K (corps).

## 4. Temps de fabrication

`nr8` : 45 min pour 32 s, soit 1,4 min par seconde de vidéo. `kwo` : 2,3 min par seconde. C'est mieux, sur un seul exemple, et sans savoir quelle étape prend le temps : le chronométrage par étape (lot J) n'existe toujours pas.

## 5. Ce que je propose

Un petit lot de rattrapage avant le bloc 3, entièrement vérifiable par tests :

| # | Correction | Effet attendu |
|---|---|---|
| 1 | Un rail de moins de 10 cm compte comme une caméra fixe : le mouvement prévu lui est redonné au rendu | plus de plan prévu en mouvement qui reste fixe |
| 2 | Le contrôle « décor nu » ne juge que des plans larges ou moyens-larges ; sans plan de ce type, il le dit au lieu de signaler un faux défaut | le tour de correction sert à quelque chose |
| 3 | Un seuil « trop clair » à côté du seuil « trop sombre » | une image brûlée est signalée |
| 4 | 2 tours de correction pour le décor (1 aujourd'hui) | décors moins nus, au prix d'un tour de plus par décor |

Et une vérification que toi seul peux lancer, parce qu'il faut les images et la clé du juge : repasser les 6 images de décor de `nr8` au juge avec l'ancienne description et la nouvelle. Si l'ancienne donne des « vide » nettement plus bas, je reviens à l'ancienne pour le contrôle de décor.

Ensuite le bloc 3 (rythme), qui est ce que `nr8` montre le plus clairement.

## 6. Ce que tu peux regarder tout de suite sur les vidéos

- `nr8`, plans S3 et S6 : la caméra bouge-t-elle ?
- `nr8`, décor « sanctuaire » (S1, S7, S9) : image brûlée ou correcte ?
- `nr8`, S5, S9, S2 : le personnage est-il vraiment de dos ?
- `nr8`, S2 et S8 (chambre) : le fond est-il vide ?
- `ep-767` : la caméra est-elle trop agitée maintenant (0,31 m/s en médiane) ?
- Les deux : entend-on la musique et les bruitages sous la voix, sans effet de pompage ?

## Fin de tâche

**Palier** P0 · **Fait** ce fichier ; aucun code modifié. Les épisodes sont extraits dans `(dossier temporaire)/nouveaux-episodes` (dossier temporaire), pas dans `episodes/`.
**Validation** : mesures par deux scripts écrits pour l'occasion, appliqués aux 2 nouveaux épisodes et à 4 anciens (`kwo`, `fbi-found-me`, `afno`, `vs3`) ; comparaison des verdicts de décor sur les 25 images de tes anciens contrôles.
**Non vérifié** : tout ce qui se voit ou s'entend ; la cause des rails courts ; la cause des décors jugés nus.

## Vocabulaire

- **Rail** : mode de caméra du Studio où la caméra suit un trajet tracé au sol, au lieu d'aller d'une position enregistrée à une autre.
- **Tour de correction** : après une étape, le réalisateur renvoie les défauts à l'agent, qui a un tour pour les corriger avant de passer à la suite.
- **LUFS** : mesure du volume perçu ; −14 est la cible des plateformes vidéo.
