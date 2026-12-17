# Lot K, tranche 1 — cheveux, capuches et pans de manteau qui bougent

**Palier** P2 (rendu visible, plusieurs fichiers, cache de clips touché). **Validation Pulsy avant code.**
Date : 2026-12-08. Rien n'est codé. Source : étude en lecture seule d'un sous-agent Opus (6 fichiers `.vrm` lus, prototype hors dépôt sur de vraies prises). Je n'ai pas refait ses mesures.

## Ce que l'étude établit

### Ce que contiennent les personnages

| Personnage | Chaînes souples | Os simulés | Ce qui bouge |
|---|---|---|---|
| claire (femme) | 14 | 24 | cheveux arrière, mèches de côté, poitrine, pans de manteau |
| noe, sami, seth | 9 | 17 | cheveux, capuche, cordons de capuche |
| gardien | 12 | 22 | cheveux, pans de manteau |
| createur | 6 | 14 | cheveux |

- **Aucune jupe et aucune manche ne sont simulables** : leurs os existent mais ne sont dans aucune chaîne. L'audit parlait de « cheveux, jupe et manches » : seuls les cheveux, capuches, cordons, poitrine et pans de manteau sont concernés.
- 10 formes de collision par personnage (tête, torse, cuisses, mollets, avant-bras, mains).
- Les pointes des mèches de côté sont déjà dans la sphère du torse au repos (4,5 à 5,5 cm) : sans correction, la frange serait poussée vers l'extérieur en permanence.

### Bibliothèque ou code maison

**Code maison, aucune dépendance ajoutée.** Le calcul lui-même tient en 90 lignes environ. Le vrai travail est l'horloge (voir plus bas), et une bibliothèque ne le ferait pas ; elle poserait en plus un problème de liaison, parce que chaque personnage est une copie de la figure chargée.

### Le point dur : le même résultat à chaque rendu

Une mèche à l'image N dépend de l'image N−1. Or le cache de clips raccorde des clips rendus à des moments différents. Règles retenues :

- **Remise à zéro obligatoire au début de chaque plan**, avec une mise en route de 24 images.
- 3 sous-pas fixes par image (à 1 sous-pas, le mouvement dépend du pas et saccade).
- Un petit cache par personnage : image déjà connue → réutilisée ; image suivante → un pas ; sinon → rejoué depuis le début du plan.
- Saut de plus de 0,5 m ou 60° en une image → remise à zéro (téléportation).

Les clips sont toujours rendus en plans entiers et dans l'ordre, y compris sur Modal : la version séquentielle est donc exacte pour les vidéos. L'éditeur (déplacement libre dans le temps) demande une tranche de plus.

### Ce que ça donne (prototype, ordre de grandeur)

| Situation | Mouvement des pointes de cheveux |
|---|---|
| Aujourd'hui | 0 |
| Personnage qui bouge | balayage de 11 à 105° selon le plan, écart de 6 à 27 cm |
| Personnage figé, sans vent | 0,3 à 0,5° : rien de visible |
| Personnage figé, avec un souffle d'air léger | 5,7 à 7,7° |

**Limite importante** : dans `nr8`, 8 paires plan × personnage sur 13 sont presque immobiles. Sur ces plans, les cheveux ne bougeront pas sans souffle d'air. Le corps figé reste le problème de fond (respiration, transfert de poids : tranche suivante du lot K).

## Tranches

| # | Contenu | Fichiers | Preuve |
|---|---|---|---|
| 1 | Lecture des chaînes dans le `.vrm` et calcul d'un pas (module pur) | nouveaux `src/vrm-springs.js`, `src/spring-step.js`, `test/verify-video-studio-p24.mjs` | tests sans navigateur : longueur des os conservée, mouvement qui s'amortit, pas de traversée d'une sphère ni d'une capsule |
| 2 | Horloge et branchement au dessin, exact pour les clips | nouveau `src/spring-clock.js` ; `src/scene-mesh-cache.js` (+2 lignes), `src/vroid-skin.jsx` (+10), `src/App.jsx:4550` (une propriété sur la ligne existante ; le fichier est à 2 lignes de son plafond), `bin/video-studio/render-clips.mjs` (version dans la clé du cache) | tests : même état quel que soit l'ordre d'accès, remise à zéro au début de plan ; **rendu local d'un plan court, à valider à l'œil** |
| 3 | Correction de la frange enfoncée dans le torse au repos | `src/vrm-springs.js` | rendu local avant / après |
| 4 | Éditeur : résultat exact en accès libre | nouveau `src/figure-drivers.js`, `src/character-playback.js` | test d'égalité avec le dessin |
| 5 | Mesure de l'amplitude par plan, écrite dans le journal | nouveau `bin/video-studio/spring-measure.mjs` | chiffres sur `nr8` |

Je propose de livrer 1, 2 et 3 ensemble, puis 4 et 5.

## Conséquences à connaître

- **Tous les clips déjà rendus seront refaits une fois** : la clé du cache change, sinon d'anciens clips sans cheveux seraient resservis.
- **Rendu distant (Modal)** : il rend depuis `dist/`. Il faudra reconstruire le Studio avant, sinon les clips distants sortiront sans cheveux. À vérifier dans le lot : un message clair si `dist/` est plus ancien que le code.
- Coût de rendu : négligeable en séquentiel (estimé à moins de 0,1 ms par personnage et par image).
- Non couverts par la tranche 4 : personnage piloté par IK ou portant un objet (aucun dans tes deux épisodes).

## Décision à prendre

**Souffle d'air sur un personnage immobile** :
- **Oui, léger et réglable par décor** (ma recommandation) : les cheveux vivent même quand le corps est figé. Risque : un souffle en intérieur peut sembler faux ; d'où le réglage par décor et une valeur faible.
- **Non** : les cheveux ne bougent que quand le personnage bouge, donc sur environ un tiers des plans de `nr8`.

## Vocabulaire

- **Chaîne souple (`VRMC_springBone`)** : suite d'os d'une mèche ou d'un pan de tissu, avec ses réglages de raideur, de poids et de frottement.
- **Sous-pas** : le calcul avance en plusieurs petites étapes par image, pour rester stable.
- **Clé du cache de clips** : empreinte qui dit si un clip déjà rendu peut être réutilisé.
- **Mise en route** : images calculées avant le début du plan pour que les cheveux soient déjà posés à la première image.

## Résultats des tranches 1 à 3 (2026-12-08)

**Fait** (sous-agent Opus, contrôlé par moi) : nouveaux `src/vrm-springs.js` (126 lignes), `src/spring-step.js` (161), `src/spring-clock.js` (94), `test/verify-video-studio-p24.mjs` ; modifiés `src/scene-mesh-cache.js`, `src/vroid-skin.jsx`, `src/App.jsx:4550` (une propriété sur la ligne existante), `bin/video-studio/render-clips.mjs` (`CLIP_RENDER_VERSION = 2` dans la clé du cache).

**Validation**
- Tests relancés par moi : `p24`, `verify-vroid-cast`, `p21`, `p2`, `p14`, `p22` → 6 verts.
- Mutations (sous-agent) : 18 sur 18 détectées.
- Cliquets (sous-agent) : `check-loc` 0 violation, `check-knip` 0 nouveau ; ESLint ciblé vert après correction d'une erreur qu'il avait ajoutée. **Cliquet ESLint complet : non relancé**, à faire quand les autres sous-agents auront rendu.
- **Rendu local** (Studio reconstruit, plans S7 et S2 de `nr8`, 245 images en 79 s) : vu par moi.
  - S2, image 22 : la mèche de côté pend à la verticale et s'écarte de la tête au lieu de la suivre en bloc. Pas d'explosion, pas de mèche qui traverse le visage.
  - S7 : cheveux courts, différence faible (quelques mèches de la frange). Les pans du manteau ne se distinguent pas à cette taille.
  - Aucun défaut visible sur les 7 images regardées. Le mouvement dans le temps reste à juger sur les clips, par Pulsy.
- Mesures du sous-agent (non refaites) : écart des pointes de 26 à 38 cm sur les plans en mouvement ; 126 à 141 µs par image et par personnage.

**Non fait**
- `springs: false` par épisode (environ 5 lignes dans `cast-skins.mjs`, `character-skin.js`, `scenes.js`, `App.jsx:4550`, `vroid-skin.jsx`).
- Tranches 4 (éditeur en accès libre : aujourd'hui les cheveux sont posés sans balancement quand on saute d'une image à l'autre) et 5 (mesure dans le journal).
- Souffle d'air : en attente de la décision de Pulsy.

**À surveiller**
- Rendu distant (Modal) : reconstruire `dist/` avant, sinon les clips sortent sans cheveux.
- `dist/` du poste est maintenant la version avec cheveux ; l'ancienne est gardée dans le dossier temporaire (`dist-avant`).

**Constat annexe, hors de ce lot** : sur le clip S2, le personnage se penche à près de 90° et sort du cadre à partir de l'image 40 sur 65. Transmis à l'audit des actions.

Images : `CozyClay-rendus/2026-12-08-nr8/` — `nr8-S2-tete-avant-apres.png`, `nr8-S2-quatre-images.png`, `nr8-S7-avant-haut-apres-bas.png`, `nr8-S7-avant-cheveux.mp4`, `nr8-S7-apres-cheveux.mp4`, `nr8-S2-apres-cheveux.mp4`.

## Suite du 2026-12-08 — souffle, correction tête penchée, geste brusque

- **Souffle d'air** : `lighting.wind` par décor (0 à 1), **0,3 par défaut** (choix de Pulsy sur les clips de S8), 0 pour un lieu clos. `springs: false` dans `episode.json` coupe toute la simulation. Commit `8ee804d3`.
- **Tête penchée, personnage figé** (cheveux décollés, oreille découverte) : corrigé, vu à l'image sur S8 de `nr8`. Commit `8ee804d3`.
- **Geste brusque — défaut encore ouvert.** Vu sur `ep-767` S6 refait (le personnage se jette sur le plan de travail en 3 images) : la coupe au bol part à l'horizontale puis paraît longue pendant quelques images.
  - Cause mesurée par le sous-agent : les chaînes de cheveux VRoid font 40 cm quelle que soit la coiffure, et le dernier os porte les sommets de la nuque très au-dessus de son articulation ; une rotation de 40° par os se cumule (40°, 55°, 65°).
  - Dans le code maintenant : deux bornes sur les cheveux, 40° par os et 2 m/s de vitesse de racine (`HAIR_BEND`, `HAIR_SPEED`, `src/vrm-springs.js`). Effet à l'image : faible, le défaut reste visible (`…/2026-12-08-actions-voie-normale/ep767-S6-cheveux-borne-v1-avant-haut-apres-bas.png`).
  - Second tour non retenu : une borne par rapport à la pose raide règle S6 (20 cm → 4 cm) mais déplace `nr8` S2 et S7 de 15 à 20 cm, plans validés par Pulsy. Code gardé hors dépôt : `CozyClay-rendus/2026-12-08-cheveux-tour2-non-retenu/`. Il faudrait le rendre sur S6, S2 et S7 et juger à l'œil.
  - En attendant : éviter les poses `fast` sur un personnage aux cheveux visibles, ou `springs: false` sur l'épisode.
- `CLIP_RENDER_VERSION = 3` : les clips rendus avant sont refaits une fois.
