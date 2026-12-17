# Khachelby : six vidéos, un prompt par vidéo (2026-12-17)

Quatre vidéos ont leur texte et leur voix dans `:8005`, deux ont seulement leur texte (chaîne « Mes vidéos à traiter »). Chaque prompt marche avec agy, Claude Code ou Codex.

**Comment faire** : une vidéo = une nouvelle conversation. Copie tout le bloc gris, rien d'autre.

**Le bus et le match n'ont pas encore leur audio.** Leur projet et leur texte sont prêts, mais ne lance pas leur prompt avant d'avoir fait la voix. Attention aux voix proposées par `:8005` : il a donné une voix d'homme adulte à Noé, 6 ans. Les bonnes voix :

| Vidéo | Personnage | Voix |
|---|---|---|
| L'arrêt de bus | Narratrice | Léa |
| L'arrêt de bus | Noé | Philippine |
| L'arrêt de bus | Le grand frère | Hugo |
| L'arrêt de bus | Le chauffeur | Marcel |
| Le match | Narratrice | Léa |
| Le match | Hugo | Hugo |
| Le match | Le père | Dorian |

Vitesse : 1,25, comme les quatre autres.

| Ordre | Vidéo | Identifiant `:8005` | Voix |
|---:|---|---|---|
| 1 | Le gâteau | `custom_1797525094_79e796e2` | prête, 27,6 s |
| 2 | Les lunettes | `custom_1797525336_bb86c6f4` | prête, 29,2 s |
| 3 | L'alliance | `custom_1797525392_484a128f` | prête, 24,8 s |
| 4 | La copie | `custom_1797525490_d0209dbe` | prête, 27,1 s |
| 5 | L'arrêt de bus | `custom_1797525437_7a3c5b98` | **à faire** |
| 6 | Le match | `custom_1797525563_b4af4b0f` | **à faire** |

## 1. Le gâteau

- **Titre** : Elle jette le gâteau d'anniversaire de sa fille… devant tout le monde 🎂
- **Commentaire à épingler** : « Tu l'aurais dit devant tout le monde, toi ? »

````text
Réalise le Short « Le gâteau » avec le Video Studio de CozyClay, par le MCP.

AVANT DE COMMENCER
- Si tu as le skill `cozyclay-video`, charge-le. Dans tous les cas, appelle `video_manual` en premier et suis ses étapes dans l'ordre.
- Le texte et la voix sont finis et validés. Ne change pas un mot et ne génère aucune voix.
- Ne modifie pas le code du dépôt et ne fais aucune commande git. N'écris pas de script pour remplacer un outil `video_*`.

1. CRÉER L'ÉPISODE
`video_create_episode { slug: "kh-gateau", videoId: "custom_1797525094_79e796e2", title: "Le gâteau", lang: "fr", aspect: "9:16", targetSec: 28 }`
Vérifie que la réponse contient 10 répliques. La première : « Le jour de ses huit ans, Emma a vu sa mère jeter son gâteau à la poubelle. » La dernière : « Parce que Tom aurait cru que c'était sa faute. »

2. REPRENDRE LA VOIX
`video_voice { slug: "kh-gateau" }`
Pas de `tempo`, pas de `voice`, jamais de `force: true` : la vitesse est déjà réglée. La durée doit être proche de 28 s. Si l'outil dit que la voix n'existe pas, ou s'il veut en générer une, arrête-toi et préviens-moi.

3. L'HISTOIRE, RÉPLIQUE PAR RÉPLIQUE
1. Narratrice : Le jour de ses huit ans, Emma a vu sa mère jeter son gâteau à la poubelle.
   À l'image : le gâteau entier tombe dans la poubelle, bougies encore dessus.
2. Narratrice : Devant tous ses copains.
   À l'image : les enfants figés autour de la table.
3. Emma : Je te déteste !
   À l'image : Emma en larmes face à sa mère.
4. Narratrice : Sa mère n'a rien répondu. Elle a juste retiré l'assiette de Tom, le petit voisin, avant qu'il goûte.
   À l'image : la main de la mère retire l'assiette de Tom, sa cuillère en l'air.
5. Narratrice : Les invités sont partis, gênés. Emma s'est enfermée dans sa chambre.
   À l'image : le salon vide, des ballons au sol.
6. Narratrice : Le soir, elle est redescendue. Dans la poubelle, il y avait la boîte du gâteau, avec l'étiquette : noisettes.
   À l'image : Emma penchée sur la poubelle, l'étiquette en gros plan.
7. Narratrice : Le boulanger s'était trompé. Et Tom est allergique. Une bouchée, et il partait à l'hôpital.
   À l'image : retour sur la cuillère de Tom, à un doigt de sa bouche.
8. Narratrice : Emma a couru voir sa mère.
   À l'image : Emma court dans le couloir.
9. Emma : Mais pourquoi tu l'as pas dit ?
   À l'image : Emma devant sa mère assise dans la cuisine.
10. La mère : Parce que Tom aurait cru que c'était sa faute.
   À l'image : la mère la regarde, les yeux humides.

La narratrice n'est jamais à l'image. « Voix off » : on entend le personnage, sa bouche ne bouge pas.

4. PERSONNAGES (garde ces noms exacts, sinon les bouches ne suivent pas les voix)
- Emma : 8 ans, robe de fête, couronne en papier. Caractère : spontanée, blessée.
- La mère : la trentaine, pull simple, tablier. Caractère : calme, douce.
- Tom : le petit voisin, 7 ans, assis à table, une cuillère à la main
- Trois ou quatre enfants invités, en figurants (`extras`)

5. DÉCORS
- La salle à manger en fête, de jour : table, assiettes, ballons, guirlande, cadeaux, poubelle de cuisine visible
- La chambre d'Emma, le soir
- La cuisine, le soir, avec la même poubelle

6. CE QU'ON DOIT VOIR
- 0 à 3 s : le gâteau entier bascule dans la poubelle, Emma et les enfants dans le plan. On doit comprendre sans le son.
- La main de la mère retire l'assiette de Tom **avant** qu'il goûte. C'est l'indice : on le voit, sans zoom ni effet.
- L'étiquette « NOISETTES » sur la boîte (overlay `paper`).
- Dernier plan : la mère et Emma à la même hauteur, la mère assise.

7. CE QU'IL NE FAUT PAS MONTRER TROP TÔT
L'étiquette et le mot « noisettes » n'apparaissent pas avant « avec l'étiquette ». La boîte peut être sur la table dès le début, étiquette non lisible.

8. MISE EN SCÈNE
- Accroche : `hook: "wide-action"`. Pas de titre ni de texte à l'écran pendant les 3 premières secondes.
- La mère reste calme au début : ni sourire, ni colère. On doit la trouver froide.
- Plans de 1,5 à 3,5 s. Varie : plans larges, détails d'objets, lieux, angles hauts et bas. Pas une suite de visages centrés.
- Image claire et colorée, même le soir. Pas de vignette.
- Si un geste fin est impossible, montre son résultat dans un insert.
- Dernière image : tiens-la un court instant après la voix. Pas d'écran de fin, pas d'appel à s'abonner.

9. SON
- Le gâteau qui tombe, les enfants qui se taisent d'un coup, une porte qui claque. Le soir, presque rien.
- Une musique discrète sous la voix, qui s'efface juste avant la dernière révélation.

10. CONTRÔLES ET VALIDATION
- Corrige tout ce que `video_check_shots` demande, décor par décor.
- Fais le storyboard, puis ARRÊTE-TOI : montre-le-moi et attends mon accord avant `video_render_clips`.
- Après mon accord : rendu de tous les plans en 1080p en un seul appel, sous-titres, puis montage final.
- À la fin, donne-moi le chemin du fichier et la liste de ce que tu n'as pas pu faire comme demandé.
````

## 2. Les lunettes

- **Titre** : « Maman, j'ai oublié mes lunettes. » Elle n'en a jamais porté 👓
- **Commentaire à épingler** : « Et vous, c'est quoi votre phrase secrète ? »

````text
Réalise le Short « Les lunettes » avec le Video Studio de CozyClay, par le MCP.

AVANT DE COMMENCER
- Si tu as le skill `cozyclay-video`, charge-le. Dans tous les cas, appelle `video_manual` en premier et suis ses étapes dans l'ordre.
- Le texte et la voix sont finis et validés. Ne change pas un mot et ne génère aucune voix.
- Ne modifie pas le code du dépôt et ne fais aucune commande git. N'écris pas de script pour remplacer un outil `video_*`.

1. CRÉER L'ÉPISODE
`video_create_episode { slug: "kh-lunettes", videoId: "custom_1797525336_bb86c6f4", title: "Les lunettes", lang: "fr", aspect: "9:16", targetSec: 29 }`
Vérifie que la réponse contient 13 répliques. La première : « Maman, tu peux venir ? J'ai oublié mes lunettes. » La dernière : « Louise a souri. Personne n'avait rien compris. »

2. REPRENDRE LA VOIX
`video_voice { slug: "kh-lunettes" }`
Pas de `tempo`, pas de `voice`, jamais de `force: true` : la vitesse est déjà réglée. La durée doit être proche de 29 s. Si l'outil dit que la voix n'existe pas, ou s'il veut en générer une, arrête-toi et préviens-moi.

3. L'HISTOIRE, RÉPLIQUE PAR RÉPLIQUE
1. Louise : Maman, tu peux venir ? J'ai oublié mes lunettes.
   À l'image : Louise au téléphone, dans un coin de la fête.
2. Narratrice : Sa mère a lâché ses courses et elle a couru.
   À l'image : le sac de courses tombe, des oranges roulent.
3. Narratrice : Louise n'a jamais porté de lunettes.
   À l'image : le visage de Louise, sans lunettes.
4. Narratrice : C'est leur phrase secrète. Elle veut dire : viens me chercher, et pose pas de questions.
   À l'image : la mère conduit, mâchoire serrée.
5. Narratrice : Dix minutes plus tard, sa mère a sonné à la fête, l'air furieuse.
   À l'image : la porte s'ouvre sur la mère.
6. La mère : T'as pas rangé ta chambre ! Tu rentres, tout de suite !
   À l'image : la mère, doigt pointé, devant tout le monde.
7. Narratrice : Les autres ont ricané. Louise a baissé la tête, et elle l'a suivie.
   À l'image : les autres rient derrière elles.
8. Narratrice : Dans la voiture, sa mère a arrêté de crier. Elle lui a pris la main.
   À l'image : les deux mains sur le levier de vitesse.
9. La mère : Ça va ?
   À l'image : la mère la regarde enfin.
10. Louise : Maintenant, oui.
   À l'image : Louise respire.
11. Narratrice : Le lendemain, une copine a écrit à Louise.
   À l'image : un message s'affiche sur le téléphone.
12. La copine (voix off) : Elle est trop dure, ta mère.
   À l'image : le message en gros plan.
13. Narratrice : Louise a souri. Personne n'avait rien compris.
   À l'image : Louise sourit et range son téléphone.

La narratrice n'est jamais à l'image. « Voix off » : on entend le personnage, sa bouche ne bouge pas.

4. PERSONNAGES (garde ces noms exacts, sinon les bouches ne suivent pas les voix)
- Louise : 14 ans, téléphone collé à l'oreille, pas de lunettes. Caractère : discrète.
- La mère : la quarantaine, manteau mis à la hâte. Caractère : énergique, protectrice.
- La copine : vue seulement par son message. Caractère : moqueuse.
- Trois ou quatre ados à la fête, en figurants (`extras`)

5. DÉCORS
- Le salon de la fête, le soir : lumières colorées mais visages bien éclairés
- La rue ou le parking du supermarché : sac de courses, voiture
- Le perron de la maison de la fête
- L'intérieur de la voiture
- La chambre de Louise, le lendemain, de jour

6. CE QU'ON DOIT VOIR
- 0 à 3 s : Louise au téléphone dans un coin de la fête, mal à l'aise, les autres dans son dos.
- Le sac de courses qui tombe, la mère qui court.
- La mère furieuse devant tout le monde, doigt pointé.
- Dans la voiture : sa main sur celle de Louise, et son visage qui change.
- Le message de la copine à l'écran (overlay `screen`, vue `thread`) : « Elle est trop dure, ta mère. »

7. CE QU'IL NE FAUT PAS MONTRER TROP TÔT
Louise n'a jamais de lunettes, et aucune paire ne traîne dans le décor. N'explique pas pourquoi elle veut partir : pas d'agression, pas d'alcool.

8. MISE EN SCÈNE
- Accroche : `hook: "pull-back"`. Pas de titre ni de texte à l'écran pendant les 3 premières secondes.
- La colère de la mère est jouée : le spectateur le devine, les invités non. Pas de clin d'œil ni de sourire avant la voiture.
- Plans de 1,5 à 3,5 s. Varie : plans larges, détails d'objets, lieux, angles hauts et bas. Pas une suite de visages centrés.
- Image claire et colorée, même le soir. Pas de vignette.
- Si un geste fin est impossible, montre son résultat dans un insert.
- Dernière image : tiens-la un court instant après la voix. Pas d'écran de fin, pas d'appel à s'abonner.

9. SON
- La musique de la fête étouffée, des oranges qui roulent, la sonnette. La portière se ferme et le bruit s'arrête net.
- Une musique discrète sous la voix, qui s'efface juste avant la dernière révélation.

10. CONTRÔLES ET VALIDATION
- Corrige tout ce que `video_check_shots` demande, décor par décor.
- Fais le storyboard, puis ARRÊTE-TOI : montre-le-moi et attends mon accord avant `video_render_clips`.
- Après mon accord : rendu de tous les plans en 1080p en un seul appel, sous-titres, puis montage final.
- À la fin, donne-moi le chemin du fichier et la liste de ce que tu n'as pas pu faire comme demandé.
````

## 3. L'alliance

- **Titre** : Il coupe l'alliance de sa femme en deux… le jour de leurs 40 ans de mariage 💍
- **Commentaire à épingler** : « Tes parents, ils en sont à combien d'années ? »

````text
Réalise le Short « L'alliance » avec le Video Studio de CozyClay, par le MCP.

AVANT DE COMMENCER
- Si tu as le skill `cozyclay-video`, charge-le. Dans tous les cas, appelle `video_manual` en premier et suis ses étapes dans l'ordre.
- Le texte et la voix sont finis et validés. Ne change pas un mot et ne génère aucune voix.
- Ne modifie pas le code du dépôt et ne fais aucune commande git. N'écris pas de script pour remplacer un outil `video_*`.

1. CRÉER L'ÉPISODE
`video_create_episode { slug: "kh-alliance", videoId: "custom_1797525392_484a128f", title: "L'alliance", lang: "fr", aspect: "9:16", targetSec: 25 }`
Vérifie que la réponse contient 8 répliques. La première : « Le jour de leurs quarante ans de mariage, il a coupé l'alliance de sa femme en deux. À la pince. » La dernière : « Il a posé sa main sur la table. La sienne était devenue toute fine. »

2. REPRENDRE LA VOIX
`video_voice { slug: "kh-alliance" }`
Pas de `tempo`, pas de `voice`, jamais de `force: true` : la vitesse est déjà réglée. La durée doit être proche de 25 s. Si l'outil dit que la voix n'existe pas, ou s'il veut en générer une, arrête-toi et préviens-moi.

3. L'HISTOIRE, RÉPLIQUE PAR RÉPLIQUE
1. Narratrice : Le jour de leurs quarante ans de mariage, il a coupé l'alliance de sa femme en deux. À la pince.
   À l'image : la pince se referme sur l'anneau d'or, établi du garage.
2. Narratrice : Leur fille l'a surpris dans le garage.
   À l'image : la porte du garage s'ouvre sur elle.
3. La fille : Papa, t'es devenu fou ?
   À l'image : la fille fixe les deux morceaux.
4. Narratrice : Il a caché les morceaux dans sa poche et il est parti sans un mot.
   À l'image : il passe devant elle, tête baissée.
5. Narratrice : Sa femme ne portait plus sa bague depuis des mois. Ses doigts avaient gonflé, et elle n'osait pas lui dire.
   À l'image : elle frotte son doigt nu et gonflé, seule à la fenêtre.
6. Narratrice : Le soir, il a posé une petite boîte devant elle. L'alliance était entière, et plus large. Elle l'a enfilée d'un coup.
   À l'image : l'anneau glisse sur le doigt, table du dîner.
7. La femme : Mais… il manquait de l'or. T'as trouvé ça où ?
   À l'image : elle tourne l'anneau à la lumière.
8. Narratrice : Il a posé sa main sur la table. La sienne était devenue toute fine.
   À l'image : gros plan : son alliance à lui, très amincie.

La narratrice n'est jamais à l'image. « Voix off » : on entend le personnage, sa bouche ne bouge pas.

4. PERSONNAGES (garde ces noms exacts, sinon les bouches ne suivent pas les voix)
- La fille : la trentaine, manteau encore sur le dos. Caractère : inquiète, directe.
- La femme : 68 ans, cheveux gris, gilet. Caractère : tendre.
- Le mari : 70 ans, cheveux blancs, chemise à carreaux. Il ne parle jamais. Nomme-le « Le mari ».

5. DÉCORS
- Le garage : établi, étau, outils au mur, une seule lampe forte
- Le salon, de jour, avec une fenêtre
- La table du dîner, le soir : nappe, deux assiettes, bougies

6. CE QU'ON DOIT VOIR
- 0 à 3 s : la pince se referme sur l'alliance, puis l'anneau en deux morceaux. L'anneau peut être plus gros que nature dans cet insert.
- La femme, seule, qui touche son doigt sans bague.
- La petite boîte posée devant elle, puis l'alliance au doigt.
- Dernier plan : la main du mari sur la table, avec une alliance nettement plus fine. Tenir environ 1 seconde après la voix.

7. CE QU'IL NE FAUT PAS MONTRER TROP TÔT
Ne montre pas l'alliance du mari avant la fin, ni entière ni amincie : garde sa main gauche hors champ, dans sa poche ou sous un gant de bricolage.

8. MISE EN SCÈNE
- Accroche : `hook: "close-impact"`. Pas de titre ni de texte à l'écran pendant les 3 premières secondes.
- Au début, il a l'air dur et pressé. À table, il est gêné et tendre.
- Plans de 1,5 à 3,5 s. Varie : plans larges, détails d'objets, lieux, angles hauts et bas. Pas une suite de visages centrés.
- Image claire et colorée, même le soir. Pas de vignette.
- Si un geste fin est impossible, montre son résultat dans un insert.
- Dernière image : tiens-la un court instant après la voix. Pas d'écran de fin, pas d'appel à s'abonner.

9. SON
- La pince qui claque sur le premier mot fort, la porte du garage, la petite boîte posée sur le bois.
- Une musique discrète sous la voix, qui s'efface juste avant la dernière révélation.

10. CONTRÔLES ET VALIDATION
- Corrige tout ce que `video_check_shots` demande, décor par décor.
- Fais le storyboard, puis ARRÊTE-TOI : montre-le-moi et attends mon accord avant `video_render_clips`.
- Après mon accord : rendu de tous les plans en 1080p en un seul appel, sous-titres, puis montage final.
- À la fin, donne-moi le chemin du fichier et la liste de ce que tu n'as pas pu faire comme demandé.
````

## 4. La copie

- **Titre** : La prof déchire sa copie devant toute la classe… 📄
- **Commentaire à épingler** : « Quel prof tu n'as jamais oublié ? »

````text
Réalise le Short « La copie » avec le Video Studio de CozyClay, par le MCP.

AVANT DE COMMENCER
- Si tu as le skill `cozyclay-video`, charge-le. Dans tous les cas, appelle `video_manual` en premier et suis ses étapes dans l'ordre.
- Le texte et la voix sont finis et validés. Ne change pas un mot et ne génère aucune voix.
- Ne modifie pas le code du dépôt et ne fais aucune commande git. N'écris pas de script pour remplacer un outil `video_*`.

1. CRÉER L'ÉPISODE
`video_create_episode { slug: "kh-copie", videoId: "custom_1797525490_d0209dbe", title: "La copie", lang: "fr", aspect: "9:16", targetSec: 27 }`
Vérifie que la réponse contient 11 répliques. La première : « La prof a déchiré la copie de Malik devant toute la classe. En quatre. » La dernière : « Et ta sœur ? »

2. REPRENDRE LA VOIX
`video_voice { slug: "kh-copie" }`
Pas de `tempo`, pas de `voice`, jamais de `force: true` : la vitesse est déjà réglée. La durée doit être proche de 27 s. Si l'outil dit que la voix n'existe pas, ou s'il veut en générer une, arrête-toi et préviens-moi.

3. L'HISTOIRE, RÉPLIQUE PAR RÉPLIQUE
1. Narratrice : La prof a déchiré la copie de Malik devant toute la classe. En quatre.
   À l'image : les mains déchirent la feuille.
2. Narratrice : Tout le monde a éclaté de rire. Malik fixait sa table.
   À l'image : Malik immobile au milieu des rires.
3. Narratrice : À la sonnerie, il a ramassé les morceaux un par un.
   À l'image : Malik à genoux, les morceaux dans la main.
4. Narratrice : Sur sa copie, il n'y avait aucune réponse. Juste une phrase.
   À l'image : les morceaux rassemblés sur la table.
5. Malik (voix off) : Désolé madame, ma petite sœur est à l'hôpital.
   À l'image : la phrase écrite à la main, en gros plan.
6. Narratrice : La prof a attendu que le couloir soit vide.
   À l'image : la prof ferme la porte de la classe.
7. La prof : Une copie blanche, c'est zéro. Pour tout le monde.
   À l'image : la prof face à Malik.
8. Malik : Je sais, madame.
   À l'image : Malik baisse les yeux.
9. La prof : Sauf que la tienne n'existe plus. Tu la referas quand ta sœur sera rentrée.
   À l'image : elle jette les morceaux à la corbeille.
10. Narratrice : Trois semaines plus tard, il a eu dix-sept. Et dans la marge, en rouge, elle avait écrit :
   À l'image : la nouvelle copie notée 17.
11. La prof (voix off) : Et ta sœur ?
   À l'image : les mots en rouge dans la marge.

La narratrice n'est jamais à l'image. « Voix off » : on entend le personnage, sa bouche ne bouge pas.

4. PERSONNAGES (garde ces noms exacts, sinon les bouches ne suivent pas les voix)
- La prof : la quarantaine, veste sombre, lunettes. Caractère : stricte, juste.
- Malik : 15 ans, sweat gris, cernes. Caractère : réservé, fatigué.
- Cinq à huit élèves, en figurants (`extras`)

5. DÉCORS
- La salle de classe, de jour : tables, tableau, affiches, fenêtres
- La même classe vide, en fin de journée
- La même classe trois semaines plus tard (lumière différente)

6. CE QU'ON DOIT VOIR
- 0 à 3 s : la feuille déchirée en deux puis en quatre, la classe derrière. Utilise `breaks` avec `tear: true`.
- Malik à genoux, qui ramasse les morceaux.
- La phrase écrite à la main (overlay `paper`) : « Désolé madame, ma petite sœur est à l'hôpital. »
- La prof jette les morceaux à la corbeille.
- Dernier plan : la nouvelle copie, « 17 » en rouge et, dans la marge, « Et ta sœur ? »

7. CE QU'IL NE FAUT PAS MONTRER TROP TÔT
La phrase de Malik n'est pas lisible avant « Juste une phrase ».

8. MISE EN SCÈNE
- Accroche : `hook: "mystery-object"`. Pas de titre ni de texte à l'écran pendant les 3 premières secondes.
- La prof est froide devant la classe, douce une fois la porte fermée. Malik reste immobile, sans pleurer.
- Plans de 1,5 à 3,5 s. Varie : plans larges, détails d'objets, lieux, angles hauts et bas. Pas une suite de visages centrés.
- Image claire et colorée, même le soir. Pas de vignette.
- Si un geste fin est impossible, montre son résultat dans un insert.
- Dernière image : tiens-la un court instant après la voix. Pas d'écran de fin, pas d'appel à s'abonner.

9. SON
- Le papier déchiré très net, les rires, la sonnerie. Les rires s'arrêtent quand Malik ramasse les morceaux.
- Une musique discrète sous la voix, qui s'efface juste avant la dernière révélation.

10. CONTRÔLES ET VALIDATION
- Corrige tout ce que `video_check_shots` demande, décor par décor.
- Fais le storyboard, puis ARRÊTE-TOI : montre-le-moi et attends mon accord avant `video_render_clips`.
- Après mon accord : rendu de tous les plans en 1080p en un seul appel, sous-titres, puis montage final.
- À la fin, donne-moi le chemin du fichier et la liste de ce que tu n'as pas pu faire comme demandé.
````

## 5. L'arrêt de bus (audio à faire avant)

- **Titre** : Chaque matin, son frère l'abandonne à l'arrêt de bus… 🚌
- **Commentaire à épingler** : « Toi, ton frère ou ta sœur l'aurait fait ? »

````text
Réalise le Short « L'arrêt de bus » avec le Video Studio de CozyClay, par le MCP.

AVANT DE COMMENCER
- Si tu as le skill `cozyclay-video`, charge-le. Dans tous les cas, appelle `video_manual` en premier et suis ses étapes dans l'ordre.
- Le texte et la voix sont finis et validés. Ne change pas un mot et ne génère aucune voix.
- Ne modifie pas le code du dépôt et ne fais aucune commande git. N'écris pas de script pour remplacer un outil `video_*`.

1. CRÉER L'ÉPISODE
`video_create_episode { slug: "kh-bus", videoId: "custom_1797525437_7a3c5b98", title: "L'arrêt de bus", lang: "fr", aspect: "9:16", targetSec: 28 }`
Vérifie que la réponse contient 11 répliques. La première : « Tous les matins, son grand frère l'abandonnait à l'arrêt de bus. » La dernière : « Elle marche plus. Montez, tous les deux. »

2. REPRENDRE LA VOIX
`video_voice { slug: "kh-bus" }`
Pas de `tempo`, pas de `voice`, jamais de `force: true` : la vitesse est déjà réglée. La durée doit être entre 25 et 30 s. Si l'outil dit que la voix n'existe pas, ou s'il veut en générer une, arrête-toi et préviens-moi.

3. L'HISTOIRE, RÉPLIQUE PAR RÉPLIQUE
1. Narratrice : Tous les matins, son grand frère l'abandonnait à l'arrêt de bus.
   À l'image : le grand frère s'éloigne, le petit seul devant le bus.
2. Narratrice : Noé avait six ans. Il montait tout seul, et il pleurait contre la vitre. Son frère, lui, ne se retournait même pas.
   À l'image : Noé en larmes derrière la vitre.
3. Narratrice : Un matin, le bus est tombé en panne au milieu de la route. Noé a regardé derrière.
   À l'image : le bus arrêté, capot fumant.
4. Narratrice : Au bout de la rue, quelqu'un courait. C'était son frère, en sueur, avec son sac sur le dos.
   À l'image : une silhouette qui court, puis son visage.
5. Noé : Tu fais quoi là ?
   À l'image : Noé sur la marche du bus.
6. Le grand frère : Bah, je vais au collège. Comme tous les matins.
   À l'image : le frère, mains sur les genoux.
7. Noé : Pourquoi tu montes pas avec moi ?
   À l'image : Noé lève les yeux vers lui.
8. Narratrice : Il a haussé les épaules.
   À l'image : le frère hausse les épaules.
9. Le grand frère : On a qu'une carte de bus.
   À l'image : la carte unique dans la main de Noé.
10. Narratrice : Le lendemain, le chauffeur a posé sa main sur la machine.
   À l'image : la main couvre le lecteur de cartes.
11. Le chauffeur : Elle marche plus. Montez, tous les deux.
   À l'image : le chauffeur leur fait signe de monter.

La narratrice n'est jamais à l'image. « Voix off » : on entend le personnage, sa bouche ne bouge pas.

4. PERSONNAGES (garde ces noms exacts, sinon les bouches ne suivent pas les voix)
- Noé : 6 ans, gros cartable, bonnet. Caractère : petit, inquiet.
- Le grand frère : 14 ans, sweat trempé de sueur, sac au dos. Caractère : pudique.
- Le chauffeur : la cinquantaine, veste de chauffeur. Caractère : bonhomme.
- Trois ou quatre passagers, en figurants (`extras`)

5. DÉCORS
- L'arrêt de bus, le matin : abri, trottoir, immeubles
- L'intérieur du bus : sièges, barres, vitres
- La rue où le bus tombe en panne : longue perspective vers l'arrière

6. CE QU'ON DOIT VOIR
- 0 à 3 s : le grand frère tourne le dos et s'éloigne, Noé seul devant la porte du bus.
- Noé contre la vitre.
- Au bout de la rue, une silhouette qui court ; on la reconnaît au plan suivant.
- La carte de bus, une seule, dans la main de Noé.
- Dernier plan : la main du chauffeur sur la machine, puis les deux frères qui montent ensemble.

7. CE QU'IL NE FAUT PAS MONTRER TROP TÔT
Au début, ne montre jamais le grand frère en train de courir, et ne montre pas la carte. Il a juste l'air de s'en aller.

8. MISE EN SCÈNE
- Accroche : `hook: "pov"`. Pas de titre ni de texte à l'écran pendant les 3 premières secondes.
- Le grand frère est froid au début, puis gêné d'avoir été découvert. Il ne s'excuse pas.
- Plans de 1,5 à 3,5 s. Varie : plans larges, détails d'objets, lieux, angles hauts et bas. Pas une suite de visages centrés.
- Image claire et colorée, même le soir. Pas de vignette.
- Si un geste fin est impossible, montre son résultat dans un insert.
- Dernière image : tiens-la un court instant après la voix. Pas d'écran de fin, pas d'appel à s'abonner.

9. SON
- Les portes du bus, le moteur qui lâche, des pas de course et un souffle qui se rapproche.
- Une musique discrète sous la voix, qui s'efface juste avant la dernière révélation.

10. CONTRÔLES ET VALIDATION
- Corrige tout ce que `video_check_shots` demande, décor par décor.
- Fais le storyboard, puis ARRÊTE-TOI : montre-le-moi et attends mon accord avant `video_render_clips`.
- Après mon accord : rendu de tous les plans en 1080p en un seul appel, sous-titres, puis montage final.
- À la fin, donne-moi le chemin du fichier et la liste de ce que tu n'as pas pu faire comme demandé.
````

## 6. Le match (audio à faire avant)

- **Titre** : À chaque match, son père reste dans la voiture… ⚽
- **Commentaire à épingler** : « Qui venait te voir, toi ? »

````text
Réalise le Short « Le match » avec le Video Studio de CozyClay, par le MCP.

AVANT DE COMMENCER
- Si tu as le skill `cozyclay-video`, charge-le. Dans tous les cas, appelle `video_manual` en premier et suis ses étapes dans l'ordre.
- Le texte et la voix sont finis et validés. Ne change pas un mot et ne génère aucune voix.
- Ne modifie pas le code du dépôt et ne fais aucune commande git. N'écris pas de script pour remplacer un outil `video_*`.

1. CRÉER L'ÉPISODE
`video_create_episode { slug: "kh-match", videoId: "custom_1797525563_b4af4b0f", title: "Le match", lang: "fr", aspect: "9:16", targetSec: 28 }`
Vérifie que la réponse contient 12 répliques. La première : « À chaque match, son père restait dans la voiture. » La dernière : « Viens. La deuxième mi-temps, tu la regardes. »

2. REPRENDRE LA VOIX
`video_voice { slug: "kh-match" }`
Pas de `tempo`, pas de `voice`, jamais de `force: true` : la vitesse est déjà réglée. La durée doit être entre 25 et 30 s. Si l'outil dit que la voix n'existe pas, ou s'il veut en générer une, arrête-toi et préviens-moi.

3. L'HISTOIRE, RÉPLIQUE PAR RÉPLIQUE
1. Narratrice : À chaque match, son père restait dans la voiture.
   À l'image : une voiture seule au bord du terrain, une silhouette dedans.
2. Narratrice : Tous les autres parents criaient dans les tribunes. Pas lui. Hugo avait fini par dire à ses copains :
   À l'image : les tribunes pleines, Hugo cherche du regard.
3. Hugo : Il s'en fout de moi.
   À l'image : Hugo, au vestiaire, hausse les épaules.
4. Narratrice : Un samedi, à la mi-temps, il est allé taper à la vitre. Elle était déjà ouverte.
   À l'image : Hugo s'arrête devant la vitre baissée.
5. Narratrice : Son père portait encore sa tenue orange d'éboueur. Sur ses genoux, il y avait un carnet, avec tous les buts de Hugo, à la minute près.
   À l'image : le carnet ouvert, des lignes de buts.
6. Hugo : Comment tu sais ? Tu vois rien d'ici !
   À l'image : Hugo prend le carnet.
7. Le père : J'entends quand ils crient ton nom.
   À l'image : le père sourit à peine.
8. Hugo : Pourquoi tu viens pas ?
   À l'image : Hugo le fixe.
9. Narratrice : Son père a regardé sa tenue.
   À l'image : ses mains sur la bande réfléchissante.
10. Le père : Pour que personne rigole.
   À l'image : le père évite son regard.
11. Narratrice : Hugo a ouvert la portière.
   À l'image : la portière s'ouvre.
12. Hugo : Viens. La deuxième mi-temps, tu la regardes.
   À l'image : Hugo lui tend la main.

La narratrice n'est jamais à l'image. « Voix off » : on entend le personnage, sa bouche ne bouge pas.

4. PERSONNAGES (garde ces noms exacts, sinon les bouches ne suivent pas les voix)
- Hugo : 12 ans, maillot de foot taché de boue. Caractère : fier, blessé.
- Le père : la quarantaine, tenue orange d'éboueur. Caractère : pudique, tendre.
- Deux copains de Hugo, des joueurs et quelques parents, en figurants (`extras`)

5. DÉCORS
- Le terrain de foot et sa petite tribune, de jour
- Le bord du terrain où la voiture est garée
- L'intérieur de la voiture
- Un coin du vestiaire

6. CE QU'ON DOIT VOIR
- 0 à 3 s : la voiture seule au bord du terrain, une silhouette derrière le pare-brise, le match au loin.
- Les parents qui crient, et la place vide.
- La vitre déjà baissée.
- La tenue orange du père et le carnet ouvert : une liste de buts avec les minutes (overlay `paper`).
- Dernier plan : la portière ouverte, Hugo qui tend la main à son père.

7. CE QU'IL NE FAUT PAS MONTRER TROP TÔT
Avant que Hugo arrive à la vitre, ne montre ni la tenue orange, ni le carnet, ni la vitre baissée : seulement une silhouette, de loin.

8. MISE EN SCÈNE
- Accroche : `hook: "wide-action"`. Pas de titre ni de texte à l'écran pendant les 3 premières secondes.
- Le père a honte de sa tenue, pas de son fils. Hugo passe de la colère à la décision, sans pleurer.
- Plans de 1,5 à 3,5 s. Varie : plans larges, détails d'objets, lieux, angles hauts et bas. Pas une suite de visages centrés.
- Image claire et colorée, même le soir. Pas de vignette.
- Si un geste fin est impossible, montre son résultat dans un insert.
- Dernière image : tiens-la un court instant après la voix. Pas d'écran de fin, pas d'appel à s'abonner.

9. SON
- La tribune étouffée depuis la voiture, le sifflet de la mi-temps, la portière. La foule revient à la toute fin.
- Une musique discrète sous la voix, qui s'efface juste avant la dernière révélation.

10. CONTRÔLES ET VALIDATION
- Corrige tout ce que `video_check_shots` demande, décor par décor.
- Fais le storyboard, puis ARRÊTE-TOI : montre-le-moi et attends mon accord avant `video_render_clips`.
- Après mon accord : rendu de tous les plans en 1080p en un seul appel, sous-titres, puis montage final.
- À la fin, donne-moi le chemin du fichier et la liste de ce que tu n'as pas pu faire comme demandé.
````
