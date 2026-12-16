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
6. **Interface** : choix du mode, puis du type ; une voix par personnage avec écoute d'un extrait ; coût estimé avant de générer ; choix de la vitesse (aucune par défaut) ; lecture avec la réplique en cours mise en valeur.
7. **Tests** (sans réseau) : modes existants identiques à une capture faite avant ; chaque type produit le bon bloc ; 422 ; chaque contrôle de la section 3.2 ; découpage entre répliques ; aucune relance après un délai dépassé ; temps recalculés.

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
7. **Sous-titres** : ne jamais mélanger deux personnages dans un même groupe. Une couleur par personnage : option, éteinte par défaut.
8. **Tests** (sans réseau) : épisode à une voix inchangé (même timeline, mêmes bouches, mêmes sous-titres) ; import ; `says` automatique, manuel, réplique coupée, narrateur à l'image ; sous-titres au changement de personnage ; aucun repli sur une voix unique ; parité agent et MCP.

Fichiers principaux : `episode.mjs`, `nouveau-voice.mjs`, `elevenlabs-voice.mjs`, `plan.mjs`, `cast-skins.mjs`, `subtitles.mjs`, `manual.mjs`, `director-messages.mjs`, `bin/agent/video-studio-tools.mjs`, `mcp/video-studio.mjs`, `SKILL.md`. Limite de 250 lignes : mettre la logique dans un nouveau module (par exemple `dialogue.mjs`).

## 7. Ordre

1. Spec de la voix importée et de la vitesse.
2. Lot A, points 1 à 4 : écrire des scripts et les lire, sans dépenser de voix.
3. Lot A, point 5 : la voix, sur un script court validé par l'utilisateur.
4. Lot B, points 1 à 4, puis 5 à 7.
5. Interface du lot A.

## 8. Terminé quand
- Une vidéo `recit-vecu` et une `histoire-touchante` vont du script au storyboard sans recopier une réplique ni importer un fichier à la main.
- L'utilisateur a écouté et validé les deux voix.
- Les trois modes existants et un épisode à une voix donnent le même résultat qu'avant.

## 9. Décisions laissées à l'utilisateur
- Faut-il un type de plus au lancement ?
- Une voix fixe par personnage récurrent, ou un choix à chaque vidéo ?
- Sous-titres d'une couleur par personnage : utile ou non ?

Contraintes : aucune clé ni adresse privée dans le code, les tests ou les documents ; aucun appel payant sans accord ; aucune migration sans accord.
