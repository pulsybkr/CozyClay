# Analyse des deux retours de GPT-6 Astra sur la spec « drame joué »

Spec concernée : `docs/specs/2026-12-17-spec-drame-joue-8005.md`. Le premier retour porte sur l'ancienne version (un seul prompt), le second sur la version avec la chaîne (écrire, contrôler, lire à froid, corriger, choisir).

## 1. En bref

- Le second retour est le plus utile. Ses cinq critiques principales sont justes, et trois d'entre elles sont prouvées par le calcul (section 2).
- La critique de fond est juste aussi : **j'ai ajouté une règle générale après chaque défaut** (la tension après « Triche », la surprise après « Anniversaire », les cinq répliques après « Le bal »). Le prompt devient bon sur les histoires qui ont servi à le régler, et raide sur les autres. Toutes nos règles sont pensées pour une confrontation avec un coupable.
- Ce que le relecteur ne savait pas : plusieurs règles qu'il veut retirer viennent de tes retours (narrateur, tension, appel à réagir au milieu, personnages intelligents). Elles restent, mais elles ne doivent plus s'appliquer à toutes les histoires de la même façon.
- Ses notes sur dix (« potentiel de partage 4/10 ») sont des avis, pas des mesures. Il n'avait pas les textes produits.

## 2. Vérifié par le calcul

| Critique | Vérification | Résultat |
|---|---|---|
| L'exemple du prompt dépasse ses propres limites | compte des mots avec le code de l'annexe | exact : 11 mots pour 10, hook de 23 pour 20 |
| Un texte absurde et conforme bat un bon texte avec un mot de trop | la même phrase répétée 23 fois : 0 erreur ; la même avec « Papa, pourquoi mon prénom est gravé sur la tombe de maman ? » en ouverture : 1 erreur | exact : l'ancien choix prenait le texte absurde, sans duel |
| Le contrôle accepte la même surprise citée plusieurs fois | trois surprises sur la même réplique | en partie exact : les doublons comptaient dans le minimum de trois |

## 3. Corrigé aujourd'hui dans la spec

Corrections sans risque : logique de la chaîne, code du contrôle, deux retouches du prompt qui ne changent pas sa méthode. Contrôle relancé sur cinq textes : aucun changement de résultat.

| Critique | Correction |
|---|---|
| Le nombre d'erreurs décide du choix | Seule une erreur **bloquante** (schéma, personnage inconnu, réplique vide) écarte une version. Sinon, les deux versions vont toujours aux deux duels. Les erreurs restent affichées. |
| Un retour de l'utilisateur peut être annulé si l'ancienne version gagne le duel | Après un retour, la nouvelle version s'affiche toujours, sans duel. L'ancienne reste accessible. |
| L'exemple dépasse les limites | Exemple raccourci : 10 mots, hook de 20. |
| Doublons dans les surprises | Le contrôle compte des répliques différentes. |
| Hook : 20 mots dans le prompt, 25 dans le contrôle | Écrit clairement : 20 visés, 25 tolérés. |
| `plan.kept` et `kept` ont deux sens | `plan.kept` devient `plan.withheld` (surprise gardée pour le pic). |
| « Cinq appels » alors que les duels étaient facultatifs | Vrai désormais : les duels ont toujours lieu, sauf version écartée. |

## 4. À prendre, mais à tester avant

Ces points changent le comportement du prompt. **Appliqués et essayés le 17/12** (points 1 à 11, résultat en section 8). Le point 12 reste pour plus tard.

| N° | Critique | Ce que je ferais | Avis |
|---|---|---|---|
| 1 | Les cinq moteurs partagent le même squelette (adversaire, sanction, plan qui échoue, quelqu'un qui paie) | Une courte fiche par moteur : ce qui fait rester, comment ça monte, comment ça finit. La règle TENSION et « celui qui a fait du mal paie » ne valent que pour trahison, injustice et danger. Une histoire touchante peut n'avoir aucun adversaire et une seule révélation. | **Le plus important.** C'est ce qui rend le système adaptable. |
| 2 | « Ajoute un dernier retournement » est une obligation de trop | « Cherche si une conséquence ou un dernier détail renforce la fin. Si la révélation est déjà la meilleure fin, arrête-toi. » | D'accord. Je l'ai ajoutée aujourd'hui, sans la tester sur une histoire tendre. |
| 3 | La note de tension a trop de pouvoir | Le lecteur note l'**envie de continuer**, pas la tension. On ne corrige que là où le spectateur perd sa raison de rester. | D'accord. Mon essai le montre : « Le bal » a perdu en tension et a été préféré deux fois. |
| 4 | Le lecteur a toute la scène sous les yeux : il connaît la fin quand il juge le début | Remettre le test du hook seul (un appel avec les seules répliques du hook, sur les trois ouvertures), et y demander : « que crois-tu qu'il va se passer ? » | D'accord. Ce test existait, je l'ai perdu en créant la chaîne. Un appel de plus, environ 30 secondes. |
| 5 | Personnages tous trop intelligents | « Au moins un personnage surprend par son intelligence. Les autres peuvent être naïfs, impulsifs ou se tromper, tant que c'est crédible. » | D'accord, et c'est plus proche de ta phrase : « dans certains cas ». J'avais généralisé. |
| 6 | Tout le monde bégaie et crie | « Réagir avant de répondre » devient une possibilité. Une réponse sèche (« Oui. — Combien ? — Six mille. ») est permise et souvent plus forte. | D'accord. Les balises restent : la voix en a besoin. |
| 7 | Rien sur l'envie de commenter ou de partager | Un nouveau moteur `dilemme` (les deux camps ont raison). Le lecteur répond : « à qui enverrais-tu cette vidéo ? », « quelle réplique sonne fausse ? », « laquelle peut-on retirer ? ». | D'accord pour ces trois questions et ce moteur. Pas pour douze moteurs. |
| 8 | « Toi, à ma place… » identique partout, et parfois sans vrai choix | L'appel reste. Il doit poser un **vrai dilemme** (deux réponses défendables), arriver juste avant le choix du personnage, et sa formule peut varier. Le contrôle vérifie qu'il existe. | À toi de décider (section 6). |
| 9 | La mémoire ne retient que les moyens | Retenir aussi le moteur, la relation (couple, famille, lycée) et le type de fin, sur les dix dernières vidéos. | D'accord, en version légère. |
| 10 | Durée : 175 à 200 mots font 54 à 61 secondes en prise commune | Régler la longueur sur une durée visée, pas sur un nombre fixe. | Juste, et sérieux : TikTok ne paie qu'au-delà d'une minute. À toi de décider (section 6). |
| 11 | La correction peut changer toute l'idée | Histoire vraie : les faits ne changent jamais. Possibilité de marquer des répliques « à garder ». | D'accord. |
| 12 | Explorer cinq angles avant d'écrire | Utile pour l'entrée « idée ». Pour une vidéo réécrite, la source a déjà fait ses preuves et les trois ouvertures jouent ce rôle. | Plus tard, pour l'entrée « idée » seulement. |

## 5. À ne pas prendre

| Proposition | Pourquoi non |
|---|---|
| Aucun narrateur obligatoire (0 à 6) | Tu as demandé le narrateur. Il reste, avec un minimum plus bas pour les histoires tendres. |
| Appel à réagir dans 30 % des vidéos seulement | Ton constat du 17/12 : l'appel en fin de vidéo arrive quand il n'y a plus personne. On l'améliore, on ne le retire pas. |
| Note sur 100 avec un seuil à 80 | Nos essais montrent qu'une note ne départage pas deux versions. La comparaison dans les deux ordres, oui. |
| Bloc « priorité éditoriale absolue » qui autorise à ignorer toute règle | Trop vague : le modèle ignorerait ce qui le gêne. Les fiches par moteur font le même travail, plus sûrement. |
| Hook visuel, test sans le son | Hors de cette spec : l'image se décide dans CozyClay. |
| Douze moteurs, répartition des contenus en pourcentages | Trop de choix pour le modèle. Et tes sujets viennent des chaînes sources. |
| Apprendre des statistiques des publications | Bonne idée, mais c'est un autre chantier, avec d'autres données. |
| Sa réécriture « Mamie… cette fois ? » | Le hook est bon (« cette fois » change tout), la fin est confuse. À garder comme idée, pas comme exemple. |

## 6. Deux décisions qui te reviennent

Prises le 17/12 avec ton accord pour le lot : plus d'une minute, et formule d'appel libre. À rediscuter si tu n'es pas d'accord.

1. **Durée.** Faut-il que chaque vidéo azylouis dépasse une minute ? Si oui, la cible passe à 205-230 mots environ en prise commune, et le contrôle final se fait sur l'audio réel. Mon avis : oui pour TikTok.
2. **« Toi, à ma place… »** Formule fixe, ou formule libre tant qu'on entend que le personnage parle au spectateur et qu'il pose un vrai dilemme ? Mon avis : libre.

## 7. Suite proposée

Appliquer le lot de la section 4 (points 1 à 11) au prompt et à la chaîne, puis le tester sur trois histoires choisies pour le mettre en difficulté :

- « Un homme commande deux cafés chaque dimanche » : tendre, une seule révélation, aucun adversaire. Donnée comme **idée** : l'entrée « idée » n'a jamais été essayée.
- « Une mère a pris les économies de sa fille pour opérer son frère » : dilemme, donnée comme idée.
- « Anniversaire » ou « Le bal », déjà passés : pour vérifier qu'on n'a rien cassé.

Coût : environ 18 appels à un modèle, comme pour les essais d'aujourd'hui.

Ces mêmes histoires serviront ensuite à chaque changement du prompt. C'est la réponse à la critique de fond : on juge un changement sur un jeu fixe d'histoires variées, pas sur la dernière qui a posé problème.

## 8. Résultat du lot (17/12)

Trois histoires, six appels chacune, modèle Sonnet, aucune retouche à la main. Textes : `docs/contenu-chaines-2026-12-14/essais-chaine-lot-2-2026-12-17.md`. Chiffres : section 6 de la spec.

| Ce qu'on voulait vérifier | Résultat |
|---|---|
| Une histoire tendre sans coupable ni vengeance | oui : « Deux cafés », une seule révélation, à la fin |
| Un dilemme sans méchant | oui : « Les économies du mariage » |
| L'entrée « idée » | oui : deux lignes suffisent |
| Plus d'une minute | 195 à 213 mots, soit 60 à 65 s au débit le plus rapide ; la correction raccourcit, à surveiller sur l'audio réel |
| Formule d'appel variée, moyens déjà utilisés évités | oui |
| Rien de cassé sur « Anniversaire » | le danger tient jusqu'au pic ; une erreur de forme dans chaque version |
| Le test du hook sert | oui : il a fait scroller le passant sur le cliché du veuf |
| La correction améliore le texte | **non démontré** : sur les trois histoires, les deux duels ont partagé leurs voix |

Deux enseignements :

- La version 1 est devenue assez bonne pour que la correction ne la batte plus nettement. La spec départage alors par les huit avis des duels et laisse l'autre version à un clic.
- Le lecteur demande toujours de couper la voix off et l'appel à réagir, et la correction le suivait. Corrigé dans les prompts après les essais, **non réessayé**.

## 9. Deux remarques de Pulsy après le lot (17/12)

1. **Toujours la même formule** (le hook, puis le narrateur). Vérifié : sur les huit textes produits, la voix off arrivait à la réplique 3 ou 4. Le prompt l'imposait. Ajout de quatre formes de montage (`plan.shape`, ligne `FORME` choisie par le service) : essayées sur trois histoires, suivies trois fois.
2. **On ne comprend pas toujours, trop de contraintes.** Un prompt réduit à l'essentiel a été écrit (1 300 mots au lieu de 3 270) et comparé à l'ancien sur les trois mêmes histoires : plus clair selon 5 avis sur 6, mais il perd les six duels (entrée plus lente, fin plus sage).

Textes et chiffres : `docs/contenu-chaines-2026-12-14/essais-formes-et-prompt-simple-2026-12-17.md`. **Décision de Pulsy : garder l'ancien prompt**, avec les formes. La spec est à jour ; une seule règle de compréhension a été ajoutée au prompt (personne ne réagit à une chose qu'on n'a pas entendue), non réessayée.
