# Tests avant de coder — état de référence de `feat/video-studio`

**Palier** P0 (aucun fichier du code modifié). Date : 2026-12-07.
But : savoir ce qui est vert **avant** toute correction, pour distinguer ensuite une régression d'un défaut déjà là.

## 1. Installation faite

| Quoi | Commande | Résultat |
|---|---|---|
| Dépendances du dépôt | `npm ci` | 476 paquets, 22 s |
| Dépendances de `mcp/` | `npm ci` (dans `mcp/`) | 95 paquets, 2 s |
| État git après | `git status --short` | inchangé : seul `docs/notes/` non suivi |

Rien d'autre n'a été installé sur le poste. Pour les tests qui demandent Python ou un ffmpeg complet, j'ai monté un environnement **isolé, hors dépôt**, dans le dossier temporaire de la session (il disparaît au redémarrage) :

- `/private/tmp/claude-502/s/627771434294/scratchpad/venv` : Python 3.14 avec `numpy` 2.5.5, `Pillow` 13.0.0, `imageio-ffmpeg` (qui embarque un ffmpeg 9.0.2 complet).
- Ton Python et ton ffmpeg système n'ont pas été touchés.

## 2. Les 16 tests de la branche

| Environnement | Passent | Échouent |
|---|---|---|
| Poste tel quel, avant `npm ci` | 1 | 15 |
| Après `npm ci` | 10 | 6 |
| + Python isolé (`numpy`, `Pillow`) | 13 | 3 |
| + ffmpeg complet | **16** | **0** |

Détail des 6 qui dépendent de l'environnement :

| Test | Ce qu'il lui faut | Avec Python isolé | Avec ffmpeg complet |
|---|---|---|---|
| `p2` (images de contrôle) | `Pillow` | passe | — |
| `p3` (storyboard) | `Pillow` | passe | — |
| `p4` (mixage des bruitages) | `numpy` | passe | — |
| `p5` (master) | `numpy` + filtre `ass` | échoue | passe (54 s) |
| `p6` (panneau et routes) | `Pillow` + filtre `ass` | échoue | passe (8 s) |
| `p11` (effets, transitions) | filtre `ass` | échoue | passe (43 s) |

Les 10 autres (`p1`, `p7`, `p8`, `p9`, `p10`, `p12`, `verify-video-director`, `verify-video-director-lanes`, `verify-vroid-cast`, `verify-asset-library`) passent sans rien de plus.

## 3. Lint de la CI

`npm run lint` → sortie 0.

| Contrôle | Résultat |
|---|---|
| knip (exports inutilisés) | 40 constats, 0 nouveau (référence 40) |
| Plafond de 250 lignes | 69 fichiers au-dessus (référence 69), 0 violation |
| ESLint | 296 erreurs (référence 298), 0 régression |

## 4. Suite complète du dépôt — 767 tests Node

Le sélecteur de la CI (`tools/select-tests.mjs`) répond `mode: full` : la branche modifie `eslint.config.js`, donc la CI lance les 767 tests. Je les ai lancés tous.

Méthode : le lanceur du dépôt s'arrête au premier échec. Je l'ai donc remplacé par une boucle qui lance chaque fichier et note son code de sortie. Chaque test rouge a ensuite été rejoué **seul**, sur la branche puis sur `main` (copie de travail propre, mêmes dépendances, même poste).

| | Nombre |
|---|---|
| Verts | **753** |
| Rouges au premier passage | 14 |
| … dont **cassés par la branche** (rouge sur la branche, vert sur `main`) | **9** |
| … dont déjà rouges sur `main` (poste ou build absent) | 4 |
| … dont instable sous charge (vert seul, des deux côtés) | 1 |

### 4.1 Les 9 tests cassés par la branche — la CI serait rouge

| Test | Ce qu'il dit | Ce que ça veut dire |
|---|---|---|
| `test/verify-video-route.mjs` | `GET /agent/video/providers` → 404 au lieu de 200 | **Fonction existante cassée.** `bin/agent/agent-routes.mjs:622` envoie tout ce qui commence par `/agent/video/` vers les nouvelles routes, avant la route d'origine (`:745`). La liste des fournisseurs de génération vidéo ne répond plus. |
| `test/verify-host-contract.mjs` | même 404 | même cause |
| `test/verify-export-recovery.mjs` | export : `failed` au lieu de `completed` | **Fonction existante cassée** : l'export ne se termine plus dans le scénario « double clic ». 3 essais rouges sur la branche, 2 verts sur `main`. Cause non établie ; la branche modifie `src/dualview.jsx`. |
| `test/verify-package-agent-imports.mjs` | le paquet npm ne peut pas résoudre `three` | **Le paquet publié ne démarrerait pas.** `bin/cozyclay.mjs` charge maintenant `three` (par `asset-library/bake-mjs.mjs`, `sync-scene.mjs`, `cast.mjs`), qui n'est qu'une dépendance de développement. Sans effet quand tu travailles depuis les sources. |
| `test/motion3/verify-motion3-prompt.mjs` | prompt de 26 809 caractères, plafond 18 468 | Le prompt système de l'agent dépasse son plafond de 8 341 caractères (+45 %). Sur `main`, il tient dedans. |
| `test/lowvis/verify-agent-prompts.mjs` | le prompt contient « storyboard », interdit | Les règles Video Studio sont injectées dans le prompt de l'agent de mouvement, qui ne devait pas les voir. |
| `mcp/verify-live.mjs` | « no tool is added, removed or renamed » | Outils MCP ajoutés sans mettre à jour la liste figée. |
| `test/verify-tool-handlers.mjs` | « the registry's tool names or order changed » | même cause |
| `mcp/verify-live-execution.mjs` | `motion_scene` classé `other` | Nouvel outil absent de la table de télémétrie. |

Lecture : les trois derniers sont des listes à mettre à jour. Les six premiers sont de vrais défauts — deux fonctions existantes cassées, un paquet qui ne démarre pas, un prompt qui dépasse son plafond de 45 % et qui déborde sur un autre agent.

### 4.2 Les 4 déjà rouges sur `main` — pas la branche

| Test | Cause |
|---|---|
| `test/process/verify-package-telemetry.mjs` | demande le dossier `dist/` : le build n'a pas été lancé (il appelle l'API GitHub) |
| `test/process/verify-qa-browser-startup.mjs` | demande un vrai navigateur |
| `test/motion3/verify-motion3-exitcar.mjs` | limite de vitesse : 3,8 s de calcul pour 3 s permises. Ce poste est plus lent que la machine de référence. |
| `test/motion3/verify-motion3-repair.mjs` | limite de vitesse : 10 s permises ; 22 s sur la branche, 17 s sur `main`. Même cause. La branche ne modifie aucun fichier `motion3`. |

### 4.3 Le dernier

- `test/verify-agent-sculpt-sketch.mjs` : rouge en parallèle, vert seul sur la branche et sur `main`. Instable sous charge, pas un défaut.

## 5. Ce que les tests révèlent sur ton poste

Trois constats sur l'environnement, nouveaux par rapport à l'audit :

1. **Ton ffmpeg ne sait pas incruster les sous-titres.** Celui du poste (Homebrew, 9.0.1) est compilé sans `libass` : les filtres `ass`, `subtitles` et `drawtext` manquent. Le master avec sous-titres y échoue, avec une erreur ffmpeg brute. Tes épisodes ont pourtant un `subtitles.ass` et un rapport de master : ils ont été fabriqués ailleurs ou avec un autre ffmpeg. **Non vérifié : lequel.**
2. **Python sans `numpy` ni `Pillow`.** Le code appelle `python3` en dur (7 endroits : mixage, contrôle de mixage, storyboard, grilles de mouvement, images de contrôle, master). Sans ces deux modules, aucune de ces étapes ne tourne sur ce poste.
3. **Ces besoins ne sont écrits nulle part.** Pas de fichier de dépendances Python, rien dans le `README.md` ni dans le `SKILL.md`. Le code ne vérifie rien au démarrage : on le découvre par une erreur au milieu d'une fabrication.

Conséquence pratique : sur ce poste, en l'état, tu ne peux pas fabriquer une vidéo de bout en bout. Deux façons de régler ça, à toi de choisir :
- installer `numpy` et `Pillow` pour ton Python, et un ffmpeg avec `libass` ;
- ou j'ajoute au lot 1 un contrôle de démarrage qui dit clairement ce qui manque (je ne touche pas à ton système sans ton accord).

## 6. Ce qui n'est pas couvert

- 71 fichiers exclus par le lanceur lui-même : 70 tests de navigateur (ils pilotent un vrai Chrome) et 1 test d'intégration de paquet. **Non exécutés.**
- Aucun test ne fait un vrai rendu, une vraie voix ni un vrai jugement d'image : tout passe par des doublures. Un test vert ne dit rien sur la qualité d'une vidéo.
- Les services externes (voix `:8005`, VRoid `:8787`, ElevenLabs, TypeSafe, Modal) : **non appelés**, conformément à ta consigne.

## 7. Bilan

| Périmètre | Résultat |
|---|---|
| 16 tests de la branche | 16 verts (avec Python isolé et ffmpeg complet) |
| Lint de la CI | vert |
| 767 tests du dépôt | 753 verts ; **9 cassés par la branche** ; 4 dus au poste ; 1 instable |

**Palier** P0 · **Fait** ce fichier ; aucun code modifié, aucun commit. Créé hors dépôt, dans le dossier temporaire : l'environnement Python et une copie de travail de `main` (`git worktree`), à retirer quand tu n'en as plus besoin.

**À surveiller** : je ne code rien. J'attends ta consigne. À ajouter à la liste des corrections possibles (`docs/notes/plan-corrections-video-studio-2026-12-07.md`) : les 9 régressions du §4.1, qui bloqueraient toute PR vers `main`.

## Vocabulaire

- **`npm ci`** : installation exacte des versions du fichier de verrouillage, sans le modifier.
- **Environnement isolé (venv)** : copie privée de Python avec ses propres modules, sans effet sur celui du système.
- **`libass`** : la bibliothèque qui permet à ffmpeg de dessiner des sous-titres dans l'image.
- **Doublure (mock)** : faux service utilisé par un test à la place du vrai.
- **Lint à cliquet** : contrôle qui interdit d'augmenter le nombre de défauts déjà présents.
