# Le visuel : ce que vidIQ reproche sur les deux chaînes, et ce qu'on met en place (18/12/2026)

Sources : `docs/contenu-chaines-2026-12-14/khachelby-vidiq-retention-2026-12-18.md` (17 vidéos YouTube)
et `docs/contenu-chaines-2026-12-14/azylouis-vidiq-tiktok-2026-12-18.md` (19 vidéos TikTok), plus une
vérification dans le code de ce que CozyClay sait déjà faire.

## 1. Ce qui revient sur les deux chaînes

| Reproche | Khachelby | Azylouis | Total |
|---|---|---|---|
| Visages figés, gestes raides, bouches robotiques | 7 | 9 | **16 sur 36** |
| Bruitages absents sur les gestes qui comptent | 6 | 9 | **15** |
| Fin coupée sur la dernière syllabe | 5 | 2 | 7 |
| Première image statique ou peu lisible | 5 | 2 | 7 |
| Objet clé illisible | 3 | 4 | 7 |
| Texte en carte 2D plaquée au lieu d'être dans le décor | 1 (étiquette du gâteau) | 1 (pancarte des roses) | 2 |
| Mannequins à la place de vrais personnages | 0 | 3 | 3 |
| Retour en arrière (flash-back) mal marqué | 0 | 2 | 2 |
| Impact pas assez fort (renversement, explosion, surprise) | 1 | 2 | 3 |
| Mains ou corps qui se traversent | 0 | 2 | 2 |

## 2. Ce que CozyClay sait déjà faire, mais que les agents n'utilisent pas

Ces points ne demandent pas de toucher au moteur : il suffit de consignes (manuel MCP, skill, prompts).

1. **Les visages.** Chaque plan peut porter `faces: { "<personnage>": "neutral > shocked > crying" }`,
   avec 24 expressions : `happy angry sad surprised excited shocked smug shy determined skeptical
   thinking nervous laughing crying gloom blush sweat_drop anger_vein heart_eyes`… (`>` enchaîne,
   `+` mélange deux expressions).
   **Problème trouvé** : cette liste n'est que dans le skill. Le manuel MCP (`video_manual`) cite le
   champ `faces` sans en donner les valeurs ni la syntaxe. Or les vidéos sont faites surtout par MCP
   (agy, Codex, Claude Code sans le skill) : c'est très probablement une cause des visages figés.
   → Ajouter au manuel MCP la liste et une règle : **tout plan où un personnage dit ou entend une
   phrase forte porte un `faces` qui change au moins une fois** (par exemple « neutral > shocked »), et
   la réaction principale de la vidéo a son gros plan.
2. **La fin.** Le temps laissé après la dernière phrase (`episode.tail`) est de **0,8 s par défaut**
   (`bin/video-studio/episode.mjs`). C'est ce que vidIQ ressent comme une coupe sèche.
   → Passer la valeur par défaut à 1,5 s (une ligne), et finir sur un visage, pas sur un décor.
3. **La première image.** Le catalogue d'accroches a déjà le *crash zoom* sur le premier mot et les
   mouvements de caméra (push, orbit, handheld).
   → Consigne : le premier plan montre un visage ou l'action, avec un mouvement de caméra dès la
   première image ; jamais un décor ou un objet immobile (le gâteau du magicien, le bol de l'amour
   paternel).
4. **Les flash-backs.** Les étalonnages (`grades`) de flash-back existent.
   → Consigne : tout « 5 minutes plus tôt », souvenir ou rêve prend l'étalonnage de flash-back, du
   début à la fin du passage.
5. **Les impacts.** `fx` (impact, flash, shake), les particules (eau, fumée) et les transitions
   existent.
   → Consigne : un effet sur le moment fort (la révélation, la chute, le choc), jamais sur chaque
   coupe.
6. **Les bruitages.** La bibliothèque de sons et son cache existent, et le correctif du mixage (lot C
   en cours) fera passer le premier mixage.
   → Consigne : dans le texte, marquer les deux ou trois gestes qui doivent s'entendre (déchirure,
   porte, notification, chute) ; l'agent les sonorise en priorité.
7. **Les écrans dans le décor.** Un overlay `screen` avec `on: "<objet>"` s'affiche sur l'objet 3D
   au lieu d'être plaqué sur l'image.
   → Consigne : un téléphone ou un écran que tient un personnage passe par `on:`.

## 3. Ce qui demande du développement (pipeline gelé : décision de Pulsy)

| # | Ajout | Ce que ça règle | Taille |
|---|---|---|---|
| D1 | **Papier posé sur un objet** : `paper` avec `on: "<objet>"`, comme `screen` (étiquette collée sur une boîte, pancarte dans un dos, mot sur une table) | étiquette du gâteau, pancarte des roses, copie posée sur une table | moyenne : le chemin existe déjà pour `screen` |
| D2 | **Contrôle « visage neutre sur une phrase forte »** dans `video_check_shots` : une note quand un plan avec `says`, ou à la réaction d'un dialogue, n'a aucun `faces` | visages figés, sans attendre l'œil humain | moyenne |
| D3 | **Mots forts colorés dans les sous-titres** (le nom, le chiffre, le mot de la révélation), en plus du mot actif en jaune | lisibilité sans le son, demandé sur l'amour paternel | petite à moyenne |
| D4 | **Expressions plus fortes** : larmes qui coulent, yeux qui s'écarquillent avec dépassement, bouche qui tremble | le reproche le plus fréquent, quand `faces` ne suffit pas | grande (moteur d'animation et figures VRoid) |
| D5 | **Collisions entre personnages** (une accolade, une main sur une épaule) | mains et corps qui se traversent | grande (moteur) |

Pour les **gestes raides** : le 13/12, le moteur a gagné la respiration, les poses vivantes et le
mouvement qui part de l'épaule. Les vidéos Azylouis publiées avant (la danse, le garde du corps, les
toilettes) ne l'ont pas. Mais celles du 14 au 16/12 (le magicien, l'uniforme, la Jeep) sont encore
jugées raides : le progrès est réel, pas suffisant.

## 4. Ce que je propose, dans l'ordre

1. **Tout de suite, sans toucher au moteur** :
   - les consignes de la section 2 dans le manuel MCP et le skill, surtout la liste des expressions
     `faces` et la règle « une phrase forte, un visage qui change » ;
   - la fin par défaut passée de 0,8 à 1,5 s.
   Faible risque, et ça touche directement 16 des 36 vidéos (les visages) et 7 autres (la fin).
2. **Puis, si Pulsy l'accepte** : D1 (papier sur un objet) et D2 (contrôle du visage neutre).
3. **Plus tard** : D3, puis D4 et D5, qui sont de vrais chantiers du moteur.

Pour juger le résultat : comparer les reproches vidIQ des vidéos faites après ces consignes avec
ceux de cette semaine, sur les mêmes catégories (tableau de la section 1).
