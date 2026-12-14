# Revue des prompts de traduction (mode Drama-3) — quoi ajouter ou modifier (2026-12-14)

Sources lues : le zip `docs/nouveau-traduction-drama3-fichiers.zip`, extrait hors dépôt (`app/services/ollama_prompts.py`, `ollama_service.py`, `prosody_analyzer.py`, `app/api/translation_routes.py`), et la recherche `docs/contenu-chaines-2026-12-14/recherche-narration-shorts-2026-12-14.md`. Rien n'a été modifié dans ton projet.

## 1. Comment ça marche aujourd'hui

- En mode `drama3`, la route `/videos/{id}/translate/generate` produit **deux propositions** :
  - `drama3_prosody` = `SYSTEM_PROMPT_CLASSIC` + 2 lignes Drama-3 ;
  - `drama3_hook` = `SYSTEM_PROMPT_HOOK` + 2 lignes.
- Chaque prompt système est assemblé ainsi : prompt de base + `script_mode_instructions("drama3")` (balises Fish Audio) + `TRANSLATION_EDITORIAL_RULES` + `ORAL_WRITING_RULES` + « étape brouillon sans balises ».
- Le message utilisateur porte le titre, la durée cible, un nombre de mots (2,4 mots/s, ±15 %), le **profil prosodique** et le transcript.
- La sortie contient un titre, 3 hooks et le script.
- Avec l'option angle choc, le prompt passe en mode `controversial`.

## 2. Ce qui est bien

- **Adapter, pas traduire**, écrit noir sur blanc ; interdiction de « Imagine », des intros molles et des béquilles (« en fait »).
- **Fidélité aux faits** : ne pas inventer de citation, de danger ni de chiffre. C'est sain.
- **Registre oral** avec de bons exemples (« Là, elle comprend que c'est grave »).
- **Interdiction des relances creuses** (« reste jusqu'à la fin », « mais attends ») : la recherche va dans le même sens.
- Le calibrage du nombre de mots sur la durée, et la réécriture des nombres en toutes lettres pour la voix.

## 3. Ce qui manque ou ce qui gêne

| # | Constat (fichier) | Pourquoi ça compte | Gravité |
|---|---|---|---|
| 1 | **Un seul style pour les 3 chaînes.** Aucun paramètre de chaîne dans `generate_translation_proposal` ni dans la route. | Khachelby (3e personne, < 30 s, émotion), Azylouis (« je », 1 à 3 min, suspense) et Maya (« je » qui tutoie, monologue) n'ont ni le même narrateur, ni le même hook, ni la même fin. | forte |
| 2 | **Le profil prosodique par défaut est celui de Rennrat** (`prosody_analyzer.py:282`, « BENCHMARK 56 VIDÉOS RENNRAT ») et il est injecté dans **toutes** les vidéos Drama-3 qui n'ont pas de profil propre. `tighten_tts_audio_bytes` ramène aussi les silences sous 5 %, sur ce même modèle. | Bon pour Khachelby, mauvais pour Maya : un monologue intime a besoin de silences. Pour Azylouis, il faut garder les respirations aux moments de tension. | forte |
| 3 | **Des hooks pensés pour l'explication, pas pour l'histoire.** `CLASSIC` demande « Curiosity Gap / Affirmation choc / Contre-pied (erreur universelle) » ; `FIRST_3_SEC` demande « You're doing this wrong ». | Pour une histoire, on veut : personnage + manque + objet (Khachelby), conflit avec un détail précis (Azylouis), une scène précise ou un aveu (Maya). | forte |
| 4 | **Pas de mécanique de relance.** `HOOK` dit qu'« un open loop n'est nécessaire que si le sujet en contient un » ; rien n'est dit sur le milieu des vidéos de 1 à 3 min. | La recherche recommande une relance par fait nouveau toutes les 15 à 25 s pour Azylouis, et un renversement au milieu pour Maya. | forte |
| 5 | **La fin n'est pas cadrée** : la boucle est seulement « autorisée », il n'y a pas de règle de chute. | Khachelby : chute de 6 mots ou moins dans les 5 dernières secondes, qui renvoie à l'objet du début. Maya : une phrase citable qu'on envoie à quelqu'un. Azylouis : une vraie résolution et une question-verdict. | moyenne |
| 6 | **Fidélité stricte, ou réécriture profonde ?** `TRANSLATION_EDITORIAL_RULES` et `RETENTION` imposent de « conserver l'ordre des faits ». | Depuis le 15/07/2025, YouTube ne monétise plus un contenu raconté qui ne diffère que superficiellement de la source (voir la recherche). Il faut garder les faits, mais pouvoir changer l'ordre, le point d'entrée, le narrateur et les repères culturels. | forte (pour la monétisation) |
| 7 | **« Public jeune francophone »** est écrit partout. | Pour Maya, l'objectif est une audience large : hommes, plus âgés, gens non concernés. | moyenne |
| 8 | **`ORAL_WRITING_RULES` autorise « du coup »**, alors que les autres prompts interdisent les béquilles. | Le modèle en met partout : c'est du remplissage. | faible |
| 9 | **Titres sans emoji** (`TRANSLATION_EDITORIAL_RULES` §5), alors que tes meilleurs titres en ont (« 📏🥺 », « 🐟 », « ✂️ »). | À trancher sur tes chiffres, pas sur une règle générale. Garde l'emoji en fin de titre si les données le confirment. | faible |
| 10 | **Durée calée sur la source** (2,4 mots/s). | TikTok ne rémunère que les vidéos de plus d'1 min : pour Azylouis et Maya sur TikTok, viser 61 à 90 s. Khachelby sur YouTube reste sous 30 s. | moyenne |
| 11 | **Rien pour l'image.** | Avec CozyClay, chaque phrase forte doit avoir son image. Le script pourrait fournir la liste des moments visuels (objet qui change, insert, décor) pour préparer `video_plan`. | moyenne |
| 12 | **Deux propositions, aucun choix automatique.** Les prompts `VIRALITY_*` existent mais ne sont pas branchés sur Drama-3. | Un juge par chaîne, avec la grille de la section 4, choisirait la meilleure des deux et dirait pourquoi. | faible |

## 4. Les modifications proposées

### 4.1 Ajouter un profil de chaîne

- **Où** : un dictionnaire `CHANNEL_PROFILES` dans `app/services/ollama_prompts.py`, un paramètre `channel_profile` dans `generate_translation_proposal` et `generate_*_proposals` (`ollama_service.py`), et un champ dans le corps de `/translate/generate` (`translation_routes.py`) et dans l'interface (`translation_methods.js`, `_translation_tts.html`).
- **Comment** : le bloc du profil s'ajoute **après** `ORAL_WRITING_RULES`, pour qu'il prime. Il remplace aussi les 3 styles de hooks et le profil prosodique par défaut.

### 4.2 Bloc « Khachelby » (source Rennrat, histoires touchantes de moins de 30 s)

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

### 4.3 Bloc « Azylouis » (sources herytstory et hisytstory, récits dramatiques de 1 à 3 min)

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

### 4.4 Bloc « Maya » (source jbeinghonest_, monologues sur le couple, publiés aussi sur l'Envers du détail)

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

### 4.5 Autres changements

- **Profil prosodique** (`prosody_analyzer.py`) :
  - le benchmark Rennrat devient le défaut du seul profil Khachelby ;
  - pour Azylouis et Maya, pas de benchmark imposé : on utilise le profil réel de la vidéo source, ou rien ;
  - `tighten_tts_audio_bytes` reçoit un paramètre par profil, par exemple `max_pause_ms` plus grand pour Maya.
- **Fidélité** (`TRANSLATION_EDITORIAL_RULES` §3 et `RETENTION`) : remplacer « conserve l'ordre des faits » par « conserve les faits ; tu peux réordonner, changer le point d'entrée et transposer les repères culturels ». Garder intacte l'interdiction d'inventer.
- **`ORAL_WRITING_RULES`** : retirer « du coup » de la liste autorisée.
- **Public** : remplacer « public jeune francophone » par le public défini dans le profil.
- **Sortie JSON** : ajouter `"beats": [{"phrase": "...", "image": "ce qu'on voit (objet qui change, insert, décor)"}]`, pour préparer le plan CozyClay, et `"relances": [...]` pour vérifier qu'elles existent.
- **Juge** (optionnel) : après les 2 propositions, un appel `VIRALITY_SHORT` reçoit la grille du profil et choisit la meilleure.
- **Durée** : la durée cible vient du profil (Khachelby 20 à 28 s ; Azylouis et Maya 61 à 90 s sur TikTok), et plus seulement de la source.

## 5. Ordre conseillé

1. Profil de chaîne (4.1 à 4.4) et prosodie par profil (4.5) : c'est là que se joue l'essentiel.
2. Relances et fin, déjà comprises dans les profils, plus la règle de fidélité et de réécriture.
3. Champ `beats` pour CozyClay.
4. Juge automatique, puis la durée par plateforme.

Ensuite, mesurer sur 10 vidéos par chaîne, dans YouTube Studio et TikTok Studio : vues après 3 s (ou « regardé ou balayé »), % de vues complètes, et l'endroit où la courbe chute.
