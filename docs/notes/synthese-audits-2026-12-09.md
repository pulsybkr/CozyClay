# Synthèse des audits et ordre de codage — 2026-12-09

Les quatre audits sont complets (aucun code modifié). Détail dans chaque rapport `docs/notes/audit-*-2026-12-09.md`, images dans `CozyClay-rendus/2026-12-09-audit-*/` (hors dépôt).

## Résultats

### Couleurs (`audit-couleurs-2026-12-09.md`)
- Panne : une `point-light` à `shadow: true` n'éclaire rien en pièce (image identique à lampe éteinte). La consigne (`manual.mjs:13`, `director-light.mjs:9`) la demande : 89 lampes sur 174, 14 épisodes sur 21. Un `spot-light` à ombre marche.
- Autres causes : palette presque blanche (consigne), lumière d'ambiance teintée.
- Variante réussie, faisable par MCP aujourd'hui : S3 C\* 19,5 → 26,3 (31,2 étalonné), part neutre 38 % → 8 % ; S18 C\* 18,6 → 32,5, 26 % → 7 % ; rue S32 C\* 9,6 → 17,5, 72 % → 15 %.
- Reste : ombres ponctuelles sur le rendu GPU distant, étalonnage par le vrai master, avis de Pulsy à l'œil.

### Décors (`audit-decors-2026-12-09.md`)
- Grands intérieurs 0,36 objet/m² contre 1,25 pour les petits, à nombre d'objets égal.
- Causes : taille fixée avant les caméras + « aucun vide » qui recule les murs ; richesse = compte fixe (15) ; contrôle « trop grand » jamais déclenché en intérieur, absent du MCP.
- Couloir resserré : 73 → 41 m², 0,49 → 0,89 objet/m², plans presque vides 23 % → 6 % du temps. À l'œil : un peu mieux, pas transformé (sol beige en aplat). Seuil 0,4/m² trop bas.

### Présence (`audit-presence-2026-12-09.md`)
- 26 cas sur 4 épisodes (ep-77 8, h99 11, 0jjs 4, 7708 3) ; 3 vérifiés à la main, tous réels ; faux positifs 8 % (jusqu'à 23 % avec les plans d'établissement).
- Causes : présence par décor ; personnages non masquables ; `vis` non reporté au plan suivant.
- Recommandation (choix de Pulsy) : `present` par plan ; garer hors décor d'abord, piste `vis` ensuite.

### Pieds (`audit-pieds-2026-12-09.md`)
- Causes : sol au-dessus de y=0 (7708 : 5-7 cm, image) ; proportions VRM (assis −3 à −5 cm, image ; à genoux +5 cm, mesure seule) ; plans calculés sur un ancien décor (+15 cm).
- Glissement en marche : 15-18 cm par pas, sans ajout de la figure (roulé du pied non séparé).

## Ordre de codage recommandé

Classement par gain visible et coût. Durées = estimation en sessions de travail avec sous-agents, hors attente de rendu.

| # | Lot | Gain | Coût | Palier | Décision Pulsy |
|---|---|---|---|---|---|
| 1 | Couleurs A : lampes et palette | **le plus fort** : toutes les images d'intérieur, 14 épisodes sur 21 | court : ~½ session | P1-P2 | validation à l'œil des planches |
| 2 | Décors A : taille d'après les plans + densité | fort sur les grands décors | court : ~½ à 1 session | P1-P2 | non |
| 3 | Présence A : contrôle (note) + report de `vis` | fort pour l'histoire, sur 3 épisodes sur 4 | moyen : ~1 session | P2 | non |
| 4 | Pieds A : hauteur du sol + contrôle pied/sol + plans périmés | moyen (cas 7708, tapis h99) | court : ~½ session | P1-P2 | non |
| 5 | Présence B : `present` par plan + garer | fort | moyen à long : 1-2 sessions | P2 | **oui : forme du champ, garer ou masquer** |
| 6 | Couleurs B : contrôle « image fade » + étalonnage de base + BT.709 + occlusion | moyen | moyen : ~1 session | P2 | non |
| 7 | Pieds B : recalage des jambes VRM (assis, à genoux) | moyen, quelques cm | long : 2+ sessions | P2-P3 | non |

### 1. Couleurs A (à faire en premier)
- Contenu : la consigne cesse de demander des `point-light` à ombre ; clé = `spot-light` à ombre côté fenêtre ; lampes ponctuelles sans ombre ; palette à teintes distinctes (saturation 0,25-0,50) ; ambiance plus neutre. Refus ou correction automatique d'une `point-light` à ombre en intérieur, côté MCP.
- Fichiers : `bin/video-studio/manual.mjs`, `bin/video-studio/director-light.mjs`, consigne MCP (`mcp/`, SKILL), éventuellement `src/scene-lights.jsx` (convertir l'ombre ponctuelle).
- Preuve : test p42 (consigne + refus) ; rendu avant/après d'un plan S3 et S18 avec les mesures C\* et part neutre de l'audit.
- Risque : la panne pourrait ne pas exister sur le rendu GPU distant ; à vérifier sur un rendu, la consigne reste juste dans les deux cas.

### 2. Décors A
- Contenu : consigne de taille calculée sur le plan le plus large (Studio + manuel MCP) ; densité minimale ~0,8 objet/m² vu dans `assessSet`, message « resserre d'abord, meuble ensuite » ; seuil `room-bounds.mjs` corrigé et exposé au MCP.
- Fichiers : `bin/video-studio/manual.mjs`, `director-messages.mjs`, `set-quality.mjs`, `room-bounds.mjs`, `dress-set.mjs`.
- Preuve : p43 ; mesure sur les 29 décors (couloir A doit sonner, B non).
- Risque : ne doit pas interdire le plan large ni pousser vers des plans tous centrés.

### 3. Présence A
- Contenu : note de présence dans `video_check_shots` (prototype de l'audit, appariement des noms corrigé, plans d'établissement exemptés) ; report de `vis` d'un plan au suivant dans la couture.
- Fichiers : `bin/video-studio/motion-objects.mjs`, outils check (`mcp/video-studio-check.mjs`, `bin/agent/video-check-tool.mjs`), nouveau module de contrôle.
- Preuve : p44 ; les 26 cas réels, faux positifs mesurés.

### 4. Pieds A
- Contenu : `video_dress_set` annonce la hauteur du sol et recale une dalle > 1 cm ; contrôle pied/sol dans `video_check_shots` ; signal des plans compilés sur un décor modifié.
- Fichiers : `bin/video-studio/dress-set.mjs`, `motion-shots.mjs`, `src/lowvis/studio/scene.js` (hauteur du sol), outils check.
- Preuve : p45 ; 7708 S35 et h99 tapis avant/après.

### Pourquoi cet ordre
- Couleurs A d'abord : le changement le plus visible, sur presque toutes les images, pour le coût le plus faible ; c'est surtout de la consigne, et la variante est déjà prouvée par rendu.
- Décors A ensuite : il profite des couleurs (le sol en aplat est le défaut qui reste après resserrage).
- Présence A avant B : le contrôle et le report de `vis` ne dépendent d'aucun choix produit ; B attend la décision de Pulsy.
- Pieds A est court ; Pieds B (IK des jambes) est le plus long pour un gain de quelques centimètres : en dernier.
- Total des lots A (1-4) : environ 3 sessions.

## Lot livré en parallèle : objet porté dès l'image 0
- `12161ce3` : un carry à l'image 0 prend sa prise sur la pose de l'image 0 (dérive 490 mm → 0 mm, mutation rouge). Cas réel de la pile de Lina non rejoué.

## État
Branche `feat/video-studio`. Suite complète et lint complet non lancés (p3, p6 : Pillow absent).
