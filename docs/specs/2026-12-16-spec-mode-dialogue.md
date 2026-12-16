# Spec : mode « dialogue » (vidéos à plusieurs voix)

Pour deux agents : un sur `:8005` (écriture et voix), un sur CozyClay (image). La section 4 est le contrat commun : elle se fait en premier. Rien n'est codé. Dépend de `2026-12-16-spec-voix-importee-et-vitesse.md`, à faire avant.

## 1. But

Faire des vidéos où les personnages se parlent vraiment, avec une voix par personnage, de l'écriture jusqu'à l'image, sans recopier les textes à la main.

- C'est un **nouveau mode, à côté** de `narration`, `elevenlabs` et `drama3`. Ces trois modes ne changent pas : mêmes prompts, mêmes réponses.
- Le mode garde ce qui marche déjà : hook, rehook, relances, rétention, vraie fin.
- L'utilisateur choisit un **type de vidéo**. Le type règle la structure ; un profil de chaîne peut ensuite préciser le ton.

## 2. Ce que les essais ont appris (2026-12-16)

| Essai | Retour | Règle à garder |
|---|---|---|
| Répliques générées une par une | pas naturel | toutes les voix dans **une même prise** |
| Récit haché entre narration et dialogue, 4 voix en 53 s | voix peu naturelles | peu de voix, des blocs de récit nets |
| Dialogue pur, 2 voix, sans narrateur | pas de hook ni de relances, trop mou | la structure passe avant le dialogue |
| Récit à la première personne avec courtes réponses, 2 voix, 258 mots, ×1,2 | **validé** | modèle de référence du type « Récit vécu » |

## 3. Les types de vidéo

| Type (`videoType`) | Narrateur | Durée visée | Voix | Pour quoi |
|---|---|---|---|---|
| `recit-vecu` | « je », celui qui l'a vécu ; il parle aussi dans la scène | 61 à 90 s | 2 à 3 | secret, découverte, retrouvailles |
| `confrontation` | « je », ou presque absent | 61 à 90 s | 2 à 4 | accusation, injustice, preuve qui retourne tout |
| `histoire-touchante` | 3e personne, très peu de phrases | 25 à 45 s | 2 à 3 | un manque, un geste, une révélation |
| `couple` | « je » qui parle à « tu », coupé par de vraies répliques | 61 à 90 s | 1 à 2 | rupture, malentendu, aveu |
| `histoire-longue` | au choix | 3 à 8 min | 2 à 5 | 3 à 5 actes, un retournement au milieu |

Les types sont des données (un dictionnaire), pas des conditions dispersées dans le code : en ajouter un ne demande qu'une entrée et un test.

### 3.1 Règles communes
1. **Hook** : la première phrase est un conflit, une découverte ou un manque, avec un détail précis. Elle se comprend seule. Jamais de présentation ni de décor. Trois hooks proposés.
2. **Contexte** : deux phrases au plus, après la première montée.
3. **Relances** : un **fait nouveau** toutes les 10 à 20 s (toutes les 45 à 60 s dans une histoire longue). Jamais une formule creuse (« attends la suite »).
4. **Rehook** : entre 30 et 40 % de la durée, un retournement ou un nouvel enjeu.
5. **Révélation** : elle vient d'un fait ou d'un geste qui se voit, pas d'une explication.
6. **Fin** : une vraie résolution. Une seule question au spectateur, seulement pour `recit-vecu` et `confrontation`. Pas de morale.
7. **Réplique utile** : chaque réplique fait avancer l'histoire ou révèle quelqu'un. Deux personnages n'ont pas la même façon de parler.
8. **Naturel** : phrases courtes, langue parlée, hésitations rares. Balises de voix seulement si elles changent le jeu ; jamais `[slowly]` ni `[whispers]` par habitude. Pas de balise de musique ni de bruitage.
9. **Équilibre** : pas de bloc de narration de plus de 25 s sans une réplique ou une image forte.
10. **Faits** : dans une fiction, les répliques peuvent être écrites à partir de la scène. Pour une histoire présentée comme vraie sur des personnes réelles, aucune citation inventée.

La règle 10 contredit volontairement deux consignes existantes (« n'ajoute pas de dialogue », « ne crée aucune citation ») : le mode a donc **son propre bloc d'instructions**. Il réutilise `ORAL_WRITING_RULES`, mais pas tel quel `TRANSLATION_EDITORIAL_RULES`.

### 3.2 Contrôle du script avant la voix
Calculé par le code, sans modèle :
- premier élément marqué `hook` ; rehook présent et placé entre 25 et 45 % ; écart maximal entre deux relances respecté ;
- durée estimée dans la fourchette du type ;
- au moins deux voix (sauf `couple`), chacune attribuée ; aucun personnage muet ; 10 voix au plus ;
- aucune balise inconnue ni nom de personnage dans le texte dit.

Jugé par un modèle, en conseil seulement : force du hook, fait nouveau réel dans chaque relance, naturel des répliques, voix distinctes.

Un contrôle calculé qui échoue donne une phrase claire et propose une correction. L'utilisateur peut passer outre **avant** la voix, jamais sans le savoir.

## 4. Contrat commun : le script de dialogue

```json
{
  "schema": "dialogue.v1",
  "videoType": "recit-vecu",
  "title": "Les grains de beauté",
  "hooks": ["…", "…", "…"],
  "cast": [
    { "id": "pere", "name": "Père", "look": "tatoueur, la cinquantaine", "voiceId": "…" },
    { "id": "fille", "name": "Cliente", "look": "18 ans", "voiceId": "…" }
  ],
  "lines": [
    { "id": "l1", "speaker": "pere", "kind": "narration", "beat": "hook", "text": "Cette cliente a les grains de beauté de ma fille disparue.", "image": "gros plan du poignet" },
    { "id": "l2", "speaker": "fille", "kind": "dialogue", "beat": "hook", "text": "Ça va, monsieur ? Vous tremblez.", "image": "elle lève les yeux" }
  ]
}
```

- `kind` : `narration` (dit au spectateur) ou `dialogue` (dit dans la scène). Le même personnage peut avoir les deux, dans deux lignes séparées.
- `beat` : `hook`, `context`, `relance`, `rehook`, `reveal`, `end` ou `none`.
- `text` peut contenir des balises de voix ; le texte dit est le même sans les balises.
- `image` décrit ce qu'on voit. C'est une aide au plan, pas un ordre de cadrage.

Après la voix, on ajoute :

```json
{
  "audio": { "path": "…", "originalPath": "…", "tempo": 1, "durationSec": 78.96, "cost": 651 },
  "segments": [{ "line": "l1", "speaker": "pere", "start": 0.0, "end": 2.8 }],
  "words": [{ "w": "Cette", "s": 0.0, "e": 0.2, "line": "l1", "speaker": "pere" }]
}
```

### 4.1 Les voix : une distribution validée, pas un choix libre

Le modèle **propose**, l'utilisateur **valide à l'oreille**, la liste **garde la décision**.

**La liste de base (`distribution`)** est une donnée, une entrée par voix : `voiceId`, nom, genre, tranche d'âge (une ou deux), caractère, rôles conseillés, rôles à éviter, `status` (`candidate`, `shortlisted`, `validated` ou `rejected`), extrait, date et épisode de validation. Elle vit côté `:8005`, qui la sert par `GET /voice-cast` ; CozyClay la lit et n'en tient pas une copie.

**Choisir une voix pour un personnage**, dans cet ordre :
1. **Personnage récurrent** : il garde sa voix. Une table par chaîne relie le personnage à son `voiceId`. Changer sa voix demande l'accord de l'utilisateur.
2. **Nouveau personnage** : le modèle choisit dans les voix `validated`, d'après l'âge, le genre, le ton et le rôle. Deux personnages d'une même vidéo n'ont jamais la même voix ; préférer des timbres bien différents, surtout à genre et âge égaux.
3. **Aucune voix ne convient** : recherche dans la bibliothèque ElevenLabs (`GET /v1/shared-voices` : langue, genre, âge, ton, usage). Proposer trois candidates avec leur extrait gratuit. La voix choisie entre dans la liste.

**Interdits**
- Un `voiceId` inventé ou de mémoire : il vient de la liste ou d'une réponse de recherche.
- Une voix `candidate`, `shortlisted` ou `rejected` employée sans accord.
- Remplacer en silence une voix indisponible : erreur claire et proposition de remplacement.

**Avant de payer**, vérifier que chaque `voiceId` existe encore et marche avec `eleven_v4`, en français. Certaines voix de la bibliothèque ont un délai de retrait ou un tarif particulier (`min_notice_period_days`, `include_custom_rates` dans les filtres de l'API) : l'afficher avec la candidate.

**L'extrait ne suffit pas** : une voix peut être bonne seule et fausse dans un dialogue. Elle passe de `shortlisted` à `validated` après une première prise de dialogue écoutée et acceptée.

**Plusieurs voix par tranche d'âge.** Une tranche n'est pas une voix : il faut pouvoir réunir deux pères, trois amies ou deux enfants dans une même histoire sans les confondre. La liste est une grille : tranche d'âge × genre × caractère.

| Tranche | Âge à l'oreille | Minimum de voix validées, par genre |
|---|---|---|
| Enfant | 6 à 11 ans | 2 |
| Adolescent | 12 à 17 ans | 2 |
| Jeune adulte | 18 à 29 ans | 3 |
| Adulte | 30 à 49 ans | 4 |
| Âge mûr | 50 à 64 ans | 2 |
| Senior | 65 ans et plus | 2 |

Caractères à couvrir dans chaque tranche, autant que possible : **doux ou sensible**, **vif ou drôle**, **dur ou autoritaire**, **posé ou grave**. Une voix peut servir dans deux tranches voisines. Les minimums sont des cibles : une case vide s'affiche comme un manque, elle ne se remplit jamais toute seule.

### 4.2 Écouter et valider les voix

**Cette étape précède le développement du mode.** L'utilisateur doit pouvoir écouter, revenir plus tard et changer d'avis.

Page « Distribution » côté `:8005` :
- la grille ci-dessus, avec les cases pleines, incomplètes et vides ;
- pour chaque voix : lecture de l'extrait, réécoutable à volonté, boutons **Garder**, **Peut-être**, **Écarter**, tranche d'âge et caractère modifiables, note libre ;
- filtres par tranche, genre, caractère et état ; lecture à la suite de toutes les voix d'une case ; comparaison de deux voix l'une après l'autre ;
- recherche dans ElevenLabs pour remplir une case, avec ajout en `candidate` ;
- les choix sont enregistrés au fur et à mesure : la validation peut se faire en plusieurs fois. Une voix écartée reste visible et peut être reprise.

Les extraits viennent du champ `preview_url` d'ElevenLabs : **l'écoute est gratuite**. Garder une copie locale, car certains liens expirent. Ils ne disent pas tous le même texte ; un essai sur une phrase commune est possible, mais payant : bouton séparé, coût affiché, jamais lancé seul.

États : `candidate` → `shortlisted` (l'extrait plaît) → `validated` (une prise de dialogue écoutée et acceptée), ou `rejected`. Le modèle choisit dans `validated` ; il peut proposer une voix `shortlisted` pour un premier essai, en le disant.

### 4.3 Candidates de départ

Seules les quatre premières ont été acceptées dans un dialogue. Les autres sont rangées **d'après leur fiche ElevenLabs, sans écoute** : leur tranche et leur caractère sont à confirmer.

| Tranche | Genre | Voix | `voiceId` | Caractère | État |
|---|---|---|---|---|---|
| Adulte | H | Dorian | `R2zfCl7xyI0UyX6zoGu4` | naturel, père | `validated` |
| Jeune adulte | F | Natasha Asher | `2oMnSKxLeHBxE0KdeHJD` | douce, émotion | `validated` |
| Adolescent, jeune adulte | H | Noah | `FRY6vOtGqwamgAf39SwP` | naturel, réservé | `validated` |
| Narratrice | F | Léa | `KSyQzmsYhFbuOhqj1Xxv` | posée (narration courte) | `validated` |
| Narrateur | H | Hugo | `3Tp5mYhT9wrfnry9pzvV` | voix par défaut actuelle | `shortlisted` |
| Enfant, adolescent | F | Philippine | `Yx2a8qp2EqI9c5i8MzBo` | vive, dessin animé | `candidate` |
| Adolescent | F | Lucie (Jeune Fille Parisienne) | `KmqhNPEmmOndTBOPk4mJ` | douce, claire | `candidate` |
| Jeune adulte | F | Morgane | `ZYOBieLaunTiQrTrvNQq` | jeu intense | `candidate` |
| Jeune adulte | F | Emma | `Ka6yOFdNGhzFuCVW6VyO` | vive, sûre d'elle | `candidate` |
| Jeune adulte | H | Leon | `5hs4q0PzlPQREPpq7uQ9` | calme, sensible | `candidate` |
| Jeune adulte | H | Victor Realistic | `GPAQQPp9dazaB2bl4zg9` | anxieux, réaliste | `candidate` |
| Jeune adulte | H | Artem | `YyBPg232AeT4Ja06zxV6` | ambitieux | `candidate` |
| Adulte | F | Emilie (podcast) | `d3AXX0BlgJHYFCuH9X88` | chaleureuse, mère | `candidate` |
| Adulte | F | Mylene | `WQKwBV2Uzw1gSGr69N8I` | spontanée, amie | `candidate` |
| Adulte | F | Koraly (Expressive) | `F1toM6PcP54s45kOOAyV` | expressive | `candidate` |
| Adulte | F | Ingrid | `FFXYdAYPzn8Tw8KiHZqg` | claire, authentique | `candidate` |
| Adulte | H | Victor Belair | `Bb0LeFwVTiJxXB9sE5K6` | grave, posé | `candidate` |
| Adulte | H | Jules | `8qnuneLiGjGrT4A62CCe` | chaleureux, dynamique | `candidate` |
| Adulte | H | Alexandre (Calm, Warm) | `gP52hjM48hyNoVCbizxO` | calme, rassurant | `candidate` |
| Adulte | H | Marcel | `kENkNtk0xyzG09WW40xE` | voisin sympathique | `candidate` |
| Âge mûr | H | David (Professional Narrator) | `fEtpdogpDkBrq53KdupV` | autorité, grave | `candidate` |
| Âge mûr | H | Denis Landrieu | `FG8zfqqRYF7D00PJlTzj` | calme | `candidate` |
| Âge mûr | F | Loulou | `1T2MOlQA0Xp3hNv1dBxp` | enthousiaste | `candidate`, premier essai non retenu |
| Âge mûr | F | Valy | `JgQlYGzpXIS8wtMbmdFv` | accent du Sud | `candidate` |
| Senior | H | Voix grand père | `t4fHUMAMZxaaV2inHOnb` | conteur | `candidate` |
| Senior | H | Olivier D | `GFj5Qf6cNQ3Lgp8VKBwc` | vieil homme, personnage | `candidate` |
| Senior | H | HenryD-pro | `59dhv4BKONM60oDSKECM` | à découvrir | `candidate` |
| Senior | F | Grandma Clo | `EMuO6fFLrXKOryHzij6K` | tendre | `candidate`, premier essai non retenu |

**Manques connus** : garçon et fille de 6 à 11 ans, adolescents en général, femmes d'âge mûr et seniors. Aucune voix d'enfant en français trouvée avec la recherche « enfant » : essayer d'autres recherches et des voix jeunes et claires. Si rien ne convient, confier le récit à un adulte qui se souvient.

## 5. Lot A : `:8005`

Constats faits sur une copie du code du 2026-12-12 : à revérifier avant d'agir.

1. **Mode** : ajouter `dialogue` à `SCRIPT_MODES` (`app/services/ollama_service.py`), avec ses prompts et les types dans un fichier à part (par exemple `app/services/dialogue_prompts.py`). Attention : `normalize_script_mode` transforme aujourd'hui tout mode inconnu en `narration`, sans erreur. Vérifier aussi les endroits qui testent `{"narration", "drama3"}`.
2. **Écriture** : `POST /videos/{id}/translate/generate` accepte `scriptMode: "dialogue"` et `videoType`. Type absent ou inconnu : 422. Deux propositions au format de la section 4. Source possible : une vidéo (remix : garder la situation, changer le point d'entrée et la formulation) ou une idée libre (`generate-content`).
3. **Longues** : passer par le plan puis les morceaux, avec le même casting partout. Le plan place le rehook et le retournement du milieu.
4. **Enregistrement** : garder le JSON complet avec la proposition, et un texte lisible « Nom : réplique » dans `translation`. Le modèle de base n'a pas été lu : s'il faut une migration, s'arrêter et demander à l'utilisateur.
5. **Voix** : nouvelle route `POST /videos/{id}/tts/dialogue` `{ proposalId | script, voices, tempo, seed, stability, estimateOnly }`.
   - Appel ElevenLabs : `POST /v1/text-to-dialogue/with-timestamps`, `model_id: "eleven_v4"`, `language_code: "fr"`, `inputs: [{ text, voice_id }]`. Les temps viennent de la réponse (`voice_segments`, `alignment`) : pas besoin de Deepgram.
   - Au plus 2 000 caractères par demande (conseil ElevenLabs). Au-delà, couper **entre deux répliques**, de préférence à un changement de `beat`, et passer `previous_request_ids` (3 au plus ; « not supported by every model » : à vérifier pour v4 à l'écoute).
   - `estimateOnly: true` : nombre de caractères et coût estimé, sans rien générer. Repère : 651 crédits pour 1 480 caractères, soit 0,44 par caractère. Le coût réel vient de l'en-tête `character-cost`.
   - Une demande payante n'est **jamais** relancée toute seule, même après un délai dépassé. Chaque morceau réussi est gardé sur disque pour ne pas être repayé.
   - `tempo` : 1 par défaut, mêmes choix que dans la spec de la voix. Original conservé, temps recalculés.
   - Enregistrer un `TTSAudio` avec une voix `dialogue`. `tts/check` renvoie aussi `script`, `segments` et `words`.
6. **Interface** : choix du mode, puis du type ; une voix par personnage, proposée depuis la distribution (section 4.1), avec écoute de l'extrait, remplacement et recherche ; coût estimé avant de générer ; choix de la vitesse (aucune par défaut) ; lecture avec la réplique en cours mise en valeur.
7. **Tests** (sans réseau) : modes existants identiques à une capture faite avant ; chaque type produit le bon bloc ; 422 ; chaque contrôle de la section 3.2 ; choix des voix (récurrent, liste, aucune voix adaptée, voix retirée, deux personnages avec la même voix) ; découpage entre répliques ; aucune relance après un délai dépassé ; temps recalculés.

## 6. Lot B : CozyClay

1. **Import** : `video_create_episode { videoId }` reconnaît un script `dialogue.v1`. `episode.script` reste une liste de textes, pour ne rien casser ; ajouter `episode.dialogue` (`videoType`, `cast`, `lines`). Un script `dialogue.v1` peut aussi être passé directement, sans `videoId`.
2. **Voix** : `video_voice` utilise l'audio de dialogue de `:8005`. Sans `videoId`, il appelle le dialogue ElevenLabs en direct, à côté de `synthesizeDirect` (`elevenlabs-voice.mjs`), avec la clé du serveur et les mêmes règles de coût. Un dialogue n'est jamais lu par une seule voix en secours : erreur claire.
3. **Mots** : `words.json` porte `speaker` et `line`. `indexedWords` affiche le nom à chaque changement de personnage.
4. **Bouches** : remplir `shots[].says` automatiquement.
   - Seulement les lignes `dialogue`, et seulement si le personnage est dans le plan (`subject` ou `faces`).
   - Une réplique coupée entre deux plans : chaque plan reçoit sa part.
   - Un `says` écrit à la main l'emporte. Une ligne `narration` n'ouvre jamais la bouche, même si le narrateur est à l'image.
5. **Plan** : deux conseils, sans blocage.
   - Une réplique s'entend sur celui qui parle, sur celui qui écoute, ou sur l'objet dont on parle.
   - Les moments `hook`, `relance`, `rehook` et `reveal` méritent une image nouvelle.

   **Ne pas transformer la vidéo en suite de visages centrés** : les plans de coupe, inserts, plans larges et angles variés gardent leur place (règles de variété de `2026-12-08-spec-gestes-et-finitions.md`, section 2.1).
6. **Consignes** : le manuel, les messages du réalisateur et le skill disent que la voix est un narrateur hors champ. Garder cette phrase pour les épisodes à une voix, et ajouter une section dialogue : champ-contrechamp, plan de réaction, même côté de la ligne entre deux personnages, coupe de préférence au changement de personnage. Mêmes consignes côté MCP et côté agent.
7. **Sous-titres** : ne jamais mélanger deux personnages dans un même groupe. **Une couleur par personnage**, active par défaut en mode dialogue, jamais pour un épisode à une voix. La couleur est fixe pour un personnage récurrent, bien lisible sur fond clair et sombre, et différente du jaune du mot en cours (`&H0000D7FF&`). La narration reste en blanc, même quand le narrateur joue aussi dans la scène.
8. **Tests** (sans réseau) : épisode à une voix inchangé (même timeline, mêmes bouches, mêmes sous-titres) ; import ; `says` automatique, manuel, réplique coupée, narrateur à l'image ; sous-titres au changement de personnage, couleur par personnage, narration en blanc ; aucun repli sur une voix unique ; parité agent et MCP.

Fichiers principaux : `episode.mjs`, `nouveau-voice.mjs`, `elevenlabs-voice.mjs`, `plan.mjs`, `cast-skins.mjs`, `subtitles.mjs`, `manual.mjs`, `director-messages.mjs`, `bin/agent/video-studio-tools.mjs`, `mcp/video-studio.mjs`, `SKILL.md`. Limite de 250 lignes : mettre la logique dans un nouveau module (par exemple `dialogue.mjs`).

## 7. Ordre

0. **Avant tout développement du mode** : page d'écoute (section 4.2), puis validation par l'utilisateur. La suite ne commence qu'avec son accord explicite et au moins deux voix gardées par genre chez les jeunes adultes et les adultes. Les autres tranches peuvent se compléter plus tard.
1. Spec de la voix importée et de la vitesse : indépendante de l'étape 0, elle peut se faire tout de suite.
2. Lot A, points 1 à 4 : écrire des scripts et les lire, sans dépenser de voix.
3. Lot A, point 5 : la voix, sur un script court validé par l'utilisateur.
4. Lot B, points 1 à 4, puis 5 à 7.
5. Interface du lot A.

## 8. Terminé quand
- Une vidéo `recit-vecu` et une `histoire-touchante` vont du script au storyboard sans recopier une réplique ni importer un fichier à la main.
- L'utilisateur a écouté et validé les deux voix.
- Les trois modes existants et un épisode à une voix donnent le même résultat qu'avant.

## 9. Décisions prises (2026-12-16)
- Cinq types au lancement, sans en ajouter pour le moment.
- Un personnage récurrent garde toujours la même voix.
- Une couleur de sous-titre par personnage.

- Plusieurs voix par tranche d'âge et par genre, de caractères différents.
- L'utilisateur écoute et valide les voix **avant** le développement du mode.

Reste à faire par l'utilisateur : la validation de l'étape 0, quand il aura le temps.

Contraintes : aucune clé ni adresse privée dans le code, les tests ou les documents ; aucun appel payant sans accord ; aucune migration sans accord.
