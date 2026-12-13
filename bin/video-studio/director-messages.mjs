import { directionLine } from "./cinematic.mjs";
// The director's messages: one focused request per Studio agent turn, written the way the user's own reference sessions
// were (build one set, then animate and frame it, then review), with the episode's facts filled in. director.mjs
// decides which one goes next; these only write the words. Each message stands alone: a set's steps start a new
// conversation, so nothing may rely on what an earlier turn said.
import { MIN_SET_DENSITY, MIN_SET_OBJECTS } from "./set-quality.mjs";
import { FACES } from "./cast-skins.mjs";
import { longFinishNote, longPlanRules, longScriptRequest } from "./director-long.mjs";
import { BROLL_PLAN, BROLL_REVIEW, brollCameras, EXTERIOR_PLAN, interiorOnly, NO_MOTION, shellGuide } from "./director-kinds.mjs";
import { isCharacterShot, shotWhat } from "./shot-kind.mjs";
import { lightGuide } from "./director-light.mjs";
import { PROPS_FIRST } from "./director-props.mjs";
import { cameraMovesMessage, effectsMessage, fxDirection } from "./video-cues.mjs";

const sec = (frames) => (frames / 24).toFixed(1).replace(".", ",");
const quote = (text) => (text ? ` « ${text} »` : "");
const header = (label) => `[Réalisateur · ${label}]`;
// The tools that rewrite the episode file and reopen it in the Studio: inside a step they replace the open document
// under the agent's feet (every later command answers STALE_SCENE).
// What the motion engine does reliably and what made every motion of a measured episode fail or come back simplified.
const GESTURES = "Le moteur d'animation sait faire : marcher vers un point, se tourner, regarder quelqu'un ou quelque chose, s'asseoir sur un siège du décor (nommé) et se relever, poser la main sur un objet, saluer, montrer de la main ouverte, pointer du doigt (hand: open, relaxed, fist, point), prendre un objet rigide posé à portée, le tenir, le porter en marchant, le poser, le tendre à quelqu'un, le lancer (launch), basculer un objet (tip : porte, gobelet, couvercle), attacher un objet au corps (ride : badge, numéro), cacher ou montrer un objet (hide / show), poser la main sur l'épaule d'un autre ({ joint, of }), et faire un pas automatique sur sol libre vers un objet trop loin. La main a quatre poses : relâchée, ouverte, en poing (sur ce qu'elle tient) ou l'index tendu (pointer). Il ne sait pas : un geste fin des doigts (taper, pincer, feuilleter), traverser un meuble, plier ou déplier un tissu, manipuler un objet collé à un autre (biscuits dans un bol), deux manipulations d'objets dans le même plan.";
// Where a character stands for its action and when the action reads: what the build and shoot turns ask of each action shot.
const REACH = "à portée de bras de l'objet de son action (moins de 0,5 m entre l'épaule et l'objet), visage et main qui agit tournés vers la caméra du plan ; si un meuble occupe cette place (la chaise devant le bureau), déplace-le ou assieds le personnage dessus";
const KEY_MOMENT = "Vise l'objet par son nom dans le décor (la cible posée sur l'objet), jamais un point pris par rapport au corps. Le moment clé (main sur l'objet, objet en main, assis) arrive dans le premier tiers du plan, puis tient jusqu'à la fin. Ne compense jamais une distance par une flexion du buste : rapproche le personnage.";
const bibleLine = (bible) => (bible ? `\nBible de l'épisode (à respecter : apparence des personnages, style, palette) : ${bible}\n` : "\n");
const KEEP_STUDIO = "N'utilise pas video_dress_set, video_sync_scene ni video_animate_shot : tout se fait dans le Studio ouvert. Si une commande répond STALE_SCENE ou STALE_TARGET, arrête-toi et dis-le, sans chercher à rouvrir le projet.";
// A shot's planned move is made with camera keys: a rail of two close marks (laid to hold a camera or creep slowly) stays
// still on screen, and the render's move restore (move-restore.mjs) can only guess what it should have been.
const PLANNED_MOVES = "   Le mouvement prévu de chaque plan (son move, sauf static) se fait avec des clés de caméra : une clé à la première image du plan (celle que pose frame_shot), une seconde à sa dernière image qui fait ce mouvement : plus près du sujet pour push ou creep, plus loin pour pull, tournée autour de lui pour orbit ou swing (frame_shot { shotId, subjectIds, keyAtFrame: <dernière image> } pour un plan de scène, patch_elements shot.cameraKeys pour un plan de coupe). Le mouvement doit se voir à l'image : la distance au sujet change d'au moins 15 % pour un push ou un pull (7 % pour un creep), un orbit tourne d'environ 20°. Réserve shot.setCameraRail à un vrai travelling, une caméra qui parcourt plus d'un mètre ; jamais un rail de quelques centimètres pour tenir la caméra ou pour une poussée lente : à l'image, il reste fixe.";
/** The camera step's move lines: the plan's rule, then the lively moves (cameraMovesMessage's lines, without its opening
 * line, which asks for a rail per shot). */
function movesGuide(shots) {
	const lively = cameraMovesMessage(shots).split("\n").slice(1).join("\n");
	return `${PLANNED_MOVES}${lively ? `\n   Les mouvements vifs voulus :\n${lively}` : ""}`;
}


function shotLine(shot, { frames = false } = {}) {
	const range = frames ? `images ${shot.start}–${shot.end} (${sec(shot.start)}–${sec(shot.end + 1)} s), ` : `${sec(shot.end - shot.start + 1)} s, `;
	const framing = [shot.size, shot.view, shot.move].filter(Boolean).join(", ");
	const props = shot.props?.length ? ` [accessoires : ${shot.props.join(", ")}]` : "";
	const present = Array.isArray(shot.present) ? ` [présents : ${shot.present.length ? shot.present.join(", ") : "aucun"}]` : "";
	return `- ${shot.id} (${range}${framing}) — ${shotWhat(shot)}${present}${props}${directionLine(shot)}${quote(shot.words)}`;
}

export function setupMessage({ slug, videoId, idea, aspect, voice, format = "short", targetSec = null }) {
	const long = format === "long" && targetSec > 0, length = long ? `, targetSec: ${targetSec}` : "";
	const create = videoId
		? `video_create_episode { slug: "${slug}", videoId: "${videoId}", aspect: "${aspect}", voice: "${voice}"${length} }.`
		: `${long ? longScriptRequest({ idea, targetSec }) : `Écris le script de narration à partir de cette idée :${quote(idea)}. 6 à 10 phrases courtes, à dire à voix haute, avec une accroche et une chute.`} Puis video_create_episode { slug: "${slug}", title, lang, aspect: "${aspect}", voice: "${voice}"${length}, script }.`;
	return `${header("préparation")} Prépare l'épisode « ${slug} » (${aspect}). Une seule étape dans ce tour : ne construis aucun décor et n'anime rien.
1. ${create}
2. video_voice { slug: "${slug}" }.
3. video_plan { slug, sets, shots }, en réalisateur :
   - Pour une nouvelle production, active cinematic: true. Pour chaque séquence, écris dans shots[].direction son identifiant sequence, goal (ce que le public doit comprendre), emotionIn, emotionOut et reveal. Chaque plan mérite une raison de couper (cut) et une étape (beat parmi setup, action, reveal, reaction, pause, transition). Choisis focus parmi face, hands, object, pair, pov, space, shoulder. Donne partner pour une interaction et motivation uniquement pour verrouiller une caméra voulue.
   - Décris les interactions dans shots[].blocking avec kind parmi handshake, hug, handoff, enter, exit, approach, partner, frame locale, prop ou to [x,z] selon le geste. Préserve les silences et les temps de réaction.
   - Un décor par lieu que l'histoire visite vraiment. Un nouveau décor seulement quand on change de lieu : la même pièce vue sous un autre angle ou dans un autre coin reste le même décor, avec d'autres caméras. Pour chaque décor, sets.<id> = { name, environment, cast, light } :
     environment : 2 à 4 phrases concrètes : type de lieu, dimensions en mètres calculées sur la zone jouée + ce que voit le plan le plus large + 1,5 à 2,5 m de fond (avec ~1,1 m de marge derrière les caméras ; repères : couloir 8 à 10 m de long, salon 4 × 5 m, classe 7 × 7 m ; les plans larges et plans de coupe restent permis, taille calculée sur le plan le plus large et jamais sur les personnages seuls), ce qu'il y a contre chaque mur ou au fond, au moins ${MIN_SET_OBJECTS} meubles et accessoires (densité ~${MIN_SET_DENSITY.toFixed(1).replace(".", ",")} objet/m² vu), matières et couleurs, heure du jour, intérieur ou extérieur.
${EXTERIOR_PLAN}
     cast : les personnages présents (nom court, âge, taille relative, couleur de tenue). extras (optionnel) : figurants de fond toujours visibles dans ce décor (ex. ["Élève 1"]). light : l'ambiance lumineuse voulue.
     Pour les entrées/sorties dans un décor, précise shots[].present: ["Nom1", "Nom2"] sur les plans où le casting change (hérité sur les plans suivants du même décor ; les absents sont masqués automatiquement par piste vis) et shots[].appears / shots[].gone pour les objets qui apparaissent ou disparaissent.
   - Cause → effet visible : chaque changement que dit la narration a un objet qui change à l'écran (tenu, posé, passé, lancé, basculé, caché ou montré). L'état « après » (flaque, objet cassé, porte ouverte, neige au sol) n'est jamais posé au décor avant sa cause : déclare-le avec appears au plan qui le montre, et l'état « avant » avec gone, ou d'un coup avec shots[].changes: [{ object, becomes, at? }] (l'objet « avant », l'objet « après », le repère dans le plan). Un insert sur un écran porte un calque screen. Un accessoire porté (badge, numéro, cravate, sac) est un objet attaché au corps (ride { joint }) et le reste dans les plans suivants. Inserts et B-roll restent permis : ils montrent le changement.
${BROLL_PLAN}
   - L'ouverture (les 2 premières secondes, S1) est un hook : choisis celui qui va avec CETTE histoire, jamais le même par habitude, et déclare-le dans video_plan { hook } (il est noté dans timeline.json). Hooks : close-impact (gros plan sur un visage + impact ou crash_zoom sur le premier mot : une option parmi d'autres), mystery-object (insert sur l'objet clé), wide-action (plan large en pleine action), pull-back (révélation par recul : d'un détail vers la situation, move pull), freeze-rewind (image arrêtée, fx freeze, puis retour en arrière annoncé par un toast ou un tag « 3 jours plus tôt »), pov (ce que voit un personnage, depuis ses yeux), sound-first (un son sur 0,5 s de fond sombre : un premier plan de kind "title" sans calque, puis l'image), screen (calque screen : le message qui déclenche l'histoire). La réponse de video_plan conseille (sans refuser) quand ce type a déjà ouvert un des derniers épisodes. Jamais un plan large posé sans action, jamais un titre.
   - La variété des plans : pas que des plans centrés sur les personnages. Chaque décor a au moins un plan d'ensemble (EWS, WS ou MWS) qui montre le lieu ; ajoute des B-roll de lieu (kind "broll" : la façade, un détail du lieu, l'extérieur) et des angles en plongée ou contre-plongée (view "high" | "low"). La réponse de video_plan nomme le décor sans plan d'ensemble (conseil seulement).
   - Pour chaque plan de scène : subject = le nom d'un personnage du cast, action = UNE action physique, lisible en silhouette : écris ce qu'on voit (« tient son téléphone devant lui, assis sur le canapé »), pas une intention (« consulte ses messages ») ; verbe + main, objet ou direction (« pose le sac sur la chaise », « tend la tasse à Marc »), jamais seulement « réagir » ou « hocher la tête ». L'objet touché porte le nom qu'il aura dans le décor (et figure dans environment) ; s'asseoir seulement sur un siège du décor, nommé. props = les accessoires que la main prend ou porte (props: ["téléphone"]) : le décor devra les contenir sous ce nom. Deux plans qui se suivent n'ont pas le même cadrage (size, view).
   - Le découpage (edit) : chaque coupe (edit.at) tombe au début d'une phrase de la narration, jamais au milieu (« Même avec un | compliment » est une coupe ratée) ; aucun plan de moins de 1,2 s : une phrase très courte reste dans le plan d'avant ou d'après.
   - Des actions que l'animation sait jouer. ${GESTURES}${long ? `\n${longPlanRules({ slug, targetSec })}` : ""}
   - Les visages : pour chaque plan de scène, faces = { "<nom>": "<expression>" } pour chaque personnage visible, d'après ce qu'il ressent à ce moment de l'histoire ; « a > b » change d'expression au milieu du plan, « a+b » les mêle. Expressions : ${FACES.join(", ")}. Varie-les avec l'histoire, pas neutral partout.
   - Les répliques : la voix est un narrateur, aucune bouche ne bouge sur son texte. Quand le texte contient une réplique entre guillemets dite par un personnage visible dans le plan, écris-la dans says de ce plan : says = { "<nom>": "<les mots de la réplique dits pendant ce plan>" } (une liste si plusieurs) ; une réplique coupée entre deux plans va pour moitié dans chacun. Jamais le texte du narrateur. Sa bouche ne bouge pas sous une expression qui l'ouvre déjà (happy, excited, sad, surprised, shocked, laughing) : sur ce plan, préfère-en une bouche fermée.
   - Les éléments à l'écran (overlays de video_plan), avec parcimonie, comme dans le genre : jamais de carte-titre en ouverture : la vidéo s'ouvre sur un hook visuel (voir « L'ouverture » plus haut) ; une carte-titre { type: "title", line1 (petite), line2 (grande, la prémisse), accent (un mot qui pulse) } n'arrive, si elle sert, qu'après ce hook, pas avant 3 s ; une pastille { type: "chip", label, icon } tant qu'un pouvoir agit, un cadran ou une jauge (dial, gauge, tag, float, toast) pour un chiffre ou un compte à rebours, et pour l'explication scientifique un plan pur graphique : un plan { id, kind: "schematic" } sans subject ni action (le décor n'est pas construit), coupé dans edit comme les autres, avec overlays: [{ type: "schematic", at: "<id du plan>", title, items: [{ k: "label" | "count" | "arrow" | "line" | "icon", x, y, ... }] }] (x, y en fractions du cadre). Chaque overlay se place comme une coupe : at = mot, « w:<n> », « s:4.2 », « f:96 » ou plan (« S3+4 »), et dur en secondes ou until. Pas de bulles de dialogue, pas de légende de la voix, et la zone du bas reste aux sous-titres.
${fxDirection()}
4. video_cast { slug: "${slug}" } : les personnages en figures anime, une fois. D'abord browse (hairSets, tops, bottoms, shoes, avec gender), puis characters = une recette par personnage du cast, d'après son apparence (coiffure, couleur des cheveux, peau, tenue). Regarde les portraits rendus et refais un personnage qui ne ressemble pas. S'il répond vroid_unavailable, passe.
5. video_sync_scene { slug: "${slug}", replaceOpenProject: true }.
Termine en listant les décors (nom et une phrase) et les personnages, puis une section « Bible : » que chaque décor suivra (ils seront construits séparément) : style visuel et palette de l'épisode, heure et saison, et pour chaque personnage son apparence exacte (âge, taille, silhouette, couleurs de tenue) et sa façon de bouger.`;
}

export function buildMessage({ slug, set, k, n, shots, otherNames, bible, actsNote = "" }) {
	const others = otherNames.length ? ` (${otherNames.map((name) => `« ${name} »`).join(", ")})` : "";
	return `${header(`décor ${k}/${n} · construction`)} Décor « ${set.name} ». Commence par run_action scene.switch { sceneId: "${set.sceneId}" }.
Le lieu : ${set.environment || "(décris-le toi-même à partir des plans ci-dessous)"}
Personnages : ${set.cast || "ceux des plans ci-dessous"}. Lumière voulue : ${set.light || "à ton choix, contrastée"}.${bibleLine(bible)}Plans de ce décor :
${shots.map((shot) => shotLine(shot)).join("\n")}${actsNote}
Construis ce lieu en détail, comme un vrai plateau de tournage :
- Avant tout : dimensionne et dispose le lieu d'après les plans ci-dessus (zone jouée + ce que voit le plan le plus large + 1,5 à 2,5 m de fond, en gardant ~1,1 m derrière les caméras ; ne recule pas les murs par prudence — resserre d'abord, meuble ensuite ; les plans larges et plans de coupe restent permis), décide ce qu'il y a contre chaque mur, au centre et au fond, puis construis-la.
${shellGuide(set.open)}
- Au moins ${MIN_SET_OBJECTS} objets et une densité d'environ ${MIN_SET_DENSITY.toFixed(1).replace(".", ",")} objet/m² vu (hors murs, sol, plafond et lumières) : meubles et accessoires qui racontent ce lieu et habillent les murs (cadres, étagères garnies, plantes, lampes, textiles), dont 2 à 4 éléments en hauteur au-dessus de 1,80 m sur les murs vus (affiche, panneau, horloge, néon, étagère haute) et 3 à 5 traces de vie (sac, gobelet, veste, papiers) ; jamais plus de 3 modèles identiques côte à côte. Cherche-les d'abord dans la bibliothèque : asset_library_search avec preview: true pour chaque famille d'objets, regarde les vignettes, importe ce qui correspond ; object.sculpt pour ce qu'elle n'a pas ; les primitives seulement pour le sol, les murs et les dalles. Matières variées (wood, fabric, metal, glass, ceramic, brick, concrete, foliage).
- Ce décor ne ressemble à aucun autre décor de l'épisode${others} : autre forme de pièce, autres couleurs, autres meubles. Ne recopie pas leur coquille.
- Le look de la bible, dans ce décor : murs (ou sol, en extérieur) peints dans sa palette (color, et material : concrete, brick, wood, fabric, foliage…), jamais laissés gris ; chaque personnage dans la couleur de sa tenue (patch_elements character.tint) ; hemiSky et hemiGround accordés à l'heure.
${lightGuide({ interior: interiorOnly(set.open) })}
- Les accessoires que les actions prennent ou portent (téléphone, carton…) sont des objets du décor, nommés comme dans l'action. Donne-leur une matière opaque : un objet en verre tenu en main ne se voit pas.
- Place chaque personnage là où il fait sa première action, ${REACH} ; sans objet, tourné vers ce qu'il regarde ; à au moins 0,8 m des autres, jamais tous au centre ; donne à chacun son nom de la bible (patch_elements character.subject), c'est ce nom qui lui donne son apparence.
Vérifie quand tout est posé, pas après chaque objet : verify_result { checks: ["placement"], visual: "plan" } (le plan vu de dessus) et corrige ce qui flotte ou se chevauche ; puis video_check_shots { slug: "${slug}", decor: true }, qui juge sur les plans les plus larges si le lieu paraît habité : s'il le demande, enrichis là où ces plans regardent et relance-le une fois.
N'anime rien et ne cadre rien dans ce tour. ${KEEP_STUDIO}
Termine par video_save_project { slug: "${slug}" }.`;
}

export function shootMessage({ slug, set, k, n, shots, frameCount, bible, actsNote = "", motionNote = "" }) {
	const particles = effectsMessage(shots), moves = movesGuide(shots);
	const acting = shots.some(isCharacterShot), withCast = shots.filter(isCharacterShot);
	const checks = shots.flatMap(s => (s.checks ?? []).map(n => `- ${s.id} — ${n.message}`));
	const raccords = checks.length ? "\nVérifie ces raccords sans déplacer les coupes.\n" + checks.join("\n") : "";
	const motion = acting ? `1. Anime-le en un seul appel à l'outil motion, sur toute sa durée (${frameCount} images à 24 fps, ${sec(frameCount)} s), avec les personnages là où ils sont et les objets du décor ; chaque personnage y porte son nom de la bible (« Noé », pas « person1 ») :
${shots.map((shot) => shotLine(shot, { frames: true })).join("\n")}${actsNote}${motionNote}${raccords}
${PROPS_FIRST}
   Écris des gestes physiques précis et variés (qui fait quoi, avec quelle main, vers quel objet ou quelle personne), en accord avec la narration ; sers-toi des meubles et objets (s'asseoir sur la chaise, prendre la tasse, poser la main sur le comptoir). Pas le même hochement de tête d'un plan à l'autre. ${GESTURES}
   Pour chaque action, place d'abord le personnage ${REACH}. ${KEY_MOMENT}
   Si la mise en scène précise un instant de contact ou une révélation, sa chronologie prime. En animation continue, ajoute le début du plan à la frame locale. Pour deux acteurs, vise un même point de contact et vérifie les deux mains ensemble. Pour un plan hands ou object, privilégie la preuve visible, même si le visage sort du cadre.
   Montre l'objet qui change dès qu'un objet ou un verbe du moteur le peut (hold, place, launch, tip, ride, hide / show). Seule une action qu'aucun d'eux ne peut montrer se signale avant de tourner, pas après : écris d'abord « Remplacé : <action du plan> → <action voisine> » (« montre de la main ouverte » ou « pointe du doigt » au lieu d'un geste fin des doigts comme taper ou pincer), puis anime l'action voisine. Les plans de coupe (sans personnage) ne demandent aucun geste : le moteur les laisse. Quand motion_result a répondu : un seul verify_result { visual: "contact_sheet", frames: "beats" }. « Non réalisé : … » dans ta réponse finale ne sert qu'à un geste qui a échoué malgré tout.${particles ? `\n${particles}` : ""}` : `${NO_MOTION}
${shots.map((shot) => shotLine(shot, { frames: true })).join("\n")}${actsNote}${particles ? `\n${particles}` : ""}`;
	const camera = acting ? `2. Cadre ensuite chaque plan de scène (${withCast.map((shot) => shot.id).join(", ")}) sur l'action animée avec frame_shot (shotId, subjectIds = les personnages du plan) : le sujet à la taille demandée, ${shots.some(s => ["object", "hands"].includes(s.direction?.focus)) ? "les mains ou l’objet visibles dans les plans de détail, le visage dans les autres plans serrés" : "son visage visible dans les plans serrés"}, aucun corps, mur ou meuble entre la caméra et lui, et deux plans qui se suivent changent vraiment d'angle, de focale ou de sujet. Si un mur gêne, change de côté plutôt que de reculer dans le mur. Puis video_motion_grid { slug: "${slug}", shots: [${withCast.map((shot) => `"${shot.id}"`).join(", ")}] } : regarde la planche de chaque plan avant de le valider ; si l'action ne se lit pas ou si le personnage sort du cadre, corrige le mouvement ou le cadrage, puis regarde à nouveau.\n${moves}` : `2. Contrôle les caméras des plans de ce décor, une par une.\n${moves}`;
	const broll = brollCameras(shots);
	return `${header(`décor ${k}/${n} · animation et caméras`)} Décor « ${set.name} » : commence par run_action scene.switch { sceneId: "${set.sceneId}" }. Le décor est construit : ne le modifie pas, sauf pour déplacer un meuble qui prend la place d'une action.${bibleLine(bible)}
${motion}
${camera}${broll ? `\n${broll}` : ""}
3. Lance video_check_shots { slug: "${slug}" } : il capture chaque plan et signale ceux qu'un corps au premier plan masque, coupés, vus de dos ou vides (un plan de coupe est jugé sur son focus). Il mesure aussi ce que chaque caméra voit vraiment : un plan large ou moyen qui regarde surtout un mur nu ou du vide est signalé avec les coordonnées de la zone. Habille cette zone là où la caméra regarde (asset_library_search puis import, ou déplace un meuble contre ce mur), et ferme le décor de ce côté si on voit au-delà ; recadre seulement si l'habillage ne suffit pas. Corrige-les avec frame_shot (plans de scène) ou patch_elements shot.cameraKeys (plans de coupe), en gardant le mouvement prévu du plan, et relance-le jusqu'à ce qu'il passe.
${KEEP_STUDIO}
Termine par video_save_project { slug: "${slug}" }.`;
}

export function reviewMessage({ slug, sets = [], timeline }) {
	const targets = timeline?.cinematic && timeline.shots.filter(s => s.direction?.acting || s.direction?.focus === "hands" || s.blocking?.kind).map(s => s.id);
	const visual = targets?.length ? `Après sauvegarde, contrôle aussi les gestes et réactions avec video_stills { slug: "${slug}", visualReview: true, shots: ${JSON.stringify(targets)} }. Vérifie les alertes dans la planche avant de corriger les prises.\n` : "";
	const list = sets.map((set) => {
		const open = set.fixes?.length ? ` ; encore signalé à son dernier contrôle : ${set.fixes.map((fix) => `« ${fix} »`).join(" ")}` : "";
		return `- « ${set.name} » : run_action scene.switch { sceneId: "${set.sceneId}" } puis video_check_shots { slug: "${slug}" }${open}`;
	}).join("\n");
	return `${header("revue")} Contrôle final des plans, décor par décor :
${list || `video_check_shots { slug: "${slug}" } sur chaque décor`}
Corrige d'abord ce qui était encore signalé, puis ce que video_check_shots signale maintenant : un corps ou un meuble au premier plan qui masque le sujet, un sujet vu de dos, un lieu nu (ajoute alors des objets là où le plan regarde). Recadre avec frame_shot, déplace l'objet gênant si recadrer ne suffit pas, et relance video_check_shots sur ce décor pour vérifier ; ne touche pas un plan qu'il n'a pas signalé. ${BROLL_REVIEW} Une seule passe de correction par décor.
${visual}Ensuite seulement : video_save_project, video_stills { slug: "${slug}" } (les plans contrôlés sont déjà en cache) et video_storyboard { slug: "${slug}" }. Regarde le storyboard et dis ce qui reste imparfait, sans plus rien modifier.
${KEEP_STUDIO}`;
}

// The hand-made episodes' density: 15 to 20 sounds a minute (one every 3 to 4 s), written as numbers for this length.
function sfxCount(durationSec) {
	const sec = Number(durationSec);
	if (!(sec > 0)) return "15 à 20 bruits par minute de vidéo (compte-les d'après la durée de la timeline)";
	const lo = Math.max(3, Math.round(sec / 4)), hi = Math.max(lo + 1, Math.round(sec / 3));
	return `${lo} à ${hi} bruits (15 à 20 par minute, pour ${Math.round(sec)} s de vidéo)`;
}

export function finishMessage({ slug, long = false, resolution = null, durationSec = null }) {
	const size = resolution && resolution !== "1080p" ? `, resolution: "${resolution}"` : "";
	return `${header("finitions")} Son et export de « ${slug} ».
1. Son : video_sfx_library pour voir les sons en cache, puis écris le son de l'épisode : video_sfx { slug: "${slug}", dry: true, sound: { clips: { <nom>: { prompt, duration } }, events: [{ at: "w:<n° de mot>", clip, gain }], ambiences: { <id du décor>: { clip, gain: 0.06 } }, music: { clip, gain: 0.06 } } }, puis le même appel sans dry.
   - Musique : une piste (music) sur toute la vidéo, qui suit le ton de l'épisode (tendre, drôle, tendu, mystérieux…) ; gain 0,05 à 0,08. Sans musique seulement si l'utilisateur l'a demandé : écris alors music: false.
   - Ambiance : une par décor (pièce, rue, nature…) ; gain 0,03 à 0,1. Elle continue d'un plan à l'autre tant qu'on reste dans le décor.
   - Bruitages : ${sfxCount(durationSec)}, sur les actions visibles et les moments forts (pas, porte, vaisselle, sac posé, tissu, objet pris ou posé, whoosh sur une coupe…) ; gain 0,1 à 0,25. Le mixage les baisse déjà sous la voix : ne monte pas les gains pour compenser.
2. video_mixcheck { slug: "${slug}", marginDb: 3 } doit répondre ok avant le master. Sinon, baisse seulement le gain des sons placés aux moments signalés (timeSec, shot, stem) d'un tiers à la moitié, relance video_sfx sans dry puis video_mixcheck, jusqu'à ok ; ne baisse pas les autres.
3. video_render_clips { slug: "${slug}"${size} }, puis video_subtitles { slug: "${slug}" }, puis video_master { slug: "${slug}" } : trois appels d'outil directs, un à la fois, jamais dans script (le rendu dure plusieurs minutes et script coupe à 2 minutes).
Donne le chemin du MP4 final.${long ? longFinishNote() : ""}`;
}

const FIX_WHAT = {
	setup: "Le plan de l'épisode n'est pas prêt",
	build: "Ce décor n'est pas encore au niveau",
	shoot: "L'animation ou les caméras de ce décor ne sont pas encore bonnes",
	finish: "L'export n'est pas fini",
};

export function fixMessage({ slug, kind, setName, sceneId, issues }) {
	const where = setName ? ` (décor « ${setName} »${sceneId ? `, run_action scene.switch { sceneId: "${sceneId}" } si besoin` : ""})` : "";
	const after = kind === "setup" ? "et si le plan a changé, relance video_plan puis video_sync_scene"
		: kind === "finish" ? "jusqu'à ce que video_mixcheck réponde ok, refais video_render_clips, video_subtitles et video_master (un appel à la fois, jamais dans script), puis donne le chemin du MP4 final"
		: kind === "shoot" ? `relance video_check_shots { slug: "${slug}" }, puis video_save_project { slug: "${slug}" }. ${KEEP_STUDIO}`
			: kind === "build" ? `relance video_check_shots { slug: "${slug}", decor: true }, puis video_save_project { slug: "${slug}" }. ${KEEP_STUDIO}`
			: `vérifie avec verify_result et une capture, puis video_save_project { slug: "${slug}" }. ${KEEP_STUDIO}`;
	return `${header("correction")} ${FIX_WHAT[kind] || "Cette étape n'est pas finie"}${where} :
${issues.map((issue) => `- ${issue}`).join("\n")}
Corrige ces points, ${after}.`;
}
