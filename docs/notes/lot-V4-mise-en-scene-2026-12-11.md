# Lot V4 — mise en scène et lisibilité (2026-12-11)

Branche `feat/video-studio`. Ni commit ni push. Source : `docs/notes/audit-deux-projets-2026-12-11.md` (défauts 7 et 8, et le constat « hook toujours le même »).
Décision de Pulsy appliquée : les contrôles restent des **conseils**. Rien n'est refusé, aucun rendu n'est bloqué.

## Fait

### 1. Un catalogue de hooks à la place d'un hook unique
- Nouveau `bin/video-studio/hook-catalogue.mjs` (aucun import) : 8 hooks, avec ce que montrent les 2 premières secondes. `close-impact` (gros plan + impact ou crash_zoom), `mystery-object` (insert sur l'objet clé), `wide-action` (plan large en pleine action), `pull-back` (révélation par recul, move `pull`), `freeze-rewind` (fx `freeze`, puis un toast ou un tag « 3 jours plus tôt »), `pov` (point de vue), `sound-first` (un son sur 0,5 s de fond sombre : un premier plan de kind `"title"` sans calque, puis l'image), `screen` (calque screen : le message qui lance l'histoire). Le manuel, les deux schémas d'outil et le conseil lisent cette même liste.
- `video_plan { hook: "<type>" | { type, note } }` (MCP : zod enum ; agent Studio : enum). Le hook est gardé dans `episode.json` et écrit dans `timeline.json` sous la forme `hook: { type, note?, source: "declared" | "inferred" }`.
- La réponse de `video_plan` (MCP et agent) porte désormais `hook` et `advice`. Le conseil hook part quand le même type a ouvert au moins un des **3 derniers épisodes** du même dossier `episodes/` (les plus récents d'après la date de leur `timeline.json`). Il nomme ces épisodes et propose les hooks qu'ils n'ont pas utilisés. Pour un ancien timeline sans champ `hook` : premier plan CU/MCU/ECU avec un `impact` ou un `crash_zoom` dans les 2 premières secondes = `close-impact` ; premier plan `insert` = `mystery-object` ; `screen` = `screen`. Si aucun hook n'est déclaré, l'ouverture est déduite (source `inferred`) et le conseil demande de le déclarer.
- La règle « no title card before 3 s » est gardée partout.
- Consignes mises à jour sur toutes les surfaces : le manuel `manual.mjs` (MCP et agent : constantes `HOOK` et `VARIETY` dans `PLAN`), la description MCP de `video_plan` (champ `hook` + conseil), la description agent de `video_plan`, la SKILL `cozyclay-video` (section 3 + ligne 101, l'ancienne règle « tight and moving, an impact… » est retirée), et l'étape plan du réalisateur (`director-messages.mjs`, en français).

### 2. Variété des plans (conseil)
- `plan-staging.mjs` `setsWithoutWide` : un décor qui a au moins un plan de scène mais aucun plan d'ensemble (EWS, WS ou MWS, d'après `normalizeSizeKey` de `framing.mjs`) reçoit dans la réponse un conseil qui propose un plan large, un B-roll de lieu (façade, détail, extérieur) et la plongée ou la contre-plongée (`view "high" | "low"`). Ne sont pas jugés : un décor fait seulement d'inserts, et un plan purement graphique.
- La même consigne figure dans le manuel MCP, la SKILL et le réalisateur. `video_check_shots` n'est pas touché : `video_plan` suffit, et c'est là que le découpage se décide.

### 3. Calques lisibles en 9:16, et le cadran
- Cause : en 9:16, `drawingSpace` réduisait tous les petits calques à 0,8 (le tag à 45 px de texte sur 1920).
- `overlay-svg.mjs` : `MIN_TEXT_FRAC = 0.034` (le texte principal fait au moins 3,4 % de la hauteur, soit 65 px sur 1920). `readableScale`, `EDGE = 36` (marge au bord), `CAPTION_TOP = 0.72` (les sous-titres partent d'environ 1420 px : `subtitles.mjs`, marginV 340, deux lignes). `bold()` épaissit le texte avec un trait de sa propre couleur.
- `overlay-frame.mjs` : chaque calque qui déclare `defaults.text` (tag 56, toast 48, chip 44, dial 44) prend `max(u, 0.034·H / text)`. Un texte qui ne peut pas passer à la ligne est réduit pour tenir dans la largeur. Il reçoit un `budget` de largeur pour passer à la ligne, et en 9:16 il reste au-dessus de `CAPTION_TOP`. Le 16:9 ne change pas (l'échelle y reste 1).
- Style plus marqué : pilule opaque (0,88 au lieu de 0,62 ou 0,72) avec contour crème de 3 à 4 px, texte épaissi, croix ou coche plus épaisses (15), anneau du cadran à 14.
- Tag : passe à la ligne si le texte est trop long (« PROTÉINES DE / CONTREBANDE »). Toast : passe à la ligne selon le budget, et s'agrandit maintenant avec `u` (avant, il ne s'agrandissait pas). Chip : réduit pour tenir dans la place qui reste du côté où il est ancré.
- **Cadran** : un `suffix` en fait un compteur, plus une minuterie (`format: "clock"` force la minuterie). Le cadran de speed-pari ov02 affiche **« 41 jours »** : le nombre en grand, « jours » dessous. Sans suffixe, un compte à rebours reste une minuterie (`0:09`, test p10 inchangé).
- `overlay-composite.mjs` : `OVERLAY_FRAMES_VERSION` passe de 1 à 2, pour que les calques déjà en cache soient redessinés avec le nouveau style.

### Refactor lié
- `plan-merge.mjs` : `hasPlanFields` et `applyPlanFields` remplacent les 12 lignes `if (x) episode.x = x` répétées dans les deux handlers `video_plan` (MCP et agent). C'est ce qui permet d'ajouter `hook` sans dépasser 250 lignes.

## Fichiers
Modifiés : `bin/video-studio/manual.mjs`, `bin/video-studio/plan.mjs`, `bin/video-studio/plan-merge.mjs`, `bin/video-studio/director-messages.mjs`, `bin/video-studio/overlay-svg.mjs`, `bin/video-studio/overlay-frame.mjs`, `bin/video-studio/overlay-ui.mjs`, `bin/video-studio/overlay-marks.mjs`, `bin/video-studio/overlay-composite.mjs`, `mcp/video-studio.mjs`, `bin/agent/video-studio-tools.mjs`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`.
Créés : `bin/video-studio/hook-catalogue.mjs`, `bin/video-studio/plan-staging.mjs`, `test/verify-video-studio-p77.mjs`, `test/verify-video-studio-p78.mjs`.
Fichiers de V1 (`src/stage-finish*`, `src/vrm-face.js`) et de V5 (`src/lowvis/**`) : pas touchés.

## Commandes et résultats
Toutes avec `COZYCLAY_RENDER=local MODAL_SERVER_URL=http://127.0.0.1:9`.

| Test | Résultat |
|---|---|
| p77 (nouveau) | PASS |
| p78 (nouveau) | PASS |
| smoke | PASS (23 outils, 8 artefacts, 18,4 s) |
| p1, p43, p54, p58, p65, p66, p67 | PASS |
| lisent `manual.mjs` : p6, p27, p42, p43, p45, p47, p65, p66 | PASS, sauf p6 : échec d'environnement (`Module Python « Pillow » manquant`, étape mock stills, avant le code touché) |
| `director-messages` : p8, p9, p12, p19 ; outils agent : p14, p18, p25, p26, p28, p29 | PASS |
| calques et plan : p10, p44, p68, p72 | PASS |
| p71 | échec d'environnement (`numpy` manquant, étape SFX mix), sans lien |
| p55 | toutes les assertions passent (`verify-video-studio-p55: ok`, avec `CHROME_PATH` pointé sur Chrome macOS). Le seul échec est le nettoyage final `rmSync` (ENOTEMPTY, Chrome écrit encore son profil). Preuve : une copie temporaire avec `maxRetries` passe (rc=0), puis a été supprimée. Le test ne cherche pas Chrome au chemin macOS. Pré-existant, sans lien. |

- `node tools/check-loc.mjs` : 69 fichiers au-dessus de 250 (référence 69), **0 violation**. Fichiers touchés : plan.mjs 244, mcp/video-studio.mjs 235 (avant 245), video-studio-tools.mjs 238 (avant 248), plan-staging 80, overlay-marks 97.
- `node tools/check-knip.mjs` : 2 nouveaux, tous les deux dans `src/lowvis/engine-simple/arm-rest.js` (fichier de V5, pas à moi). **0 venant de V4.**
- ESLint ciblé sur les 15 fichiers touchés ou créés : **0** (un `no-useless-assignment` corrigé dans plan-staging).

## Mutations (12 sur 12 détectées)
| Mutation | Test | Résultat |
|---|---|---|
| M1 : conseil de répétition jamais émis | p77 | échoue « hook advice given » |
| M2 : ancien timeline jamais déduit | p77 | échoue |
| M3 : MCU/CU comptés comme plans larges | p77 | échoue (setsWithoutWide) |
| M4 : hook non écrit dans timeline.json | p77 | échoue |
| M5 : catalogue retiré du manuel | p77 | échoue « mcp manual lists hook close-impact » |
| M6 : hook non gardé dans episode.json | p77 | échoue |
| M7 : fenêtre des 3 derniers épisodes ignorée | p77 | échoue (l'épisode ancien serait compté) |
| M8 : pas de taille minimale | p78 | échoue « tag: 44.8 px >= 65.3 px » |
| M9 : le suffixe reste une minuterie | p78 | échoue « reads 41 jours » |
| M10 : zone des sous-titres ignorée | p78 | échoue « bottom of the tag 1551 <= 1382 » |
| M11 : le tag ne passe jamais à la ligne | p78 | échoue |
| M12 : le toast garde l'ancienne échelle | p78 | échoue « toast: 48.0 px >= 65.3 px » |
Script : `/private/tmp/claude-502/s/394124409802/scratchpad/v4/scripts/mutate.mjs` (chaque fichier est restauré après sa mutation ; p77 et p78 repassent ensuite).

## Images à valider
Dossier `/Users/parwezamini/Desktop/cliking/test/CozyClay-rendus/2026-12-11-visuel/V4-calques/`. Les images de fond viennent de copies des MP4 (`speed-pari-final.mp4`, `dd8f2vzcu3q-final.mp4`), prises juste avant l'apparition du calque d'origine. Les calques sont dessinés par la même chaîne que le montage (`frameSvg` → `renderSvgPng`, Chrome sans écran) : l'avant avec le code de HEAD (copie dans le scratchpad), l'après avec le code actuel. Aucune image dans le dépôt.
- `00-comparaison.png` : bande haute de chaque cas, avant à gauche, après à droite
- `01-tag-avant.png`, `02-tag-apres.png` : speed-pari ov01 « 1 100 km »
- `03-toast-avant.png`, `04-toast-apres.png` : dd8f2 ov02 « Les musiciens annulent ! »
- `05-chip-avant.png`, `06-chip-apres.png` : dd8f2 ov04 « ULTIMATUM »
- `07-dial-avant.png` (« 0:41 »), `08-dial-apres.png` (« 41 jours ») : speed-pari ov02
- `09-tag-long-avant.png`, `10-tag-long-apres.png` : dd8f2 ov01 « PROTÉINES DE CONTREBANDE » avec la croix (sur deux lignes après)

À valider à l'œil par Pulsy : la taille (65 px minimum : est-ce trop gros sur téléphone ?) et le toast, qui passe maintenant sur deux lignes.

## Non vérifié / à surveiller
- **Modal** : le code de `bin/video-studio/` a changé, donc l'empreinte de version Modal aussi. Il faut un redéploiement manuel (`node tools/modal-deploy.mjs`) avant que le nouveau style des calques serve dans les rendus Modal. Jusque-là, l'outil s'arrête avec le message « version périmée ».
- Aucun MP4 complet n'a été refait avec les nouveaux calques : seulement des PNG.
- La jauge `gauge` est restée à l'échelle 0,8 en 9:16 (hors demande).
- Le réalisateur (surface agent) n'a pas été lancé de bout en bout : seuls les textes sont vérifiés par p77, et p8, p9, p12 passent.
- Le conseil hook compare « au moins 1 des 3 derniers épisodes ». Les versions d'un même épisode (`-v2`…`-v8`) comptent comme des épisodes distincts.
- `video_check_shots` ne répète pas le conseil sur les plans larges.

## Message de commit proposé
```
feat(video-studio): hook catalogue, wide-shot advice and readable 9:16 readouts (V4)

- video_plan { hook }: 8 opening hooks (close-impact is one option), recorded in
  timeline.json; advice when the folder's last 3 episodes opened the same way
  (old timelines inferred) and when a set has no wide shot. Advice only.
- manual (MCP + agent), video_plan descriptions, cozyclay-video skill and the
  director list the catalogue and the shot-variety rule.
- tag/toast/chip/dial: main text >= 3.4 % of the frame height in 9:16, opaque
  outlined pills, wrapped long texts, kept above the captions; a dial with a
  suffix reads as a count ("41 jours"). Overlay frame cache version 2.
- plan-merge: applyPlanFields shared by both video_plan handlers. Tests p77, p78.
```
