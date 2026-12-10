# Plan — Modal, parallélisme et rangement par épisode (2026-12-10)

Sources : `analyse-episodes-2026-12-10.md`, `audit-parallelisme-memoire-2026-12-10.md`. Décisions de Pulsy (2026-12-10) :
- images fixes et grille de mouvements sur Modal, en GPU ;
- animation sur Modal, en processeur seul ;
- montage final sur Modal ;
- petites étapes sur la machine ;
- habillage VRoid : Pulsy travaille dessus en parallèle et dira quoi changer.

Pulsy fait en général des épisodes différents en même temps.

## 1. Pourquoi
- Un seul projet rame déjà. Les plus gros consommateurs locaux sont Chrome (0,5 à 1,5 Go par appel d'images fixes ou de grille), l'animation dans le serveur MCP (calcul bloquant) et ffmpeg au montage final.
- Aujourd'hui, Modal est lancé avec `modal run` à chaque appel (`bin/video-studio/render-remote.mjs:61`). C'est une application éphémère : environ 30 s de démarrage à chaque fois, et `scaledown_window=60` ne sert à rien.

## 2. Comment fonctionnera l'application déployée sur Modal

**Une application, déployée une fois.**
- Nom : `cozyclay`. Commande : `modal deploy bin/video-studio/modal_app.py`.
- Elle reste en place chez Modal et ne coûte rien tant que personne ne l'appelle.
- Quatre fonctions :

| Fonction | Machine | Rôle |
|---|---|---|
| `render_share` | GPU T4 | rendu des clips (existant, repris) |
| `stills` | GPU T4 | images fixes et grille de mouvements, même rendu que les clips |
| `animate` | processeur seul | compilation lowvis d'un plan, planches de contrôle |
| `master` | processeur seul | segments, assemblage, mixage, MP4 final, sur place avec les clips |

**L'image.**
- Contenu : Linux, Chrome, Node, ffmpeg, et le code de CozyClay figé (`dist/`, `bin/video-studio/`, `src/lowvis/`, polices).
- Modal la garde en cache par couches : elle n'est reconstruite que quand ce code change.
- Chaque déploiement porte une version (commit git ou version du runtime MCP).

**Le déploiement.**
- **Jamais automatique** (décision de Pulsy, 2026-12-10). Un script le lance ou le relance à la main : `node tools/modal-deploy.mjs`.
  - Il construit et déploie l'application `cozyclay`, puis affiche la version déployée et la durée.
  - Option `--check` : dit seulement si la version déployée est à jour, sans rien déployer.
- La version est une empreinte des fichiers réellement envoyés (`dist/`, code de rendu, `modal_app.py`, `src/lowvis/`, polices), pas le commit git. Un pull de notes ne la change donc pas.
- Avant chaque appel, le serveur MCP compare les deux empreintes. Si elles diffèrent, l'appel s'arrête avec un message clair : « version Modal périmée, lance `node tools/modal-deploy.mjs` ». Jamais de redéploiement silencieux, jamais de retour silencieux en local.
- Les appels en cours finissent sur l'ancienne version, puis les suivants passent sur la nouvelle.

**L'appel.**
- Le serveur MCP appelle la fonction déployée par son nom (`Function.from_name("cozyclay", "animate")`), sans créer d'application.
- Comme aujourd'hui, l'appel passe par un petit pont Python. Le SDK JavaScript de Modal (paquet npm `modal`) est une option, mais il ajoute une dépendance.

**Machines gardées chaudes, puis éteintes toutes seules.**
- `scaledown_window` : 5 min après le dernier appel, la machine s'éteint (décision de Pulsy).
- `min_containers=0` : rien ne tourne ni n'est facturé sans activité.
- `max_containers` : plafond de coût.
- Modal facture à la seconde de machine allumée, fenêtre d'attente comprise.

**Charger une seule fois par machine.**
- `@app.cls` avec `@modal.enter` : Chrome est lancé et le moteur chargé au démarrage de la machine.
- Les appels suivants partent tout de suite.
- Les personnages déjà chargés restent en cache dans la machine, rangés par épisode, avec une limite de taille.

**Données rangées par épisode.**
- Volume `cozyclay-render`, qui existe déjà : `/episodes/<slug>/<empreinte>/`.
- On n'envoie que les fichiers qui ont changé (empreinte par fichier).
- Les clips restent sur le volume pour le montage final : seul le MP4 final revient.

**Plusieurs épisodes en même temps.**
- Chaque appel porte le `slug`. La machine ne garde aucun état d'un appel à l'autre, à part ses caches rangés par slug.
- Deux épisodes différents peuvent donc partager une machine chaude sans se mélanger.
- Modal ajoute des machines tout seul quand les appels arrivent ensemble, jusqu'au plafond.

**Secours.**
- `COZYCLAY_RENDER=local` garde tout sur la machine, comme aujourd'hui.
- Une erreur Modal donne un message clair, jamais un retour silencieux en local.

**Secrets.**
- Le jeton Modal reste sur la machine de Pulsy. Aucun secret dans l'image.

## 3. Parallélisme en local
1. **Rangement par épisode (slug) partout** :
   - live hub unique sur 5184, avec un couloir par épisode : `/live/<slug>` ;
   - dossiers temporaires, caches et profils Chrome sous `<tmp>/cozyclay/<slug>/` ;
   - journal et minutage par épisode (déjà le cas).
2. **Verrou par épisode** : deux appels qui modifient le même épisode passent l'un après l'autre. Deux épisodes différents ne s'attendent jamais.
3. **Écriture atomique** de `timeline.json`, `project.cclayproject` et `cast.json` : fichier temporaire puis renommage (une douzaine d'endroits, selon l'audit).
4. **Runtime MCP sans mise à jour sur place** : nouveau dossier par version, puis bascule d'un lien. Un agent en cours garde ses fichiers. C'est la cause probable de « No CozyClay Studio built ».
5. **Délai maximal sur toutes les commandes externes** (`execFileSync` sans `timeout`), et nettoyage des Chrome orphelins.
6. **Les petites étapes restent en local** : calque 2D, contrôles, mixcheck, réduction des textures.

## 4. Ordre
1. Rangement par slug, verrou par épisode, écriture atomique, runtime sans mise à jour sur place. Palier P2.
2. Application Modal déployée : `render_share` repris, plus `stills`, machines gardées chaudes, volume par épisode. Palier P3 (service externe payant).
3. `animate` sur Modal en processeur seul. Palier P3.
4. `master` sur Modal. Palier P3.
5. Délais maximaux et nettoyage des processus. Palier P1.

## 5. Décisions de Pulsy (2026-12-10)
- Redéploiement : à la main, par le script `tools/modal-deploy.mjs`, jamais automatique. Version périmée : message clair qui donne la commande.
- Fenêtre chaude : 5 min.
- Plafond de machines par défaut : `stills` 3, `render_share` 3, `animate` 4, `master` 2.
- Tailles réglables sans redéployer :
  - type de GPU, CPU et mémoire par appel avec `with_options`, via `COZYCLAY_MODAL_GPU` (existe déjà), `COZYCLAY_MODAL_CPU` et `COZYCLAY_MODAL_MEMORY` ;
  - plafond et fenêtre chaude en direct avec `update_autoscaler`, par une sous-commande du script (`node tools/modal-deploy.mjs --scale <fonction> --max N --window S`).
  - Attention : chaque variante de taille a son propre groupe de machines (pas de machine chaude partagée), et un redéploiement remet les valeurs du code.

## 6. Prompt pour l'agent de code

```
Dépôt CozyClay, branche feat/video-studio. Commence par `git pull --ff-only`.

Lis d'abord :
- docs/notes/plan-modal-parallelisme-2026-12-10.md (plan à exécuter, sections 2 à 4) ;
- docs/notes/audit-parallelisme-memoire-2026-12-10.md (fichier:ligne des problèmes).

Décisions déjà prises : section 5 du plan (redéploiement à la main par tools/modal-deploy.mjs, fenêtre chaude 5 min, plafonds stills 3, render_share 3, animate 4, master 2, tailles réglables sans redéployer).

Code dans cet ordre, un commit par étape :
1. Rangement par slug :
   - live hub 5184 avec un couloir /live/<slug> ;
   - tmp, caches et profils Chrome sous <tmp>/cozyclay/<slug>/ ;
   - verrou par épisode ;
   - écriture atomique de timeline.json, project.cclayproject et cast.json (temporaire puis renommage) ;
   - runtime MCP installé dans un dossier par version, puis bascule, jamais de mise à jour sur place.
   Test : deux épisodes en parallèle ne se bloquent pas ; deux appels sur le même épisode ne perdent aucune mise à jour.
2. Application Modal déployée bin/video-studio/modal_app.py :
   - `modal deploy` une fois, puis appel par Function.from_name, au lieu de `modal run` à chaque appel ;
   - render_share repris de modal_render.py ;
   - nouvelle fonction stills en GPU T4 (video_stills et video_motion_grid) ;
   - @app.cls avec @modal.enter (Chrome lancé une fois par machine) ;
   - scaledown_window réglé, min_containers=0, max_containers plafonné ;
   - volume cozyclay-render rangé par /episodes/<slug>/<empreinte>/, envoi des seuls fichiers changés.
3. Fonction animate en processeur seul : compilation lowvis et planches de video_animate_shot.
4. Fonction master en processeur seul : segments, assemblage, mixage et MP4 final sur place avec les clips ; seul le MP4 revient.
5. Délai maximal sur chaque execFileSync et nettoyage des Chrome orphelins.

Règles :
- COZYCLAY_RENDER=local garde tout en local, comme aujourd'hui ;
- une erreur Modal donne un message clair, jamais un retour silencieux en local ;
- aucun secret dans l'image ;
- 250 lignes au plus par fichier ;
- check-knip, check-loc et ESLint ciblé : 0 nouveau ;
- tests de mutation ;
- un commit par étape, fichiers nommés un par un ;
- jamais git reset, rebase, merge ni push forcé ;
- pas de push sans mon accord ;
- dump ou sauvegarde avant toute opération qui réécrit des données.

Tests : courts uniquement. Test de fumée MCP vert à chaque étape, et voie Modal testée avec un remplaçant (choix CPU/GPU, erreur claire). Pas de suite complète, pas de rejeu d'épisode entier, pas d'attente de l'extinction Modal.

Preuves :
- un appel à froid puis un appel à chaud pour stills et animate (temps) ;
- banc tools/bench-memory.mjs livré et vérifié une fois sur 1 épisode ; Pulsy lance le reste sur ses projets ;
- coût Modal estimé d'un appel.
Rapport par étape dans docs/notes/.
```
