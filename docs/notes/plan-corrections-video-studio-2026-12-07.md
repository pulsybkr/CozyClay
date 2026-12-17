# Que faire maintenant — plan après l'audit `feat/video-studio`

Source : `docs/notes/audit-video-studio-2026-12-07.md` (les repères §3.x y renvoient).
**Palier** P0 pour ce fichier. Les lots ci-dessous sont P1 à P3 : aucun n'est commencé, tous attendent ta consigne.

---

## 1. Tout de suite, sans toucher au code

Réglages et précautions pour ta prochaine vidéo. Ils contournent les défauts, ils ne les corrigent pas.

**Ne pas perdre de travail**
- Ne ressaisis pas un identifiant de vidéo déjà utilisé : l'épisode repart à vide (§3.L2).
- Sauvegarde le projet avant toute resynchronisation de scène (§3.L4).
- N'édite pas un projet dans un onglet pendant qu'un agent travaille sur un autre épisode : l'onglet bascule (§3.K1).
- Pas d'objet Polyfork paramétrique d'origine inconnue (§3.L1).

**Image plus claire** — reprends les valeurs de tes épisodes faits à la main, dans chaque décor :
- `exposure 1,3` · `ambient 0,72` · lumière principale `0,72` au moins · lampes de portée 4,2 à 4,4 m.
- Évite les étalonnages `night`, `dread`, `noir` ; baisse la vignette (`finish.vignette` vers 0,2).

**Son** — dans `episode.json` :
- Ajoute une musique (`sound.music.clip`, gain 0,05 à 0,07). Le réalisateur n'en met jamais.
- Bruitages entre 0,1 et 0,25, pas 0,5 à 0,9.
- Vise 15 à 20 bruits par minute, pas 4 à 8 au total.

**Rythme**
- Baisse la voix : `voice.tempo` et `voice.speed` (aujourd'hui 1,3 et 1,15). Essai conseillé : 1,15 et 1,0.
- Écris des phrases courtes : la coupe n'est possible qu'en fin de phrase.
- Change de décor avant 20 s. Demande plus de plans de coupe (objectif 25 %).

**Avant de valider une vidéo du réalisateur**
- Ouvre `director.json` et lis `notes` : c'est la liste de ce qui a été laissé passer.
- Ouvre `out/mixcheck.json` : `ok: false` = des bruits couvrent la voix.

---

## 2. Les lots que je propose (liste révisée après les tests)

**État au 2026-12-07 au soir** : bloc 1 (A, B, C) et bloc 2 (D, E, F, G) faits et contrôlés, non commités — détail dans `plan-bloc-1-2026-12-07.md` et `plan-bloc-2-2026-12-07.md`. Restent : H, I (bloc 3), J (bloc 4), K, L (bloc 5), et `three` dans le paquet npm (reporté).

Mise à jour du 2026-12-07, après les tests (`docs/notes/tests-avant-code-2026-12-07.md`) et ta réponse : « long » = la sensation à l'écran **et** le temps de fabrication.
Rien n'est commencé. Je ne code qu'à ta consigne.

**Colonne « Preuve »** : *test* = je peux le prouver seul par un test automatique. *œil* = il faut en plus que tu regardes un rendu, parce que je ne vois pas les images.

### Bloc 1 — Base saine (à faire avant tout le reste)

| Lot | Ce qu'il règle | Fichiers principaux | Palier | Taille | Preuve |
|---|---|---|---|---|---|
| **A. Remettre la branche au vert** | Les 9 tests cassés : route des fournisseurs vidéo en 404, export qui finit en échec, paquet npm qui ne démarre pas (`three`), prompt trop long et qui déborde sur l'agent de mouvement, 3 listes d'outils à mettre à jour | `bin/agent/agent-routes.mjs`, `src/dualview.jsx`, `package.json`, `bin/agent/studio-prompt.mjs`, `mcp/verify-live.mjs`, `test/verify-tool-handlers.mjs`, table de télémétrie | P2 | moyen | test |
| **B. Sécurité et pertes de travail** | Code téléchargé exécuté sans protection ; épisode écrasé à la recréation ; sauvegarde dans le mauvais épisode ; resynchronisation qui efface ; onglet qui bascule tout seul ; accents abîmés à l'enregistrement | `bin/agent/asset-library/bake-mjs.mjs`, `bin/video-studio/episode.mjs`, `bin/agent/video-studio-live-bridge.mjs`, `bin/agent/video-studio-tools.mjs`, `bin/agent/video-studio-routes.mjs`, `src/panels/VideoStudioPanel.jsx` | P3 | moyen | test |
| **C. Vérification du poste au démarrage** | Message clair si `numpy`, `Pillow` ou le filtre de sous-titres manquent, au lieu d'une erreur au milieu d'une fabrication ; besoins écrits dans la doc | un nouveau fichier dans `bin/video-studio/`, `cli.mjs`, `SKILL.md` | P1 | petit | test |

### Bloc 2 — Qualité visible vite

| Lot | Ce qu'il règle | Fichiers principaux | Palier | Taille | Preuve |
|---|---|---|---|---|---|
| **D. Lumière** | Trois règles contradictoires ramenées à une seule, claire ; exposition mesurée sur tous les plans et pas sur 2 | `bin/video-studio/set-quality.mjs`, `bin/agent/studio-prompt.mjs`, `bin/agent/video-check-tool.mjs`, `SKILL.md`, `references/directing-3d.md` | P2 | petit | test + œil |
| **E. Son** | Musique demandée ; mixage bloquant ; bruitages moins forts et plus nombreux ; ambiance continue par décor ; plus d'écrêtage | `bin/video-studio/director-messages.mjs`, `director-gate.mjs`, `sfx.mjs`, `sfx-mix.mjs` | P2 | moyen | test + oreille |
| **F. Contrôles qui bloquent vraiment** | Juge en panne = « non jugé » ; service de personnages réessayé ; mouvement de caméra prévu = présent ; particule prévue = posée ; décor vide refusé ; 2 à 3 corrections par étape ; ce qui reste écrit dans le rapport final | `bin/video-studio/director.mjs`, `director-gate.mjs`, `judge.mjs`, `bin/agent/video-cast-tool.mjs`, `master.mjs` | P2 | moyen | test |
| **G. Caméra** | Le clip rendu suit la même courbe que l'aperçu ; mouvements plus amples | `bin/video-studio/clip-frames.mjs`, `framing.mjs`, `camera-moves.mjs` | P2 | petit | test + œil |

### Bloc 3 — Ce que tu ressens à l'écran

> **Décision Pulsy, 2026-12-08 : le lot H (rythme) est écarté** (« le H ne m'intéresse pas »). Du bloc 3, seul le lot I (visages) reste. Plan : `plan-lot-I-visages-2026-12-08.md`.

| Lot | Ce qu'il règle | Fichiers principaux | Palier | Taille | Preuve |
|---|---|---|---|---|---|
| **H. Rythme** | Voix moins dense avec des pauses ; durée calculée sur le vrai débit ; coupe possible sur une virgule ; retour sur un plan déjà tourné ; plafond de temps par décor ; alertes de rythme bloquantes | `bin/video-studio/length.mjs`, `plan.mjs`, `director-gate.mjs`, `episode.mjs`, `nouveau-voice.mjs` | P2 | moyen | test + œil |
| **I. Visages** | Clignement qui revient ; bouche qui suit les mots ; regard vers l'interlocuteur ; fondu d'expression avant la coupe | `bin/video-studio/cast-skins.mjs`, `src/vrm-face.js`, `src/character-skin.js` | P2 | moyen | œil |

### Bloc 4 — Temps de fabrication

| Lot | Ce qu'il règle | Fichiers principaux | Palier | Taille | Preuve |
|---|---|---|---|---|---|
| **J. Mesurer puis accélérer** | D'abord chronométrer chaque étape du réalisateur : aujourd'hui je sais « 138 min pour 61 s », pas où elles passent. Ensuite seulement, agir là où c'est long. Pistes : moins de plans à rendre grâce au retour sur un plan (lot H), pause fixe par image au rendu, triple encodage, service de personnages | `bin/video-studio/director.mjs`, puis selon la mesure | P1 puis P2 | petit, puis inconnu | mesure |

### Bloc 5 — Gros chantiers

| Lot | Ce qu'il règle | Fichiers principaux | Palier | Taille | Preuve |
|---|---|---|---|---|---|
| **K. Corps** | Cheveux et vêtements qui bougent ; matière anime conservée (visages plus clairs) ; taille des figures compensée ; respiration et poids au repos ; mains | `src/scene-mesh-cache.js`, `src/imported-rig-root.js`, `src/character-playback.js`, `src/lowvis/` | P3 | gros | œil |
| **L. Effets au rendu** | Flou de mouvement, lueur, vrai ralenti | `bin/video-studio/fx-filters.mjs`, rendu dans `src/` | P2 | gros | œil |

Chaque lot : un test qui échoue avant et passe après, les 767 tests relancés, résultat chiffré écrit ici. Aucun commit sans ta demande.

---

## 3. Ma recommandation

1. **A, B, C d'abord.** Sans eux, la branche ne peut pas être fusionnée, tu peux perdre du travail, et ce poste ne fabrique pas une vidéo de bout en bout.
2. **D, E, F, G ensuite.** Le meilleur rapport effet/effort : ce sont eux qui amènent les vidéos du réalisateur au niveau de celles que tu fais à la main.
3. **H et I.** Ta plainte principale à l'écran. H change aussi la voix : à régler avec toi à l'oreille.
4. **J.** La mesure est petite et peut partir tôt, en même temps que le bloc 1.
5. **K et L en dernier**, un plan dédié chacun.

Si tu ne veux lancer qu'une chose maintenant : **A + B + D**.

---

## 4. Ce que j'attends de toi

1. **Quels lots**, et dans quel ordre.
2. **Branche** : je reste sur `feat/video-studio`, ou une branche par lot ?
3. **Ton poste** : veux-tu que j'installe `numpy`, `Pillow` et un ffmpeg avec sous-titres pour de bon ? Sinon je continue avec l'environnement isolé du dossier temporaire, qui disparaît au redémarrage.
4. **Rendus de contrôle** : pour les lots marqués « œil », es-tu d'accord pour regarder une ou deux images ou un clip court que je prépare ? Rendu sur ce poste, pas sur Modal.

---

## Vocabulaire

- **Lot** : groupe de corrections livrées et vérifiées ensemble.
- **Palier** (P0 à P3) : niveau de risque ; P2 et P3 demandent ton accord avant code.
- **Bac à sable** : enceinte censée empêcher un code téléchargé de toucher à la machine.
- **Resynchronisation** : recharger dans le Studio la scène telle qu'elle est dans le fichier.
