// Judging a set that has no walls and no ceiling: a street, a rooftop, a park, a beach, a city at night. Such a set needs
// a sky and a horizon (a lit sky or an HDR sky map, not the studio's grey), a ground that runs far beyond every camera
// and character (a ground edge in the picture breaks the place), something to close the far distance (haze, a row of
// buildings or trees, an HDR skyline) and, after dusk, lamps. Nothing here fixes a layout: a set passes by reading
// as a real place, however it is built. Pure functions over a scene document; set-quality.mjs adds them to assessSet.

import { GREY_BOX } from "../../src/object-colors.js";

const OUTDOOR_PRESETS = new Set(["day", "overcast", "golden", "dusk"]);
const OPEN_WORDS = /ext[ée]rieur|plein air|dehors|outdoor|à l'air libre/i;
const CLOSED_WORDS = /int[ée]rieur|indoor/i;
const MIN_GROUND_LONG = 40; // metres: the ground's long side
const MIN_GROUND_SHORT = 25;
const EDGE_MARGIN = 10; // a camera or a character this close to the ground's edge shows the edge
const FAR_BACKDROP = 4; // tall things far from the action that close the horizon without haze
const MIN_FOG = 0.08;
const NIGHT_LAMPS = 2;

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const PRIMITIVES = new Set(["cube", "sphere", "capsule", "cylinder", "cone", "plane"]);
// an imported model carries its height in metres (library-assets.mjs): its scale alone read every model as 1.2 m (kh-match, 18/12)
const heightOf = (o) => (Number.isFinite(Number(o.height)) && !PRIMITIVES.has(o.renderer) ? num(o.height) * num(o.scaleY, 1) : num(o.scaleY, 1) * (PRIMITIVES.has(o.renderer) ? 1 : 1.2));
const isFlat = (o) => (o.renderer === "plane" || (PRIMITIVES.has(o.renderer) && num(o.scaleY, 1) <= 0.6)) && Math.max(num(o.scaleX, 1), num(o.scaleZ, 1)) >= 10;

const isOutdoorHdr = (id) => typeof id === "string" && id !== "" && id !== "builtin:studio-softbox";

/** What the plan says of a set: true (outdoors), false (indoors) or null (not said). meta.open (a boolean) wins over the words of meta.environment. */
export function declaredOpenAir(meta) {
	if (typeof meta?.open === "boolean") return meta.open;
	const text = typeof meta?.environment === "string" ? meta.environment : Array.isArray(meta?.environment) ? meta.environment.join(" ") : "";
	if (OPEN_WORDS.test(text)) return true;
	return CLOSED_WORDS.test(text) ? false : null;
}

/** The lighting alone says it is open air: an outdoor look (day, overcast, golden, dusk), an outdoor HDR, or a night with no room round it. */
function outdoorLighting(scene, wallCount = 0) {
	const lighting = scene?.stage?.lighting ?? {};
	if (isOutdoorHdr(lighting.hdr)) return true;
	if (OUTDOOR_PRESETS.has(lighting.preset)) return true;
	return lighting.preset === "night" && wallCount < 2;
}

/** True for a set judged as open air: the plan's word first (open: true/false), else the lighting, unless walls close the place in (three or more: say "extérieur" in the plan's environment for a street of walls). */
export const isOpenAir = (scene, { open = null, interior = false, wallCount = 0 } = {}) => (open === null || open === undefined ? !interior && wallCount < 3 && outdoorLighting(scene, wallCount) : open);

function skyIssue(lighting) {
	const mapSky = isOutdoorHdr(lighting.hdr) && lighting.hdrBackground !== false;
	const litSky = lighting.sky && !["studio", "interior", "stage"].includes(lighting.preset);
	if (lighting.hdr === "builtin:studio-softbox") return "ciel de studio : builtin:studio-softbox est un fond de studio photo, pas un ciel ; garde-le hors d'un décor ouvert";
	if (mapSky || litSky) return null;
	return `pas de ciel : le look est « ${lighting.preset || "studio"} », le fond reste gris ; stage.applyLighting { preset } (day, overcast, golden, dusk ou night) d'abord, puis, si tu veux un horizon dessiné, stage.set { lighting: { hdr: "builtin:overcast-field" ou "builtin:night-street", hdrBackground: true } } (dans cet ordre : appliquer un look efface l'HDR)`;
}

/** The biggest flat object (the ground) and its rectangle. */
function groundOf(objects) {
	const flats = objects.filter((o) => !o.hidden && isFlat(o)).map((o) => ({ o, w: num(o.scaleX, 1), d: num(o.scaleZ, 1) }));
	flats.sort((a, b) => b.w * b.d - a.w * a.d);
	const best = flats[0];
	return best ? { object: best.o, long: Math.max(best.w, best.d), short: Math.min(best.w, best.d), minX: num(best.o.x) - best.w / 2, maxX: num(best.o.x) + best.w / 2, minZ: num(best.o.z) - best.d / 2, maxZ: num(best.o.z) + best.d / 2 } : null;
}

/** Where the picture is taken from and what it shows: the shots' camera positions and the characters. */
function watched(scene) {
	const points = [];
	for (const shot of scene.shotDocument?.shots ?? []) for (const key of shot.cameraKeys ?? []) if (key.framing?.pos) points.push({ x: num(key.framing.pos.x), z: num(key.framing.pos.z), what: `la caméra de ${shot.id}` });
	for (const c of scene.stage?.characters ?? []) if (!c.hidden) points.push({ x: num(c.x), z: num(c.z), what: `« ${c.subject || c.id} »` });
	return points;
}

/** openAirIssues(scene) -> French sentences for what a set read as open air still lacks. */
export function openAirIssues(scene) {
	const lighting = scene?.stage?.lighting ?? {}, objects = scene?.objects ?? [], issues = [];
	const sky = skyIssue(lighting);
	if (sky) issues.push(sky);

	const ground = groundOf(objects);
	if (!ground) {
		issues.push(`aucun grand sol : pose un plan ou une dalle d'au moins ${MIN_GROUND_LONG} × ${MIN_GROUND_SHORT} m (90 × 50 m ou plus pour une rue), colorée selon le lieu (herbe, asphalte, sable, pavés), et stage.set { floor: false } si tu le remplaces au lieu de l'agrandir`);
	} else {
		if (ground.long < MIN_GROUND_LONG || ground.short < MIN_GROUND_SHORT) {
			issues.push(`le sol ne fait que ${Math.round(ground.long)} × ${Math.round(ground.short)} m : il doit déborder bien au-delà de tous les plans (au moins ${MIN_GROUND_LONG} × ${MIN_GROUND_SHORT} m, 90 × 50 m ou plus pour une rue) pour qu'aucune caméra ne voie son bord`);
		}
		// The ground is often laid in pieces (a road, a pavement, a lawn): a point is far from its edge when the ground 10 m
		// from it, along both axes, lies on one of the flat pieces, whichever
		const flats = objects.filter((o) => !o.hidden && isFlat(o));
		const onGround = (x, z) => flats.some((o) => Math.abs(x - num(o.x)) <= num(o.scaleX, 1) / 2 + 0.05 && Math.abs(z - num(o.z)) <= num(o.scaleZ, 1) / 2 + 0.05);
		const nearEdge = (p) => [[0, 0], [EDGE_MARGIN, 0], [-EDGE_MARGIN, 0], [0, EDGE_MARGIN], [0, -EDGE_MARGIN]].some(([dx, dz]) => !onGround(p.x + dx, p.z + dz));
		const near = [...new Set(watched(scene).filter(nearEdge).map((p) => p.what))]; // a camera is named once, however many keys it has
		if (near.length) issues.push(`${near.slice(0, 3).join(", ")} ${near.length > 3 ? "et d'autres " : ""}sont à moins de ${EDGE_MARGIN} m du bord du sol (ou au-delà) : agrandis le sol dans cette direction, ou garde ces plans loin de son bord`);
		if (String(ground.object.color ?? GREY_BOX).toLowerCase() === GREY_BOX && (!ground.object.material || ground.object.material === "clay")) {
			issues.push("le sol est resté du gris d'argile par défaut : donne-lui la couleur et la matière du lieu (foliage pour l'herbe, concrete pour le bitume, sand, stone...)");
		}
	}

	const watchedPoints = watched(scene), cx = watchedPoints.length ? watchedPoints.reduce((s, p) => s + p.x, 0) / watchedPoints.length : 0, cz = watchedPoints.length ? watchedPoints.reduce((s, p) => s + p.z, 0) / watchedPoints.length : 0;
	const backdrop = objects.filter((o) => !o.hidden && o.renderer !== "light" && !isFlat(o) && heightOf(o) >= 2 && Math.hypot(num(o.x) - cx, num(o.z) - cz) >= 20).length;
	const mapHorizon = isOutdoorHdr(lighting.hdr) && lighting.hdrBackground !== false;
	const night = lighting.preset === "night" || lighting.preset === "dusk" || lighting.hdr === "builtin:night-street";
	// by day a haze alone no longer closes the horizon, unless an HDR sky draws one (kh-match, 18/12: a hazy parking, bare sky behind every shot); each camera's own horizon: horizon-check.mjs
	if (ground && ground.short < 80 && (!(night || mapHorizon) || num(lighting.fog) < MIN_FOG) && backdrop < FAR_BACKDROP) {
		issues.push(`l'horizon reste ouvert : le sol finit net contre le ciel ; ferme le fond, 20 à 70 m derrière les plans, de tous les côtés que regardent les caméras, avec des bâtiments, des arbres, des gradins ou des collines (au moins ${FAR_BACKDROP}, de hauteurs et d'écarts différents) : video_dress_set { backdrop: { kind } } le fait en un appel ; de jour la brume seule ne suffit pas`);
	} else if (ground && !mapHorizon && backdrop === 0 && num(lighting.fog) < 0.2) {
		issues.push("rien au loin : le ciel est nu jusqu'au sol ; pose au fond une ligne de bâtiments, d'arbres ou de collines, ou ajoute de la brume, pour donner une profondeur");
	}

	const lamps = objects.filter((o) => o.renderer === "light" && o.light?.type !== "directional").length;
	if (night && lamps < NIGHT_LAMPS) issues.push(`lieu de nuit ou de crépuscule avec ${lamps} lumière(s) pratique(s) : ajoute ${NIGHT_LAMPS} à 3 sources aux endroits que les plans regardent (lampadaires, fenêtres allumées, enseigne : point-light, shadow: true, glow sur l'ampoule)`);
	return issues;
}
