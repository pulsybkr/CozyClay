# Premier rendu local — ce que montrent deux images de `nr8`

**Palier** P0 (constat, aucun code modifié). Date : 2026-12-08.
Constats confirmés à l'œil par Pulsy sur les deux images.

## Ce qui a été fait

- Studio construit en local : `npx vite build`, 21 s, dans `dist/` (ignoré par git).
- Deux images fixes de `nr8` rendues sur une copie hors du dépôt, par `renderEpisodeStills` : 82 s pour les deux, en 540 × 960.
- Images : `CozyClay-rendus/2026-12-08-nr8/` (`nr8-S2-chambre.png`, `nr8-S4-atelier.png`).
- Poste : Intel i5-8259U, 8 Go, Iris Plus 655. Suffisant pour des images fixes ; un plan animé complet reste à essayer.

## Constats et causes

| # | Constat | Plan | Cause dans le code | Établi ? |
|---|---|---|---|---|
| 1 | Ombres aux bords en escalier | S4 | `src/scene-lights.jsx:39` : carte d'ombre de 512 px pour une ampoule, 1024 pour un spot, 2048 pour le soleil ; filtre `PCFShadowMap` (`src/App.jsx:4441`). Trop peu de points pour la surface éclairée | oui pour les tailles ; quelle lampe produit l'escalier de S4 : non établi |
| 2 | Visage presque invisible (tête baissée, cheveux, col) | S2 | Le juge l'a vu : `turned_away`, confiance 0,52, « un problème » à 59 %. Mais `bin/video-studio/judge.mjs:19` ne note un plan qu'à partir de 65 % et ne le renvoie qu'à 80 % : S2 est passé sans une ligne | oui |
| 3 | Geste faux : la main devait se poser sur le carnet, elle est tendue dans le vide | S2 | Rien ne vérifie qu'une main touche l'objet nommé dans l'action | cause du geste lui-même non établie |
| 4 | Coude pincé « en papier de bonbon » | S4 | Torsion de l'avant-bras portée par une seule articulation (hypothèse, non vérifiée dans le code) | non |
| 5 | Chambre pauvre (un poster, une étagère) | S2 | Déjà connu : décor jugé « nu » à 97 % ; depuis le rattrapage, seuls les plans larges sont jugés et le décor a deux tours | — |

Ce qui va bien : image claire dans les deux décors, expression de rire lisible (S4), décor de l'atelier correct.

## Ce que je propose

| Lot | Contenu | Palier | Preuve |
|---|---|---|---|
| **Ombres** | Cartes d'ombre plus fines et bords adoucis, au rendu d'export d'abord | P1–P2 | rendu local avant / après de S4, à valider à l'œil |
| **Visage visible** | Contrôle géométrique, sans juge : pour chaque plan, l'angle entre le visage du personnage qui agit et la caméra, et l'inclinaison de la tête. Au-delà d'un seuil, le plan est renvoyé (« on ne voit pas son visage : baisse la caméra ou relève la tête »). Vaut par MCP (`video_check_shots`) et pour le réalisateur | P2 | test sur `nr8` : S2 doit être signalé, S4 non ; rendu local après correction |
| **Geste et coude** | À ranger dans le lot K (corps) : mains et contact avec les objets, torsion de l'avant-bras | P3 | à cadrer avec l'étude en cours |

Ordre conseillé : ombres et visage visible d'abord (petits, visibles sur chaque plan, vérifiables en local), puis cheveux et vêtements selon le résultat de l'étude.

## Vocabulaire

- **Carte d'ombre** : image que la lampe calcule pour savoir ce qui est à l'ombre ; plus elle est petite, plus les bords d'ombre sont crénelés.
- **Juge** : modèle d'image qui note chaque plan (lisibilité, type de problème).
- **Contrôle géométrique** : calcul fait à partir des positions 3D du projet, sans regarder l'image.

## Résultat — contrôle du visage visible (2026-12-08)

**Palier** P2 · **Fait** (sous-agent Opus, contrôlé par moi) : nouveaux `bin/video-studio/face-view.mjs`, `test/verify-video-studio-p25.mjs` ; modifiés `mcp/video-studio-check.mjs`, `bin/agent/video-check-tool.mjs`, `bin/video-studio/manual.mjs`, `plugins/cozyclay/skills/cozyclay-video/SKILL.md`. Non commité.

**Ce qu'il fait** : pour le personnage que nomme le champ `subject` du plan, il calcule, sans image ni juge, deux angles entre le visage et la caméra réellement jouée : le lacet (de face, de profil, de dos) et la tête baissée. Il mesure l'image du contrôle, puis le début, le milieu et la fin du plan. Il sort une phrase de correction dans `video_check_shots` (MCP et Studio), que le réalisateur renvoie à l'agent à l'étape de tournage.

**Sur `nr8`**

| Plan | Mesure | Verdict | À l'image |
|---|---|---|---|
| S2 | tête baissée 37° | signalé | visage caché : confirmé par Pulsy |
| S5 | de dos, 115° | signalé | vu de dos, visage invisible : vu par moi |
| S4 | lacet 24°, tête 1° (34° plus tard dans le plan) | non signalé | visage lisible à l'image contrôlée |
| S7, S9 | de face ou trois-quarts | non signalé | S7 vu par moi : de face |

**Validation** : 10 tests relancés par moi → 10 verts (`p25`, `p14`, `p17`, `p19`, `p6`, trois `verify-video-director*`, `mcp/verify-tool-annotations`, `verify-tool-handlers`). Mutations (sous-agent) : 20 sur 20. Cliquets (sous-agent) : 0 violation, 0 nouveau, ESLint 295 pour 298.

**Limites**
- Le seuil « tête baissée » (36°) est réglé sur un seul épisode, avec 2 à 3° de marge entre S2 (signalé) et S4 (non signalé). Il faudra le recaler sur d'autres épisodes vus à l'œil.
- Un col, une capuche ou des cheveux qui cachent un visage de face ne sont pas vus.
- Non mesurés : plans larges, plans de coupe, dos ou profil demandés par le plan, personnage sans prise.
- Il ne vérifie pas que la tête est dans le cadre (lot B de `audit-actions-2026-12-08.md`).
