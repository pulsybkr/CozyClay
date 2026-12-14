# API « YouTube Channel Analyzer » : fonctionnement et stats des chaînes (2026-12-14)

Lecture seule : seuls des appels GET ont été faits (page d'accueil, `/openapi.json`, routes `/api/tracking/*` et `/api/channels`). Aucune action lancée. Données brutes hors dépôt : `/private/tmp/claude-502/s/394124409802/scratchpad/api/`.

## 1. Ce qu'est l'outil

- Application FastAPI « YouTube Channel Analyzer » 0.1.0, exposée par un tunnel Cloudflare temporaire (`*.trycloudflare.com`), avec une interface web en Alpine.js (pages Accueil, Projets, Favoris, Suivi, Image Lab, Video Lab, docs Studio 3D).
- **252 routes** documentées (`/docs`, `/redoc`, `/openapi.json`). Les grandes familles :

| Famille | Routes | Rôle |
|---|---:|---|
| `/api/videos` | 55 | vidéos analysées, import, transcriptions, traductions |
| `/api/studio` (v1, v2) | 38 | projets de génération : manifeste, révisions, brouillon, contenu 3D (personnages, décors, scènes, plans, actions, narration), préparations, analyses narratives |
| `/api/scenes` | 35 | découpage en scènes |
| `/api/reproduction` | 29 | reproduction d'une vidéo source |
| `/api/tracking` | 27 | **suivi de tes chaînes et vidéos** (partie stats) |
| `/api/stickman` | 11 | variante stickman |
| `/api/pipeline/{video_id}` | 9 | chaîne de production : téléchargement → retrait des sous-titres → TTS → montage → upscale, ou `auto` |
| `/api/channels` | 9 | chaînes analysées (sources), ajout manuel, rafraîchissement |
| `/api/flow`, `/api/flow-agent` | 5 | statut, modèles, crédits (Google Flow) |
| TTS, voix, Vertex, Ollama, logs, jobs | ~10 | services annexes |

- Catalogue de modèles injecté dans la page (`window.LLM_CATALOG`) : Gemini 4 via Antigravity (`agy/…`), GPT-6.x via Codex.

**Le flux de travail, déduit des routes** : une chaîne ou une vidéo source est analysée (`/api/channels/analyze`, `/api/videos/import`). Ensuite, soit la vidéo est reproduite (`/api/reproduction`, `/api/pipeline` : téléchargement, retrait des sous-titres, TTS, montage, upscale), soit un projet Studio est préparé (scènes, narration, contenu 3D lu par l'agent). La vidéo publiée est enfin suivie par `/api/tracking` et rattachée à sa source.

## 2. La partie stats (`/api/tracking`)

### Fonctionnement

- **Collecte** : `yt-dlp` en sous-processus, métadonnées publiques uniquement, pour YouTube et TikTok. Les adaptateurs officiels (YouTube Data API v3, YouTube Analytics, TikTok API) sont des **stubs non implémentés**.
- **Métriques disponibles** : vues, likes, commentaires. Toujours vides : partages (YouTube), CTR, impressions, durée moyenne de visionnage, temps de visionnage. Ces métriques exigent l'OAuth propriétaire de la chaîne (YouTube Analytics API).
- **Abonnés** : relevés une fois par 24 h ; vides pour TikTok (`subscriber_count: null`).
- **Cadence des relevés** selon l'âge de la vidéo depuis sa publication : toutes les 15 min entre 0 et 2 h, toutes les 30 min entre 2 et 3 h, toutes les heures entre 3 et 24 h, toutes les 2 h entre 24 et 48 h, puis de plus en plus espacé (jusqu'à mensuel). Gigue de 10 %. Découverte des nouvelles vidéos toutes les 24 h.
- **Worker** : 1 worker, 2 jobs en parallèle, scrutation toutes les 3 s. 50 297 jobs réussis, 42 en échec.
- **Courbes** : `/channels/{id}/curves` et `/videos/{id}/curves` (abonnés et métriques dans le temps, avec les corrections négatives signalées).
- **Lien source** : chaque vidéo suivie peut être rattachée à la vidéo d'origine qu'elle reproduit (`source_video`, `/analytics/sources`) : 24 vidéos liées à 20 sources sur 311.

### Les 4 chaînes suivies (relevé du 14/12/2026)

Je ne sais pas lesquelles sont à toi : toutes sont listées.

| Chaîne | Plateforme | Vidéos | Abonnés | Vues totales | Médiane | Meilleure | Médiane des 10 dernières / avant |
|---|---|---:|---:|---:|---:|---:|---|
| @azylouis_ | TikTok | 103 | — | 792 497 | 809 | 428 900 | 318 / 821 |
| @khachelby_art | YouTube | 179 (146 shorts) | 1 890 | 1 112 077 | 1 603 | 161 012 | 499 / 1 808 |
| @MayaTonAmie | YouTube | 23 | 61 | 23 283 | 1 175 | 1 900 | 877 / 1 200 |
| @lenversdudetail | TikTok | 6 | — | 3 017 | 633 | 654 | (6 vidéos, du 27/11 au 12/12) |

Observations :
- **Les gros succès sont concentrés sur une semaine** (22 au 25 novembre) : 428 900, 123 200 et 95 000 vues sur @azylouis_ ; 161 012, 114 000, 52 301 et 43 403 vues sur @khachelby_art. Trois des quatre meilleures vidéos de @azylouis_ sont des reproductions liées à une source.
- **Les 10 dernières vidéos font nettement moins que la médiane d'avant**, sur trois chaînes : de 821 à 318 vues, de 1 808 à 499, de 1 200 à 877. Les vidéos les plus récentes ont eu moins de temps pour monter : à revérifier dans quelques jours.
- **@lenversdudetail** publie des épisodes faits avec CozyClay (« Son ex embauche son copain… puis une montre disparaît », c'est dd8f2vzcu3q ; « Elle bouche les toilettes… »). Les 6 vidéos plafonnent toutes entre 630 et 654 vues : un plafond aussi régulier ressemble à la première vague de diffusion de TikTok, sans relance.

## 3. Points d'attention

1. **L'API est ouverte sans authentification** sur une URL publique. Tous les GET ont répondu sans jeton ; les routes d'écriture (`DELETE /api/channels/{id}`, `POST …/pipeline/…/auto`, `/api/logs/clear`, jobs) ont probablement le même accès (non testé, volontairement). Quiconque a le lien peut lire tes données et lancer ou supprimer des choses. Pistes : un jeton (en-tête) ou Cloudflare Access devant le tunnel, ou au minimum ne pas partager le lien.
2. **Les métriques qui disent pourquoi une vidéo marche ou non manquent** : rétention, durée moyenne de visionnage, CTR. Elles demandent l'OAuth YouTube Analytics (stub prévu) ; côté TikTok, rien n'est possible sans l'API officielle.
3. **Abonnés TikTok absents** : la courbe d'abonnés n'existe que pour YouTube.
4. **2 vidéos indisponibles** sur @khachelby_art et 2 sur @lenversdudetail (`enrichment_partial`).
