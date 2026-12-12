# Lot C4c : écran 3D qui change (2026-12-12)

## Fait
Un calque `screen` de `video_plan` accepte `on: "<nom ou id d'un objet du décor>"`. Avec `on`, il n'est plus posé à plat sur l'image : son contenu (même SVG que le calque 2D, mêmes `view`, `at`, `until`) est dessiné sur la face avant de l'objet dans le rendu 3D, pendant sa plage ; hors plage l'objet est tel quel. L'allumage reste `level` : l'objet écran est sombre avec sa lumière dans `glow`, la plaque est multipliée par le niveau de l'objet (niveau 0 : plaque cachée, écran sombre).

## Voie retenue (l'approche recommandée tient)
- Les modules `overlay-screen*.mjs` sont des chaînes pures et s'importent côté navigateur (`screenSurfaceSvg` existait déjà « pour textures 3D »). Le SVG est généré dans la page du Studio, par numéro d'image.
- Transmission : `applyScreenFeeds` (bin/video-studio/screen-feed.mjs), appelé par `renderEpisodeClips` avant le rendu, écrit sur chaque objet un champ `screen: [{ from, to, t0, dt, props }]` (images de la scène, une entrée par suite d'images d'un plan ; horloge en unités 24 fps, `dt` négatif pour un plan inversé). Le fichier projet voyage tel quel vers Modal : aucune autre donnée n'est nécessaire. Le hash du clip change avec l'objet : pas de clip périmé.
- Rendu : `src/screen-feed/` (record normalisé par `scene-objects.js`, géométrie de la plaque pure, polices embarquées en data URI depuis `public/fonts` (dist/fonts sur Modal), images chargées au montage, une seule CanvasTexture repeinte quand le SVG change, matériau non éclairé, `noInk`). `window.__cozyScreensPending` fait attendre `headless-studio.mjs` (SKINS_READY) : aucune image n'est dessinée avant que les images de l'écran soient chargées.
- Piège trouvé au rendu réel : une image SVG avec `foreignObject` chargée depuis une URL `blob:` salit le canvas (texture noire) ; une URL `data:` ne le fait pas. Le code utilise `data:`.
- Hors 2D : `flatOverlays` écarte les calques `on` (frames 2D, hash, master).

## Fichiers
Nouveaux : bin/video-studio/screen-on.mjs, bin/video-studio/screen-feed.mjs, src/screen-feed/{screen-record.js, screen-plate-geometry.js, screen-fonts.js, screen-feed.js, screen-plate.jsx}, test/verify-video-studio-p90.mjs.
Modifiés : overlay-cues.mjs (`on`, refus hors screen et sur plan graphique), overlay-composite.mjs (flatOverlays), overlay-episode.mjs, plan.mjs (résolution du nom), render-clips.mjs (écriture du feed), headless-studio.mjs (attente), src/props.jsx (3 lignes), src/scene-objects.js (0 ligne nette), mcp/video-studio.mjs et bin/agent/video-studio-tools.mjs (une phrase).

## Résultats
p90 PASS ; smoke, p78, p85, p87, p88, p6, p17, p24, p28, p55, p67, verify-scene-objects, verify-headless-studio-cli, verify-mcp-modal-runtime PASS. check-loc 0 violation, check-knip 0 nouveau. ESLint : mes fichiers propres après correction (reste l'erreur ancienne de test/qa-live-reconnect-browser.mjs et les règles React existantes de props.jsx).

## Mutations (p90, chacune fait échouer une assertion)
M1 resolveScreenOn laisse le nom tel quel ; M2 flatOverlays renvoie tout ; M3 platePlacement ignore le côté mince ; M4 screenFeeds sans le début du plan dans la scène ; M5 l'horloge de planFeed ignore l'image ; M6 resolveOverlays perd `on`.

## Ce que montrent les images
CozyClay-rendus/2026-12-12-C4c/planche-S1.png (episodes/controle-c4c, plan S1, images 4, 14, 18, 24) : image 4, écran noir (level 0) ; 14 et 18, l'écran s'allume avec le bandeau d'info (titre, ruban rouge « FLASH SPECIAL », police Inter lisible) ; 24, pic de level 1,6 plus lumineux avec halo. Pas de contour parasite autour de la plaque. Le bord gauche est coupé par le cadrage de la caméra, pas par la plaque.

## Non vérifié
Rendu Modal (même code et même projet, mais jamais lancé ; `npm run build` avant tout déploiement). Ordinateur portable et téléphone en main (la plaque suit la boîte de l'objet : un maillage dont l'écran est un plan incliné ou une partie de l'objet demande `face` dans une entrée ou un objet écran à part). Plans inversés rendus. Les stills et la grille de mouvement n'ont pas le feed (seul video_render_clips l'écrit). Un écran dont le contenu change à chaque image (neige) charge une image par image au montage (quelques secondes). Contenu en dehors de la boîte de l'objet : l'écran remplit toute la face, donne-le à un objet fin (la dalle de l'écran, pas le corps de la télé).

## Consigne proposée pour manual.mjs et SKILL.md
« Un calque screen pose son contenu à plat sur l'image. Pour qu'il soit sur l'écran même d'un objet du décor (télé, ordinateur, téléphone tenu), ajoute on: "<nom ou id de l'objet>" : le contenu est alors dessiné sur la face avant de l'objet dans le plan 3D, pendant at/until, et le calque n'est plus à plat. Donne-le à un objet fin qui est l'écran (une dalle sombre avec sa lumière dans glow), puis allume-le avec level (niveau 0 = éteint). Un nom inconnu est une erreur de video_plan. »

## Message de commit proposé
feat(video-studio): a screen overlay with `on` is drawn on the screen object of the 3D set (per-frame SVG on a lit plate, level lights it), kept out of the flat 2D layer
