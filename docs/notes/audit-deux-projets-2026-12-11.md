# Audit — deux nouveaux projets (2026-12-11)

Source : `episodes/CozyClay-deux-projets.zip`, extrait dans `episodes/dd8f2vzcu3q` et `episodes/speed-pari` (médias et journaux compris). Code de référence : `feat/video-studio` à `35ea36d4`.

| Projet | Client | Date | Plans | Durée vidéo | Temps total | Appels | Échecs |
|---|---|---|---:|---:|---:|---:|---:|
| `dd8f2vzcu3q` « Mon ex piège mon copain » | Antigravity | 11 déc., 08:39 → 10:27 | 22 | 48 s | **108 min** | 171 | 13 |
| `speed-pari` « IShowSpeed pensait que ce pari… » | `mc` (client de test, une session MCP par appel, dossier `~/cozyclay-vrai-test`) | 10 déc., 21:43 → 22:30 | 13 | 22 s | 47 min | 116 | 19 |

`speed-pari` est l'essai réel fait par l'agent de code pendant l'étape 2 : le code changeait pendant l'essai (3 versions Modal successives). `dd8f2vzcu3q` est le premier vrai épisode fait avec le nouveau système.

## 1. Ce qui a servi et ce que ça a changé

| Nouveauté | Utilisée ? | Effet constaté | Preuve |
|---|---|---|---|
| Images fixes sur Modal GPU (`stills`) | oui, les 2 | 22/22 et 13/13 images en `modal-T4` | `out/stills/manifest.json` |
| Rendu des clips sur Modal GPU (`render_share`) | oui, les 2 | 22/22 et 13/13 clips en `modal-T4` | `out/clips/manifest.json`, phases du journal |
| Montage final sur Modal (`master`) | oui, les 2 | MP4 1080×1920, −14,0 LUFS, crête −1,5 dBTP | `out/report.json` |
| Animation sur Modal (`animate`) | oui, très probablement (voie MCP : `remote: remoteRender()`) | lente : ~50 s par plan (défaut 3) | `mcp/video-studio-motion.mjs:87` ; le journal ne gardait pas le fournisseur |
| Version périmée → message clair (déploiement manuel) | oui, speed-pari | le message marche ; l'agent a réessayé 13 fois en 7 min au lieu d'attendre | journal speed-pari 22:22 → 22:30 |
| Journal complet (lot A) | oui | dd8f2 : appels MCP, phases du rendu, notes de l'agent, session : rien ne manque | `log/journal.jsonl` |
| Refus « petit objet », message sans « To sit on it » (lot A) | oui | 0 « To sit on it » ; refus : 25 % des animations (10/40), contre ~33 % avant. Les 10 refus de dd8f2 sont 4 erreurs réelles (fauteuil absent ×4, main à 257 mm, corps à 103 mm dans le bureau ×3, guitare dans la tête) | journal |
| Mixcheck qui dit quoi corriger (lot C) | oui, dd8f2 | premier mixcheck en échec avec gains proposés, l'agent corrige, le second passe | journal 10:04 → 10:05 |
| Lampes ponctuelles sans ombre (lots 1-8, lot C) | oui | 0 lampe ponctuelle avec ombre (8 et 2), spots avec ombre | `project.cclayproject` |
| Couleurs (lots couleurs) | oui | dd8f2 : murs francs, aucun plan sombre ni fade. speed-pari : 3 plans fades signalés au montage (S4, S7, S9), non corrigés | `report.json` (`finalLuma`, `colorWarning`) |
| Contrôles de lisibilité (`video_check_shots`) | oui | signalent les bons problèmes, mais des plans partent au rendu sans correction : dd8f2 S9, S17, S20 ; speed-pari S6 (de dos), S8 (tête baissée), S12 | `out/checks/*.json` |
| Écrans et écrits (`screen`, `paper`), styles reconnaissables, marques (lot B) | **non** | aucun calque `screen` ni `paper` dans les 2 projets (seulement `tag`, `toast`, `chip`, `dial`) | `timeline.json` |
| Temps de lecture minimal (lot B) | sans objet | il ne vise que `screen` et `paper` | — |
| Plusieurs sessions MCP sur un même port live | sans objet | un seul projet à la fois | — |

## 2. Défauts trouvés

### Haute

1. **Le montage sur Modal croit que le mixage n'a jamais été contrôlé.** `collectMasterInputs` (`bin/video-studio/modal-master.mjs:28-42`) n'envoie pas `out/mixcheck.json`. Sur Modal, `mixStatus` (`master.mjs:92-93`) répond donc toujours « missing ». Dans dd8f2, le mixcheck était au vert (10:05), et pourtant `report.json` porte « video_mixcheck n'a jamais été lancé ». Même si on envoyait le fichier, la comparaison des dates de modification (`master.mjs:96`) risque de le dire périmé après la copie. Introduit par l'étape 2 (`99ecc329`).
2. **Une machine GPU gardée chaude peut rendre la réponse d'un autre appel.** Dans dd8f2, l'appel de 10:13 (S2, S11, S12, S13, S14) a échoué sur une commande ffmpeg qui écrivait **S3**, dans le dossier temporaire d'un autre travail. S3 faisait partie de l'appel interrompu à 10:09 (délai du client dépassé). `_GpuChromeWorker._request` (`modal_app.py:205-218`) écrit une demande au démon Chrome, puis lit **la ligne suivante**, sans identifiant de demande. Si un appel est annulé pendant que le démon travaille, sa réponse tardive est lue par l'appel suivant. C'est l'hypothèse la plus cohérente avec le message ; elle n'est pas reproduite.
3. **L'animation sur Modal est lente : ~50 s par plan** (rectifié le 2026-12-11). Ma première lecture disait que l'animation restait en local, à cause de `motion-shots.mjs:223`. C'est faux pour la voie MCP : `mcp/video-studio-motion.mjs:87` passe `remote: remoteRender()`, donc Modal par défaut, et les images fixes de cet épisode sont bien parties sur Modal (pas de `COZYCLAY_RENDER=local`). L'animation de dd8f2 a donc très probablement tourné sur Modal CPU : environ 50 s par réussite (**28 min**), 15 à 19 s par refus (sans planches), loin des 2,6 s à chaud annoncés par le rapport de l'étape 2 (mesure faite sur une petite scène). Pistes : la fonction `animate` ne demande aucun CPU (`modal_app.py:325`, valeur par défaut de Modal, très faible), alors que les planches sont dessinées par un rasteriseur en Node pur (`src/lowvis/pi/render.mjs`) ; chaque appel envoie aussi la figure et les formes. Le journal ne gardait pas `provider` ni `warm` : corrigé, le prochain épisode dira où et en combien de temps chaque appel a tourné. La ligne 223 a été alignée quand même (même défaut que les autres outils pour les appelants directs).

### Moyenne

4. **Le délai du client coupe le rendu et fait perdre le parallélisme Modal.** Antigravity coupe un appel à environ 180 s (« context deadline exceeded »). Le premier `video_render_clips` complet a été tué. L'agent a ensuite rendu par petits lots, l'un après l'autre (6 appels de 98 à 172 s, **16 min** au total), alors que Modal pouvait rendre sur 3 GPU en parallèle (estimation : 5 à 6 min). Piste : rendu lancé en tâche de fond et un outil de suivi, ou des notifications de progression si le client les accepte.
5. **L'agent boucle sur « version périmée ».** speed-pari : 13 appels `video_master` refusés en 7 min. Le message ne dit pas qu'il faut attendre l'humain. Ici la cause était le code modifié pendant l'essai ; en usage normal, un `git pull` qui touche le code de rendu produira le même blocage. Piste : message « ne réessaie pas, demande à l'humain de lancer `node tools/modal-deploy.mjs` ».
6. **Le journal ne dit pas où chaque outil a tourné.** `summarizeResult` (`journal.mjs:161`) garde `engine`, mais pas `provider`, `warm` ni `totalS`. Pour les images fixes et l'animation, on ne peut pas savoir depuis le journal si l'appel est parti sur Modal, ni s'il était à froid ou à chaud. Seuls les manifestes le disent, et l'animation n'en a pas.
7. **Variété des plans faible dans dd8f2.** 19 plans sur 22 sont centrés sur des personnages (MCU 9, MS 7, CU 3, ECU 1), avec seulement 2 plans larges, 1 B-roll et 2 inserts. Le décor « couloir » n'a aucun plan large : le contrôle le dit (« décor non jugé »), mais rien ne bloque. speed-pari est plus varié (6 plans larges, 2 B-roll).

### Faible

8. **Cadran `dial` de speed-pari.** Le compte à rebours « 0 → 45 jours » s'affiche « 0:41 » à l'image, comme une minuterie, sans le suffixe « jours ». À vérifier dans le rendu du calque `dial`.
9. **Vues non normalisées.** dd8f2 mélange `front34L` et `front three-quarter left` (7 plans), `front34R` et `front three-quarter right` : à vérifier si le cadrage les traite pareil.
10. Insert de la montre (dd8f2 S20) : objet posé de travers sur une surface à motif, lisible mais étrange. À l'œil.

## 3. Où part le temps (dd8f2, 108 min)

| Poste | Minutes | Où | Remarque |
|---|---:|---|---|
| `video_animate_shot` | 27,9 | Modal CPU, très probablement (défaut 3) | 40 appels, ~50 s par réussite |
| `video_render_clips` | 16,3 | Modal GPU | 6 lots l'un après l'autre (défaut 4), plus un appel tué à 180 s |
| `video_stills` | 12,3 | Modal GPU | 9 appels ; 168 s le premier (à froid, 22 plans), puis 44 à 123 s |
| `video_frame_shot` | 12,1 | local | 38 appels à 19 s |
| `video_check_shots`, `video_shot_scene`, `video_dress_set`, `video_cast` | 11,3 | local | — |
| `video_master` | 2,1 | Modal CPU | un seul appel, réussi |
| Entre les appels (réflexion de l'agent) | 24,3 | — | 23 % du total |

Comparaison par plan : ujwhn9ajzkk 2,8 min/plan, xnlyioidv-e 4,2, speed-pari 3,6, dd8f2 4,9. dd8f2 n'est pas plus rapide : la machine d'Antigravity est lente sur tout ce qui reste local, et les défauts 3 et 4 annulent une bonne partie du gain de Modal.

## 4. Pistes, par gain attendu

1. Animation sur Modal plus rapide (défaut 3) : donner du CPU à `animate` et mesurer avec le journal complété ; jusqu'à ~25 min de moins sur un épisode comme dd8f2 si on approche le temps chaud annoncé.
2. Rendu en tâche de fond plus un outil de suivi (défaut 4) : ~10 min de moins, et plus d'appels tués par le client.
3. Corriger le démon GPU (défaut 2) : identifiant par demande, ou redémarrage du démon après un appel annulé.
4. Envoyer `mixcheck.json` au montage Modal et juger l'état sans les dates de copie (défaut 1).
5. Journal : garder `provider`, `warm` et `totalS` (défaut 6).
6. Message « version périmée » qui demande d'attendre l'humain (défaut 5).
7. À décider : faut-il bloquer le rendu quand `video_check_shots` laisse des corrections ouvertes, ou quand un décor n'a aucun plan large (défaut 7) ?

## 5. À regarder à l'œil

Planches tirées des vidéos finales (hors dépôt) :
- `/private/tmp/claude-502/s/394124409802/scratchpad/planche-dd8f2vzcu3q.jpg`
- `/private/tmp/claude-502/s/394124409802/scratchpad/planche-speed-pari.jpg`

Ce que j'y vois : décors de dd8f2 riches et colorés, visages lisibles, calques en haut. Restent des bras tendus raides sur plusieurs plans, une lampe qui masque un personnage au premier plan, un personnage de dos et une main géante au premier plan. Les images de la planche sont prises à intervalles réguliers : elles ne correspondent pas une à une aux numéros de plans. speed-pari a des décors plus pauvres (grands aplats) et le cadran « 0:41 ». À confirmer en regardant les deux MP4 : `episodes/dd8f2vzcu3q/out/dd8f2vzcu3q-final.mp4` et `episodes/speed-pari/out/speed-pari-final.mp4`.

## Validation

- Minutage : `bin/video-studio/timing.mjs` sur les deux journaux (chiffres des sections 1 et 3).
- Moteur des images fixes et des clips : manifestes `out/stills` et `out/clips` (`provider: modal-T4`).
- Défauts 1, 3 et 6 : lus dans le code (lignes citées). Défaut 2 : déduit du message d'erreur et du code, non reproduit.
- Non vérifié : appels Modal réels, reproduction du défaut 2, rendu du calque `dial`.
