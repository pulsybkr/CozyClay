# Prompt pour l'agent vidéo : Léa et la porte (2026-12-15)

À donner à un agent branché en **MCP** (Codex, Antigravity ou Claude Code). Copier tout ce qui suit la ligne.

---

Réalise la vidéo longue « Le trait sans prénom sur la porte de Léa » avec le Video Studio de CozyClay. Appelle d'abord `video_manual` et suis ses règles. Le scénario est déjà écrit et validé : **ne le réécris pas, n'ajoute rien, ne coupe rien.** Ton travail est la mise en scène.

## Réglages

La voix existe déjà sur `:8005` (vidéo `zJ3rJUIoxo0`, voix Léa, ElevenLabs v4). **Réutilise-la, ne la régénère pas** : jamais de `force: true`.

Avant de commencer, vérifie que le serveur MCP a bien `COZYCLAY_VOICE_CHUNK_CHARS=10000` dans son environnement. Sans ce réglage, un script de plus de 2 500 caractères est découpé et la voix est régénérée, donc repayée. Si tu ne peux pas le confirmer, arrête-toi et demande-moi.

1. `video_create_episode { slug: "lea-porte-long", videoId: "zJ3rJUIoxo0", title: "Le trait sans prénom sur la porte de Léa", lang: "fr", aspect: "16:9", voice: "lea", targetSec: 315 }`. Le script est importé de `:8005` : vérifie qu'il commence par « Le jour du déménagement » et finit par « Léa dessine un soleil. »
2. `video_voice { slug: "lea-porte-long", voice: "lea", tempo: 1.0 }`. Ne laisse pas le tempo par défaut (1.3).
3. Vérifie que la réponse dit `reused: true`. Donne-moi la durée et attends mon accord avant de planifier.
4. `video_plan` acte par acte (`merge: true`), avec `cinematic: true`.

La formule « What if » du format long ne s'applique pas ici : pas de pouvoir, pas de donnée chiffrée, pas de menace finale. L'histoire se termine par une vraie résolution.

## Les 8 actes

| Acte | Commence à | Décor | À montrer absolument |
|---|---|---|---|
| 1 La scie | « Le jour du déménagement » | Ancienne chambre, jour | La scie dans le bois, Léa qui crie, un insert sur le trait du haut |
| 2 Les soleils | « Deux heures plus tôt » | Même chambre ; souvenir de nuit | Doigt sur les traits, un soleil en gros plan, la place vide à côté du huit |
| 3 La porte reste ici | « On sonne » | Entrée, puis ancienne chambre | Les propriétaires, le père qui baisse les yeux, le ruban autour des traits |
| 4 L'écharpe jaune | « Dix-sept heures cinquante » | Ancienne maison, jardin, voiture de nuit | L'autre porte avec son étiquette, l'écharpe cachée, le crayon mordillé |
| 5 La maison blanche | « Dans la nouvelle maison » | Nouvelle chambre | La porte sans aucun trait, le père immobile, la lumière sous la porte |
| 6 La planche | « Il est assis par terre » | Nouveau couloir, nuit | L'écharpe ouverte, les marques, la planche fixée au mur |
| 7 Le trait sans prénom | « Léa se colle au bois » | Même couloir ; souvenir de jour | Le crayon qui s'arrête, les deux traits confondus, petite Léa sur la chaise |
| 8 Sous la peinture | « Mais c'est pas pour ça » | Même couloir | Les petites lettres, le crayon tendu, le soleil dessiné |

Un même lieu reste un seul décor. N'ajoute pas de lieu pour atteindre un nombre de décors.

## Personnages

- **Léa**, 13 ans : même tenue toute la journée. Dans les souvenirs : 8 ans (acte 2) et 5 ans (acte 7).
- **Le père**, la quarantaine, chemise de travail. Couvert de poussière blanche dans les actes 6 à 8.
- **La mère** : seulement dans le souvenir de l'acte 7, de dos ou de trois quarts. Même taille que Léa à 13 ans.
- **Les deux nouveaux propriétaires** : acte 3 seulement.

## Continuité

- Porte et planche portent les mêmes marques, aux mêmes hauteurs : cinq soleils de 3 à 7 ans, puis des chiffres tordus sans soleil.
- Le trait sans prénom est visible dès l'acte 1. Les petites lettres restent invisibles jusqu'à l'acte 8.
- La porte entière disparaît après la découpe (`gone`), la planche n'apparaît qu'à l'acte 6 (`appears`). Dans le jardin, on ne voit que l'écharpe enroulée : ne montre pas la planche.
- Dans l'acte 1, ne montre pas le ruban en gros plan : il est révélé dans l'acte 3.
- Le jaune vif est réservé à l'écharpe et aux soleils.

## Mise en scène

- Ouverture rapide, puis laisse respirer. Garde des plans plus longs sur « Moi, je sais pas faire les soleils », « Papa… c'est qui ? », la lecture du message et le dernier soleil.
- Varie les plans : plans d'ensemble, détails d'objets, lieux vides, contre-plongées. Pas seulement des visages.
- Jeu retenu : regards, mains, immobilité. Pas de larmes exagérées ni de zoom brutal dans les actes 5 à 8.
- Si un geste fin est impossible (tracer, écrire), coupe sur un insert où le trait ou le soleil apparaît.
- Sons : scie, ponçage, voiture, crayon. Le ponçage s'arrête net sur « plus rien », suivi d'un vrai silence. Musique discrète, absente à cet instant.
- Termine sur le soleil dessiné, tenu 2 secondes sans voix.

## Validations

Arrête-toi et attends ma réponse à deux moments : après la voix, puis après le storyboard, avant tout rendu des clips. Corrige tous les contrôles bloquants avant de rendre. À la fin, liste ce qui n'a pas pu être réalisé comme demandé.
