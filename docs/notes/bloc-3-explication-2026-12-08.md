# Bloc 3 — ce que c'est et ce que ça change pour toi

**Palier** P0 (explication, aucun code). Date : 2026-12-08.
Sources : l'audit (`audit-video-studio-2026-12-07.md`, §3.A et §3.D) et les mesures de tes deux derniers épisodes (`mesures-nouveaux-episodes-2026-12-08.md`).

## En une phrase

Le bloc 3 s'attaque à ce que tu ressens en regardant la vidéo : « c'est long, c'est monotone, les personnages sont rigides ». Les blocs 1 et 2 ont réglé la sécurité, la lumière, le son et la caméra ; celui-ci règle le **rythme** et les **visages**.

Il a deux lots, indépendants l'un de l'autre.

## Lot H — Rythme

### Le problème, mesuré sur tes épisodes

| Constat | Chiffre | Effet à l'écran |
|---|---|---|
| La voix ne respire pas | 3,8 à 5,75 mots par seconde, 1 à 3 % de silence, 0 à 2 pauses par minute | un mur de paroles : aucun moment pour un bruit seul, un regard, un effet |
| Les plans durent autant que les phrases | coupe autorisée seulement en fin de phrase ; phrases de 2,2 à 4,2 s | impossible de monter serré |
| Un plan ne sert qu'une fois | 0 retour sur un plan dans les épisodes mesurés | pas de champ/contrechamp, et chaque seconde coûte un plan neuf à cadrer et à rendre |
| Le rythme est mesuré mais jamais imposé | `nr8` : 16,8 coupes par minute, un plan de 7,5 s, 3 alertes, livré tel quel | les défauts sont connus du programme mais passent quand même |

Pour comparer : ton épisode fait à la main `ep-767` est à 28 coupes par minute, sans plan au-dessus de 3,3 s. Celui du réalisateur, `nr8`, est presque deux fois plus lent.

### Ce que le lot change

1. **La voix a de l'air.** Débit un peu plus lent, et de vraies pauses aux changements de scène et aux moments forts.
2. **La durée des plans est calculée sur le vrai débit de la voix**, plus sur une estimation fausse.
3. **Une coupe est possible sur une virgule ou un mot fort**, plus seulement en fin de phrase.
4. **Un plan peut revenir** : on montre A, on coupe sur B, on revient sur A. C'est ce qui donne un dialogue vivant, et ça ne coûte aucun rendu de plus.
5. **Un plafond de temps par décor** : on ne reste pas 20 secondes au même endroit sans changer d'angle.
6. **Les alertes de rythme bloquent** : le réalisateur doit corriger un plan trop long avant de continuer, au lieu de le noter et de livrer.

### Ce que ça concerne dans le code

`bin/video-studio/length.mjs`, `plan.mjs`, `director-gate.mjs`, `episode.mjs`, et les réglages de la voix. Comme tu travailles surtout par MCP, chaque règle doit aussi exister côté MCP, pas seulement dans le réalisateur.

### Effet secondaire utile

Le retour sur un plan réduit le nombre de plans à fabriquer pour une même durée. C'est donc aussi un gain sur le temps de fabrication, ton autre plainte.

## Lot I — Visages

### Le problème

| Constat | Cause dans le code |
|---|---|
| Le personnage ne cligne plus dès qu'il a une expression | une expression est toujours écrite avec un poids de 1, et à ce poids le fichier du personnage coupe le clignement. Dans `afno`, 86 plans sur 98 sont concernés |
| La bouche ne bouge jamais | les formes de bouche existent dans le fichier du personnage (`aa`, `ih`, `ou`, `ee`, `oh`) mais rien ne les pilote |
| Le regard est fixe | les yeux ne sont jamais orientés, ils suivent l'axe de la tête |
| L'expression change d'un coup à la coupe | le fondu de visage démarre trop tard |

C'est la plus grande part de ton impression de « personnages rigides » sur les plans rapprochés : un visage qui parle sans bouger la bouche et sans cligner.

### Ce que le lot change

1. **Le clignement revient**, même avec une expression.
2. **La bouche suit les mots**, à partir du fichier qui donne déjà l'instant de chaque mot (`words.json`). Ce n'est pas une synchronisation labiale parfaite : la bouche s'ouvre et se ferme au bon moment, avec des formes approximatives.
3. **Le regard va vers l'interlocuteur** ou vers ce dont on parle.
4. **L'expression se met en place avant la coupe**, pas pendant.

### Ce que ça concerne dans le code

`bin/video-studio/cast-skins.mjs`, `src/vrm-face.js`, `src/character-skin.js`. C'est du code de rendu : ça vaut pour toute fabrication, MCP compris.

## Ce que le bloc 3 ne règle pas

- **Le corps** : mains d'un bloc, doigts, cheveux et vêtements non simulés, pas d'animation de repos. C'est le lot K (bloc 5), un gros chantier.
- **Les effets spéciaux au rendu** : lot L (bloc 5).
- **Le chronométrage de la fabrication** : lot J (bloc 4).

## Comment ça se prouve

- **Lot H** : en bonne partie par des tests (durées, coupes, alertes bloquantes), puis par des chiffres sur un nouvel épisode : coupes par minute, plan le plus long, mots par seconde, part de silence.
- **Lot I** : presque uniquement à l'œil. Les tests diront que le clignement et la bouche sont bien écrits dans les données ; toi seul peux dire si le résultat est naturel.

## Risques à connaître avant de dire oui

- **La voix plus lente allonge la vidéo** pour un même texte. Pour garder la même durée, il faut un texte plus court : c'est un choix à toi (voir question 1).
- **La bouche approximative peut gêner plus qu'une bouche fermée** sur un très gros plan. Elle sera réglable et désactivable.
- **Des alertes bloquantes ajoutent des tours de correction**, donc du temps de fabrication, comme pour le décor.

## Deux questions pour toi

1. **Voix** : tu préfères garder la durée actuelle avec moins de texte, ou garder le texte et accepter des vidéos plus longues ?
2. **Ordre** : H d'abord (c'est ce que `nr8` montre le plus), I d'abord, ou les deux en parallèle par sous-agents ? Ma recommandation : les deux en parallèle, ils ne touchent pas les mêmes fichiers.

## Vocabulaire

- **Coupe** : passage d'un plan au suivant.
- **Champ/contrechamp** : alterner deux plans face à face pendant un dialogue.
- **Poids d'une expression** : de 0 à 1, à quel point le visage prend cette expression.
- **Fondu** : passage progressif d'un état à un autre.
