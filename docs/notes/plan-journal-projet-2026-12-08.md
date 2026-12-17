# Journal de projet — un fichier de log par épisode, toutes surfaces

**Palier** P3 (données écrites sur disque, risque de fuite de secrets dans un journal, plusieurs couches). **Validation Pulsy avant code.**
Date : 2026-12-08. Rien n'est codé. Ce plan **remplace et englobe** `plan-lot-J-chronometre-2026-12-08.md` : le chronomètre devient une partie du journal.

## Demande de Pulsy

Un fichier de log par projet réalisé, que le travail passe par l'agent du Studio ou par MCP : l'historique de ce qui est fait et des décisions prises, avec les durées, pour auditer facilement chaque projet et voir où un agent a eu du mal.

## Ce qui existe déjà (vérifié dans le code)

| Fait | Où |
|---|---|
| Tous les outils MCP, vidéo et Studio, passent par une seule fonction d'enregistrement | `mcp/server.mjs`, `registerTool` |
| Le serveur MCP reçoit le nom du client à la connexion (Codex, Claude Code…) | `mcp/server.mjs`, `InitializeRequestSchema` |
| Tous les outils de l'agent du Studio passent par deux événements, début et fin d'exécution | `bin/agent/agent-runner.mjs:515-516` |
| Les conversations de l'agent sont déjà stockées, mais par session, hors de l'épisode et sans durées | `bin/agent/session-store.mjs`, dossier `~/.config/cozyclay/agent-sessions` |
| Le projet ouvert dans le Studio porte le nom de son épisode | marque `workspace.videoEpisode` (bloc 1) |
| Le Studio enregistre le projet par une seule route | `bin/agent/video-studio-routes.mjs:164` |
| Le réalisateur ne garde que l'heure d'envoi de l'étape en cours | `director.json`, `pending.sentAt` |
| `episodes/` est ignoré par git | `.gitignore:15` |

Conclusion : quatre points d'accroche suffisent pour tout capter, sans modifier les outils un par un.

## Le journal

Un fichier par épisode, `episodes/<slug>/log/journal.jsonl` : une ligne par événement, ajoutée à la suite, jamais réécrite. Chaque ligne porte l'heure, la surface (`mcp`, `studio`, `réalisateur`) et qui agit (nom du client MCP, ou modèle de l'agent du Studio).

| Événement | Contenu | D'où il vient |
|---|---|---|
| `session` | début d'une séance de travail : surface, client, modèle | connexion MCP ; premier tour de l'agent |
| `outil` | nom, paramètres résumés, durée, réussite ou erreur, résumé du résultat (défauts signalés, consigne suivante) | `registerTool` (MCP) ; événements d'exécution (agent du Studio) |
| `phase` | détail des deux outils longs : par clip, capture, encodage, envoi et attente ; pour le master, assemblage, sous-titres, mixage, encodage | `render-clips.mjs`, `master.mjs` |
| `étape` | tour du réalisateur : étape, numéro de correction, durée, défauts renvoyés par la porte, défauts partis en note | `director.mjs` |
| `message` | la consigne envoyée à l'agent (début du texte) et sa réponse de fin de tour : ce qu'il dit avoir fait et pourquoi | réalisateur ; agent du Studio |
| `note` | une décision écrite par l'agent lui-même : ce qu'il a choisi, pourquoi | nouvel outil `video_note`, sur les deux surfaces |
| `sauvegarde` | le projet a été enregistré depuis le Studio : ce qui a changé (objets, plans, caméras, lumières : ajoutés, retirés, modifiés) | route d'enregistrement |

### Les décisions

- **Agent du Studio** : sa réponse de fin de tour est journalisée, et il peut écrire des notes.
- **Agent externe par MCP** (Codex, agy, Claude Code) : le serveur ne voit pas ce qu'il pense, seulement ses appels. La seule façon d'avoir ses décisions est qu'il les écrive : l'outil `video_note`, que le manuel (`video_manual`) lui demande d'appeler à chaque choix important (décor retenu, plan abandonné, défaut laissé). Un agent qui ne le fait pas laisse quand même la trace complète de ses appels.

### À quel épisode appartient un appel

- Outil vidéo : par son paramètre `slug`.
- Outil du Studio (poser un meuble, cadrer) : par la marque d'épisode du projet ouvert.
- Tour du réalisateur : il connaît son épisode.
- Rien de tout cela (projet sans épisode) : pas de journal.

## Ce que tu lis

Le journal brut n'est pas fait pour être lu. Un outil `video_journal` (MCP et agent) et une commande `cclay … journal <slug>` écrivent `episodes/<slug>/out/journal.md` :

1. **Résumé** : durée totale, durée par étape et par surface, part des outils et part de l'agent, temps de rendu par seconde de vidéo.
2. **Où l'agent a eu du mal** :
   - étapes avec le plus de tours de correction, et défauts jamais corrigés ;
   - outils qui échouent le plus, avec le message d'erreur ;
   - boucles : le même outil appelé trois fois ou plus de suite avec les mêmes paramètres ;
   - tours et appels les plus longs ;
   - longs temps morts entre deux appels.
3. **Décisions** : les notes et les réponses de fin de tour, dans l'ordre.
4. **Chronologie** : heure, qui, quoi, combien de temps, résultat.

Le rapport du réalisateur (`out/director-report.md`) reprend le résumé des temps.

## Risques et garde-fous

| Risque | Garde-fou |
|---|---|
| Une clé ou un jeton se retrouve dans le journal | tout paramètre dont le nom évoque une clé (`key`, `token`, `secret`, `authorization`, `password`) est masqué ; aucune variable d'environnement n'est écrite ; un test le prouve avec de fausses clés |
| Le journal grossit sans fin | textes coupés à quelques centaines de caractères, jamais d'image ni de données binaires, plafond de taille avec rotation |
| Le journal fait échouer la fabrication | une écriture impossible est ignorée : l'outil continue |
| Deux onglets ou deux agents écrivent en même temps | une ligne entière par écriture, à la suite |
| Le journal contient le texte du script et les consignes | il reste en local dans `episodes/`, ignoré par git. Si tu partages un zip d'épisode, il part avec |
| Ralentissement | une ligne de texte par appel : négligeable |

## Ce que le journal ne peut pas dire

- La réflexion d'un agent externe entre deux appels MCP : seulement les durées par différence, et ce qu'il écrit dans ses notes.
- Tes gestes un par un dans le navigateur : il voit l'enregistrement et ce qui a changé, pas chaque clic.
- Les épisodes déjà faits : le journal commence au prochain.

## Découpage

| Vague | Sous-agent | Contenu | Fichiers |
|---|---|---|---|
| 1 | Opus | le module du journal (écriture, masquage, plafond), l'accroche MCP, `video_note`, la lecture et le résumé `video_journal` | nouveau `bin/video-studio/journal.mjs` et `journal-report.mjs` ; `mcp/server.mjs` ; `mcp/video-studio.mjs` ; `bin/video-studio/manual.mjs` ; test neuf |
| 2, après contrôle de la vague 1 | Opus | accroche de l'agent du Studio, tours du réalisateur, route d'enregistrement, phases du rendu et du master, section « Temps » du rapport | `bin/agent/agent-runner.mjs` ; `bin/video-studio/director.mjs`, `director-gate.mjs` ; `bin/agent/video-studio-routes.mjs` ; `render-clips.mjs`, `master.mjs` ; `bin/agent/video-studio-tools.mjs` ; test neuf |

Deux vagues et non deux agents en parallèle : la seconde dépend du module de la première.

## Preuves prévues

- Tests à horloge figée : une ligne par appel, y compris en échec ; masquage des clés ; coupe des textes longs ; plafond et rotation ; écriture impossible sans effet sur l'outil ; rattachement à l'épisode par `slug` et par la marque du projet ; résumé exact sur un journal fabriqué (boucle détectée, étape la plus corrigée, outil le plus en échec) ; mutation pour chacun.
- Lint de la CI, listes d'outils figées mises à jour (`video_note`, `video_journal`).
- **Preuve réelle** : ton prochain épisode, par MCP et dans le Studio. Tu ouvres `out/journal.md` et tu me dis s'il répond à tes questions d'audit.

## Questions

1. D'accord pour que le journal contienne le texte des consignes et du script (en local, dans `episodes/`) ?
2. Les modifications à la main dans le navigateur sont vues à l'enregistrement (ce qui a changé), pas clic par clic : ça te convient ?

## Vocabulaire

- **Surface** : la porte par laquelle on travaille : MCP (agent externe), agent du Studio (dans le navigateur), réalisateur (pilote automatique).
- **Journal (`.jsonl`)** : fichier texte où chaque ligne est un événement.
- **Accroche** : endroit unique du code par lequel passent tous les appels, où l'on pose l'enregistrement.
- **Masquage** : remplacement d'une valeur sensible par `***` avant écriture.
- **Rotation** : quand le fichier atteint son plafond, il est renommé et un nouveau commence.

## Résultats (2026-12-08)

### Ce qui est en place

| Source | Ce qui s'écrit dans `episodes/<slug>/log/journal.jsonl` | Où |
|---|---|---|
| Tout outil appelé par MCP | ligne `tool` (nom, paramètres masqués et coupés, durée, réussite ou erreur, résultat résumé), ligne `session` avec le nom du client | `mcp/journal-hook.mjs`, 2 lignes dans `mcp/server.mjs` |
| Tout outil exécuté par l'agent du Studio | ligne `tool`, ligne `session` avec le modèle, réponse de fin de tour (`message answer`) | `bin/agent/video-journal.mjs`, 1 abonnement dans `bin/agent/agent-runner.mjs` |
| Réalisateur | ligne `step` par tour (étape, numéro de correction, durée, défauts, défauts partis en note), consigne envoyée (`message instruction`) | `bin/video-studio/director.mjs` |
| Enregistrement du projet depuis le Studio | ligne `save` : objets, lumières, personnages, plans ajoutés / retirés / modifiés, caméras changées, lumière de scène changée ; rien si rien n'a changé | `bin/agent/video-studio-routes.mjs` |
| Rendu des clips | phases : préparation, changement de scène, capture des images, écriture et encodage par clip ; sur Modal, un bloc global puis le temps de chaque part GPU | `bin/video-studio/render-clips.mjs` |
| Master | phases : contrôle des clips, sous-titres, segments, assemblage, mixage, multiplexage, contrôle final | `bin/video-studio/master.mjs` |
| Décisions | ligne `note` par l'outil `video_note`, sur MCP et dans le Studio ; le manuel demande de l'utiliser | `mcp/journal-hook.mjs`, `bin/agent/video-journal-tools.mjs`, `manual.mjs` |

Rapport lisible : `video_journal { slug }` (MCP et Studio) écrit `out/journal.md` ; le réalisateur l'écrit seul en fin d'épisode, et son rapport y renvoie.

### Rattachement d'un appel à un épisode

1. Paramètre `slug` de l'outil.
2. Dans le Studio : l'étape du réalisateur en cours.
3. Dans le Studio : l'épisode ouvert ou enregistré par ce serveur, marqué `inferred`.
4. Le dernier épisode nommé dans la même connexion ou session, marqué `inferred`.
5. Sinon rien n'est écrit.

### Contrôles faits par moi

- **Essai de fuite** : six fausses clés passées dans des paramètres, des en-têtes, une URL, du texte libre et un message d'erreur → aucune dans le fichier ; dossier personnel remplacé par `~` ; un slug mal tapé ne crée pas d'épisode.
- 32 tests ciblés → 32 verts (`p1` à `p22` concernés, `verify-vroid-cast`, les trois `verify-video-director*`, listes d'outils MCP et agent, tests du runner de l'agent).
- `check-loc` 69/69, 0 violation · `check-knip` 40, 0 nouveau · `check-eslint` 295 (référence 298), 0 régression.
- Les trois nouveaux tests sont classés par la suite (`test:manifest`).
- Aucun journal écrit dans les vrais `episodes/` pendant les tests.
- Mutations (sous-agents) : 22 sur 22 pour la vague 1, 22 sur 22 pour la vague 2.
- Coût mesuré (sous-agent) : comparaison d'un projet de 39 Mo en 10 ms, 250 ms au total avec la relecture de l'ancien fichier, après la réponse au Studio.

### Limites

- Par MCP, la réflexion de l'agent externe n'est pas vue : seulement ses appels, et ses notes s'il en écrit.
- Par MCP, un outil du Studio sans `slug` est rattaché au dernier épisode nommé (`inferred`) : lire l'épisode réel du projet ouvert demanderait d'exporter le projet à chaque appel.
- Sur Modal, envoi, attente et téléchargement ne sont pas séparables : une seule phase globale, plus le temps de chaque part GPU.
- Un clé inconnue de l'environnement, sans forme reconnaissable, écrite dans un texte libre ne serait pas masquée.
- Le rapport n'est écrit automatiquement qu'en fin d'épisode réussie ; après un échec, `video_journal` le produit à la demande.
- Le masquage est large : un identifiant long peut être masqué à tort.

### Non exécuté

Suite complète ; aucune vraie fabrication. **La preuve réelle est le prochain épisode de Pulsy** : ouvrir `out/journal.md`.

## Fin de tâche

**Palier** P3.
**Fait** — nouveaux : `bin/video-studio/journal.mjs`, `journal-report.mjs`, `mcp/journal-hook.mjs`, `bin/agent/video-journal.mjs`, `video-journal-tools.mjs`, `test/verify-video-studio-p20.mjs`, `p22.mjs`. Modifiés : `mcp/server.mjs`, `mcp/video-studio.mjs`, `bin/agent/agent-runner.mjs`, `video-studio-tools.mjs`, `turn-telemetry.mjs`, `video-director-routes.mjs`, `video-studio-routes.mjs`, `bin/video-studio/director.mjs`, `director-gate.mjs`, `render-clips.mjs`, `master.mjs`, `manual.mjs`, `package.json`, listes d'outils figées (`mcp/verify-live.mjs`, `mcp/verify-tool-annotations.mjs`, `test/verify-tool-handlers.mjs`, `test/verify-video-studio-p6.mjs`).
**Commits proposés** (non faits), en deux :
1. `feat(video-studio): a per-episode journal of every tool call, director turn, save and render phase, with video_note and video_journal`
2. `feat(video-studio): a figure's mouth moves on the quoted lines a shot gives it (says), never on the narrator's text`
**À surveiller** : premier épisode réel ; taille du journal sur un long épisode.
