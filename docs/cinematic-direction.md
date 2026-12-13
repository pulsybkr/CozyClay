# Mise en scène dans Video Studio

Pour activer la réalisation sur un épisode, passer `cinematic: true` à `video_plan` ou lancer la commande suivante sur une copie de travail.

```sh
node bin/video-studio/cli.mjs plan mon-episode --cinematic
```

Le choix est enregistré dans `episode.json`. Sans option, le plan conserve la valeur de l’épisode, désactivée par défaut. Utiliser `--no-cinematic` pour retrouver le découpage source. Cette commande ne restaure pas les caméras et les animations déjà installées dans le projet.

## Découpage

Consulter la rubrique « Mise en scène » de la liste de plans et les champs `sequences` et `shots[].direction` de la timeline. Les intentions déduites des actions, des expressions et du montage sont des suggestions. Les temps de coupe restent ceux du montage. Un plan réutilisé conserve une seule caméra. Donner deux identifiants distincts pour obtenir deux cadrages.

Exemple de plan à intégrer à la liste de l’épisode

```json
{
  "id": "S7",
  "set": "entree",
  "subject": "Lucas",
  "action": "Lucas tente leur poignée de main secrète.",
  "direction": {
    "sequence": "doute",
    "goal": "Vérifier si son frère reconnaît le geste",
    "beat": "reveal",
    "focus": "hands",
    "partner": "Imposteur",
    "emotionIn": "sceptique",
    "emotionOut": "surpris",
    "reveal": "Le partenaire répond par une poignée de main ordinaire",
    "cut": "Couper sur le regard de Lucas après le contact"
  },
  "blocking": { "kind": "handshake", "frame": 35, "hand": "R", "partnerHand": "R" }
}
```

- `beat` accepte `setup`, `action`, `reveal`, `reaction`, `pause` et `transition`.
- `focus` accepte `face`, `hands`, `object`, `pair`, `pov`, `space` et `shoulder`. Pour une vue subjective ou par-dessus l’épaule, le partenaire observe le sujet. Renseigner `direction.motivation` pour conserver les choix de caméra de l’auteur.
- `blocking.kind` accepte `handshake`, `hug`, `handoff`, `approach`, `enter` et `exit`. Utiliser `prop` pour identifier l’objet transmis, `to` pour une destination au sol [x, z] et `frame` pour une image locale de 1 à la dernière image du plan. `blocking: false` désactive le placement automatique du plan.

## Contrôle dans le Studio

Synchroniser le décor et recompiler les prises concernées pour voir le résultat. La compilation par plan applique le placement avant la génération du mouvement et recadre après installation si la caméra est libre. En direct, le modèle qui écrit le mouvement du décor reçoit les intentions dans sa consigne. Le placement automatique par plan ne s’exécute pas dans ce parcours.

Lire les notes de compilation en cas de personnage ambigu, de passage encombré ou de pose déjà animée. Contrôler le contact et le retrait sur le VRM final. La proximité des paumes ne garantit pas que tous les doigts épousent la main du partenaire.

## Rythme, réactions et raccords

Chaque plan reçoit un repère `direction.edit.frame` en images locales, numérotées à partir de zéro. Une consigne de contact explicite prime. Sinon le montage peut utiliser un mot commun à la voix et à l’action ou une fraction de la durée adaptée au rôle du plan. La capture de contrôle vise ce repère par défaut. Un contact mesuré plus lisible peut le remplacer. Les images du montage et les temps de voix restent inchangés.

Le champ facultatif `direction.acting` propose un regard ou un léger recul du buste avec un décalage après le repère. La compilation par plan ne l’ajoute que si le personnage est disponible et sans geste écrit. Une orientation initiale seule est conservée. Les partenaires qui suivent son visage peuvent ajuster leur propre regard. Utiliser `blocking: false` pour garder la prise sans placement ni réaction automatique.

Les suggestions de raccords sont consultables dans `timeline.directionNotes` et dans la liste des plans. Le résumé de planification en renvoie au plus douze avec leur nombre total. Elles signalent des points à vérifier, sans modifier la continuité de la scène ni refuser le rendu.

## Revue visuelle

Après sauvegarde, lancer `video_stills` avec `visualReview: true` et éventuellement `shots: ["S7", "S8"]`. Le directeur propose ce contrôle pendant la revue des gestes et des réactions en mode cinématique. En ligne de commande, utiliser par exemple

```sh
node bin/video-studio/cli.mjs stills mon-episode --visual-review --shots S7,S8
```

La revue utilise le Studio local compilé ou le serveur de développement et FFmpeg. Elle prend trois à cinq captures par prise, moins sur les prises très courtes, avec un grand côté de 480 pixels. Les options de cache, d’échelle et de position des images fixes ordinaires ne s’appliquent pas. La revue refuse les images simulées.

Ouvrir `out/visual-selection.html` ou, pour une revue complète sans filtre, `out/visual-review.html`. Le fichier JSON du même nom contient les mesures et la liste complète des alertes. Chaque exécution remplace la revue précédente du même type.

Les différences de pixels signalent une image uniforme, une action presque immobile ou une coupe presque invisible si les deux images de raccord figurent dans les captures. Les mouvements de caméra contribuent aux différences. Les contrôles de cadrage utilisent aussi les positions projetées du squelette, l’orientation du visage et une approximation du volume de la tête. Une main visible peut rester masquée par un objet. Quand la main active est inconnue, un seul poignet visible suffit. Les captures précèdent l’habillage final et le contrôle de sous-titres utilise la marge prévue. Vérifier les alertes dans la planche avant de corriger la prise.

## Recadrage automatique

Sur un épisode planifié avec `cinematic: true`, appeler `video_stills` avec `autoFix: true`. La revue seule reste disponible avec `visualReview: true`. Pour limiter la correction à deux prises, utiliser par exemple

```sh
node bin/video-studio/cli.mjs stills mon-episode --auto-fix --shots S7,S8
```

Sans `--shots`, la boucle examine toutes les prises du plan. En ligne de commande, sauvegarder la version en cours avant de lancer la boucle puis rouvrir le projet corrigé. Dans le Studio, l’outil de l’agent sauvegarde le projet de l’épisode et le rouvre après correction.

Les cadrages de visage, de duo et de mains peuvent recevoir jusqu’à trois essais. Les caméras verrouillées dans le plan et les modes de caméra autres que les clés sont conservés. Les images sont reprises aux mêmes instants. Le premier essai présentant un changement visible et moins d’alertes sans nouvelle alerte est retenu. La boucle refuse également de créer une coupe presque invisible lorsque les deux images de raccord figurent dans la sélection. Elle conserve le cadrage initial si aucun essai ne convient.

Le champ `corrected` contient les identifiants modifiés. Le champ `backup` donne le chemin de la copie du projet avant modification dans `out/`. Il vaut `null` lorsqu’aucun changement n’est retenu. Pour revenir en arrière, restaurer cette copie à la place du fichier `project.cclayproject` de l’épisode. Le rapport JSON détaille les essais par plan sous `correction`. Seules les données de caméra du projet sont modifiées. Les vidéos déjà exportées restent inchangées.
