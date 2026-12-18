// A vehicle warning of video_plan (lot véhicules, 18/12, advice only, never a refusal): the engine plays a body badly
// INSIDE a car, a bus, a taxi, a lift (roof, pillars and wheel across the faces, the body refused "inside", a car built in
// blocks), so a plan that puts someone in one is told to play the scene beside it. The text read is the shot's action and
// its set's description (environment), French and English, accents stripped. Keywords only: another wording is not seen.
const plain = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’]/g, " ");
const list = (items, max = 5) => (items.length > max ? `${items.slice(0, max).join(", ")} +${items.length - max}` : items.join(", "));
const NOUN = "(?:voiture|auto|automobile|vehicule|bus|autobus|autocar|car|taxi|cab|camion|camionnette|fourgon|ambulance|ascenseur|cabine|metro|tram|train|avion|van|truck|lorry|suv|limo|limousine|elevator|lift|subway|plane|habitacle)";
const NOT_PLACE = "(?!\\s+(?:park|parking|wash|lavage|garage|station|stop|arret|gare|depot|dealer\\w*|show|salon|door|porte)\\b)";
const ART = "(?:(?:the|a|an|his|her|their|my|our|this|that|la|le|l|les|une|un|sa|son|leur|cette|ce|ma|mon|ta|ton)\\s+)?";
// a person who gets in or out is not inside: "monte dans la voiture", "gets into the taxi", "sort de..."
const ENTRY = new RegExp(`\\b(?:mont\\w*|entr\\w*|grimp\\w*|sort\\w*|descend\\w*|saut\\w*|se jet\\w*|get|gets|got|getting|climb\\w*|step\\w*|enter\\w*|exit\\w*|leav\\w*|jump\\w*|run|runs|rush\\w*|walk\\w*)\\s+(?:\\w+\\s+){0,2}(?:dans|in|into|inside)\\s+${ART}(?:\\w+\\s+)?${NOUN}\\b`, "g");
const INSIDE = new RegExp(
	`\\b(?:dans|inside|in|into|within)\\s+${ART}(?:\\w+\\s+)?${NOUN}\\b${NOT_PLACE}`
	+ "|\\bau volant\\b|\\b(?:at|behind) the wheel\\b|\\b(?:conduit|conduisent|conduisant|conduire|conduis\\w*|driving|drives|driver|chauffeur)\\b"
	+ "|\\bsiege (?:passager|arriere|avant|conducteur)\\b|\\b(?:passenger|driver|back|rear|front) seat\\b|\\bbackseat\\b"
	+ `|\\ba l arriere (?:de|du) ${ART}${NOUN}\\b|\\bin the back of ${ART}${NOUN}\\b`,
);
/** True when a text puts someone in a vehicle or a tight place (not next to it, not getting in or out). */
export const insideVehicle = (text) => INSIDE.test(plain(text).replace(ENTRY, " "));

/**
 * One line: the scene shots whose action, or whose set's description (setTexts: Map set key -> text), puts a character
 * in a vehicle, with the mise en scène to write instead.
 */
export function vehicleAdvice(scene, shots, setTexts = new Map()) {
	const setHit = new Map();
	const hit = scene.filter((seg) => {
		if (!setHit.has(seg.set)) setHit.set(seg.set, insideVehicle(setTexts.get(seg.set)));
		return insideVehicle(shots.get(seg.shot)?.action) || setHit.get(seg.set);
	});
	if (!hit.length) return [];
	return [`Vehicle: ${list(hit.map((seg) => `${seg.id} (${seg.shot})`))} put a character inside a vehicle or a tight place (car, bus, taxi, truck, lift, cabin); the engine plays bodies badly in there (roof, pillars and wheel across the faces, a body refused "inside"). Play it beside the vehicle: standing by the door, leaning on it, sitting on the bonnet or the boot, talking through the open window from outside, or just stepped out of it. Import the vehicle from the library (never build it in blocks). For a ride: a B-roll of the vehicle seen from outside, and the face in close-up on a plain background. Keywords only (dans la voiture, au volant, in the car, at the wheel, in the taxi, the lift...): another wording is not seen.`];
}
