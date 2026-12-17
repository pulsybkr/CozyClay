# Lot J, temps 1 — le chronomètre : comment il se met en place

> **Remplacé le 2026-12-08 par `plan-journal-projet-2026-12-08.md`** : Pulsy veut un journal complet par projet (actions, décisions, durées, toutes surfaces). Le chronomètre en devient une partie.

**Palier** P2 (plusieurs couches : réalisateur, outils vidéo, MCP ; plus de 3 fichiers). **Validation Pulsy avant code.**
Date : 2026-12-08. Rien n'est codé.

## Ce qui existe aujourd'hui (vérifié dans le code et dans `nr8`)

- Le réalisateur garde dans `director.json` la date de création de l'épisode (`createdAt`) et, pour l'étape en cours seulement, l'heure où elle a été envoyée à l'agent (`pending.sentAt`). Cette heure est **écrasée** à chaque étape : aucun historique.
- Les outils vidéo (`video_voice`, `video_plan`, `video_render_clips`, `video_sfx`, `video_master`…) ne notent aucune durée.
- Résultat : on connaît le total (45 min pour `nr8`), pas sa répartition.

## Le principe : un journal de temps par épisode

Un fichier `episodes/<slug>/out/timings.jsonl`, une ligne par événement terminé. Deux sources l'alimentent.

### Source 1 — les outils vidéo (vaut pour MCP et pour le réalisateur)

Chaque outil `video_*` est enveloppé par un chronomètre : heure de début, heure de fin, réussite ou échec. Une ligne par appel :

```json
{ "at": "2026-12-08T10:02:11Z", "kind": "tool", "name": "video_render_clips", "ms": 412300, "ok": true }
```

L'enveloppe se pose là où les outils sont enregistrés, pas dans chaque outil :
- côté MCP, un seul endroit, vérifié : `videoStudioTools({ tool, text })` dans `mcp/video-studio.mjs` enregistre tous les outils vidéo ; envelopper `tool` les couvre tous ;
- côté agent du Studio, la fabrique `fn(name, …, handler)` de `bin/agent/video-studio-tools.mjs`. Les outils définis dans d'autres fichiers (`video-studio-finish-tools.mjs`, `video-check-tool.mjs`, `video-cast-tool.mjs`) passent-ils par elle ? À vérifier par le sous-agent ; sinon l'enveloppe se pose à l'endroit où leur liste est assemblée.

Les deux outils longs détaillent leurs phases, parce que « le rendu a pris 7 minutes » ne suffit pas pour agir :

| Outil | Phases notées |
|---|---|
| `video_render_clips` | par clip : préparation, capture des images, encodage, envoi et attente (rendu Modal) |
| `video_master` | assemblage, sous-titres, mixage, encodage final |

### Source 2 — les tours du réalisateur

Quand un tour se termine (au moment où la porte contrôle le résultat), le réalisateur écrit une ligne avec l'étape, le numéro de correction, et la durée depuis l'envoi :

```json
{ "at": "…", "kind": "step", "id": "build:sanctuaire", "fix": 1, "ms": 381000, "issues": 2 }
```

C'est le temps complet du tour : réflexion de l'agent, appels d'outils, attente. En retirant le temps des outils appelés pendant ce tour (source 1), on obtient le **temps de l'agent lui-même**.

Point d'ancrage : `bin/video-studio/director.mjs`, là où `sentAt` est posé puis relu (`pending.sentAt`, `cursor.sentAt`). Les voies parallèles (onglet d'aide) ont leur propre curseur : chaque voie écrit ses lignes.

## Ce que tu lis à la fin

1. **Dans le rapport du réalisateur** (`out/director-report.md`), une section « Temps » :

| Étape | Tours | Durée | Part | dont outils | dont agent |
|---|---|---|---|---|---|
| Préparation (voix, plan) | 1 | … | … | … | … |
| Décor : sanctuaire | 3 | … | … | … | … |
| Tournage : sanctuaire | 2 | … | … | … | … |
| Finitions (son, master) | 1 | … | … | … | … |

puis les 5 appels d'outil les plus longs, et le temps de rendu par seconde de vidéo.

2. **Par MCP, sans réalisateur** : un outil `video_timings` qui rend le même résumé à partir du journal (durée par outil, nombre d'appels, total, temps écoulé entre le premier et le dernier appel). `video_master` rappelle le total dans sa réponse.

## Ce que le chronomètre ne peut pas dire

- **Par MCP, le temps de réflexion de l'agent externe** (Codex, agy, Claude Code) n'est pas mesuré directement : le serveur ne voit que ses appels. Il est estimé par différence (temps écoulé moins temps des outils), donc il inclut aussi tes pauses.
- **Ce qui se passe dans le Studio hors outil vidéo** (l'agent qui pose des meubles avec les outils du Studio) apparaît dans le temps du tour, pas ligne par ligne.
- **Un épisode déjà fait** n'a pas de journal : la mesure commence au prochain épisode.

## Coût et risques

- Coût à l'exécution : une ligne de texte ajoutée par appel. Négligeable.
- Une écriture de journal qui échoue ne doit jamais faire échouer l'outil : elle est ignorée en silence, et c'est le seul endroit où je l'accepte.
- Le journal ne contient ni texte du script ni clé : seulement des noms d'étapes, d'outils et des durées.

## Découpage et preuves

- Un sous-agent Sonnet : journal, enveloppe des outils (MCP et agent), lignes du réalisateur, section « Temps » du rapport, outil `video_timings`.
- Fichiers pressentis : nouveau `bin/video-studio/timings.mjs` ; `mcp/video-studio.mjs` ; `bin/agent/video-studio-tools.mjs` ; `bin/video-studio/director.mjs` ; `director-gate.mjs` (rapport) ; `render-clips.mjs` et `master.mjs` (phases) ; un test neuf.
- Tests, avec une horloge figée : une ligne par appel, y compris en échec ; phases du rendu ; lignes du réalisateur avec le bon numéro de correction ; résumé exact sur un journal fabriqué ; une écriture impossible n'arrête pas l'outil ; mutation pour chacun.
- **Preuve réelle** : ton prochain épisode. Tu m'envoies `out/timings.jsonl` (ou le rapport) et on décide alors quoi accélérer.

## Vocabulaire

- **Journal (`.jsonl`)** : fichier texte où chaque ligne est un événement, ajouté à la suite des autres.
- **Tour** : un aller-retour du réalisateur avec l'agent sur une étape.
- **Enveloppe** : code placé autour de tous les outils pour mesurer chaque appel sans modifier les outils eux-mêmes.
