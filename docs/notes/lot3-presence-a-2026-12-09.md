# Lot 3 — Présence A (2026-12-09)

Basé sur `docs/notes/audit-presence-2026-12-09.md` (§ 6 Pistes 1 & 2a et § 9 Complément) et le lot 3 de `docs/notes/synthese-audits-2026-12-09.md`.

## 1. Ce qui est fait

- **Note de présence géométrique dans `video_check_shots`** (`bin/video-studio/presence-check.mjs`, 204 lignes ; branché dans `mcp/video-studio-check.mjs` et `bin/agent/video-check-tool.mjs`) :
  - Exporte `presenceIssues(timeline, scenes, { set }) -> { notes }` (uniquement des **notes**, jamais bloquant).
  - Regroupe les plans par visite consécutive de décor ; exempte les plans d'établissement (`kind: "broll"`, `kind: "insert"`, plans non centrés personnage via `!isCharacterShot(s) || isFocusShot(s)`).
  - **Appariement de noms corrigé** : normalisation par `castKey`, suppression des accents et du préfixe `lowvis-` (`lowvis-Julie` matche `Julie`, `lowvis-P_re` matche `Père`), contrôle sur `subjectIds`, `subject`, `faces`, `says` et verbes/noms dans `action`.
  - Échantillonne 5 images par plan (`cameraTrack` + `castAimPoint`), exige tête ou poitrine dans le frustum, hauteur projetée ≥ 15 % du cadre et occultation testée uniquement contre les murs (`isWallLike`) et gros meubles statiques (jamais les petits objets ou accessoires portés comme un bouquet). Seuils : ≥ 3/5 cadrées et ≥ 2/5 dégagées.
  - Signale un personnage cadré avant sa première mention de la visite, non annoncé dans la visite, ou encore cadré après un verbe de sortie (FR/EN) ; propose toujours de placer/sortir le personnage hors du champ (jamais de resserrer le cadre).
- **Report de `vis` au plan suivant** (`bin/video-studio/motion-objects.mjs`, 202 lignes) :
  - Dans `sceneObjectTracks`, copie `if (vis) vis[to] = vis[from];` lors de `holdGaps(..., false)` : un `hide` en fin de plan tient dans les plans suivants non mentionnés et dans les inserts sans spec.
  - Dans `shotTakes`, préserve un canal `vis` explicite tout-à-1 quand un plan nomme `"show"` sur l'objet (puisque `installClip` omet `vis` quand tout vaut 1), garantissant qu'un `[[0, "show"]]` ultérieur réaffiche bien un objet caché.
- **Consignes Studio + MCP + Skill** :
  - `bin/video-studio/manual.mjs` (section distincte `PRESENCE`, ajoutée à l'étape `h)` sur les deux surfaces `agent` et `mcp`), `mcp/lowvis-motion.mjs` (section `EPISODE`), `plugins/cozyclay/skills/cozyclay-video/SKILL.md`, descriptions de `video_check_shots` (MCP et agent).
- **Tests neufs** : `test/verify-video-studio-p45.mjs` (162 lignes) et `test/verify-video-studio-p46.mjs` (66 lignes).

## 2. Commandes lancées et résultats

- Lint ciblé :
  - `npx eslint bin/video-studio/presence-check.mjs bin/video-studio/motion-objects.mjs mcp/lowvis-motion.mjs bin/video-studio/manual.mjs mcp/video-studio-check.mjs bin/agent/video-check-tool.mjs test/verify-video-studio-p45.mjs test/verify-video-studio-p46.mjs` → **0 erreur, 0 avertissement**.
- Tests ciblés :
  - `node test/verify-video-studio-p45.mjs` → **PASS**
  - `node test/verify-video-studio-p46.mjs` → **PASS**
  - `node test/verify-video-studio-p44.mjs`, `p43`, `p42`, `p6`, `p33`, `p37`, `p40`, `test/lowvis/verify-gesture-held-hand.mjs` → **PASS**.
- **Tests de mutation (`p45` et `p46`)** :
  - Mutation `p45` : suppression du test de cadre dans `bin/video-studio/presence-check.mjs:196` (`if (stat)`) → `node test/verify-video-studio-p45.mjs` **ÉCHOUE** (`AssertionError: tight shot on A excluding B gives 0 notes`, ligne 79, exit 1).
  - Mutation `p46` : suppression de `if (vis) vis[to] = vis[from];` dans `bin/video-studio/motion-objects.mjs:163` → `node test/verify-video-studio-p46.mjs` **ÉCHOUE** (`AssertionError: shot 2 frame 36: hide carries over to unmentioned shot`, `1 !== 0`, ligne 57, exit 1).
  - Après restauration : `p45` et `p46` → **PASS**.

## 3. Preuve sur épisodes réels (lecture seule sur `episodes/` + copie isolée `ep-77`)

### A. Les 26 cas de l'audit sur les 4 épisodes (`audit-presence-2026-12-09.md` § 9.1–9.2)

| Épisode | Audit (26) | Notes `presenceIssues` | Détail |
|---|---:|---:|---|
| `ep-7707761003336895775` | 8 | **6** | 6/6 cas scène détectés (`S03 noah`, `S20 chloe/theo/lucas/noah`, `S22 chloe`) ; 2 b-roll exemptés (`S02` Chloé, Lucas) |
| `h99oryz_7_g` | 11 | **8** | 8/8 cas scène détectés (`S1/S2/S3/S19/S26/S30` Alice, `S25` Katie, `S42` Alice après sortie S41) ; 3 b-roll exemptés (`S18` Katie, Jacob, Alice) |
| `0jjs-00fzwo-v3` | 4 | **1** | 1/1 cas scène détecté (`S1` Père entre en S8) ; 3 b-roll/inserts exemptés (`S2` Noé b-roll, `S10` Père & Lucas insert) |
| `7708080951171026207` | 3 | **0** | **2/2 faux positifs `lowvis-Julie` corrigés** (`S31`, `S34` → 0 note) ; 1 b-roll exempté (`S35` Emma) ; `S2` occulté par mur = 0 |
| **Total** | **26** | **15** | **15/15 vrais cas scène capturés · 0/2 faux positifs de nom · 0/9 faux positifs b-roll/insert · 0 nouveau faux positif** |

### B. Report de `vis` sur copie isolée de `ep-7707761003336895775` (`fx_dust_s18`, `set-couloir_course`)
- Spec de S18 : `[[0,"hide",{}],[4,"show",{}],[38,"hide",{}]]`.
- Avec toutes les specs d'origine (S16–S19 nomment l'effet) : S16 `0/30`, S17 `0/62`, S18 `34/41`, S19 `0/62`.
- Avec **seul S18** nommant `fx_dust_s18` : S16 `30/30`, S17 `62/62`, S18 `34/41`, **S19 `0/62`** (contre `62/62` avant correction).

## 4. Non vérifié

- Occultation d'un personnage par un autre corps humain (seuls les murs et gros meubles sont testés).
- Cas Jacob S3 sur `h99oryz_7_g` (faux négatif connu par visite tant que `shots[].present` — Lot Présence B — n'existe pas, car S1 nomme Jacob dans son action).
- Fenêtres automatiques `fx-windows.mjs` (hors périmètre Présence A) et aucun rendu vidéo lancé pour ce lot.
