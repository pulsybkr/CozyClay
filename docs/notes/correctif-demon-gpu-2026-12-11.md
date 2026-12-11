# Correctif du démon GPU Modal : une réponse tardive n'arrive plus au mauvais appel (défaut 2)

Date : 2026-12-11. Source : `docs/notes/audit-deux-projets-2026-12-11.md`, défaut 2. Branche `feat/video-studio`. Pas de commit, pas de push, aucun appel au vrai Modal.

Vocabulaire :
- **démon GPU** : le processus Node `bin/video-studio/modal-gpu-daemon.mjs`, lancé une fois par conteneur Modal. Il garde Chrome ouvert entre les appels. Il lit une demande JSON par ligne sur son entrée et écrit une réponse par ligne sur sa sortie.
- **conteneur chaud** : un conteneur Modal gardé en vie 300 s après un appel (`SCALEDOWN_WINDOW`). L'appel suivant y retrouve le même démon.
- **annulation d'entrée** (InputCancellation) : quand le client abandonne un appel, Modal lève une exception dans la méthode Python en cours, et le conteneur reste en vie pour l'appel suivant.

## 1. Diagnostic : hypothèse confirmée par la lecture du code

Avant le correctif, `_GpuChromeWorker._request` (`modal_app.py`, anciennes lignes 205-218) :
1. écrivait la demande sur l'entrée du démon, **sans identifiant** ;
2. lisait **la ligne suivante** de sa sortie avec `readline()`, sans délai maximal ;
3. ne faisait rien en cas d'exception : pas de `try/finally`, le démon restait en plein travail.

Le démon traite les demandes une par une, dans l'ordre (`for await (const line of rl)`), et répond une ligne par demande. Une réponse n'était donc liée à sa demande que par l'ordre.

Séquence de l'épisode dd8f2vzcu3q :
- **10:06-10:09, appel A** (tous les plans, dont S3). Le client MCP coupe à 180 s (`ABORT_ERR`). L'appel Modal est annulé : l'exception interrompt `readline()`, le `with tempfile.TemporaryDirectory(...)` de `RenderShare.run` supprime `/tmp/cozyclay-dd8f2vzcu3q-q8run1xd/`. Le démon, lui, continue le travail de A.
- Le démon arrive à S3. ffmpeg doit écrire `/tmp/cozyclay-dd8f2vzcu3q-q8run1xd/S3.mp4`, mais ce dossier n'existe plus. Il échoue (`Error opening output`) et le démon écrit une réponse d'erreur sur sa sortie. Personne ne l'attend.
- **10:13, appel B** (S2+S11+S12+S13+S14). Une part tombe sur ce conteneur chaud. `_request` écrit la demande B, puis lit la ligne suivante : c'est **l'erreur de A**. Elle cite S3, le dossier de travail de A (`job-zlcRHp`) et le dossier temporaire de A (`q8run1xd`). B échoue avec `MODAL_RENDER_FAILED` pour S2+S11+S12+S13. La part S14, envoyée dans un autre conteneur, réussit, d'où « 4/5 manquants ».
- La vraie réponse de B serait ensuite lue par l'appel suivant sur ce conteneur. Le décalage d'une réponse se propage tant que le conteneur vit.

Le fait que le dossier de sortie n'existait plus prouve que la méthode Python s'était déjà terminée pendant que le démon travaillait encore. La seule explication cohérente est une annulation dans le conteneur, suivie de sa réutilisation.

Deux défauts voisins trouvés à la lecture :
- La sortie d'erreur du démon (`stderr=PIPE`) n'était jamais lue en cours d'appel. Si Chrome écrit beaucoup de journaux, le tampon du tube (64 Ko) se remplit et le démon se bloque.
- `_exit` envoyait `shutdown` mais ne fermait pas l'entrée du démon. Node restait en vie, donc on attendait toujours les 5 s du délai avant de le tuer (mesuré en test : 5 s de trop).

## 2. Correctif

**Nouveau module `bin/video-studio/gpu_daemon_link.py`** (125 lignes, n'importe pas `modal`, donc testable en local), classe `DaemonLink` :
- **Un identifiant unique par demande** (`uuid4`), ajouté à la demande sous la clé `id`.
- **Lecture filtrée** : une réponse dont l'`id` diffère, ou une ligne qui n'est pas du JSON, est ignorée. Elle est comptée (`skipped`) et notée dans les journaux Modal (stderr). La lecture continue jusqu'à la réponse qui porte le bon `id`.
- **Délai maximal par demande** : une file remplie par un fil de lecture remplace le `readline()` bloquant. Délai dépassé → réponse `{"ok": false, "code": "GPU_DAEMON_TIMEOUT"}`. Délais choisis juste sous les délais Modal des classes : `RenderShare` 3500 s (délai Modal 3600 s), `Stills` 840 s (délai Modal 900 s).
- **Démon arrêté dès qu'une demande se termine sans sa réponse** : annulation Modal (une `BaseException` qui passe par le `finally`), délai dépassé, tube cassé ou démon mort. Le `finally` envoie SIGTERM au groupe de processus du démon (lancé avec `start_new_session=True`), puis SIGKILL au groupe pour ce qui reste (ffmpeg). Cela se fait **avant** que `TemporaryDirectory` supprime le dossier. La demande suivante relance un démon neuf (`request` → `start()` si le démon n'est plus vivant).
- La sortie d'erreur est lue en continu, et les 40 dernières lignes sont gardées pour les messages d'erreur. Le démon ne peut plus se bloquer sur un tube plein.
- `close()` envoie `shutdown`, puis ferme l'entrée : le démon s'arrête tout de suite, sans attendre les 5 s.

**`bin/video-studio/modal-gpu-daemon.mjs`** (+4 lignes) :
- Chaque réponse, réussie ou en erreur, renvoie l'`id` de sa demande (`id: null` si la ligne reçue n'était pas du JSON).
- `process.once("SIGTERM", () => process.exit(143))` : sur SIGTERM, Node passe par le crochet de sortie de `process-guard.mjs`, qui tue Chrome (lancé dans son propre groupe de processus). Sans ce crochet, Chrome resterait orphelin, avec `sweepOrphanChromeProcesses` comme seul filet au relancement.

**`bin/video-studio/modal_app.py`** (450 → 427 lignes ; 19 ajoutées, 38 retirées sur les deux fichiers) :
- `_GpuChromeWorker` passe par `DaemonLink` : `_enter` crée le lien et démarre le démon, `_request` appelle `self._link.request(payload, self.REQUEST_TIMEOUT_S)`, `_exit` appelle `self._link.close()`. `_start_daemon`, `self._proc` et `self._webgl` (jamais lu ailleurs) sont supprimés.
- Import : `sys.path.insert(0, str(ROOT / "bin" / "video-studio"))`, puis `from gpu_daemon_link import DaemonLink`. En local, `ROOT` est la racine du dépôt ; dans le conteneur, c'est `/app`. Le module est donc déjà dans l'image grâce à `add_local_dir(ROOT / "bin" / "video-studio", "/app/bin/video-studio")`, qui n'écarte que `__pycache__` et `*.pyc`. `computeModalVersion` couvre aussi tout `bin/video-studio/` : la version Modal change, et un appel sur l'ancienne image est bloqué par `MODAL_VERSION_STALE`.

## 3. Fichiers

| Fichier | État |
|---|---|
| `bin/video-studio/gpu_daemon_link.py` | créé |
| `bin/video-studio/modal_app.py` | modifié (`_GpuChromeWorker`, import, `REQUEST_TIMEOUT_S`) |
| `bin/video-studio/modal-gpu-daemon.mjs` | modifié (`id` renvoyé, SIGTERM) |
| `test/verify-video-studio-p75.mjs` | créé (123 lignes) |

Aucun des fichiers des autres agents n'a été touché.

## 4. Test p75 : rendu simulé, protocole réel

`test/verify-video-studio-p75.mjs` lance **le vrai `modal-gpu-daemon.mjs`** et **le vrai `gpu_daemon_link.py`** (`python3 -I -B`, sans Modal). Seules deux couches sont remplacées, par un crochet de résolution Node (`module.registerHooks`, appliqué uniquement aux imports du démon) :
- `headless-studio.mjs` : faux Chrome qui annonce « NVIDIA Tesla T4 » ;
- `clip-frames.mjs` : faux rendu qui attend `delayMs` puis écrit `<id>.mp4`.

Pourquoi ne pas utiliser le vrai Chrome : il faudrait `dist/` construit, Chrome, un vrai projet de scène et des dizaines de secondes par rendu. Surtout, le moment de l'annulation « en plein travail » deviendrait aléatoire. Le code du protocole (boucle de lecture, `handle`, renvoi de l'`id`, SIGTERM) reste celui qui est déployé.

Séquence testée :
1. **Demande A** (S3, 30 images, 1,5 s de rendu), annulée à 0,4 s par une `BaseException` levée via SIGALRM. C'est le même mécanisme que l'InputCancellation de Modal. Son dossier est ensuite supprimé, comme le fait `TemporaryDirectory`.
2. **Demande B** (S2, 7 images) : B reçoit **sa propre** réponse (`frames == 7`, `S2.mp4` présent), jamais celle de A. Le démon a été arrêté après l'annulation, et B tourne sur un démon neuf (`starts == 2`).
3. **Demande C** avec une ligne étrangère écrite par le démon en plein travail (`id: "another-request"`) : ligne ignorée, `skipped == 1`, C reçoit sa réponse.
4. **Délai dépassé** (0,3 s pour un rendu de 2 s) → `GPU_DAEMON_TIMEOUT`. La demande suivante réussit sur un démon remplacé (`starts == 3`).
5. `close()` arrête le démon.
6. Contrat statique : `modal_app.py` importe `DaemonLink` depuis le dossier embarqué et n'appelle plus `stdout.readline()`.

## 5. Commandes et résultats

| Commande | Résultat |
|---|---|
| `node test/verify-video-studio-p75.mjs` | PASS, 2,5 s (8,2 s avant d'ajouter la fermeture de l'entrée dans `close()`) |
| `COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9 node test/verify-video-studio-p61.mjs` | PASS (1 s) ; comprend « every Modal job import is shipped » |
| idem `p62` | PASS (2 s) |
| idem `p63` | PASS (11 s) |
| idem `test/verify-mcp-modal-runtime.mjs` | **ÉCHEC hors correctif** : voir ci-dessous. PASS (6 s) avec `TMPDIR=/private/tmp/...` |
| idem `p75` | PASS (2 s) |
| `npx eslint bin/video-studio/modal-gpu-daemon.mjs test/verify-video-studio-p75.mjs` | 0 erreur |
| `node tools/check-loc.mjs` | 69 fichiers au-dessus de 250 (référence 69), 0 violation |
| `node tools/check-knip.mjs` | 1 nouveau : `bin/video-studio/jobs.mjs#readJobs`. Ce fichier non suivi appartient à un autre agent, pas à ce correctif |
| `python3 -m py_compile gpu_daemon_link.py modal_app.py` | OK (fichiers `.pyc` supprimés ensuite) |
| `echo <fichier> \| node tools/select-tests.mjs` (pour les 3 fichiers) | p61 et p75 sélectionnés en CI |

Tests qui lisent `modal_app.py` ou `modal-gpu-daemon.mjs` (recherche dans `test/`, `tools/`, `mcp/`, `bin/`, `src/`) : p61, p62, p63, plus `tools/modal-deploy.mjs` (déploiement, non lancé). Tous lancés ci-dessus.

Échec de `verify-mcp-modal-runtime` : l'assertion 1d de `_resolve_dist_dir` dans **`modal_render.py`** échoue sur macOS. `pathlib.Path(tmp).resolve()` transforme `/var/folders/...` en `/private/var/folders/...`, alors que le test compare au chemin non résolu. Preuve : `python3 -c "…tempfile.mkdtemp()…resolve()"` affiche les deux chemins différents. Ce test ne lit ni `modal_app.py`, ni le démon, ni le nouveau module, et `modal_render.py` n'est pas modifié. Avec un `TMPDIR` déjà résolu, il passe en entier. Le défaut existait déjà et est propre à macOS ; il n'est pas corrigé ici. Remarque : ce fichier de test porte aussi une modification non commitée (`wait: true`) faite par un autre agent.

## 6. Mutations

| Mutation | Résultat |
|---|---|
| M1 : contrôle d'identifiant retiré (`isinstance(reply, dict)` seul) | **échoue** : « a foreign line is skipped », C reçoit la réponse étrangère |
| M2 : arrêt du démon retiré du `finally` | **échoue** : « an abandoned request stops the daemon ». B reste juste grâce à l'identifiant |
| M3 : M1 + M2, soit l'ancien comportement | **échoue** sur B, qui reçoit l'erreur de A : `ENOENT … tmprbyd8l4s/S3.mp4`. **C'est la reproduction exacte de l'incident** |
| M4 : le démon ne renvoie plus l'`id` | **échoue** : chaque réponse est ignorée, le harnais dépasse son délai |

Chaque mutation a été annulée par recopie de l'original. `diff -q` est vide et p75 repasse ensuite.

## 7. Non vérifié

- **Aucun appel Modal réel, aucun déploiement.** Le mécanisme exact de l'annulation Modal (exception levée dans la méthode synchrone, conteneur gardé) est déduit de l'incident et de la documentation. Il n'a pas été observé ici. Le correctif couvre aussi l'autre cas (conteneur arrêté) : il n'y a alors plus de réponse tardive possible.
- Arrêt de **vrai Chrome** sur SIGTERM, via le crochet `process-guard`, non testé (Chrome simulé).
- Après un appel abandonné, l'appel suivant paie un démarrage à froid : Chrome relancé et projet rouvert, quelques secondes. C'est voulu.
- Le dossier de travail `job-*` d'un démon tué reste dans `/tmp` du conteneur jusqu'à l'arrêt du conteneur. C'est bénin.
- `RenderShare`/`Stills` ne renvoient pas `skipped` dans leur résultat. Le compte apparaît seulement dans les journaux Modal (stderr).

## 8. Action Pulsy

Ce correctif **change l'image déployée** (`modal_app.py`, `modal-gpu-daemon.mjs`, nouveau `gpu_daemon_link.py`) :
1. `node tools/modal-deploy.mjs`
2. Faire un rendu réel (`video_render_clips` en mode modal) pour valider. Idéalement, inclure un appel coupé puis relancé sur un conteneur chaud : l'appel relancé doit réussir, et les journaux Modal ne doivent montrer aucune ligne `gpu-daemon: skipped`, sauf ligne parasite.

## 9. Message de commit proposé

```
fix(video-studio): tag each GPU daemon request with an id and restart the daemon after an abandoned Modal call

A cancelled render_share call left the warm container's Chrome daemon working; the next call read the old
job's late reply (dd8f2vzcu3q: S3.mp4 written into another call's deleted temp dir). gpu_daemon_link.py
sends a unique id per request, skips and counts replies with another id, bounds each request with a
deadline, and kills the daemon's process group whenever a request ends without its own reply (cancel,
timeout, broken pipe). The daemon echoes the id and exits through the process-guard hook on SIGTERM.
test/verify-video-studio-p75.mjs runs the real daemon with a simulated renderer.
```
