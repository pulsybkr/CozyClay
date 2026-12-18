// What the director tells the Studio agent about energy: the editing effects it may plan (syntax and guardrails), the camera
// moves a shot asks for and the particle emitters a shot needs. Pure text, French like the rest of director-messages.mjs.
const sec = (frames) => (frames / 24).toFixed(1).replace(".", ",");

/** The plan step's guidance: which effects exist, the exact cue syntax, and when (not) to use them. */
export function fxDirection() {
	return `   - L'énergie, à dose (le montage fait passer l'histoire, jamais l'inverse ; la voix reste calée sur ses mots, aucun effet ne change la durée d'un plan) :
     * video_plan fx = [{ at, type, durationFrames?, strength? }], at = « S3+2 » (2 images après le début de S3), un mot de la narration ou « w:12 ». Types : flash (flash d'impact, 2 images), impact (l'image d'impact : flash + secousse + coup de zoom, sur un coup, une chute, une explosion), shake, zoom_punch (coup de zoom sur la chute d'une phrase), crash_zoom (zoom éclair sur une révélation), push_in (poussée lente numérique sur un plan tenu ; sans durationFrames, jusqu'à la fin du plan), handheld (caméra à l'épaule, plan tendu), slowmo { rate: 0.35 } et speed_ramp { rate } (ralenti sur le moment fort), freeze (image figée), glitch (séparation RVB) et vhs (lignes de cassette : un pouvoir sur le temps, un souvenir).
     * transitions = [{ at: "S4", kind, frames?, dir? }] sur le début d'un plan : hard_cut (par défaut, c'est presque toujours la bonne), whip (balayage flou, dir: left | right | up | down, pour passer d'un personnage à l'autre), dip_black (changement de lieu ou d'heure), dip_white, flash (coupe flash), smash_zoom (zoom qui écrase la coupe, sur une chute), glitch, vhs.
     * grades = [{ look, shots: ["S5", "S6"] }] (ou from / to : « S5 » / « S8 ») : power (un pouvoir : désaturé, dur, la caméra tremble), turn (le retournement : rouge et bleu-vert), night, flashback (sépia ; le seul qui assombrit les bords, légèrement), dread, warm, cold, noir, neon ; strength 0 à 1. Calques par-dessus l'image, même syntaxe : viewfinder (on est filmé : REC, minuterie, coins ; start, battery), live (direct : pastille EN DIRECT, spectateurs viewers → viewersTo), cctv (caméra de surveillance : image terne et bruitée, date, time, label « CAM 02 »), phone_frame (l'image vue dans un téléphone, plans entiers ; background « blur » ou #rrggbb) ; un seul calque à la fois. finish: false coupe le grain de finition (activé par défaut), { grain: 0 à 1 } le règle ; le master n'assombrit aucun bord.
     * Dose : de l'énergie dès la première image (le hook : un impact ou un crash_zoom sur le premier mot, puis un push_in ou un zoom_punch avant 5 s), un impact sur chaque coup ou chute, une transition seulement quand on change de lieu ou de moment (au plus une coupe sur quatre), un grade pour chaque pouvoir ou retournement, des particules là où l'histoire en a. Pas de transition sur chaque coupe, pas deux effets lourds dans le même plan.
     * Particules : shots[].effects = [{ preset, at: <images après le début du plan>, durationFrames?, target: « la main de Noé », pos: [x, y, z]? }], presets : smoke, exhale, steam, fire, sparks, dust, rain, snow, magic (lueur qui monte), confetti, burst (flash d'impact, 3 à 6 images), embers (braises), et l'eau : water (un jet qui retombe en arc : robinet, débordement, chasse d'eau, verre renversé), splash (éventail de gouttes lancé par un choc, 4 à 8 images), drip (gouttes lentes d'une fuite), foam (bulles blanches posées sur une surface). Un liquide qui change l'état d'une chose (débordement, flaque, tache, vêtement mouillé) s'écrit en plus avec l'objet ou le changement qu'il cause. L'étape d'animation les pose dans le décor. Une particule ou un effet accompagne un changement, il ne le remplace pas : l'objet qui change (déchiré, renversé, cassé) se voit aussi.
     * Caméra : move d'un plan = static, push, pull, orbitl, orbitr, panl, panr, tiltup, tiltdown, handheld, crash_zoom, push_fast (poussée rapide sur la chute), creep (poussée très lente), whip_pan (balayage vers le sujet), swing_l, swing_r (arc autour du sujet).`;
}

const MOVE_HINTS = {
	crashzoom: "crash zoom : la caméra fonce sur le sujet en quelques images (premier cinquième du plan) puis tient serrée",
	crash: "crash zoom : la caméra fonce sur le sujet en quelques images (premier cinquième du plan) puis tient serrée",
	pushfast: "poussée rapide : la caméra attend, puis avance vite vers le sujet sur les 40 % de fin du plan",
	punchin: "poussée rapide : la caméra attend, puis avance vite vers le sujet sur les 40 % de fin du plan",
	creep: "poussée très lente vers le sujet sur tout le plan",
	whip: "balayage : la caméra arrive de côté, très vite, et se cale sur le sujet dans le premier tiers du plan",
	whippan: "balayage : la caméra arrive de côté, très vite, et se cale sur le sujet dans le premier tiers du plan",
	swingl: "arc : la caméra tourne autour du sujet, vers la gauche, sur tout le plan",
	swingr: "arc : la caméra tourne autour du sujet, vers la droite, sur tout le plan",
	handheld: "caméra à l'épaule : de petites dérives de la caméra, jamais deux fois les mêmes",
};
const moveKey = (move) => String(move || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The camera step's lines for the shots whose move is one of the lively ones ("" when none). */
export function cameraMovesMessage(shots) {
	const lines = shots.filter((shot) => MOVE_HINTS[moveKey(shot.move)]).map((shot) => `   - ${shot.id} (${shot.move}) : ${MOVE_HINTS[moveKey(shot.move)]}.`);
	if (!lines.length) return "";
	return `   Mouvements de caméra voulus (deux clés par plan, une au début et une à la fin, jamais une clé toutes les quelques images ; un rail seulement pour un travelling de plus d'un mètre) :\n${lines.join("\n")}`;
}

const PRESET_NOTE = {
	burst: "3 à 6 images seulement",
	confetti: "deux ou trois émetteurs de couleurs différentes",
	magic: "color accordée à la couleur du pouvoir",
	embers: "au-dessus du feu ou de la source de chaleur",
	sparks: "au point d'impact",
	water: "à la bouche d'où l'eau sort (bord de l'évier, bec, goulot, col du verre), l'émetteur visant la sortie ; il retombe en arc jusqu'au sol, pas de durée infinie",
	splash: "au point où l'eau touche (sol, surface de l'eau, table), 4 à 8 images, après le jet qui l'a causé",
	drip: "sous le point qui fuit, de petites gouttes une par une, sur la durée de la fuite",
	foam: "sur la surface de l'eau ou du bain, large comme elle, pour toute la scène de l'eau",
};

/** The animation step's particle lines for the shots that carry effects ("" when none). `start` is the shot's first frame in the scene. */
export function effectsMessage(shots) {
	const lines = [];
	for (const shot of shots) {
		for (const fx of shot.effects ?? []) {
			const from = shot.start + fx.startFrame;
			const where = [fx.target ? `sur ${fx.target}` : null, fx.pos ? `à (${fx.pos.join(", ")}) m` : null].filter(Boolean).join(", ") || "à l'endroit de l'action";
			const note = PRESET_NOTE[fx.preset] ? ` (${PRESET_NOTE[fx.preset]})` : "";
			lines.push(`   - ${shot.id} : ${fx.preset}${note}, ${where}, de l'image ${from} à l'image ${from + fx.durationFrames} (${sec(from)}–${sec(from + fx.durationFrames)} s).`);
		}
	}
	if (!lines.length) return "";
	return `   Particules : pose chaque effet comme un objet du décor (object.add kind "effect", object.effect { preset, color? }), à l'endroit indiqué, et nomme-le dans l'appel motion avec ses images : le mouvement le porte (sur la main, la bouche, un objet) et ne le montre que dans cette fenêtre, comme le montre un effet de kit. Un émetteur caché émet zéro hors de sa fenêtre.\n${lines.join("\n")}`;
}

/** The setup gate's opening check: the first seconds are a visual hook, so a title card does not start before 3 s. */
export function openingIssues(timeline) {
	const fps = Number(timeline?.fps) || 24;
	return (timeline?.overlays ?? []).filter((o) => o?.type === "title" && Number(o.startFrame) < 3 * fps)
		.map((o) => `la carte-titre ${o.id} s'ouvre à ${(Number(o.startFrame) / fps).toFixed(1).replace(".", ",")} s : l'ouverture est un hook visuel (l'image la plus forte, serrée et en mouvement) ; retire ce titre ou place-le après 3 s`);
}
