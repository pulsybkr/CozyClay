// The parts of the director's messages about shots with no character as their subject (B-roll, inserts) and about
// sets in the open air. director-messages.mjs places them in the prepare, build, shoot and review turns. The exterior
// advice comes from how outdoor sets were really built in CozyClay (a suburban avenue, a garden, a street at dawn): it
// says what works and what to check, never a layout, so each exterior stays its own place.
import { isCharacterShot } from "./shot-kind.mjs";

/** Prepare turn: the shot kinds, when to use B-roll, and the share the plan should have. */
export const BROLL_PLAN = `   - Deux sortes de plans. Un plan de scène (kind "scene", par défaut) : subject = le nom d'un personnage du cast + action physique visible. Un plan de coupe (B-roll) n'a PAS de personnage pour sujet : kind "broll" (un lieu ou une ambiance : le lieu avant l'action, un extérieur, la rue vide, le ciel, une pièce sans personne, un détail du décor, un passage d'un lieu à l'autre) ou kind "insert" (un très gros plan d'un objet : l'écran du téléphone, la tasse, la poignée de porte, le billet). Il porte focus = ce que la caméra cadre, en quelques mots qui nomment un objet ou un lieu du décor (« la façade de l'immeuble », « le téléphone sur la table », « le lampadaire »), et pas de subject, pas de faces ; action est facultative (une phrase de ce qu'on voit bouger : « le store se soulève », « la pluie sur la vitre »).
   - Les plans de coupe donnent le rythme et le souffle : un plan de lieu avant chaque nouvelle séquence (on voit où on est avant que ça se passe), un plan de transition quand on change de lieu, un insert quand la narration parle d'un objet, une respiration après un moment fort. Vise environ un plan sur trois ou quatre, jamais deux de suite sur le même lieu, et au moins un plan de coupe par décor quand la vidéo a plus de huit plans. Un plan de coupe peut appartenir à un décor déjà prévu ou à un décor à lui, sans personnage (cast vide), comme une rue ou un toit.`;

/** Prepare turn: sets can be outdoors. */
export const EXTERIOR_PLAN = `     Un décor peut être un extérieur (rue, quartier, toit, parc, plage, quai, cour, chantier, ville de nuit) chaque fois que l'histoire s'y rend : ne ramène pas tout dans une pièce. Écris alors le mot « extérieur » dans environment, avec la matière du sol, l'heure, la météo, ce qu'il y a au fond (immeubles, arbres, collines, mer) et ce qui donne son caractère au lieu ; un extérieur ne ressemble pas à un autre.`;

const EXTERIOR_BUILD = `- Extérieur (aucun mur ni plafond à construire) : le lieu se lit par son ciel, son sol et ce qu'il y a au fond. Ce qui a marché dans les extérieurs déjà construits (inspire-t'en, ne recopie pas leur disposition) :
  • Ciel : stage.applyLighting { preset } (day, overcast, golden, dusk, night) donne la lumière et le ciel ; seulement après, si tu veux un horizon dessiné, stage.set { lighting: { hdr, hdrBackground: true, hdrIntensity, hdrRotation, fog } }. HDR intégrés : builtin:overcast-field (ciel couvert, ligne d'arbres, champ vert) et builtin:night-street (nuit, immeubles aux fenêtres allumées, deux lampadaires, lune) ; builtin:studio-softbox est un fond de studio, pas un ciel. Appliquer un look efface l'HDR posé avant (ou garde-le avec keep: ["lighting.hdr"]). hdrRotation tourne l'horizon vers l'endroit où la caméra regarde. Sans HDR, le dégradé du look suffit.
  • Sol : un grand plan ou une dalle de 90 × 50 m à 100 × 100 m (le Studio peut plafonner la taille : lis la réponse), qui déborde bien au-delà de tous les plans, avec stage.set { floor: false } s'il remplace le sol du Studio ; couleur et matière du lieu (foliage, concrete, sand, stone, wood). Routes, trottoirs, allées, quais, terrasses sont des dalles fines posées dessus (y 0,02 à 0,15), prolongées de 20 m au-delà des plans ; ce qui se pose sur un trottoir prend la hauteur du trottoir. Le recouvrement du sol et de la route est voulu.
  • Horizon : une brume légère (fog 0,15 à 0,3) fond le bord du sol dans le ciel, sinon une bande grise reste au fond. Ferme aussi le fond, 20 à 70 m derrière chaque direction filmée, avec des bâtiments, des arbres, des haies, des collines, un pont, un château d'eau : de hauteurs, d'écarts et d'orientations différents (object.duplicate avec rot et scale variés), jamais une rangée de façades identiques.
  • Éléments : asset_library_search (mots anglais, preview: true, assetClass building, nature ou prop) pour maisons, immeubles, arbres, lampadaires, abribus, clôtures, haies, voitures, bancs, panneaux ; regarde la vignette (un « bus shelter » est déjà revenu en panneau routier) ; certains modèles ont des params (couleur de façade, forme de toit) ; importe un modèle par famille puis object.duplicate pour le répéter ; object.sculpt pour ce que la bibliothèque n'a pas ; primitives pour le sol et les dalles.
  • Échelle : un étage fait 3 m, une rue 6 m de large, un trottoir 2 m, un arbre 5 à 8 m, un lampadaire 4 à 5 m ; avant-plan, plan moyen et fond doivent tous avoir quelque chose.
  • Lumière : la key light est le soleil (sa position donne la direction des ombres, chaude à l'aube et au couchant, froide la nuit). Au crépuscule et la nuit, 2 à 3 lumières pratiques (lampadaires, fenêtres, enseignes : point-light, shadow: true, glow sur l'ampoule) là où les plans regardent.`;

const CLOSED_SIZE = "Dimensionne la pièce sur la zone jouée + ce que voit le plan le plus large + 1,5 à 2,5 m de fond (en gardant ~1,1 m de marge derrière les caméras pour que le fond reste dans le cadre ; repères : couloir 8 à 10 m de long, salon 4 × 5 m, classe 7 × 7 m) — ne recule pas les murs au-delà. Les plans larges et plans de coupe restent permis : la taille se calcule sur le plan le plus large, jamais sur les personnages seuls.";
const CLOSED_BUILD = `- Lieu fermé : sol, murs, plafond, portes et fenêtres avec quelque chose derrière. ${CLOSED_SIZE} Aucun vide dans l'angle d'un des plans ci-dessus.`;
const EITHER_BUILD = `- Lieu fermé : sol, murs, plafond, portes et fenêtres avec quelque chose derrière. ${CLOSED_SIZE} Extérieur (aucun mur à construire) : sol qui déborde largement (90 × 50 m ou plus), ciel et horizon (stage.applyLighting d'abord, puis l'HDR builtin:overcast-field ou builtin:night-street), brume légère, bâtiments, arbres ou haies au fond. Aucun vide dans l'angle d'un des plans ci-dessus.`;

/** Build turn: what a set's shell needs, by what the plan says of the place (open true: outdoors, false: indoors, null: not said). */
export const shellGuide = (open) => (open === true ? EXTERIOR_BUILD : open === false ? CLOSED_BUILD : EITHER_BUILD);

/** Build turn: lights and looks that only fit a closed room. */
export const interiorOnly = (open) => open !== true;

/** Shoot turn: the set has no cast shot, so nothing is animated. */
export const NO_MOTION = "1. Ce décor n'a que des plans de coupe : aucun personnage à animer, n'appelle pas l'outil motion. Si un élément du décor doit bouger dans un plan (rideau, porte, feuillage, véhicule), fais-le avec l'outil motion sur cet objet seulement, et seulement si le plan le demande.";

/** Shoot turn: the cameras of the B-roll shots (already aimed on their focus when the director opened this turn). */
export function brollCameras(shots) {
	const list = shots.filter((shot) => !isCharacterShot(shot));
	if (!list.length) return "";
	return `Plans de coupe (sans personnage) : ${list.map((shot) => shot.id).join(", ")}. Leur caméra est déjà posée sur leur focus, d'après le décor construit. Ne les cadre pas avec frame_shot (il ne cadre que des personnages) : regarde chacun avec verify_result { visual: "frame" } sur ce plan, et si le focus manque dans l'image, corrige avec patch_elements shot.cameraKeys : une clé à la première image du plan et une à la dernière, qui font son mouvement prévu (une seule clé pour un plan prévu fixe). Un rail (shot.setCameraRail) seulement pour un vrai travelling de plus d'un mètre, jamais deux marques proches. Un insert se cadre serré sur son objet ; un plan de lieu laisse voir le ciel, le sol et le fond sans le bord du sol.`;
}

/** Review turn: how a B-roll shot is judged. */
export const BROLL_REVIEW = "Un plan de coupe (broll, insert) se juge sur son focus, pas sur un personnage : on doit voir ce qu'il montre, net, sans corps ni meuble qui le masque, ni trop loin, ni coupé, ni du vide autour ; recadre-le avec patch_elements shot.cameraKeys (en gardant son mouvement prévu) ou un déplacement de l'objet gênant.";
