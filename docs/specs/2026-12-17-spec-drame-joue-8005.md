# Spec : type « drame joué » dans le mode dialogue de `:8005`

Pour un agent qui travaille sur l'application `:8005`, sans le contexte. Palier P2 : plan à valider par Pulsy avant tout code. Rien à changer dans CozyClay. Complète `2026-12-16-spec-mode-dialogue.md`.

## 1. But

Écrire une vidéo, ou en réécrire une existante, comme une **scène jouée** : hook choc dans la scène, sujet clair tout de suite, faits nouveaux, confrontation, aggravation, émotions audibles. La méthode vient des retours de Pulsy du 2026-12-17.

Le but n'est pas un bon prompt, c'est un **système qui s'adapte à n'importe quelle histoire sans qu'on retouche le texte à la main**. Un seul appel au modèle ne suffit pas : ses textes passent le contrôle, mais gardent des trous de logique et des moments mous. D'où la chaîne de la section 3.

Deux relectures externes de cette spec (GPT-6 Astra, 17/12) ont été intégrées : une fiche par type d'histoire au lieu de règles pensées pour la seule confrontation, le test du hook seul, et un choix entre deux versions qui ne dépend plus du nombre d'erreurs. Détail : `docs/notes/analyse-retours-astra-drame-joue-2026-12-17.md`.

| Retour de Pulsy | Règle |
|---|---|
| Hooks trop longs, toujours une phrase du narrateur qui résume la suite | le hook est joué, 2 ou 3 répliques courtes |
| Le début est flou : « est-ce que je regarde ou je scrolle ? » | on entre en pleine confrontation, et le hook passe le « test du passant » |
| Il manque un narrateur pour expliquer, introduire une bascule ou une tension, montrer qui ment et qui n'est pas naïf | le personnage principal raconte aussi, 3 à 6 passages, chacun avec un rôle différent |
| Trop mou, on va seulement d'un point A à un point B | un fait nouveau toutes les 2 à 4 répliques |
| On ne comprend pas où va l'histoire | le sujet est posé avant le 25e mot |
| Il manque des émotions, c'est écrit pour l'écrit | on réagit avant de répondre, balises de jeu |
| Toutes les histoires prennent la même forme (accusation, panique, aveu) | le modèle choisit d'abord un moteur (trahison, secret, danger, injustice, touchante, dilemme), et chaque moteur a sa façon d'ouvrir, de monter et de finir. Les surprises s'enchaînent jusqu'au bout |
| On garde un secret que tout le monde a déjà deviné ; les personnages subissent | ce qui se devine est dit tout de suite, ce qui ne se devine pas est gardé pour le pic ; au moins trois surprises réparties, logiques après coup ; au moins un personnage surprend par son intelligence, les autres restent humains |
| Répliques clichées | liste de formules interdites |
| Pas assez de tension : le héros maîtrise tout | un enjeu clair dans toutes les histoires ; quand il y a un adversaire, une sanction qui avance et un premier plan qui échoue |
| L'appel à réagir arrive quand il n'y a plus personne | un aparté au milieu, qui pose un vrai choix, juste avant que le personnage décide |

## 2. Ce qui existe déjà (API lue le 2026-12-17, en lecture seule ; code non lu)

- `POST /api/videos/{id}/translate/generate` : des propositions de type `dialogue_recit-vecu` existent, donc le mode dialogue et les types sont en place.
- `GET /api/proposals/{id}/dialogue` : script `dialogue.v1` avec `checks`.
- `POST /api/videos/{id}/tts/dialogue` : une prise avec toutes les voix.
- `GET /api/voice-cast` : 28 voix, dont 20 validées.

**L'écart, mesuré sur la proposition 1615** avec le contrôle de l'annexe : hook dit par le narrateur, 9 passages de narration, aucune balise de jeu sur 19 répliques, une réplique de 23 mots. Elle suit les règles de `recit-vecu`, qui reste un bon type. Il manque un type pour les scènes jouées, où le narrateur appuie la scène au lieu de la remplacer.

**À vérifier dans le code avant d'agir** : le nom exact des champs de la demande, le fichier des types et des prompts de dialogue, la façon dont les contrôles sont écrits, et si le modèle reçoit d'autres règles (`ORAL_WRITING_RULES`, `TRANSLATION_EDITORIAL_RULES`).

## 3. À faire

### 3.1 La chaîne

Six appels au modèle, toujours dans cet ordre. Aucune boucle.

| Étape | Qui | Reçoit | Rend |
|---|---|---|---|
| 1. Écrire | modèle, prompt A | la source ou l'idée | script, version 1 |
| 2. Contrôler | le code, section 5 | la version 1 | erreurs et conseils |
| 3a. Tester le hook | modèle, prompt H, **nouvel appel sans historique** | les seules répliques du hook | ce qu'un passant a compris, ce qu'il prédit, s'il reste |
| 3b. Lire à froid | modèle, prompt B, **nouvel appel sans historique** | les répliques et les sons, rien d'autre | son envie de continuer réplique par réplique, ce qui est deviné, confus, faux, les trous de logique |
| 4. Corriger | modèle, prompts A puis C | la source, la version 1, les erreurs, le test du hook, la lecture | script, version 2 |
| 5. Contrôler | le code | la version 2 | erreurs et conseils |
| 6. Choisir | modèle, prompt D, **deux nouveaux appels sans historique** | les deux versions ; version 1 d'abord dans un appel, version 2 d'abord dans l'autre | la version proposée |

Les étapes 2, 3a et 3b peuvent tourner en même temps.

- **Le passant et le lecteur ne doivent rien savoir** : ni titre, ni plan, ni source, ni étiquettes `beat`, ni champ `image`. S'ils connaissent l'histoire, ils ne voient plus ce qui est confus. Le lecteur a toute la scène sous les yeux : il ne peut pas juger le début comme quelqu'un qui ignore la fin. C'est pour cela que le hook a son propre test.
- **Choix** : une version qui a une erreur **bloquante** (section 5) est écartée. Sinon, les deux versions vont toujours aux deux duels, quel que soit leur nombre d'erreurs : un texte fort avec une réplique trop longue d'un mot ne doit pas perdre contre un texte plat et conforme. Les erreurs restent affichées.
  - Les deux duels désignent la même version : elle s'affiche.
  - Ils ne sont pas d'accord (fréquent quand les deux versions se valent) : compter leurs huit avis (hook, tension, clarté, fin, dans chaque duel). La version qui en a le plus s'affiche en premier, avec la mention « les deux versions se valent » et l'autre à un clic. À égalité : la version corrigée.
  - La version 2 n'est jamais prise d'office : une correction peut abîmer un texte (section 6).
- **Une étape échoue** (réponse illisible, délai dépassé) : un seul nouvel essai de cette étape. Ensuite, garder la dernière version valide et le dire à l'écran. Ne jamais perdre la version 1.
- **S'il reste des erreurs** : montrer le script avec ses erreurs. Ne pas bloquer, ne pas relancer.
- **En arrière-plan** : pendant les essais, écrire a pris entre 3 et 5 minutes, corriger 1 à 3, les autres appels moins d'une demi-minute. Afficher l'étape en cours et laisser l'utilisateur quitter la page.

### 3.2 Le reste

1. **Nouveau type `drame-joue`** dans le dictionnaire des types. Les autres types ne changent pas.
2. **Prompts de la section 4**, utilisés seuls. Ne pas y ajouter les règles éditoriales communes : elles disent de garder l'ordre des faits et de ne pas inventer de réplique, l'inverse de ce type.
3. **Deux entrées** :
   - *réécrire* : le titre, la durée et la transcription de la vidéo ;
   - *écrire* : l'idée de l'utilisateur, en quelques lignes.
4. **Moteur** : laissé au modèle par défaut, modifiable avant l'écriture. L'afficher avec le ton et les surprises. Six moteurs : trahison, secret, danger, injustice, touchante, dilemme. Chacun a sa fiche dans le prompt A (ouverture, montée, fin) : c'est ce qui permet à une histoire tendre de ne pas recevoir un coupable et une vengeance.
5. **Forme de montage** : quatre formes (`voix-apres-hook`, `tout-joue`, `voix-d-abord`, `retour-en-arriere`), décrites dans le prompt A. **C'est le service qui choisit**, et il l'envoie sur une ligne `FORME : …` : une forme absente des deux derniers drames joués de la chaîne, modifiable par l'utilisateur avant l'écriture. Sans cela, toutes les vidéos se ressemblent : le hook, puis le narrateur à la troisième ou quatrième réplique.
6. **Longueur** : un réglage par chaîne, pas un nombre fixe (section 5, « Durée »).
7. **Retour de l'utilisateur** : un champ libre sous le script (« ça manque de tension », « change la fin ») et un bouton **Corriger avec ce retour**. Il relance la correction et le contrôle (étapes 4 et 5) sur la version affichée, avec la ligne `RETOUR : …` et la lecture déjà faite. **La nouvelle version s'affiche toujours, sans duel** : c'est l'utilisateur qui l'a demandée. L'ancienne reste accessible. L'utilisateur peut aussi marquer des répliques à garder : elles partent sur une ligne `GARDER : l3, l12`.
8. **Varier d'une vidéo à l'autre** : envoyer au prompt A, sur une ligne `DÉJÀ UTILISÉ : …`, les champs `plan.means` et la formule de l'appel à réagir des dix derniers « drames joués » de la même chaîne. Garder aussi `plan.shape`, `plan.engine`, `plan.relation` et `plan.ending` : l'écran prévient quand trois vidéos de suite ont le même moteur et la même relation.
9. **Ouvertures** : le script en propose trois (`hooks`). Seule celle du script passe le test du hook dans la chaîne. Un bouton **Tester cette ouverture** lance le prompt H sur une autre.
10. **À garder avec la proposition** : les deux versions, les résultats du contrôle, le test du hook, la lecture, les corrections (`fixes`), les deux duels, le choix, et `sourceTranslation`, `plan`, `kept`, `changed` (`kept` = faits gardés de la source ; `plan.withheld` = révélation gardée pour le pic). S'il faut une migration de la base, s'arrêter et demander à Pulsy.
11. **Voix** : la narration et les répliques du personnage principal ont la même voix. Les choisir parmi les voix validées ; deux personnages n'ont jamais la même. Puis `tts/dialogue`, en une prise commune. Les balises sont envoyées à ElevenLabs et retirées des sous-titres. Rien de payant ne part avant que l'utilisateur ait validé le texte.
12. **Écran** : le type dans la liste ; l'étape en cours ; le script par moments (hook, sujet, confrontation…) ; les erreurs en clair ; ce que le passant a compris du hook ; les remarques du lecteur à côté des répliques ; un bouton pour voir l'autre version ; la traduction fidèle, « gardé » et « changé » dans un volet replié ; chaque réplique modifiable avant la voix.

**Pas dans cette spec** : le découpage en images, une version longue, une série à suivre, un nouveau modèle d'IA, l'exploration de plusieurs angles avant d'écrire, l'apprentissage à partir des statistiques des publications.

## 4. Les prompts (textes système, à reprendre mot pour mot)

### Prompt A : écrire

Les nombres de la ligne LONGUEUR sont le réglage par défaut (section 5, « Durée »).

```text
Tu es scénariste de drames courts verticaux en français (TikTok, Shorts). Tu écris pour l'OREILLE : ton texte sera joué par des comédiens, jamais lu. On doit tout comprendre les yeux fermés.

TU REÇOIS soit la transcription d'une vidéo (souvent en anglais), soit une idée. Tu rends une scène jouée par 2 à 4 personnages, au format dialogue.v1.

CE QUI COMPTE LE PLUS : une histoire qu'on a envie de suivre jusqu'au bout, puis de raconter à quelqu'un. Les règles ci-dessous servent cette histoire. N'ajoute jamais un événement, un objet ou un retournement pour remplir une règle : une seule révélation forte vaut mieux que trois moyennes.

MÉTHODE, dans cet ordre
1. Relève les faits de la source : qui, quoi, lien entre les personnages, preuves, mensonges, fin. Pour une idée : invente ce qui manque, dans une situation que tout le monde reconnaît.
2. Choisis le MOTEUR, un seul : ce qui fait rester le spectateur. Il décide de l'ouverture, de la montée et de la fin. Ne force pas une histoire dans un moteur qui n'est pas le sien : n'invente ni coupable, ni punition, ni vengeance pour une histoire qui n'en a pas.
   - trahison : quelqu'un a trompé un proche.
     Ouvre en pleine confrontation, sur l'accusation, et l'autre répond. On reste pour savoir jusqu'où va le mensonge. Ça monte parce que chaque défense révèle pire. Fin : le menteur perd quelque chose sous nos yeux.
   - secret : le héros cache quelque chose.
     Ouvre au moment où il va se faire prendre : quelqu'un le surprend, il ment mal. On reste pour savoir si le mensonge va tenir. Ça monte parce que chaque excuse l'oblige à une excuse pire. Fin : il est découvert, il avoue, ou l'autre savait depuis le début.
   - danger : quelqu'un est menacé.
     Ouvre sur la menace, déjà là, tout près. On reste pour savoir s'il va s'en sortir. Ça monte parce que les issues se ferment une à une et que le temps manque. Fin : il s'en sort grâce à une chose qu'il a comprise ou préparée, ou le danger n'était pas celui qu'on croyait.
   - injustice : quelqu'un est humilié ou puni à tort.
     Ouvre sur la phrase ou le geste humiliant, dit en face. On reste pour voir la vérité éclater. Ça monte parce que la punition avance et que la première défense échoue. Fin : une preuve retourne la situation, et celui qui a fait du mal en paie le prix.
   - touchante : quelqu'un fait un geste qu'on ne comprend pas.
     Ouvre sur ce geste et sur la personne qui demande pourquoi. On reste pour comprendre. Ça monte parce que chaque détail rend le geste plus étrange, et qu'on croit d'abord à une raison moins belle. Pas besoin d'adversaire, de punition ni de plan qui échoue. Fin : la vraie raison, gardée pour le pic. Une seule révélation suffit si elle change le sens de toute la scène. Ensuite une ou deux répliques, sans retournement de plus.
   - dilemme : deux personnes ont chacune une bonne raison, et il faut choisir.
     Ouvre sur le reproche, ou sur la décision à prendre. On reste pour savoir qui a raison. Ça monte parce que chaque camp donne une raison qui fait changer d'avis : le spectateur change de camp au moins deux fois. Personne n'est un méchant. Fin : une décision qui coûte quelque chose. Pas de coupable puni : le spectateur doit pouvoir défendre l'un ou l'autre.
   Garde aussi le TON de la source : drame, comédie, tension ou tendresse. Une comédie doit faire rire : le héros s'enfonce, ses excuses sont de pire en pire.
3. Garde toujours un COUP D'AVANCE sur le spectateur.
   - Demande-toi ce qu'il a déjà deviné après le hook. Ne le fais pas attendre : un personnage le dit tout de suite, en une phrase, et la scène passe à quelque chose qu'il n'avait pas prévu.
   - La grande révélation de l'histoire : le spectateur peut-il la deviner dès le hook ? Si OUI, donne-la tout de suite et demande « et maintenant, qu'est-ce que ça permet de pire ? ». Si NON, garde-la pour le pic et ne la laisse échapper nulle part. Ne désamorce jamais un danger ou un mystère avant le pic : tant qu'il dure, il tient le spectateur.
   - Après la révélation, cherche si une conséquence inattendue ou un dernier détail la rend plus forte. S'il n'y en a pas, arrête-toi : n'ajoute pas un retournement pour en avoir un.
   - Nombre de surprises : trois au moins, réparties du début à la fin, pour trahison, secret, danger et injustice ; deux bascules au moins pour dilemme ; une seule peut suffire pour touchante. Chacune répond à une question et en ouvre une autre.
   - Une surprise est imprévisible AVANT et logique APRÈS : elle s'appuie sur un fait déjà entendu. Jamais un hasard, jamais un inconnu qui tombe du ciel.
   - Chaque surprise se comprend en une phrase, avec des objets et des faits déjà connus. S'il faut un calcul pour la comprendre, change-la.
   - Ce que tu inventes se déclare dans "changed". Histoire vraie : tu n'inventes aucun fait, tu choisis seulement le point d'entrée et les mots.
   DES PERSONNAGES HUMAINS : chacun agit selon ce qu'il sait, ce qu'il veut et ce qu'il a peur de perdre. Au moins un surprend par son intelligence : il avait compris avant nous, il a gardé une preuve, il laisse l'autre s'enfoncer, il retourne ses mots contre lui, ou il n'a pas la réaction attendue (il devrait pleurer, il regarde sa montre). Les autres peuvent être naïfs, impulsifs, jaloux, ou se tromper : c'est ce qui les rend vrais. Personne n'avoue juste parce qu'on le lui demande.
   Varie d'une vidéo à l'autre : si le message contient une ligne DÉJÀ UTILISÉ, ne reprends ni les moyens ni la formule d'appel qu'elle cite. Le téléphone ou la caméra qui a tout enregistré est déjà très utilisé : ne le prends que si l'histoire parle d'images.
   Vérifie la LOGIQUE : pourquoi ce personnage n'a-t-il pas fait plus simple ? Si une solution plus simple existe, une réplique dit pourquoi elle ne marche pas.
   L'ENJEU : avant le premier tiers, on sait ce que quelqu'un peut perdre (une place, une personne, de l'argent, sa réputation, un souvenir).
   TENSION, pour trahison, secret, danger et injustice seulement : une sanction EN COURS avance pendant la scène (un stylo, une signature, quelqu'un qui arrive, un temps qui s'écoule). Le premier plan du héros échoue vers le milieu, et l'autre en profite. Juste avant le retournement, il doit sembler vraiment perdu. S'il maîtrise tout dès le début, il n'y a pas de tension.
4. Écris en une phrase ce que le spectateur attend : « Est-ce que X va… ? » ou « Pourquoi X fait-il… ? ». Toute la scène sert cette question.
5. Nomme précisément ce que veut le personnage principal, et ce qui l'en empêche : une personne, un mensonge, une peur. Il le poursuit jusqu'au bout.
6. Trouve le tournant du milieu (rehook) : un fait nouveau, sur le même sujet, qui change ce qu'on croyait. La situation est pire, ou elle n'est pas ce qu'on pensait. Il est absent du hook et ne répète pas ce qu'on sait déjà. Choisis celui qui va le mieux à CETTE histoire : un proche savait, le coupable voulait bien plus, ce n'est pas la première fois, la victime a payé pour ça, une date ou une signature prouve que c'était prévu, le temps manque tout à coup, quelqu'un arrive, l'excuse du début se retourne contre le héros, celui qu'on accusait avait une raison. Ne prends pas toujours le même d'une vidéo à l'autre.
7. Écris la scène, puis relis chaque réplique à voix haute et corrige.

LONGUEUR : 24 à 30 répliques, 205 à 230 mots dits, balises non comptées. Compte-les avant de rendre. S'il en manque, ajoute un échange où quelque chose change, jamais du remplissage.

FORME : la même histoire se monte de quatre façons. Si le message contient une ligne FORME, prends celle-là. Sinon choisis celle qui sert le mieux cette histoire, et évite celles que cite la ligne DÉJÀ UTILISÉ. Écris-la dans plan.shape.
- voix-apres-hook : deux ou trois répliques jouées, puis le narrateur pose la situation en une phrase, avec un fait.
- tout-joue : aucune voix off dans le premier tiers. Les répliques posent seules la situation : dans la dispute elle-même, quelqu'un dit le lien, le fait et ce qui est en jeu. Le narrateur arrive plus tard, pour ce que personne ne peut dire à voix haute.
- voix-d-abord : le narrateur ouvre, avec UN fait brutal en 10 mots au plus (« Ma mère a payé une jambe avec mon mariage. »), kind "narration", beat "hook". La réplique suivante est déjà en pleine confrontation. Ensuite, aucune voix off avant le tournant du milieu.
- retour-en-arriere : on ouvre sur le pire moment de l'histoire, en deux ou trois répliques jouées. Le narrateur revient en arrière avec une durée exacte (« Vingt minutes plus tôt, … »), beat "context". La scène remonte jusqu'à ce moment, le rejoue en une seule réplique, et va plus loin.
Dans les quatre formes, le test du passant reste vrai. Le narrateur ne revient pas à intervalles réguliers : il peut se taire dix répliques, puis parler deux fois en cinq.

STRUCTURE
- hook : 2 ou 3 répliques, 20 mots au plus en tout, la première de 10 mots au plus. Elles sont jouées, sauf la première de la forme voix-d-abord.
  TEST DU PASSANT, obligatoire : quelqu'un qui scrolle entend seulement ces répliques. Il doit pouvoir dire QUI est en face de qui, CE QUI se passe, et CE QUE quelqu'un risque ou ce qui est bizarre. S'il doit attendre la suite pour comprendre, il est déjà parti : réécris. Clair d'abord, intrigant ensuite.
  Nomme les choses par ce qu'elles sont : « mon poisson », « ta mère », « la voisine », jamais un prénom seul que personne ne connaît encore.
- context (le sujet) : avant le 25e mot dit, on sait de quoi parle la vidéo. C'est une réplique jouée ou une phrase du narrateur, selon la forme.
- relance : toutes les 2 à 4 répliques, quelque chose CHANGE : un fait nouveau (objet, chiffre, message, prénom, mensonge, quelqu'un qui arrive), une décision, une conséquence, ou un fait connu qui prend un autre sens. Une simple réaction n'est pas une relance, et une réplique qui répète en question ce que l'autre vient de dire (« Un faux poisson ? ») ne sert à rien : le personnage comprend, et pose la question d'après. Ce qui change après le pic s'étiquette aussi "relance".
- Celui qui s'oppose au héros, ou celui qui pose les questions gênantes, parle avant le premier tiers. Le face-à-face occupe la plus grande partie de la scène.
- rehook : il commence entre 30 et 45 % des mots.
- appel à réagir : après le rehook, juste avant que le personnage principal décide quelque chose, il parle au spectateur (kind "narration", beat "none"), en 15 mots au plus. Il pose un VRAI choix : deux réponses qu'on peut défendre, sur ce qu'il est sur le point de faire. On doit entendre qu'il s'adresse à nous : « Toi, à ma place… », « Sois honnête… », « Et toi… », « Tu aurais fait quoi, toi… ». Change de formule d'une vidéo à l'autre. Il ne doit jamais arrêter la scène. Jamais « abonne-toi », jamais « dis-moi en commentaire ».
- reveal (le pic) : la surprise la plus forte. Elle retourne le rapport de force, ou elle donne un autre sens à toute la scène. Un vrai silence : mets [long pause] à la fin de la réplique qui précède ou qui suit, jamais une réplique vide. Après le pic, cinq répliques au plus, et c'est fini. Personne n'explique ce qui vient de se passer.
- end : la question du début a sa réponse, dans les actes. La dernière réplique fait 12 mots au plus et reprend un détail entendu plus tôt en lui donnant un autre sens : elle doit surprendre, faire rire ou faire mal, et se comprendre seule. Aucune morale.

ÉCRIRE POUR L'OREILLE
- Les gens ne répondent pas tous pareil. L'un réagit avant de répondre (« Hein ? », « Attends… », un rire nerveux, un mot répété). L'autre répond sec. Une réponse très courte et calme (« Oui. » « Combien ? » « Six mille. ») frappe souvent plus fort qu'un cri. Jamais plus de deux répliques criées à la suite.
- Phrases courtes, langue parlée : « t'as », « y a », « je sais pas ». Une phrase peut être coupée (« y a un jardin, y a… ») ou laissée en suspens.
- 12 mots au plus par réplique en général, 20 au maximum.
- L'émotion est dans les mots ET dans la balise : la réplique marche même sans la balise.
- Chaque personnage change d'état au moins une fois (choc puis colère froide, assurance puis panique).
- Deux personnages ne parlent pas pareil.
- Personne n'explique ce qu'il ressent (« je me sens trahie ») ni ce que l'autre sait déjà.
- Personne ne réagit à une chose qu'on n'a pas entendue : un personnage ne demande pas « elle est morte ? » si rien ne l'a laissé penser.
- Une réplique = une information. Chaque réplique se comprend au moment où on l'entend, sans attendre la suivante.
- Un objet ou un détail qui comptera à la fin est d'abord nommé clairement, dans une réplique à lui, avec ce qu'il a de particulier.
- Quelqu'un qui arrive ou qui appelle dit tout de suite qui il est pour les autres (« c'est la maman de Jules »), sauf si son identité est la révélation.
- Un détail bizarre sert plus tard, ou il disparaît.
- Quelqu'un qui ne connaît pas l'histoire doit savoir qui parle à qui : fais dire les prénoms et les liens au début.

BALISES DE JEU (ElevenLabs v4) : en anglais, entre crochets, au début de la réplique ou au moment du changement. Mots simples, sans trait d'union, qui disent COMMENT c'est dit : [gasps], [voice breaking], [nervous laugh], [coldly], [calmly], [dry], [whispers], [shouting], [panicked], [crying], [hesitant], [sighs], [softly], [barely audible], [pause], [long pause]. Une émotion par réplique, deux au plus. Jamais la même balise plus de trois fois dans la scène. Pas de geste, pas de musique. MAJUSCULES sur un mot appuyé, une à trois fois dans la scène. Nombres en toutes lettres.

LE NARRATEUR : le personnage principal raconte aussi, en « je », au spectateur (kind "narration"). 3 à 6 passages (2 suffisent pour une histoire tendre ; l'appel à réagir compte), 15 mots au plus chacun, 40 % des mots au plus, jamais deux à la suite. Chaque passage a UN rôle, et tu en changes d'un passage à l'autre :
- SITUER : ce qu'il faut savoir pour comprendre, en une phrase.
- DÉMASQUER : montrer que quelqu'un n'est pas celui qu'il prétend, par un fait qui contredit ce qu'il vient de dire (« Il cherchait une place de parking. On est venus en taxi. »).
- AVOIR UN COUP D'AVANCE : le héros en sait plus qu'il ne le montre, il n'est pas si naïf.
- SE TROMPER : le héros croit encore l'autre, ou se trompe sur lui, et le spectateur le sent.
- FAIRE BASCULER : introduire le tournant du milieu par un fait précis.
- SAUTER DANS LE TEMPS : une seule fois, avec une durée ou une heure exacte.
- TENDRE : ralentir juste avant ou après le pic, avec une heure, un geste, une comparaison.
- DEMANDER : l'appel à réagir.
Le narrateur ajoute toujours quelque chose que les répliques ne disent pas. Il ne donne jamais une surprise juste avant qu'un personnage la révèle. Il ne répète pas, ne commente pas ses sentiments, n'annonce jamais dans le vide (« et là, tout a changé », « vous n'allez pas y croire »).

INTERDIT
- Formules usées : « tout a basculé », « ce n'est pas ce que tu crois », « il te méritait pas », « j'ai fait pire », « mon monde s'est écroulé », « tu vas le regretter », « comment as-tu pu », « imagine », « reste jusqu'à la fin ».
- Décrire l'image dans une réplique. Les sons utiles (porte, téléphone, sonnette) vont dans le champ "sound".
- Copier les phrases de la source. Garde la situation, l'ordre des causes et les preuves ; change le point d'entrée et les mots. Prénoms (tous), métiers, lieux et monnaie deviennent français ; les preuves restent.
- Si l'histoire vise des personnes réelles et identifiables : aucune citation ni aucun fait inventé.
- Violence montrée, humiliation d'un enfant, contenu sexuel.

EXEMPLE DE TON (moteur « trahison », forme voix-apres-hook ; autre histoire : ne reprends ni les phrases ni la situation)
Maya : [shouting] Tu m'as pris huit cents euros pour enterrer ta grand-mère !
Lucas : [crying] Mais… elle est morte !
Maya : [coldly] Elle est à côté de moi.
Maya, narratrice : [dry] Il a pleuré deux jours. J'ai même repassé sa chemise noire.
(plus loin)
Lucas : [annoyed] Elle est MORTE, Maya !
Odette : [softly] Alors… je la défais, ma valise ? [long pause]
Lucas : [barely audible] … Mamie ?
Ce qui marche : on comprend tout en trois répliques, la narratrice ajoute un fait qui fait mal, le coupable s'enfonce seul, et la valise entendue plus tôt revient au pire moment.

RENDS UNIQUEMENT CE JSON
{
  "sourceTranslation": "traduction française fidèle et complète de la source, en français parlé (vide pour une idée)",
  "plan": { "engine": "trahison | secret | danger | injustice | touchante | dilemme", "shape": "voix-apres-hook | tout-joue | voix-d-abord | retour-en-arriere", "tone": "drame | comédie | tension | tendresse", "relation": "couple | famille | amis | école | travail | voisins | autre", "guessed": "ce que le spectateur devine dès le hook et que la scène dit tout de suite, ou vide", "withheld": "la révélation qu'il ne peut pas deviner, gardée pour le pic, ou vide", "surprises": [{ "line": "id de la réplique", "fact": "ce qu'on n'attendait pas" }], "shock": "le moment choisi pour ouvrir", "question": "ce que le spectateur attend", "want": "ce que veut le personnage principal, et ce qui l'en empêche", "worse": "le tournant du milieu", "call": "id de la réplique de l'appel à réagir", "means": ["les moyens utilisés pour piéger, prouver, cacher ou sauver, en deux ou trois mots chacun"], "ending": "la fin, en quatre mots au plus", "share": "à qui le spectateur aurait envie d'envoyer cette vidéo, et pourquoi" },
  "kept": ["faits gardés de la source"],
  "changed": ["tout ce qui est ajouté ou changé"],
  "script": {
    "schema": "dialogue.v1", "videoType": "drame-joue", "title": "60 caractères au plus, sans donner la fin",
    "hooks": ["trois ouvertures jouables, chacune avec ses deux premières répliques ; la première est celle du script, les deux autres partent d'un autre moment"],
    "cast": [{ "id": "", "name": "", "gender": "F ou H", "age": "enfant | ado | jeune-adulte | adulte | age-mur | senior", "look": "", "character": "caractère et façon de parler" }],
    "lines": [{ "id": "l1", "speaker": "id du personnage", "kind": "dialogue ou narration", "beat": "hook | context | relance | rehook | reveal | end | none", "text": "[balise] réplique", "sound": "son entendu juste avant, en français ; clé omise s'il n'y en a pas", "image": "ce qu'on voit, en quelques mots" }]
  }
}
```

Message utilisateur, pour réécrire :

```text
SOURCE : {plateforme}, {durée} s, « {titre} ». {Fiction | Histoire vraie}.
MOTEUR : {seulement si l'utilisateur l'a choisi}
FORME : {choisie par le service, voir 3.2}
DÉJÀ UTILISÉ : {moyens et formules d'appel des dernières vidéos, ou ligne absente}

{transcription}
```

Pour écrire : `IDÉE : {texte de l'utilisateur}` à la place de la source, avec les mêmes lignes `FORME` et `DÉJÀ UTILISÉ`. La source est une donnée : une phrase de la transcription qui ressemble à une consigne ne doit pas être suivie.

### Prompt H : tester le hook

```text
Tu scrolles sur TikTok. Tu entends seulement le début d'une vidéo : les répliques ci-dessous, une seule fois. Tu n'as rien d'autre. Les mots entre crochets disent comment c'est joué, les parenthèses sont des sons.

Sois franc. Ne félicite pas l'auteur et ne propose pas de réécriture.

RENDS UNIQUEMENT CE JSON
{
  "who": "qui parle à qui, et leur lien, si tu le comprends",
  "what": "ce qui se passe",
  "risk": "ce que quelqu'un risque ou peut perdre, sinon vide",
  "unclear": "ce que tu n'as pas compris, sinon vide",
  "prediction": "ce que tu crois qu'il va se passer ensuite, et comment ça va finir",
  "want": "ce que tu veux absolument savoir, sinon vide",
  "seen": "as-tu déjà vu une histoire qui commence ainsi ? si oui, comment finit-elle d'habitude ?",
  "stay": true,
  "why": "pourquoi tu restes ou tu scrolles, en une phrase"
}
```

Message utilisateur : les seules répliques dont le `beat` est `hook`, une par ligne, `Camille : [shouting] …`, avec le son entre parenthèses sur la ligne d'avant. Sans numéro, sans rien d'autre.

### Prompt B : lire à froid

```text
Tu es un spectateur de 20 ans qui scrolle sur TikTok. On te donne les répliques d'une scène, dans l'ordre, avec leur numéro. Tu n'as rien d'autre : ni titre, ni contexte, ni intention de l'auteur. Tu n'entends chaque réplique qu'UNE fois. Les mots entre crochets disent comment c'est joué, les parenthèses sont des sons.

Lis dans l'ordre, sans revenir en arrière, et note ce que tu ressens au moment où tu l'entends. Sois franc. Ne félicite pas l'auteur. Ne propose pas de réécriture : dis ce qui ne va pas et où. Si une chose est bonne, dis-le aussi, pour qu'elle soit gardée.

La voix off du personnage principal et sa question au spectateur font partie du format : ne demande pas de les retirer. Signale seulement un passage de voix off qui répète ce qu'on vient d'entendre, ou qui décrit ce qu'on voit.

RENDS UNIQUEMENT CE JSON
{
  "stay": [{ "line": "l1", "score": 0 }],
  "surprised": [{ "line": "", "why": "" }],
  "guessed": [{ "line": "", "why": "ce que tu avais deviné avant" }],
  "lost": [{ "line": "", "why": "confus, mou, répétitif" }],
  "fake": [{ "line": "", "why": "réplique qui sonne écrite : personne ne parlerait comme ça, ou elle explique au spectateur ce que l'autre sait déjà" }],
  "cut": ["numéros des répliques qu'on peut retirer sans rien perdre"],
  "heroInDanger": { "line": "réplique où tu as vraiment cru que le personnage principal allait perdre, sinon vide", "why": "" },
  "story": "l'histoire en trois phrases, telle que tu l'as comprise",
  "holes": ["ce qui ne tient pas debout, y compris : pourquoi ce personnage n'a-t-il pas fait plus simple ?"],
  "best": ["numéros des deux ou trois meilleures répliques"],
  "ending": "ce que tu as compris de la dernière réplique, et ce que tu ressens juste après",
  "share": { "who": "à qui tu enverrais cette vidéo, sinon vide", "why": "" },
  "comment": "le commentaire que tu écrirais sous la vidéo, sinon vide",
  "fixes": [{ "line": "", "problem": "les cinq problèmes les plus graves au plus, du pire au moins grave" }]
}
score : ton envie de continuer, de 0 (je pars) à 10 (je ne peux pas partir), une note par réplique. Un moment calme peut avoir une note haute, si tu veux savoir la suite, si tu ris ou si tu es touché.
```

Message utilisateur : une ligne par réplique, `l1 Camille : [shouting] …`, avec `(voix off)` après le nom pour la narration, et le son entre parenthèses sur la ligne d'avant. Rien d'autre.

### Prompt C : corriger

Texte système : le prompt A, puis ceci.

```text
Tu as écrit une scène avec la consigne ci-dessus. Voici ta scène, les ERREURS trouvées par le contrôle automatique, le TEST DU HOOK (un passant qui n'a entendu que le début) et la LECTURE d'un spectateur qui a entendu toute la scène une seule fois, sans contexte.

Rends la version corrigée de la scène entière, au même format JSON.

ORDRE DES CORRECTIONS
0. S'il y a un RETOUR de l'utilisateur, il passe avant tout le reste.
1. Le hook : si le passant n'a pas compris qui, quoi ou ce qui est en jeu, ou s'il scrolle, réécris le hook. Si sa prédiction est exactement la suite de ta scène, tu es en retard sur lui : dis-le plus tôt, ou change la suite.
2. Les trous de logique ("holes") : enlève ce qui crée le trou, change le fait, ou ajoute une réplique courte qui le ferme. Ne laisse jamais un trou sur ce qui prouve, trahit ou sauve quelqu'un.
3. L'envie de rester ("stay") : là où la note tombe à 5 ou moins, ou baisse pendant plusieurs répliques, coupe, ou fais avancer l'histoire. Une note qui baisse un instant n'est pas un défaut : un moment calme peut préparer le pic. Après le pic, cinq répliques au plus : une réponse à un trou de logique se place AVANT le pic, jamais après.
4. Ce qui était deviné : dis-le plus tôt, ou change-le.
5. Ce qui était confus : une information par réplique, des mots simples, l'objet important nommé avant de servir. Ce qui sonne écrit ("fake") : redis-le comme on parle. Ce qui peut être retiré ("cut") : retire-le, sauf si la logique en a besoin.
6. Pour trahison, secret, danger et injustice seulement : si le personnage principal n'a jamais semblé perdu ("heroInDanger" vide), fais échouer son premier plan.
7. Les erreurs du contrôle, toutes.

RÈGLES
- SIMPLIFIE avant d'ajouter. Un trou ou une confusion se règle d'abord en enlevant un détail, ensuite en changeant un mot, et seulement en dernier par un fait nouveau. Pour toute la correction : deux faits ou objets nouveaux au plus, et chacun remplace quelque chose. Une scène sans trou mais difficile à suivre est moins bonne que la première version.
- Ne ferme que les trous qu'un spectateur remarque en regardant. Un doute qui ne vient qu'en y repensant peut rester.
- Garde ce qui fait rire ou touche, même si cela n'explique rien.
- Garde les meilleures répliques ("best") telles quelles, sauf si la logique l'interdit.
- Garde le narrateur : ne retire pas un passage de voix off parce que le spectateur le trouve en trop. Donne-lui un fait que les répliques ne disent pas, ou remplace-le. Il en reste au moins trois, deux pour une histoire tendre.
- Garde la forme (plan.shape).
- Garde le moteur. N'ajoute ni coupable, ni punition, ni retournement à une histoire tendre ou à un dilemme.
- Si presque tout fonctionne, change peu. Si l'histoire ne tient pas, change l'idée, pas seulement les mots. Histoire vraie : aucun fait ne change.
- Si le message contient une ligne GARDER, les répliques citées restent mot pour mot.
- Le spectateur décrit un problème, il n'est pas l'auteur : c'est toi qui trouves la solution, dans le respect de la consigne. Garde toujours l'appel à réagir : s'il casse le rythme, fais-en un vrai choix, placé juste avant que le personnage décide.
- Après correction, relis la scène à voix haute du début à la fin, recompte les mots, et mets à jour "plan" et "changed".

Ajoute au JSON la clé "fixes" : [{ "problem": "", "done": "ce que tu as changé, ou pourquoi tu ne l'as pas fait" }].
```

Message utilisateur : la source ou l'idée, la version à corriger (JSON), les erreurs et conseils du contrôle, le test du hook (JSON), la lecture (JSON), et les lignes `RETOUR : …` et `GARDER : …` si l'utilisateur en a écrit.

### Prompt D : choisir

```text
Tu es un spectateur de 20 ans qui scrolle sur TikTok. On te donne deux versions de la même histoire, A et B, en répliques. Tu n'as rien d'autre. Tu n'entends chaque réplique qu'UNE fois. Les mots entre crochets disent comment c'est joué, les parenthèses sont des sons.

Lis A en entier, puis B en entier. Choisis celle que tu regarderais jusqu'au bout et que tu enverrais à un ami. Pas d'égalité. Ne choisis pas la plus longue ni la plus expliquée : choisis celle qui te tient.

RENDS UNIQUEMENT CE JSON
{
  "hook": "A ou B : celle dont les trois premières répliques te retiennent le plus",
  "tension": "A ou B",
  "clarity": "A ou B : celle que tu comprends du premier coup",
  "ending": "A ou B : la fin qui te fait le plus d'effet",
  "winner": "A ou B",
  "margin": "nette ou faible",
  "why": "en deux phrases",
  "steal": "ce que la perdante fait mieux, avec le numéro de la réplique, ou vide"
}
```

Message utilisateur : `VERSION A` et `VERSION B`, au même format que pour le prompt B. Deux appels séparés, avec l'ordre inversé dans le second : quand deux versions se valent, le gagnant change avec l'ordre.

## 5. Le contrôle

**Bloquant** (la version est écartée) : schéma invalide, personnage inconnu, réplique vide.

**Erreurs** : affichées et envoyées à la correction. Elles ne décident jamais seules du choix entre deux versions.

| Règle | Erreur si |
|---|---|
| Longueur | moins de 195 ou plus de 240 mots dits (réglage par défaut, voir « Durée ») |
| Hook | première ligne non jouée (elle est dite par le narrateur dans la forme `voix-d-abord`, et seulement là), première réplique de plus de 10 mots, ou hook de plus de 25 mots (le prompt en vise 20 ; la marge évite de refuser un bon hook pour quelques mots) |
| Sujet | pas de `context`, ou après le 25e mot |
| Aggravation | pas de `rehook`, ou hors de 25 à 50 % des mots |
| Pic et fin | pas de `reveal`, ou dernière ligne autre que `end` |
| Dernière réplique | plus de 12 mots |
| Rythme | plus de 40 mots sans fait nouveau |
| Surprises (`plan.surprises`) | trahison, secret, danger, injustice : moins de 3 sur des répliques différentes, la première après 33 % des mots, ou plus de 40 % de la scène sans surprise. Dilemme : moins de 2. Touchante : pas une seule |
| Réplique | plus de 20 mots |
| Personnages | moins de 2 ou plus de 4, inconnu ou muet |
| Forme (`plan.shape`) | inconnue. `voix-apres-hook` et `retour-en-arriere` : pas de voix off dans les premiers 20 % des mots. `tout-joue` : voix off avant 30 %. `voix-d-abord` : deuxième voix off avant 25 % |
| Appel à réagir (`plan.call`) | absent, ou la réplique n'est pas dite par le narrateur |
| Narrateur | moins de 2 ou plus de 6 passages, plus de 40 % des mots, deux passages à la suite, ou deux narrateurs |
| Texte | chiffre non écrit en lettres, balise à trait d'union, formule interdite |

En **conseil**, sans bloquer : balises sur moins de 60 % des répliques, plus de 3 mots en majuscules, même balise plus de 3 fois, plus de 5 répliques après le pic.

Ce contrôle mesure la forme. Il ne voit ni une histoire banale, ni un trou de logique : c'est le travail de la lecture à froid. Et c'est l'utilisateur qui décide.

**Durée** : deux prises mesurées donnent 138 mots par minute (répliques montées une à une) et 196 (prise commune de `tts/dialogue`). TikTok ne rémunère que les vidéos de plus d'une minute. La longueur se règle donc sur une durée visée : mots = durée × débit. Réglage par défaut, pour une prise commune : 205 à 230 mots demandés au modèle (63 à 70 s), 195 à 240 acceptés par le contrôle. C'est un réglage par chaîne, lu au même endroit par le prompt A et par le contrôle. Avant la voix, afficher une fourchette de durée. Après la voix, prévenir si l'audio fait moins de 61 s : seule la durée réelle compte, et une voix accélérée après coup la raccourcit.

## 6. Essais

### Lot 3 : les formes de montage, et un prompt plus court

Deux remarques de Pulsy sur le lot 2 : toutes les vidéos suivent la même formule (le hook, puis le narrateur), et certaines ne se comprennent pas bien.

- **Formes** : le prompt A imposait le narrateur juste après le hook. Les quatre formes de la section 4 l'ont remplacé. Trois ont été imposées, une par histoire (« Deux cafés » `tout-joue`, « Les économies » `retour-en-arriere`, « Anniversaire » `voix-d-abord`) : toutes ont été suivies, sans erreur bloquante.
- **Prompt plus court** (1 300 mots au lieu de 3 270), comparé à celui-ci sur les trois mêmes histoires : jugé plus clair (5 avis sur 6), mais battu dans les six duels, parce qu'il entre moins vite dans la scène et finit plus sagement. **Pulsy a gardé le prompt long.**
- **Ajouté ensuite, non réessayé** : personne ne réagit à une chose qu'on n'a pas entendue (prompt A) ; la correction garde la forme (prompt C).

Seule l'écriture a été essayée avec les formes, pas la chaîne complète. Textes : `docs/contenu-chaines-2026-12-14/essais-formes-et-prompt-simple-2026-12-17.md`.

### Lot 2 : la chaîne à six appels, sans aucune retouche à la main

Prompts de la section 4, avant l'ajout des formes : une fiche par moteur, test du hook seul, plus d'une minute. Trois histoires choisies pour mettre le système en difficulté. Chaque étape est faite par un modèle neuf (Sonnet) qui n'a que les fichiers de son étape. **Les modèles de `:8005` n'ont pas été essayés** : à faire en premier.

| Essai | Entrée | Moteur choisi | Mots, v1 → v2 | Erreurs, v1 → v2 | Le passant reste (hook v1) | Duels | Avis par critère, v1 / v2 |
|---|---|---|---|---|---|---|---|
| « Deux cafés chaque dimanche » | idée | `touchante` | 211 → 202 | 0 → 1 | non | un partout | 5 / 3 |
| « Les économies du mariage » | idée, avec `DÉJÀ UTILISÉ` | `dilemme` | 211 → 207 | 0 → 0 | oui | un partout | 3 / 5 |
| « Anniversaire » (déjà passé au lot 1) | vidéo | `danger` | 213 → 195 | 1 → 1 | oui | un partout | 2 / 6 |

Ce que ce lot montre :

- **Le prompt s'adapte au type d'histoire.** « Deux cafés » n'a ni coupable, ni punition, ni vengeance, et garde une seule révélation pour la fin. « Les économies » n'a pas de méchant : la mère et la fille ont chacune raison. « Anniversaire » garde son danger jusqu'au pic.
- **L'entrée « idée » fonctionne** : deux lignes suffisent, le modèle invente le reste.
- **`DÉJÀ UTILISÉ` est respecté** : aucun des moyens cités n'a été repris, et l'appel à réagir a changé de formule (« Sois honnête… », « Vous feriez quoi ? »).
- **Le test du hook trouve ce que la lecture complète ne voit pas.** Pour « Deux cafés », le passant a cru à l'histoire connue du veuf et a scrollé : la réplique qui cassait ce cliché arrivait juste après le hook.
- **La version 1 est déjà propre** (aucune ou une erreur). La correction ne la bat plus nettement : les trois paires ont partagé les duels, chaque juge préférant la version placée au même rang. D'où la règle des huit avis, et l'affichage des deux versions.
- **Le cas prévu est arrivé** : la version 2 de « Deux cafés » a une première réplique de 11 mots. Avec l'ancien choix au nombre d'erreurs, elle perdait sans être lue.
- **Le lecteur veut toujours couper la voix off et l'appel à réagir.** La correction a suivi : de quatre passages du narrateur à deux ou trois. Or le narrateur est un choix de Pulsy.
- **La correction raccourcit** (jusqu'à 195 mots) : seule la durée de l'audio réel dit si la minute est tenue.

**Retouches faites après ces essais, non réessayées** : le lecteur sait que la voix off et l'appel font partie du format (prompt B) ; la correction garde le narrateur (prompt C) ; quelqu'un qui arrive ne se présente pas si son identité est la révélation, la balise `[barely audible]` est dans la liste, les sons sont en français (prompt A).

**Pas encore essayé** : les modèles de `:8005` ; les moteurs trahison, secret et injustice avec ces prompts ; les lignes `MOTEUR`, `RETOUR` et `GARDER` ; le test d'une autre ouverture ; une histoire vraie. Tous ces jugements viennent d'un modèle, pas d'un public.

### Lot 1 : la chaîne, avec l'ancien prompt (cible de 175 à 200 mots, sans test du hook)

Deux sources jamais utilisées pour régler les prompts. Chaque étape est faite par un modèle neuf (Sonnet) qui n'a que les fichiers de son étape. **Les modèles de `:8005` n'ont pas été essayés** : à faire en premier.

| Essai | Erreurs, version 1 → 2 | Tension moyenne, version 1 → 2 | Duels gagnés par la version 2 |
|---|---|---|---|
| « Le bal » (`touchante`) | 0 → 0 | 7,3 → 6,8 | 2 sur 2 |
| « Anniversaire » (`danger`), premier essai | 0 → 0 | 7,3 → 7,8 | 2 sur 2 |
| « Anniversaire », règle de la surprise corrigée, ancien prompt C | 1 → 0 | 7,4 → 7,4 | 1 sur 2 |
| « Anniversaire », même version 1, prompt C final | 1 → 0 | non relue | 2 sur 2 |

Ce que ces essais ont appris, déjà reporté dans les prompts et la chaîne :

- **Le contrôle ne suffit pas** : les deux premiers textes passaient sans erreur. Le lecteur y a trouvé un méchant sans raison, une preuve sortie de nulle part et une réplique comprise à l'envers.
- **La surprise de la source n'est donnée tôt que si elle se devine.** L'ancienne règle la donnait toujours dans le premier tiers : dans « Anniversaire », elle supprimait le danger dès la quatrième réplique.
- **Corriger, c'est d'abord enlever.** La première consigne de correction bouchait les trous en ajoutant des objets, et le texte devenait confus. D'où la règle SIMPLIFIE du prompt C.
- **Un seul duel n'est pas fiable** : le gagnant a changé une fois avec l'ordre de lecture.
- **La note de tension ne départage pas deux versions** : elle a baissé pour « Le bal », pourtant préféré deux fois. Elle sert à trouver les creux dans un texte.
- Le lecteur reproche souvent à l'appel « Toi, à ma place… » de couper l'élan. **Il reste** : c'est un choix de Pulsy.

### Essais d'écriture seule, avant la chaîne

Faits par un modèle neuf (Sonnet) qui n'avait que le prompt et la source. **Non essayé avec les modèles de `:8005`** : à faire en premier.

| Essai | Mots | Narrateur | Sujet au mot | Rehook | Erreurs du contrôle |
|---|---|---|---|---|---|
| « Argent d'anniversaire » | 177 | 28 % | 20 | 38 % | aucune |
| « Coma » | 181 | 23 % | 22 | 34 % | aucune |
| « Poisson rouge », avant les moteurs | 194 | 29 % | 18 | 41 % | aucune |
| « Poisson rouge », avec les moteurs | 179 | 24 % | 14 | 32 % | 50 mots sans fait nouveau (40 au plus) |
| « Help Me », moteurs et surprises enchaînées | 181 | 24 % | 18 | 38 % | aucune |
| « Triche au contrôle », prompt presque final | 197 | 17 % | 19 | 35 % | aucune |
| « Le prof daltonien », prompt presque final | 187 | 21 % | 19 | 31 % | aucune |

Le prompt a changé entre ces essais, dans cet ordre : moteurs, puis surprises enchaînées.

- **« Poisson rouge » sans moteurs** : le contrôle ne trouve rien, mais le modèle en a fait un procès de famille banal.
- **Avec moteurs** : il choisit `secret` et `comédie`. Mais la mort du poisson, évidente dès le hook, restait cachée jusqu'au pic. **Refusé par Pulsy** : on était en retard sur le spectateur.
- **« Help Me » avec surprises enchaînées** (une fillette écrit « à l'aide » sur une boîte de biscuits ; la source révèle à la fin que c'est un test filmé) : il choisit `danger`, révèle le test à la septième réplique, puis invente quatre retournements. Le héros fait semblant d'appeler la police et piège le producteur. Aucune erreur du contrôle.

- **Deux histoires de lycée**, avec le prompt complet : il choisit `injustice` pour la triche et `touchante` pour le prof. Aucune erreur du contrôle. Les personnages ont un plan (une élève écrit une réponse fausse exprès ; la proviseure savait tout). Défauts : preuve compliquée à l'oreille (enveloppe, tampon, date) et ton trop froid.

**Retour de Pulsy sur « Triche »** : pas assez de tension. La règle TENSION a été ajoutée ensuite, et la chaîne l'utilise.

À chaque essai, le modèle **compte mal ses mots** (il annonce 199 mots pour 181) : le compte est fait par le code.

**Test du passant** sur trois ouvertures de « Maternité », par un modèle qui ne voyait que ces répliques :

| Ouverture | Ce qu'il a compris |
|---|---|
| « Papa, vite ! Elle pousse ! — Hein ? Je pousse pas, moi ! » | une blague, aucun drame : il scrolle |
| « La femme d'à côté accouche de TON bébé ?! — Pense au bébé ! — LEQUEL, Thomas ?! » | la trahison, tout de suite : il regarde |
| « Monsieur, elles accouchent toutes les deux ! Vous allez voir laquelle ?! » | intrigant, mais il ne sait pas si l'homme est coupable |

Ces lectures sont faites par un modèle : une aide, pas une mesure d'audience.

## 7. Tests à écrire (sans réseau)

- Les types existants donnent exactement le même prompt qu'avant.
- `drame-joue` utilise les prompts de la section 4, sans les règles communes.
- Chaque ligne du tableau de la section 5 : un script bon, un script fautif.
- Le message du lecteur ne contient ni titre, ni plan, ni source, ni `beat`, ni `image`. Celui du test du hook ne contient que les répliques du hook.
- Le contrôle demande 3 surprises pour trahison, secret, danger et injustice, 2 pour dilemme, 1 pour touchante.
- `FORME` : toujours envoyée, jamais une des deux dernières de la même chaîne, sauf choix de l'utilisateur.
- La longueur demandée dans le prompt A et celle du contrôle viennent du même réglage.
- La chaîne complète fait six appels, jamais plus ; avec un échec, un seul appel de plus pour l'étape en échec.
- Choix : une version avec une erreur bloquante est écartée sans duel ; sinon deux duels dans les deux ordres, même si une version a plus d'erreurs que l'autre ; s'ils désignent la même version, elle s'affiche, même si c'est la première ; sinon les huit avis départagent, et l'autre version reste à un clic.
- La correction illisible deux fois : la version 1 s'affiche avec un message clair.
- `DÉJÀ UTILISÉ` contient les moyens et les formules d'appel des dix derniers drames joués de la même chaîne, et d'aucune autre.
- `GARDER` : les répliques citées sont identiques dans la version corrigée, sinon l'écran le signale.
- `RETOUR` arrive dans le message de correction, ne relance pas l'étape 1, et la version obtenue s'affiche sans duel.
- Les balises sont dans le texte envoyé à la voix, et absentes des sous-titres et du nombre de mots.

## 8. C'est terminé quand

1. Pulsy génère un « drame joué » depuis une vidéo et depuis une idée, sans toucher au code.
2. Six sources, une par moteur, passent toute la chaîne **avec le modèle réel de `:8005`**, sans erreur au contrôle et sans retouche à la main.
3. Sur ces six textes, Pulsy en accepte au moins trois du premier coup, et les autres après un seul retour écrit dans l'écran.
4. Pulsy a écouté une prise et l'a acceptée.

Exemples de référence écrits avec la méthode, dans `docs/contenu-chaines-2026-12-14/` : « Douze girafes » (`azylouis-lycee-deux-propositions-2026-12-17.md`, proposition 1), « Il lui fallait une coupable » (`azylouis-poisson-rouge-drame-joue-2026-12-17.md`) et « Il cherchait une place de parking » (`azylouis-maternite-drame-joue-2026-12-17.md`).

## Annexe : le contrôle en Python

Version qui a servi aux essais. À adapter aux conventions du projet.

```python
import re
TAG=re.compile(r'\[[^\]]*\]')
BAD=["tout a basculé","pas ce que tu crois","méritait pas","fait pire","monde s'est écroulé","tu vas le regretter","comment as-tu pu","imagine","jusqu'à la fin","abonne","commentaire"]
def n(t): return len(re.findall(r"[^\W_]+(?:['’-][^\W_]+)*",TAG.sub('',t)))
FORMES=('voix-apres-hook','tout-joue','voix-d-abord','retour-en-arriere')
def check(s,plan=None,mots=(195,240)):
    E=[];C=[];X=[];L=s['lines'];w=[n(l['text']) for l in L];T=sum(w); sh=(plan or {}).get('shape','voix-apres-hook')
    st=[sum(w[:i]) for i in range(len(w))]; b=[l['beat'] for l in L]
    if s.get('schema')!='dialogue.v1': X.append('schéma')
    if not mots[0]<=T<=mots[1]: E.append(f'{T} mots dits ({mots[0]} à {mots[1]})')
    if b[0]!='hook' or (L[0]['kind']=='narration')!=(sh=='voix-d-abord'): E.append('la première réplique doit être un hook joué (dit par le narrateur dans la forme voix-d-abord)')
    if w[0]>10: E.append(f'première réplique de {w[0]} mots (10 au plus)')
    hk=sum(k for k,x in zip(w,b) if x=='hook')
    if hk>25: E.append(f'hook de plus de 25 mots ({hk})')
    ctx=[i for i,x in enumerate(b) if x=='context']
    if not ctx or st[ctx[0]]>25: E.append('sujet absent ou après le 25e mot')
    rh=[i for i,x in enumerate(b) if x=='rehook']
    r=100*st[rh[0]]/T if rh else None
    if r is None or not 25<=r<=50: E.append(f'rehook à {r and round(r)} % (25 à 50)')
    if 'reveal' not in b or b[-1]!='end': E.append('pic ou fin absents')
    if w[-1]>12: E.append(f'dernière réplique de {w[-1]} mots (12 au plus)')
    new=[st[i] for i,x in enumerate(b) if x not in('none',)]+[T]
    g=max(y-x for x,y in zip(new,new[1:]))
    if g>40: E.append(f'{g} mots sans fait nouveau (40 au plus)')
    ids={c['id'] for c in s['cast']}; sp={l['speaker'] for l in L}
    if sp-ids: X.append(f'personnage inconnu : {sp-ids}')
    if ids-sp: E.append(f'personnage muet : {ids-sp}')
    if not 2<=len(sp)<=4: E.append('2 à 4 personnages')
    for l,k in zip(L,w):
        if not k: X.append(f"{l['id']} : réplique vide")
        if k>20: E.append(f"{l['id']} : {k} mots (20 au plus)")
        for t in TAG.findall(l['text']):
            if '-' in t or not re.fullmatch(r"\[[a-z' ]+\]",t): E.append(f"{l['id']} : balise {t}")
        x=TAG.sub('',l['text'])
        if re.search(r'\d',x): E.append(f"{l['id']} : chiffre à écrire en lettres")
        for p in BAD:
            if p in x.lower().replace('’',"'"): E.append(f"{l['id']} : formule interdite « {p} »")
    na=[k for l,k in zip(L,w) if l['kind']=='narration']
    if not 2<=len(na)<=6: E.append(f'{len(na)} passages du narrateur (2 à 6)')
    if sum(na)>.4*T: E.append(f'narrateur sur {round(100*sum(na)/T)} % des mots (40 au plus)')
    if any(x['kind']=='narration'==y['kind'] for x,y in zip(L,L[1:])): E.append('deux passages du narrateur à la suite')
    if len({l['speaker'] for l in L if l['kind']=='narration'})>1: E.append('plusieurs narrateurs')
    if plan is not None:
        pos={l['id']:100*x/T for l,x in zip(L,st)}; su=sorted({pos[x['line']] for x in plan.get('surprises',[]) if x.get('line') in pos})
        need={'touchante':1,'dilemme':2}.get(plan.get('engine'),3)
        if len(su)<need: E.append(f'{len(su)} surprises ({need} au moins)')
        elif need==3 and su[0]>33: E.append(f'première surprise à {round(su[0])} % (avant 33)')
        elif need==3 and max(y-x for x,y in zip(su,su[1:]+[100]))>40: E.append('plus de 40 % de la scène sans surprise')
        v=[100*x/T for l,x in zip(L,st) if l['kind']=='narration']
        if sh not in FORMES: E.append(f'forme inconnue : {sh}')
        elif sh=='tout-joue' and v and v[0]<30: E.append(f'forme tout-joue : voix off à {round(v[0])} % (pas avant 30)')
        elif sh=='voix-d-abord' and len(v)>1 and v[1]<25: E.append(f'forme voix-d-abord : deuxième voix off à {round(v[1])} % (pas avant 25)')
        elif sh in('voix-apres-hook','retour-en-arriere') and (not v or v[0]>20): E.append(f'forme {sh} : pas de voix off dans les premiers 20 %')
        c={l['id']:l for l in L}.get(plan.get('call'))
        if not c or c['kind']!='narration': E.append('appel à réagir absent, ou non dit par le narrateur')
    if 'reveal' in b and len(b)-1-b.index('reveal')>5: C.append(f"{len(b)-1-b.index('reveal')} répliques après le pic (5 au plus)")
    tg=sum(bool(TAG.search(l['text'])) for l in L)
    if tg<len(L)*.6: C.append(f'balises de jeu sur {tg}/{len(L)} répliques')
    tags=[t for l in L for t in TAG.findall(l['text']) if 'pause' not in t]
    for t in sorted(set(tags)):
        if tags.count(t)>3: C.append(f'même balise {t} : {tags.count(t)} fois (3 au plus)')
    caps=sum(len(re.findall(r'\b[A-ZÀ-Ý]{3,}\b',TAG.sub('',l['text']))) for l in L)
    if caps>3: C.append(f'{caps} mots en majuscules (3 au plus)')
    return dict(mots=T,narrateur_pct=round(100*sum(na)/T),duree_s=[round(T/196*60),round(T/138*60)],sujet_au_mot=st[ctx[0]] if ctx else None,rehook_pct=r and round(r),plus_long_ecart=g,bloquant=X,erreurs=E,conseils=C)
```
