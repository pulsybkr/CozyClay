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
