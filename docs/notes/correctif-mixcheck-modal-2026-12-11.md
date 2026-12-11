# Correctif défaut 1 : video_mixcheck perdu sur Modal (2026-12-11)

Palier P2 (côté master, deux couches). Pas de commit.

## Fait
- `modal-master.mjs` (collectMasterInputs) : envoie `out/mixcheck.json`. Le conteneur copie tout le dossier d'envoi (`_stage_master_episode`, `copytree`), donc rien à changer dans `modal_app.py` ni `modal-master-job.mjs` (lus, non modifiés).
- Nouveau `mix-fingerprint.mjs` : empreinte (taille + sha256 court) de voice/sfx/music, et comparaison.
- `mixcheck.mjs` : écrit `stemFingerprints` dans `out/mixcheck.json`.
- `master.mjs` (mixStatus) : si le rapport porte des empreintes, « périmé » = empreintes différentes (dates ignorées) ; sinon repli sur les dates (anciens fichiers). Messages inchangés.
- Point 3 (calculer l'état en local et l'envoyer) : non retenu. Le rapport + empreintes voyagent déjà, le conteneur recalcule sur les copies : une seule source de vérité, aucun champ de plus dans le contrat du pont, aucun changement Python.

## Fichiers
bin/video-studio/modal-master.mjs, mixcheck.mjs, master.mjs, mix-fingerprint.mjs (nouveau), test/verify-video-studio-p74.mjs (nouveau).

## Résultats
- p74 : ok (envoi de mixcheck.json ; copie à dates futures mais même contenu = ok ; sfx remixé = stale -> « date d'avant le dernier mixage » ; ancien rapport sans empreinte = dates ; échec = state failed + « sfx : S3 à 2,4 s »).
- Mutation (retrait de la ligne mixcheck.json de collectMasterInputs) : p74 échoue (`mixcheck.json is uploaded to Modal`). Fichier restauré.
- p63, p68, p10, smoke : verts (COZYCLAY_RENDER=local, MODAL_SERVER_URL=http://127.0.0.1:9).
- check-loc : 0 violation (69 = baseline). ESLint ciblé 5 fichiers : 0. check-knip : mon export inutile retiré ; reste 1 nouveau `jobs.mjs#readJobs`, d'un autre agent.

## Non vérifié
- p71, p6, p4, p5 : échec d'environnement (python3 sans numpy/Pillow), p11 : ffmpeg sans libass. Pas relancés sur main ; causes sans lien avec ce changement (poste, cf. mémoire). Le chemin mixcheck réel (python) n'a donc pas tourné ici : p74 écrit les empreintes via la même fonction, pas via runEpisodeMixcheck.
- Pas d'appel Modal réel. Les épisodes existants (sans empreinte) restent jugés par dates jusqu'au prochain video_mixcheck.

## Commit proposé
fix(video-studio): upload mixcheck.json to the Modal master and judge mix freshness by stem fingerprints, not file dates

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
