# Correctif — rendu des clips et montage en tâche de fond (défaut 4, 2026-12-11)

Palier : P2 (outils MCP, journal, consignes). Source : `docs/notes/audit-deux-projets-2026-12-11.md`, défaut 4.

## Problème

Le client MCP Antigravity coupe un appel vers 180 s (« context deadline exceeded »). Sur `episodes/dd8f2vzcu3q`, le premier
`video_render_clips` complet a été tué à 180 s : le serveur passait `extra.signal` (signal d'annulation de la requête) au
rendu, donc la coupure du client annulait le rendu Modal. L'agent a ensuite rendu en 6 petits lots l'un après l'autre
(16 min) au lieu d'un seul appel réparti par Modal sur 3 GPU (~5-6 min). `video_master` sur Modal (125-154 s) était au bord
de la même limite.

## Conception

Termes : *job* = travail lancé en tâche de fond dans le processus du serveur MCP ; *signal* = `AbortSignal`, qui annule un
travail en cours.

- `video_render_clips` et `video_master` prennent `wait` (défaut `false`). Sans `wait`, l'appel répond tout de suite
  `{ ok: true, slug, job: { id, kind, slug, status: "running", startedAt, progress, elapsedS }, next }`. `next` dit
  d'appeler `video_job_status { slug }` toutes les 30 s et de ne pas découper en lots. `wait: true` garde l'ancien appel
  synchrone (signal de la requête et notifications de progression compris).
- Le job tourne sur son propre `AbortController`, jamais sur le signal de la requête. Il n'est annulé qu'à la sortie du
  processus (`process.once("exit")`). `mcp/server.mjs` sort déjà sur SIGINT/SIGTERM ou à la fermeture de stdin, et
  `cleanupProcessResources` tue alors les processus enfants.
- Nouvel outil `video_job_status { slug, jobId?, rootDir? }`, en lecture seule (`readOnlyHint: true`). Il rend
  `status` (`running` / `done` / `failed`), `progress { done, total, message, at }` (tiré des `onProgress` existants : plans
  rendus, phase en cours), `elapsedS`, puis `result` (la réponse complète de l'appel synchrone) ou `error` (même texte que
  l'erreur synchrone : `video_render_clips failed (CODE): message`), avec un `next`. Sans `jobId`, il prend le job en cours,
  sinon le plus récent.
- État persisté dans `episodes/<slug>/out/jobs/<id>.json` par `writeJsonAtomic` à chaque changement (départ, progression,
  fin). Une autre session MCP sur le même épisode le lit donc aussi. On garde les 20 derniers. Un job resté `running` alors
  que son processus est mort (pid absent) se lit `failed` avec le code `JOB_LOST` : le serveur s'est arrêté avant la fin.
- Un job à la fois par épisode :
  - même outil pendant son job → on renvoie le job en cours (`joined: true`), aucun second rendu ;
  - autre outil long pendant un job (par ex. `video_master` pendant le rendu) → `ok: false, reason: "job_running"`. C'est
    un écart voulu par rapport à « un rendu et un montage » vus séparément : un montage pendant un rendu monterait des
    clips en cours d'écriture.
- Pas de verrou d'épisode autour de « lire les jobs puis écrire le nouveau ». Dans un même processus, les deux se font
  sans `await` entre eux, donc d'un bloc. Le verrou synchrone (`withEpisodeLockSync`) bloquerait la boucle d'événements si
  une tâche asynchrone du même processus le tenait. Entre deux processus, il reste une fenêtre de quelques ms (voir Limites).
- Épisode absent → erreur immédiate `EPISODE_NOT_FOUND`, sans job.
- Journal. Avant, `timed()` écrivait la ligne `tool` à la réponse, donc quelques ms pour un lancement. Désormais, la
  réponse de lancement porte, sous le symbole `JOB_SETTLED` (jamais sérialisé), la promesse de la réponse finale.
  `mcp/journal-hook.mjs` (`timedJob`, pour `video_render_clips` et `video_master` seulement) n'écrit rien au lancement et
  écrit la ligne `tool` quand le job finit. Elle porte la vraie durée (depuis le début de l'appel qui lance), `ok`/`error`
  et le résumé du résultat. Un appel `wait: true`, un appel rejoint ou une erreur s'écrit tout de suite, comme avant.
  `journal.mjs` n'est pas modifié. Les lignes `phase` du rendu restent écrites par `render-clips.mjs` (surface `mcp`).
- Agent Studio (`bin/agent/video-studio-finish-tools.mjs`, `video-studio-routes.mjs`) : il appelle
  `renderEpisodeClips` / `masterEpisodeAuto` directement et reste synchrone, sans changement. La CLI aussi.
- Consignes côté MCP : manuel MCP (étape k, `MCP_JOBS`, surface `mcp` seulement), descriptions de `video_render_clips`,
  `video_master` et `video_job_status`, `SKILL.md` de `cozyclay-mcp` (nouvelle section) et de `cozyclay-video` (étape 8).
  Toutes disent : tous les plans en un seul appel (Modal répartit sur plusieurs GPU), jamais de petits lots, suivi par
  `video_job_status`, montage seulement après la fin du rendu.

## Fichiers

Créés :
- `bin/video-studio/jobs.mjs` (129 lignes) : `startJob`, `jobStatus`, `JOB_SETTLED`, `JOB_NEXT`.
- `test/verify-video-studio-p73.mjs` (145 lignes).

Modifiés :
- `mcp/video-studio-render.mjs` : paramètre `wait`, `launchJob`, outil `video_job_status`, injection `render`/`master`
  pour les tests.
- `mcp/journal-hook.mjs` : `BACKGROUND`, `timedJob`.
- `bin/video-studio/manual.mjs` : `MCP_JOBS` ajouté à l'étape k du manuel MCP seulement. La ligne d'animation n'est pas
  touchée.
- `plugins/cozyclay/skills/cozyclay-mcp/SKILL.md`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`.
- Listes d'outils (nouvel outil après `video_master`) : `mcp/verify-tool-annotations.mjs`, `mcp/verify-live.mjs`,
  `test/verify-tool-handlers.mjs` (2 listes), `test/verify-video-studio-smoke.mjs`.
- Tests qui appellent le gestionnaire directement : passage à `wait: true` dans `test/verify-video-studio-p23.mjs` et
  `test/verify-mcp-modal-runtime.mjs`.
- `test/verify-video-studio-smoke.mjs` : `callJob` lance, puis suit `video_job_status` jusqu'à `done` (adaptation voulue).

Non touchés : `journal.mjs`, `modal-master.mjs`, `master.mjs`, `motion-shots.mjs`, `modal_app.py`, `modal-gpu-daemon.mjs`,
`render-clips.mjs`.

## Commandes et résultats

Environnement : `COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9`. Pour p6, j'ai ajouté en tête du `PATH` un venv
hors dépôt (scratchpad : Pillow, numpy) et le ffmpeg d'`imageio-ffmpeg` (avec libass). Ce sont les pièges connus du poste.

| Commande | Résultat |
| --- | --- |
| `node test/verify-video-studio-p73.mjs` | ok, 0,9 s (réponse de lancement < 1 s, vérifiée par une assertion) |
| `node mcp/verify-tool-annotations.mjs` | PASS, 58 outils, ordre stable |
| `node mcp/verify.mjs` | all checks passed |
| `node test/verify-video-studio-p6.mjs` | PASS avec venv + ffmpeg libass. Sans eux : échec « Module Python Pillow manquant » (stills, poste), sans lien avec ce correctif |
| `node test/verify-video-studio-p7.mjs` | PASS |
| `node test/verify-video-studio-p22.mjs` | PASS (17 s) |
| `node test/verify-video-studio-p63.mjs` | PASS (9 s) |
| `node test/verify-video-studio-smoke.mjs` | PASS, 23 outils video_*, 8 fichiers produits, 11 appels journalisés (9,1 s) |
| `node test/verify-video-studio-p23.mjs` | ok |
| `node test/verify-tool-handlers.mjs` | rc 0 |
| `COZYCLAY_446_CASE=toolList node mcp/verify-live.mjs` | PASS, 58 outils = liste enregistrée |
| `node test/verify-mcp-modal-runtime.mjs` | ÉCHEC avant ma partie : assertion Python `resolve_dist(...)` sur `modal_app.py`, que modifie un autre agent en ce moment. Mon bloc (4d : `wait: true` + notifications de progression) passe seul (copie du bloc dans le scratchpad : « 4d ok ») |
| `node tools/check-loc.mjs` | 69 fichiers au-delà de 250 (base 69), 0 violation |
| `node tools/check-knip.mjs` | 40 constats, 0 nouveau |
| ESLint sur les 11 fichiers JS touchés | 0 erreur, rc 0 |
| `tools/select-tests.mjs` sur les 4 fichiers principaux | 208/845 tests choisis (pas de mode complet) |

Ce que couvre p73 :
- la réponse arrive en moins de 1 s avec un job `running` ;
- `out/jobs/<id>.json` est écrit ;
- aucune ligne de journal au lancement ;
- annulation de la requête → le job reste `running` ;
- progression 1/3 avec la phase ;
- second appel → même job, `joined`, un seul rendu lancé ;
- `video_master` pendant le rendu → `job_running` ;
- `running` → `done` avec le résultat complet ;
- ligne de journal ≥ 140 ms, avec `result.engine` ;
- erreur → `failed` avec `video_render_clips failed (MODAL_RENDER_FAILED): … boom`, journal `ok: false` ;
- ancien job retrouvé par `jobId` ;
- `video_master` en tâche de fond → `done` ;
- `wait: true` synchrone, et qui suit toujours l'annulation de la requête ;
- job orphelin → `failed` `JOB_LOST`, pid jamais exposé ;
- épisode absent → `EPISODE_NOT_FOUND` ;
- annotation `readOnlyHint` de `video_job_status`.

## Mutation

Dans `mcp/video-studio-render.mjs`, j'ai passé le signal de la requête au job :
`run: ({ onProgress }) => work({ signal: extra?.signal ?? null, onProgress })`. p73 échoue alors :
`AssertionError: the request's cancel must not stop the job: video_render_clips failed (ABORT_ERR): Clip render aborted`.
Fichier restauré, p73 de nouveau ok.

## Non vérifié / limites

- Pas d'essai réel avec Antigravity ni avec Modal : faux rendu et faux montage seulement. Le gain (un appel, 3 GPU en
  parallèle, ~5-6 min au lieu de 16) reste à mesurer sur le prochain épisode.
- Si le client redémarre le serveur MCP entre deux appels (un processus stdio par session), le job meurt avec lui et se lit
  `failed` `JOB_LOST`. Il faut alors relancer ; les plans déjà rendus reviennent du cache du manifeste.
- Pendant un rendu Modal, la progression ne bouge pas entre « Envoi de N plan(s) sur Modal GPU » et la fin :
  `renderOnModal` ne remonte pas les parts au fil de l'eau. `video_job_status` montre alors la phase et le temps écoulé,
  pas le nombre de parts finies. Le montage n'a qu'une phase (« Montage en cours ») : `masterEpisodeAuto` n'a pas
  d'`onProgress`, et `modal-master.mjs` n'était pas à moi.
- Entre deux processus MCP qui lancent le même épisode dans la même milliseconde, deux jobs peuvent partir (pas de verrou,
  voir Conception).
- `test/verify-mcp-modal-runtime.mjs` complet non vert à cause du `modal_app.py` modifié en parallèle (voir tableau).

## Commit proposé (à faire par Pulsy)

Fichiers à ajouter un par un : `bin/video-studio/jobs.mjs`, `test/verify-video-studio-p73.mjs`,
`mcp/video-studio-render.mjs`, `mcp/journal-hook.mjs`, `bin/video-studio/manual.mjs`,
`plugins/cozyclay/skills/cozyclay-mcp/SKILL.md`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`,
`mcp/verify-tool-annotations.mjs`, `mcp/verify-live.mjs`, `test/verify-tool-handlers.mjs`,
`test/verify-video-studio-smoke.mjs`, `test/verify-video-studio-p23.mjs`, `test/verify-mcp-modal-runtime.mjs`.
Attention : `bin/video-studio/manual.mjs` peut aussi porter le changement d'un autre agent (ligne d'animation). Vérifier
`git diff` avant de l'ajouter.

```
feat(mcp): render clips and master as background jobs, followed with video_job_status

An MCP client may cut a call after ~180 s (Antigravity), which killed a full Modal render
and pushed the agent into six small sequential batches. video_render_clips and video_master
now start a background job on its own abort signal (never the request's), answer at once,
and persist their state in out/jobs/<id>.json; video_job_status (read-only) gives status,
progress, elapsed time, then the full result or the error. One job per episode; wait: true
keeps the synchronous call. The journal's tool line is written when the job ends, with its
real duration and result. Manual, tool descriptions and skills: render all shots in one call.
```
