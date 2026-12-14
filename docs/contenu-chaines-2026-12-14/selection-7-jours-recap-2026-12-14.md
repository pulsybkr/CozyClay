# Récapitulatif : 35 vidéos par chaîne pour le 15 au 21/12 (2026-12-14)

| Ma chaîne | Source | Période | Récentes triées | Analysées avec transcription | Sélection | Réserve | Écartées | Fichier |
|---|---|---|---:|---:|---:|---:|---:|---|
| Khachelby Art | Rennrat | depuis le 01/08 | 91 | 60 | 35 | 10 | 4 | `selection-khachelby-2026-12-14.md` |
| azylouis_ | herytstory + hisytstory | depuis le 03/09 (150 plus récentes) | 150 | 90 | 35 | 10 | 44 | `selection-azylouis-2026-12-14.md` |
| Maya (et l'Envers du détail) | jbeinghonest_ | depuis le 01/06 | 46 | 46 | 35 | 2 | 9 | `selection-maya-2026-12-14.md` |

## Méthode

1. Collecte dans l'API, en lecture : vidéos non encore produites (`filter_unproduced`), les plus récentes d'abord, avec les dates limites de Pulsy.
2. Tri sur métadonnées par DeepSeek V4.1 Flash : titre, titre traduit, hook proposé, vues, ratio aux vues médianes de la source, durée.
3. Présélection : environ 60 vidéos par chaîne (90 pour Azylouis), transcription Deepgram par l'API pour celles qui n'en avaient pas. 160 transcriptions faites ; 12 refusées par TikTok (cookies manquants dans le `.env` de l'API).
4. Analyse fine avec transcription. Notes sur 5 : hook, sujet, viralité, traduction, faisabilité CozyClay, narrateur. Le modèle propose aussi un hook français, les décors, les actions clés et les risques.
5. Relecture : doublons retirés (la source republie la même histoire), et histoires écartées quand leur cœur demande ce que le moteur ne sait pas faire (contact corps contre corps, foule, animaux, feu, armes, eau profonde, changement du corps). Les vidéos sans transcription ne vont qu'en réserve.
6. Calendrier : 5 par jour pendant 7 jours. Chaque jour mélange les rangs, pour que chaque journée ait une vidéo du haut du classement.

## Limites

- **Le classement vient du LLM.** J'ai relu les hooks, les risques et les thèmes, pas chaque transcription. À vérifier au moment d'écrire chaque épisode.
- **Maya** : depuis juin, la source n'a que 46 vidéos. Avec 35 retenues, la sélection garde presque tout. Ce sont surtout des monologues sur le couple, peu visuels, à illustrer avec des scènes concrètes. Si la qualité ne suit pas, élargir la source à janvier 2026 (298 vidéos plus anciennes disponibles).
- **Khachelby** : beaucoup d'histoires de jeux vidéo et de consoles (Switch, Minecraft). Ça colle à ce qui a marché sur la chaîne, mais il faut éviter les logos et les noms de marque à l'écran.
- **Azylouis** : environ la moitié des histoires de la source reposent sur du contact ou de la violence. La sélection garde celles qui se racontent en voix off avec des objets qui changent à l'écran.
- Les vues des sources sont celles relevées par l'API ; les vidéos de novembre peuvent encore monter.

## Données de travail (hors dépôt)

`/private/tmp/claude-502/s/394124409802/scratchpad/api/sel/` : candidates, notes du tri, transcriptions, analyses fines, script `score.py`.
