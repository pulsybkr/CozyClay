# Spec : voix importée fiable et choix de la vitesse (CozyClay)

Pour un agent qui reprend le travail sans le contexte. Branche `feat/video-studio`, à partir du commit `61cd44ee`. Aucun code n'est encore écrit. Les noms proposés ici peuvent changer ; les comportements attendus, non.

## 1. Pourquoi

On fabrique désormais des voix à plusieurs personnages hors de CozyClay, puis on les importe dans `:8005`. CozyClay doit utiliser cet audio tel quel. Aujourd'hui, il peut en payer un autre sans le dire, ou l'accélérer une seconde fois.

Décision produit : **par défaut, plus aucune accélération**. La vitesse devient un choix, demandé en clair.

## 2. Constats (reproduits à blanc sur `61cd44ee`, avec un faux service)

| # | Cas | Résultat actuel |
|---|---|---|
| témoin | audio importé, `voice: "upload"`, `tempo: 1` | audio réutilisé, aucune génération |
| 1 | audio importé, texte de plus de 2 500 caractères | **2 générations demandées**, audio importé ignoré |
| 2 | audio importé, `voice` oublié | **1 génération demandée** avec la voix Hugo |
| 3 | audio importé, `tempo` oublié | accéléré à ×1,3 (3 s deviennent 2,3 s) |
| 4 | voix directe ElevenLabs, puis changement de vitesse | **2 générations demandées** pour le même texte |
| 5 | réponse de `video_voice` côté agent du Studio | ne contient ni `reused`, ni `tempo`, ni `voiceId` (le MCP les renvoie déjà) |

Causes, dans `bin/video-studio/nouveau-voice.mjs` :
- cas 1 : dès que `splitNarration` rend plus d'un morceau, `generateEpisodeVoice` passe par `synthesizeChunked` avec `force: true`, donc sans appeler `tts/check` ;
- cas 2 : `synthesizeViaNouveau` attend `chk.source === "upload"`, alors que `tts/check` renvoie `voice: "upload"` et `model: "upload"` ;
- cas 3 : `createEpisode` (`episode.mjs`) écrit `tempo: 1.3` et `speed: 1.15` ;
- cas 4 : la signature contient la vitesse, et `synthesizeDirect` n'a pas de cache.

## 3. Comportement attendu

### 3.1 Audio importé
1. Avant tout découpage, si l'épisode a un `videoId` et que `force` n'est pas vrai, appeler `tts/check`.
2. L'audio est importé si `source`, `voice` ou `model` vaut `"upload"`. Il est alors utilisé **quelle que soit la longueur du texte** et quelle que soit la valeur de `voice`.
3. Si `voice` nomme une autre voix que celle de l'épisode alors qu'un audio importé existe : garder l'audio importé et ajouter un avertissement à la réponse. Seul `force: true` autorise une nouvelle génération.
4. Si `voice: "upload"` est demandé et qu'aucun audio importé n'existe, ou si `tts/check` échoue : erreur claire, **jamais de génération**. Le `catch` silencieux actuel ne doit plus mener à une dépense dans ce cas.
5. Un texte long doit être aligné sur tout l'audio (`realignWordsToScript` avec tous les mots), sans coupure.

### 3.2 Vitesse
Un seul réglage public, `tempo`, qui garde la hauteur de la voix (`ffmpeg atempo`) :

| Valeur | Effet |
|---|---|
| absente | **1** : aucune accélération |
| `"normal"` | 1 |
| `"dynamique"` | 1,1 |
| `"rapide"` | 1,2 |
| `"tres-rapide"` | 1,3 |
| nombre | entre 0,7 et 2 |

- Autre possibilité : `targetWpm` (mots par minute). CozyClay calcule alors la vitesse d'après la durée réelle de la voix, bornée entre 0,9 et 1,4, et l'indique dans la réponse. `tempo` et `targetWpm` ensemble : erreur.
- Repère mesuré le 2026-12-16 : un dialogue v4 sort entre 164 et 196 mots par minute ; un récit TikTok de référence est à 240. La version retenue par l'utilisateur est à 235 (×1,2).
- Réglage possible à la création (`video_create_episode`) et au moment de la voix (`video_voice`), côté MCP, agent du Studio et CLI. Le second l'emporte et s'enregistre dans `episode.json`.
- `speed` (réglage ElevenLabs) passe à 1 par défaut. Le guide ElevenLabs indique qu'`eleven_v4` et `eleven_v3` n'en ont pas : ne pas l'envoyer pour ces modèles, ni par `:8005` ni en direct. Vérifier que `:8005` accepte son absence (valeur par défaut 1 dans le code lu).
- **Épisodes existants** : leur `episode.json` contient déjà `tempo: 1.3`. Ne pas le réécrire : ils gardent leur rythme. Un `episode.json` sans `tempo` est lu comme 1.

### 3.3 Changer de vitesse sans repayer
- Toujours partir de l'audio d'origine (`audio/voice_raw.mp3`), jamais d'un audio déjà accéléré.
- Garder à côté les mots d'origine (par exemple `audio/voice_raw_words.json`) et deux signatures : celle de la **voix** (texte, voix, modèle, vidéo, langue ; pour un audio importé, aussi son chemin ou son `id`) et celle du **montage** (la voix et la vitesse).
- Même voix, autre vitesse : ré-encoder et recalculer les temps, sans aucun appel payant. Même chose pour les morceaux de `voice-chunks.mjs` : sortir `effTempo` de la clé du mp3 et des mots, la garder pour le wav.
- Un nouvel import sur la même vidéo doit invalider le cache.
- Si un plan ou des clips existent déjà, la réponse le dit : les coupes suivent les mots, mais les mouvements réglés à l'image, les clips et le mixage sont à revoir. Ne rien supprimer.

### 3.4 Réponse et consignes
- Les deux surfaces renvoient : `provider`, `reused`, `source` (`upload`, `generated` ou `cache`), `voiceId`, `tempo`, `wordsPerMinute`, `durationSec`, `warnings`.
- Mettre à jour les textes qui annoncent 1,3 : description de `video_voice` (MCP et agent), aide de `cli.mjs`, `manual.mjs` si besoin, `plugins/cozyclay/skills/cozyclay-video/SKILL.md` et `references/sound-and-master.md`.
- Le manuel dit : demander la vitesse à l'utilisateur seulement s'il en parle ; sinon, aucune accélération.

### 3.5 Budget de mots
`SPOKEN_WORDS_PER_SEC = 2.7` (`length.mjs`) est défini « après la vitesse », donc lié à 1,3. Avec 1 par défaut, les scripts écrits pour une durée cible peuvent tomber faux. Mesurer d'abord le débit réel sur au moins trois épisodes existants (`words.json` et `voice_meta.json`), puis faire dépendre le budget de la vitesse. Ne pas deviner le chiffre : le noter avec sa source.

## 4. Fichiers

| Fichier | Changement |
|---|---|
| `bin/video-studio/nouveau-voice.mjs` | audio importé, deux signatures, réponse |
| `bin/video-studio/voice-chunks.mjs` | clé sans la vitesse pour le mp3 et les mots |
| `bin/video-studio/elevenlabs-voice.mjs` | pas de `speed` pour v3 et v4 |
| `bin/video-studio/episode.mjs` | valeurs par défaut 1 |
| `bin/video-studio/length.mjs`, `director-long.mjs`, `manual.mjs` | budget de mots et consignes |
| `bin/agent/video-studio-tools.mjs`, `mcp/video-studio.mjs`, `bin/video-studio/cli.mjs` | paramètres et réponse |
| `plugins/cozyclay/skills/cozyclay-video/` | documentation |

Plusieurs de ces fichiers sont proches de la limite de 250 lignes : mettre la vitesse dans un petit module (par exemple `voice-tempo.mjs`) plutôt que de faire grossir `nouveau-voice.mjs`. Parité agent et MCP obligatoire.

## 5. Tests

Un test `test/verify-video-studio-p100.mjs` (prendre le prochain numéro libre), sans réseau, avec `fetchImpl` factice et un mp3 produit par `ffmpeg` :
1. les cinq cas du tableau de la section 2, en comptant les appels de génération : **0** pour les cas 1, 2 et 3, **1** pour le cas 4 ;
2. `voice: "upload"` sans audio importé, et `tts/check` en erreur : erreur, 0 génération ;
3. `force: true` : génération demandée ;
4. `tempo` absent : durée d'origine ; 1,2 puis 1 : retour à la durée d'origine (pas d'accélération cumulée) ;
5. chaque nom de vitesse, `targetWpm`, les deux ensemble en erreur ;
6. ancien `episode.json` avec `tempo: 1.3` : rythme inchangé ;
7. mêmes champs de réponse côté agent et MCP ;
8. v4 : aucun champ `speed` dans la requête.

Chaque test neuf est vérifié par mutation. Relancer les tests qui importent déjà `nouveau-voice.mjs` (`p44`, `p47`, `p50`, `p52`, `p84`, `p85`, `p87`, `p90`, `p91`, `p97`) et `npm run lint`, sans toucher aux références.

## 6. À corriger aussi côté `:8005`

Constat fait sur une copie du code du 2026-12-12, à vérifier sur la version actuelle : `POST /videos/{id}/tts/speedup` **écrase** le fichier d'origine, met à jour la durée, mais **ne met pas à jour la transcription**. Deux conséquences : deux accélérations se cumulent, et CozyClay relit des mots aux anciens temps, donc images et sous-titres décalés.

Attendu : garder l'original, calculer la vitesse depuis lui, et recalculer ou effacer la transcription.

## 7. Contraintes
- Aucun appel payant pendant les tests. Aucune clé ni adresse privée dans le code, les tests ou les journaux.
- Ne pas mettre à jour ni redémarrer le serveur MCP pendant qu'un épisode est en préparation ou en rendu.
