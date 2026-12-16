# Vidéos à plusieurs voix : ce qu'il faudrait modifier (2026-12-16)


> Remplacé le 2026-12-16 par `docs/specs/2026-12-16-spec-voix-importee-et-vitesse.md` et `docs/specs/2026-12-16-spec-mode-dialogue.md`.
Palier : partie A en P1 ou P2, partie B en P2 (plan à valider avant tout code). Rien n'est codé. Constats faits en lisant le code de `feat/video-studio` et la description de l'API `:8005`, pas par un essai.

## Ce qui marche déjà sans toucher au code
- Audio fait à l'extérieur (une prise ElevenLabs pour tout le dialogue), importé dans `:8005`, puis `video_voice { voice: "upload", tempo: 1 }`.
- Bouches : `shots[].says` fait parler le bon personnage, plusieurs par plan si besoin (`bin/video-studio/cast-skins.mjs`).
- Sous-titres : coupés à chaque fin de phrase, donc à presque chaque changement de personnage.

## A. Corrections de bugs (compatibles avec le gel du pipeline)
1. **Audio importé ignoré sur les textes longs.** Au-delà de 2 500 caractères, `generateEpisodeVoice` découpe le texte et demande une nouvelle voix pour chaque morceau (`force: true`), même si un audio est importé. Les versions longues de Maya et d'Azylouis sont concernées. Attendu : un audio importé est toujours utilisé, quelle que soit la longueur.
   - Contournement sans code : augmenter `COZYCLAY_VOICE_CHUNK_CHARS` sur la machine Linux.
2. **Oubli de `voice: "upload"` : nouvelle voix payante, sans alerte.** Le code attend un champ `source` que `tts/check` ne renvoie pas (il renvoie `voice: "upload"`). Attendu : reconnaître `voice` ou `model` égal à `upload`.
3. **Double accélération.** Un audio importé est accéléré à ×1,3 si `tempo` n'est pas donné. Attendu : `tempo: 1` par défaut pour un audio importé.
4. **Réponse muette.** `video_voice` ne dit pas si l'audio a été réutilisé ou généré. Attendu : ajouter `reused`.

Fichiers : `bin/video-studio/nouveau-voice.mjs`, `bin/agent/video-studio-tools.mjs`, tests associés.

## B. Vrai mode dialogue (seulement si les deux tests sont concluants)
1. **`:8005`** : nouvelle route de dialogue. L'actuelle `tts/elevenlabs` est décrite comme « single-speaker ». Elle recevrait les répliques avec leur voix, appellerait `text-to-dialogue/with-timestamps` et garderait qui parle et quand.
   - ElevenLabs conseille 2 000 caractères au plus par demande : un épisode long se fait en plusieurs prises enchaînées.
   - Vitesse : eleven_v4 n'a pas de réglage, donc accélération après la génération.
2. **CozyClay, script** : chaque réplique porte son personnage, et chaque personnage a sa voix.
3. **CozyClay, plan** : `says` rempli tout seul à partir du script, au lieu d'être recopié à la main.
4. **CozyClay, consignes** : les messages du réalisateur (`director-messages.mjs`) disent « la voix est un narrateur ». Y ajouter, ainsi qu'au manuel, un mode dialogue (champ-contrechamp, plan de réaction, une coupe au changement de personnage), **côté MCP**.

Fichiers : `bin/video-studio/nouveau-voice.mjs`, `voice-chunks.mjs`, `episode.mjs`, `plan.mjs`, `manual.mjs`, `director-messages.mjs`, `bin/agent/video-studio-tools.mjs`, plus le dépôt de `:8005`.

Facultatif : une couleur de sous-titre par personnage.

## Ordre conseillé
1. Finir et regarder les deux vidéos de test.
2. Faire A avant tout épisode long à plusieurs voix.
3. Décider de B selon le résultat des vidéos.
