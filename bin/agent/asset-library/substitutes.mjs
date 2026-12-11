// Neighbour queries for an asset search that finds little: the French words an agent may slip in, synonyms, and the wider
// family a set-dressing object belongs to ("buffet" -> sideboard, cabinet, dresser). Polyfork matches every query word in
// a title, so a two-word query that misses often hits on its head noun alone ("gala fountain" -> "fountain").

const FRENCH = {
	fontaine: "fountain", tableau: "painting", tableaux: "painting", affiche: "poster", cadre: "picture frame",
	canape: "sofa", fauteuil: "armchair", chaise: "chair", tabouret: "stool", lampe: "lamp", lampadaire: "floor lamp",
	lustre: "chandelier", bougie: "candle", plante: "plant", arbre: "tree", fleurs: "flowers", fleur: "flower",
	tapis: "rug", rideau: "curtain", rideaux: "curtain", etagere: "shelf", bibliotheque: "bookshelf", lit: "bed",
	armoire: "wardrobe", commode: "dresser", miroir: "mirror", horloge: "clock", pendule: "clock", porte: "door",
	fenetre: "window", poubelle: "bin", boite: "box", caisse: "crate", sac: "bag", valise: "suitcase", bureau: "desk",
	comptoir: "counter", frigo: "fridge", refrigerateur: "fridge", four: "oven", evier: "sink", television: "television",
	tele: "television", ordinateur: "computer", ecran: "monitor", telephone: "phone", voiture: "car", camion: "truck",
	velo: "bicycle", statue: "statue", trophee: "trophy", scene: "stage", estrade: "stage", pupitre: "lectern",
	enceinte: "speaker", bar: "bar", coussin: "cushion", panneau: "sign", enseigne: "sign", maison: "house",
	immeuble: "apartment", magasin: "shop", boutique: "shop", boulangerie: "shop", banc: "bench", vase: "vase",
	jardiniere: "planter", pot: "pot", gala: "gala", table: "table", buffet: "buffet",
};
const STOP = new Set(["de", "du", "des", "la", "le", "les", "un", "une", "d", "l", "en", "a", "au", "aux", "et", "the", "of", "with"]);

/** Synonyms first, then the wider family. Keys are English nouns or two-word names. */
const NEAR = {
	"wall art": ["poster", "picture frame", "wall clock", "mirror", "notice board", "banner"],
	painting: ["wall art", "poster", "picture frame", "mirror"],
	poster: ["painting", "wall art", "banner", "sign"],
	"picture frame": ["wall art", "poster", "mirror", "wall clock"],
	buffet: ["sideboard", "dresser", "cabinet", "chest of drawers", "serving table"],
	sideboard: ["dresser", "cabinet", "chest of drawers"],
	dresser: ["chest of drawers", "cabinet", "sideboard", "wardrobe"],
	wardrobe: ["cabinet", "dresser", "locker"],
	fountain: ["planter", "vase", "statue", "birdbath", "urn"],
	vase: ["planter", "pot", "urn", "flowers"],
	planter: ["pot", "vase", "plant", "flower bed"],
	statue: ["sculpture", "bust", "trophy", "figurine"],
	sofa: ["couch", "settee", "loveseat", "armchair"],
	couch: ["sofa", "settee", "loveseat"],
	armchair: ["lounge chair", "tub chair", "chair", "sofa"],
	chair: ["stool", "armchair", "bench"],
	stool: ["bar stool", "chair", "ottoman"],
	table: ["desk", "side table", "counter", "coffee table"],
	desk: ["table", "workbench", "counter"],
	counter: ["bar", "desk", "kiosk"],
	bar: ["bar counter", "counter", "kiosk"],
	lamp: ["floor lamp", "table lamp", "lantern", "light"],
	chandelier: ["pendant lamp", "ceiling light", "lamp"],
	candle: ["lantern", "candelabra", "lamp"],
	plant: ["potted plant", "fern", "planter", "bush"],
	flowers: ["bouquet", "vase", "flower bed", "plant"],
	tree: ["oak", "palm", "pine", "bush"],
	rug: ["carpet", "mat", "runner"],
	carpet: ["rug", "mat"],
	curtain: ["drape", "blind", "window"],
	shelf: ["bookshelf", "shelving", "rack", "cabinet"],
	bookshelf: ["bookcase", "shelf", "cabinet"],
	bed: ["bunk bed", "mattress", "daybed"],
	television: ["tv", "monitor", "screen"],
	tv: ["television", "monitor", "screen"],
	computer: ["laptop", "monitor", "desktop computer"],
	monitor: ["screen", "computer", "television"],
	phone: ["smartphone", "mobile phone", "telephone"],
	mirror: ["wall mirror", "vanity", "picture frame"],
	clock: ["wall clock", "watch", "alarm clock"],
	door: ["doorway", "gate", "entrance"],
	window: ["window frame", "shutter", "blind"],
	bin: ["trash can", "litter bin", "wastebasket"],
	box: ["crate", "chest", "carton"],
	crate: ["box", "barrel", "chest"],
	bag: ["backpack", "handbag", "suitcase"],
	trophy: ["cup", "medal", "statue"],
	stage: ["platform", "podium", "riser"],
	podium: ["lectern", "stage", "stand"],
	speaker: ["loudspeaker", "amplifier", "sound system"],
	sign: ["signboard", "billboard", "poster"],
	car: ["sedan", "taxi", "suv", "van"],
	house: ["cottage", "detached house", "townhouse"],
	villa: ["detached house", "house", "mansion"],
	shop: ["storefront", "corner shop", "cafe"],
	bakery: ["shop", "cafe", "storefront"],
	bench: ["park bench", "seat", "sofa"],
	gala: ["banner", "garland", "balloon", "chandelier"],
	party: ["banner", "balloon", "garland"],
};

const fold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** neighbourQueries("fontaine de gala") -> ["fountain", "planter", "vase", "statue"]: up to max, never the query itself. */
export function neighbourQueries(query, { max = 4 } = {}) {
	const asked = fold(String(query ?? "")).replace(/[^a-z0-9' -]+/g, " ").trim();
	const raw = asked.split(/[\s']+/).filter(Boolean);
	const words = raw.filter((w) => !STOP.has(w)).map((w) => FRENCH[w] ?? w);
	if (!words.length) return [];
	// French puts the head noun first ("fontaine de gala"), English last ("gala fountain").
	const french = raw.some((w) => (FRENCH[w] && FRENCH[w] !== w) || ["de", "du", "des", "la", "le", "les", "une"].includes(w));
	const head = french ? words[0] : words.at(-1);
	const out = [];
	const push = (q) => { const v = String(q).trim(); if (v && v !== asked && !out.includes(v)) out.push(v); };
	const phrase = words.join(" ");
	if (words.length === 1) push(head);
	if (NEAR[phrase]) NEAR[phrase].forEach(push);
	push(head);
	(NEAR[head] ?? []).forEach(push);
	for (const w of words) if (w !== head) (NEAR[w] ?? []).forEach(push);
	for (const w of words) if (w !== head && w.length > 3) push(w);
	return out.slice(0, max);
}
