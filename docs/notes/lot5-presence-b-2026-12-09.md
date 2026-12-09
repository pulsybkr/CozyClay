# Lot 5 — Présence B (parties indépendantes, 2026-12-09)

Basé sur `docs/notes/audit-presence-2026-12-09.md` (§ 6 Piste 5 et § 9) et le lot 5 de `docs/notes/synthese-audits-2026-12-09.md`.

## 1. Décisions en suspens (validation utilisateur requise)

Deux choix produit de Pulsy étant donnés sous forme ambiguë, ils **n'ont pas été devinés** et restent volontairement ouverts :

1. **Choix 1 — Forme du champ de présence** (§ 9.3) :
   - Option A : `shots[].present: ["lina", "theo"]` par plan (avec héritage du plan précédent dans le décor), ou
   - Option B : entrée / sortie par personnage (`cast.<nom>: { enters, leaves }`).
2. **Choix 2 — Traitement d'un personnage absent** (§ 9.4) :
   - Option 3a : garer le personnage hors du décor dans sa prise à la couture (`stitchSceneMotions`), ou
   - Option 3b : ajouter une piste `vis` de personnage (`src/motion-v4/track/codec.js`, `src/character-playback.js`).

**Reste à brancher une fois les deux choix validés par Pulsy :**
- Lecture/normalisation du champ retenu dans `video_plan` / `timeline.json` et passage du résolveur dans `presenceIssues(..., { expectedPresent })` ;
- Application automatique du masquage retenu (3a ou 3b) à la couture, ainsi que le bornage d'objet tenu (`motion-carry.mjs`, Piste 6).

## 2. Ce qui est livré (parties strictement indépendantes)

- **Piste 5 — Figurants voulus (`sets.<id>.extras`)** :
  - Neuf `bin/video-studio/presence-extras.mjs` (39 LOC pures) : `normalizeExtras(setDef)`, `extraKeysForSet(timeline, setId)`, `isExtraCharacter(character, extraKeys)`. Accepte un tableau de noms, d'objets `{ name }`, ou une chaîne séparée par `;`/`\n` (en retirant les descriptions après `,`, comme `cast.mjs`), et normalise accents, casse et préfixe `lowvis-` (`lowvis-Eleve_1` correspond à `« Élève 1 »`).
  - `bin/video-studio/presence-check.mjs` (217 LOC pures ≤ 250) : tout personnage déclaré dans `sets.<id>.extras` est toujours exempté (0 note, 0 défaut), préservant la vie des plans larges et B-roll.
- **Promotion du contrôle Lot 3 en défaut bloquant (`fix`) quand la présence explicite est fournie (neutre vis-à-vis du schéma)** :
  - `presenceIssues(timeline, scenes, { set, expectedPresent })` retourne désormais `{ fix, notes }` (rétrocompatible avec `.notes`).
  - L'option `expectedPresent` (`Map`, objet `{ [shotId]: iterable }` ou fonction `(shot, visit) => iterable | null`, `null` par défaut) ne suppose aucun champ public de `timeline.json`. Quand elle renvoie une liste explicite pour un plan scène non exempté, tout personnage non figurant cadré (`>= 3/5` images cadrées, `>= 2/5` dégagées) hors liste devient un défaut bloquant dans `fix` ; les figurants et les plans B-roll/insert restent exemptés.
  - Branché dans `mcp/video-studio-check.mjs` et `bin/agent/video-check-tool.mjs` (`presence.fix` fusionné dans `fix`, `presence.notes` dans `notes`).
- **Consignes Studio + MCP + Skill** :
  - `bin/video-studio/manual.mjs` (`PRESENCE`, deux surfaces `agent` et `mcp`), `mcp/video-studio-check.mjs`, `bin/agent/video-check-tool.mjs`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`.
- **Tests neufs** : `test/verify-video-studio-p49.mjs` (125 LOC pures) et `test/verify-video-studio-p50.mjs` (140 LOC pures).

## 3. Commandes lancées et résultats

- Lint ciblé :
  - `npx eslint bin/video-studio/presence-extras.mjs bin/video-studio/presence-check.mjs bin/video-studio/manual.mjs mcp/video-studio-check.mjs bin/agent/video-check-tool.mjs test/verify-video-studio-p49.mjs test/verify-video-studio-p50.mjs` → **0 erreur, 0 avertissement**.
- `node tools/check-loc.mjs` → **0 violation** ; `node tools/check-knip.mjs` → **0 nouveau**.
- Tests ciblés :
  - `node test/verify-video-studio-p45.mjs` → **PASS**
  - `node test/verify-video-studio-p49.mjs` → **PASS**
  - `node test/verify-video-studio-p50.mjs` → **PASS**
- **Tests de mutation (`p49` et `p50`)** :
  1. `p49` — désactivation du retrait du préfixe `lowvis-` dans `bin/video-studio/presence-extras.mjs:41` → **ÉCHOUE** (`test/verify-video-studio-p49.mjs:47`, `lowvis-Eleve_1 matches Élève 1`). Restauré → **PASS**.
  2. `p49` — retrait du filtre `!isExtraCharacter(c, extras)` dans `bin/video-studio/presence-check.mjs:191` → **ÉCHOUE** (`test/verify-video-studio-p49.mjs:116`, `3 !== 1`, le figurant fuit dans S1/S2). Restauré → **PASS**.
  3. `p50` — court-circuit de la branche `expected` dans `bin/video-studio/presence-check.mjs:220` → **ÉCHOUE** (`test/verify-video-studio-p50.mjs:64`, `0 !== 2`, Jacob et Alice non signalés en `fix`). Restauré → **PASS**.
  4. `p50` — suppression de `stat.clear >= MIN_CLEAR` dans `bin/video-studio/presence-check.mjs:223` → **ÉCHOUE** (`test/verify-video-studio-p50.mjs:161`, faux positif derrière un mur). Restauré → **PASS**.

## 4. Preuve mesurée avant/après sur épisode réel (`episodes/h99oryz_7_g`, copie isolée)

Copie isolée dans le dossier scratch (`episodes/` et `saves/` intacts). Images réelles de preuve (`540×960`, extraites de `out/stills/` dans la copie isolée et vérifiées visuellement) : `S3.png` (Katie au centre, Alice à gauche près des casiers, Jacob visible sur le bord droit) et `S19.png` (Jacob au premier plan, Alice en arrière-plan au comptoir).

| Cas (`h99oryz_7_g`) | `fix` | `notes` | Effet mesuré |
|---|---:|---:|---|
| **Avant** (heuristique seule, sans `extras` ni `expectedPresent`) | 0 | 8 | `S1/S2/S3/S19/S26/S30/S42 Alice`, `S25 Katie` ; **Jacob S3 manqué** (faux négatif connu § 9.2) |
| **Après A** — Piste 5 (`sets.cafeteria.extras = ["Alice"]`) | 0 | **6** | Notes cafétéria d'Alice (`S19`, `S26`) **2 → 0** ; les 6 autres notes hors cafétéria intactes |
| **Après B** — `expectedPresent` explicite (`S1: [Katie]`, `S2: [Katie, Jacob]`, `S3: [Katie]`, `S18: []`) | **4** | 5 | **Jacob S3 capturé en défaut bloquant (`0 → 1`, 3/5 images)** ; Alice S1/S2/S3 promues `notes → fix` ; **S18 B-roll reste exempt (0 fix, 0 note)** |

## 5. Limites et non vérifié

- Aucun schéma public (`shots[].present` ou `cast.enters/leaves`) ni masquage automatique à la couture (garer ou piste `vis`) tant que Pulsy n'a pas tranché les choix 1 et 2.
- Occultation par un autre corps humain non mesurée (murs et gros meubles uniquement).
