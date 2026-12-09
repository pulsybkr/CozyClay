# Synthèse des audits et du lot en parallèle — 2026-12-09

## Audits (lecture seule, aucun code modifié)

| Audit | Rapport | Statut |
|---|---|---|
| Décors trop grands / vides | `audit-decors-2026-12-09.md` | complet (relancé sur Opus après arrêt) ; essai « murs resserrés » sans résultat |
| Présence trop tôt / trop tard | `audit-presence-2026-12-09.md` | écourté ; 3 épisodes sur 4 mesurés |
| Couleurs fades | `audit-couleurs-2026-12-09.md` | écourté à 6 rendus sur 8 |
| Pieds dans le sol | `audit-pieds-2026-12-09.md` | écourté ; aucune image du défaut |

### Décors
- Constat : grands intérieurs 0,36 objet/m² (11 % du sol meublé) contre 1,25 pour les petits ; même nombre d'objets → dilution. Couloir aux casiers vu à 74 % mais peu meublé ; couloir de course jamais vu sur la moitié.
- Causes : taille fixée avant les caméras + consigne « aucun vide » qui recule les murs ; richesse = compte fixe (15), pas une densité ; contrôle « trop grand » jamais déclenché en intérieur, absent du MCP.
- Corrections : consigne de taille d'après le plan le plus large ; densité minimale (« resserre d'abord ») ; éléments en hauteur et traces de vie.
- Manque : gain d'un resserrage non mesuré ; aucun rendu.

### Présence
- Causes : présence par décor seulement ; personnages sans hide/show, revenus à leur place à chaque plan ; masquage d'objet non reporté au plan suivant (effet S18 visible sur S19).
- Cas : ep-77 S03, S20, S22 ; h99 S1, S3, S42 ; 0jjs S1 (le père avant S8).
- Corrections : contrôle géométrique dans video_check_shots ; report de `vis` + effets pilotés par le plan ; liste `present` par plan (décision produit : forme, garer ou masquer).
- Manque : 7708 non mesuré ; relance après correction de l'occultation non lue.

### Couleurs
- Causes : palette presque blanche (consigne du manuel) ; lumière d'intérieur sans clé ni ombre ; lumière teintée qui grise le beige. Rendu, sRGB, tone mapping hors de cause.
- Corrections : palette colorée + contrôle « image fade » ; clé et ombre de contact en intérieur ; étalonnage de base au master + BT.709.
- Manque : aucune variante réussie ; occlusion, extérieurs, GPU, GLB non vérifiés.

### Pieds
- Non corrigé. Causes : sol au-dessus de y=0 (7708 : 5-7 cm dans le sol) ; proportions VRM sans recalage (assis −3 à −5 cm, à genoux +5 cm) ; plans calculés sur un ancien décor (Katie +15 cm).
- Corrections : contrôle pied/sol ; hauteur du sol annoncée/recalée par video_dress_set ; plans périmés signalés ; IK des jambes.
- Manque : aucune image ; glissement en marche non mesuré.

## Lot en parallèle : objet porté dès l'image 0
- `12161ce3` : un carry à l'image 0 prend sa prise sur la pose de l'image 0 (avant : bras au repos, objet à 20 cm des mains).
- Preuve : test verify-carry-first-frame (dérive 490 mm → 0 mm, mutation rouge) ; 69 plans réels inchangés (aucun carry : preuve faible).
- Manque : cas réel de la pile de Lina non rejoué ; mains à f0 et f1 diffèrent de ~6 cm.

## État
11 commits locaux sur feat/video-studio, non poussés. Suite complète et lint complet non lancés (p3, p6 : Pillow absent).
