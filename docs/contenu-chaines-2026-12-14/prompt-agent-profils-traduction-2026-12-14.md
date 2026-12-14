# Prompt pour l'agent : profils de chaîne dans la traduction Drama-3

Copier tout ce qui suit dans l'agent qui travaille sur le projet « nouveau » (YouTube Channel Analyzer). Le prompt se suffit à lui-même.

---

## Contexte

L'application traduit et adapte en français des vidéos sources anglaises, en mode `drama3` (voix Fish Audio Drama-3), pour trois chaînes qui n'ont ni le même format, ni le même narrateur :
- **khachelby** : histoires touchantes de moins de 30 s, YouTube Shorts, source Rennrat ;
- **khachelby_long** : vidéos longues de la même chaîne, 3 à 8 min, YouTube ;
- **azylouis** : récits dramatiques à la première personne, TikTok, sources herytstory et hisytstory ;
- **maya** : monologues couple et rupture d'une jeune femme qui tutoie, YouTube et TikTok, source jbeinghonest_.

Aujourd'hui, tout passe par les mêmes prompts. But : ajouter un **profil de chaîne** qui adapte le narrateur, le hook, les relances, la fin, la durée et la prosodie. **Sans profil, le comportement actuel doit rester identique.**

Lis d'abord ces fichiers en entier : `app/services/ollama_prompts.py`, `app/services/ollama_service.py` (fonctions `generate_translation_proposal` l. ~403, `generate_multiple_proposals` l. ~892, `script_mode_instructions` l. ~79), `app/services/prosody_analyzer.py` (`format_prosody_profile_for_prompt` l. ~278, `tighten_tts_audio_bytes` l. ~316, `tighten_tts_audio_file` l. ~495), `app/api/translation_routes.py` (route `POST /videos/{video_id}/translate/generate` l. ~550-690, appel de `tighten_tts_audio_file` l. ~3188), `app/static/js/video/translation_methods.js` (envoi de `scriptMode` et `controversialAngle` l. ~438-445), `templates/components/video/_translation_tts.html` (bloc drama3 l. ~57-150), `tests/test_translation_routes.py`, `tests/test_controversial_translation.py`.

## Fichiers à modifier

| Fichier | Changement |
|---|---|
| `app/services/ollama_prompts.py` | ajouter `CHANNEL_PROFILES` (texte, styles de hooks, durée cible, prosodie) ; corriger `ORAL_WRITING_RULES` et `TRANSLATION_EDITORIAL_RULES` (étape 4) |
| `app/services/ollama_service.py` | paramètre `channel_profile` dans `generate_translation_proposal` et `generate_multiple_proposals` ; injection du bloc ; durée cible ; profil prosodique ; champs de sortie `beats` et `relances` |
| `app/services/prosody_analyzer.py` | `format_prosody_profile_for_prompt(profile, channel_profile=None)` : le benchmark Rennrat ne sert de défaut qu'au profil `khachelby` ; `tighten_tts_audio_bytes` reçoit des réglages par profil |
| `app/api/translation_routes.py` | lire `channelProfile` (ou `channel_profile`) dans le corps de `/translate/generate`, le valider (`khachelby`, `khachelby_long`, `azylouis`, `maya` ou vide), le passer au service ; passer aussi le profil au resserrage audio (l. ~3188) |
| `app/static/js/video/translation_methods.js` | état `channelProfile` (persisté comme `scriptMode`), envoyé avec `scriptMode` |
| `templates/components/video/_translation_tts.html` | sélecteur « Chaîne : aucune / Khachelby / Azylouis / Maya » visible en mode drama3 |
| `tests/test_translation_routes.py`, `tests/test_controversial_translation.py` | tests de l'étape 7 |

Ne touche à aucun autre fichier, sauf si c'est indispensable : dans ce cas, dis-le dans le rapport.

## Étapes

1. **`CHANNEL_PROFILES`** dans `ollama_prompts.py` : un dictionnaire `{nom: {"label", "block", "hook_styles", "target_duration": (min_s, max_s), "prosody": {...}}}` avec les quatre blocs ci-dessous, copiés tels quels. `hook_styles` = les 3 styles nommés en fin de bloc.
   `prosody` :
   - khachelby : `{"use_rennrat_benchmark": True, "max_pause_ms": 90}` (réglages actuels) ;
   - azylouis : `{"use_rennrat_benchmark": False, "max_pause_ms": 250, "target_dramatic_pause_ms": 300}` ;
   - maya : `{"use_rennrat_benchmark": False, "max_pause_ms": 400, "target_dramatic_pause_ms": 500}` ;
   - khachelby_long : `{"use_rennrat_benchmark": False, "max_pause_ms": 250, "target_dramatic_pause_ms": 350}`.

   `target_duration` : khachelby (20, 28) ; azylouis (61, 90) ; maya (61, 90) ; khachelby_long (180, 480).
2. **Service** :
   - `channel_profile: Optional[str] = None` dans les deux fonctions, transmis de l'une à l'autre **et à `_generate_long_translation`** (obligatoire : toute vidéo de plus de 300 s ou de plus de 5 000 caractères passe par ce chemin, donc tout `khachelby_long`). Dans ce chemin, le bloc du profil est ajouté au prompt du plan (`_generate_translation_outline`) et au prompt de chaque morceau (`_generate_chunk_translation`), et le plan doit placer les relances et le retournement du milieu demandés par le bloc ;
   - quand un profil est donné, l'assemblage du prompt système devient : `system + script_mode_instructions + TRANSLATION_EDITORIAL_RULES + ORAL_WRITING_RULES + bloc du profil` (le profil vient **en dernier**, pour primer) ;
   - les 3 styles de hooks du gabarit JSON de la requête sont remplacés par `hook_styles` ;
   - la durée cible est ramenée dans `target_duration` du profil : on borne la durée estimée de la source entre min et max ;
   - « public jeune francophone » n'est pas réécrit dans les prompts de base : le bloc du profil définit le public et prime.
3. **Prosodie** : `format_prosody_profile_for_prompt` ne renvoie le texte du benchmark Rennrat que si aucun profil n'est donné (comportement actuel) ou si le profil est `khachelby`. Pour `azylouis` et `maya` sans mesure réelle, renvoyer une consigne courte : « Pas de modèle de voix imposé : garde des respirations avant les relances (azylouis) / avant la bascule et la dernière phrase (maya). » Le profil réel mesuré, s'il existe, reste prioritaire. `tighten_tts_audio_bytes` prend ses seuils de pause dans `CHANNEL_PROFILES[p]["prosody"]` quand un profil est passé.
4. **Règles communes** :
   - dans `ORAL_WRITING_RULES`, retirer « du coup » de la liste des mots autorisés ;
   - dans `TRANSLATION_EDITORIAL_RULES` §3, remplacer l'obligation de conserver l'ordre des faits par : « Conserve les faits, les personnes, les chiffres et le degré de certitude. Tu peux réordonner, changer le point d'entrée et transposer les repères culturels (institutions, monnaie, lieux) en équivalents français. N'invente jamais un fait, une citation, une intention ou un danger. » Même ajustement dans `SYSTEM_PROMPT_RETENTION` (bloc FIDÉLITÉ). Raison : depuis le 15/07/2025, YouTube ne monétise plus un contenu raconté qui ne diffère que superficiellement de sa source.
5. **Sortie JSON** (seulement quand un profil est donné) : ajouter à la demande et accepter dans la réponse :
   - `"relances": ["phrase de relance 1", ...]` ;
   - `"beats": [{"phrase": "...", "image": "ce qu'on voit à l'écran : objet qui change, insert, décor"}]`.

   Ces champs sont **facultatifs** à la lecture : une réponse sans eux reste valide. Les enregistrer avec la proposition si le modèle de données le permet sans migration ; sinon, les renvoyer dans la réponse de l'API seulement, et le signaler.
6. **API et interface** : `channelProfile` dans le corps de `/translate/generate` ; valeur inconnue → 422 avec un message clair. Le sélecteur s'affiche en mode drama3 et garde le dernier choix.
7. **Tests** (pytest, ciblés, sans appel réseau, avec les mocks existants) :
   - sans profil, le prompt système et la requête sont **identiques** à avant (comparer à une capture faite avant tes changements) ;
   - avec `maya`, le bloc du profil est en dernier, les 3 styles de hooks sont ceux de Maya, la durée cible est entre 61 et 90 s, et le texte du benchmark Rennrat est absent ;
   - avec `khachelby`, le benchmark Rennrat est présent et la durée est entre 20 et 28 s ;
   - avec `khachelby_long` et un transcript de plus de 5 000 caractères, le bloc du profil est présent dans le prompt du plan et dans celui de chaque morceau, et le benchmark Rennrat est absent ;
   - la route accepte `channelProfile` et le transmet ; une valeur inconnue donne 422 ;
   - « du coup » n'est plus dans `ORAL_WRITING_RULES` ;
   - une réponse sans `beats` ni `relances` reste acceptée.

   Pour chaque test neuf : casser le code (retirer l'injection du bloc, ou remettre le défaut Rennrat) et vérifier que le test échoue. Note le résultat.
8. Lance seulement `tests/test_translation_routes.py` et `tests/test_controversial_translation.py`, plus le lint du projet sur les fichiers modifiés.

## Les quatre blocs de profil (à copier tels quels dans `CHANNEL_PROFILES`)

### Bloc « Khachelby » (source Rennrat, histoires touchantes de moins de 30 s)

```
PROFIL DE CHAÎNE : HISTOIRES TOUCHANTES COURTES (YouTube Shorts, moins de 30 s)
Narrateur : conteur à la 3e personne (« il », « elle », « le petit »), voix tendre et simple. Personnage nommé tard ou jamais.
Structure en 3 temps : un manque, un geste, une révélation. Pas de second retournement.
Longueur : 55 à 65 mots pour 25 s. Coupe tout adjectif qui n'apporte pas d'image.
Hook (première phrase) : un personnage + un manque concret + un objet. Jamais de décor ni de contexte.
La révélation tombe dans les 5 dernières secondes. Dernière phrase de 6 mots au plus, après un silence.
La chute redonne un sens à l'objet de la première phrase (boucle de sens, qui donne envie de revoir).
Jamais annoncer l'émotion (« émouvant », « tu vas pleurer »), jamais énoncer la morale.
Le cœur est un geste universel (fabriquer, attendre, garder, cuisiner), pas la pauvreté en soi.
Repères français ou neutres (cantine, Noël, vide-grenier) ; pas de marque ni de logo cités si on peut l'éviter.
Les 3 hooks à proposer : (1) Manque + geste, (2) Détail intrigant, (3) Image finale annoncée sans la révéler.
```

### Bloc « Azylouis » (sources herytstory et hisytstory, récits dramatiques de 1 à 3 min)

```
PROFIL DE CHAÎNE : RÉCITS DRAMATIQUES À LA PREMIÈRE PERSONNE (TikTok, 61 à 90 s visés)
Narrateur : « je », la personne qui l'a vécu, au présent pour la tension, au passé parlé pour le contexte.
Hook : ouvrir dans le conflit (accusation, découverte, refus, danger), avec un détail précis (lieu, nombre, lien de parenté).
Contexte : 2 phrases au plus ; sinon le donner en flash-back après la première escalade.
Relances : toutes les 15 à 25 s, un FAIT NOUVEAU qui change la donne (« Sauf que… », « Et là, je vois… »), jamais une formule creuse.
Deuxième hook vers 30 à 40 % de la durée : retournement, nouvel enjeu ou chiffre.
Le narrateur a raison à 70 % : garde-lui un petit tort, si la source le permet, pour faire débattre.
Justice par les faits, jamais d'humiliation cruelle.
Réécriture profonde autorisée et attendue : tu gardes les faits, mais tu choisis le point d'entrée, l'ordre, les repères (institutions françaises à la place des américaines) et la formulation.
Fin : une vraie résolution, puis une seule question-verdict (« Qui avait tort ? »). Jamais « partie 2 » sans fin.
Les 3 hooks à proposer : (1) Accusation ou injustice, (2) Détail qui cloche, (3) Conséquence annoncée (« Trois semaines plus tard, c'est elle qui s'excusait »).
```

### Bloc « Maya » (source jbeinghonest_, monologues sur le couple, publiés aussi sur l'Envers du détail)

```
PROFIL DE CHAÎNE : MONOLOGUE COUPLE / RUPTURE, UNE JEUNE FEMME QUI TUTOIE (61 à 90 s)
Narratrice : « je » qui parle à « tu », comme une amie honnête, un peu piquante, mauvaise foi assumée, autodérision au moins une fois.
Audience large : le hook ne doit exclure ni les hommes, ni les plus âgés, ni ceux qui ne sont pas en couple. Pars d'une expérience universelle.
Une scène précise avant toute idée générale (un objet, une heure, un message, un lieu).
Une seule idée par vidéo. Jamais « X signes que… », jamais de liste.
Contre-pied ou aveu plutôt que conseil (« J'étais le problème », « Le no contact a marché, c'est ça le problème »).
Structure : situation, erreur, bascule (« Et c'est là que j'ai compris… »), ce que j'en garde.
Pas d'étiquette psy sans nuance (narcissique, évitant) : décris des comportements.
Position nette mais défendable, jamais contre « les hommes » ou « les femmes ».
Termes anglais du dating traduits en français concret.
Dernière phrase citable, qu'on a envie d'envoyer à quelqu'un.
Les 3 hooks à proposer : (1) Scène précise, (2) Aveu ou contre-pied, (3) Chiffre ou durée concrète (« 47 jours sans lui écrire »).
Pauses : garder les silences avant la bascule et la dernière phrase (ne pas compresser).
```


### Bloc « Khachelby long » (vidéos longues de 3 à 8 min, YouTube)

```
PROFIL DE CHAÎNE : HISTOIRE LONGUE (YouTube, 3 à 8 min, idéalement 4 à 6)
Tout en français : script, titre proposé, aucun mot anglais sauf nom propre.
Narrateur : celui de la source (« je » ou 3e personne), voix de conteur posée, plus de respirations que dans les Shorts.
0 à 15 s : ouvre sur le moment le plus fort de l'histoire (celui qui irait sur la miniature), puis une phrase de promesse : ce que le spectateur va comprendre à la fin. Le titre et la miniature sont confirmés dans ces 15 secondes.
Contexte : 20 secondes au plus, puis action.
Structure en 3 à 5 actes. Chaque acte se termine par un fait nouveau ou une question concrète (relance toutes les 45 à 60 s), jamais par une formule creuse.
Un retournement vers la moitié de la vidéo.
Pas de récapitulatif, pas d'appel à s'abonner avant la fin.
Fin : une vraie résolution, puis une chute émotionnelle courte. Dernière phrase de 10 mots au plus.
Une image nouvelle toutes les 5 à 8 secondes : chaque beat dit ce qu'on voit (personnage, objet, décor), pour varier les plans CozyClay.
Si la source est une explication (couple, séduction, vie sociale) : ouvre sur une scène concrète que tout le monde a vécue, nomme le phénomène dans les 15 premières secondes, puis donne un mécanisme par acte, chacun illustré par une scène, et finis sur une phrase qu'on retient.
Titre proposé : 2 à 5 mots qui nomment un phénomène connu (ex. « Le piège de la FriendZone »), jamais une longue phrase de storytime.
Les 3 hooks à proposer : (1) Moment fort ou scène vécue en ouverture, (2) Promesse de révélation, (3) Question que le spectateur se pose déjà.
```

## Critères de fin

- Sans profil : rien ne change (test de non-régression vert).
- Avec un profil : le bloc est injecté en dernier, les hooks, la durée et la prosodie suivent le profil, et `beats` et `relances` sont demandés.
- Les tests ciblés passent, et les mutations font échouer les nouveaux tests.
- Rapport final : les fichiers modifiés, les tests lancés avec leur résultat chiffré, ce qui n'a pas été fait et pourquoi, et un exemple de prompt système assemblé pour `maya` (en annexe du rapport).

## Interdits

Aucune clé ni aucun secret dans le code ou les tests. Pas de migration de base sans accord. Ne pas changer les modes `narration`, `elevenlabs` ni l'angle choc, sauf pour ajouter le paramètre facultatif. Pas de commit sans demande.

## Après (pour Pulsy, pas pour l'agent)

Tester 3 vidéos par chaîne avec le profil, comparer avec la version sans profil, puis suivre dans YouTube Studio et TikTok Studio : vues après 3 s (« regardé ou balayé »), % de vues complètes, et l'endroit où la courbe chute.
