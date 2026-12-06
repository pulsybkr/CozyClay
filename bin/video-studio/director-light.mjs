// The light of a set: what the build turn is told (a readable picture, contrast from colour rather than from black, a
// light that reaches what it lights) and what the gate checks in the saved scene (a light whose range stops short of its
// target: a light fades to nothing at its range, so a stage spot 2.7 m from its mark with a 4 m range barely lights it).

/** The build turn's light lines. interior: the set is closed (its practicals, its ambient). */
export function lightGuide({ interior }) {
	return [
		"- La lumière : une image lisible d'abord. stage.lighting.exposure 1,2 à 1,4 et ambient 0,7 à 0,9, comme un anime : murs et sols dans des tons moyens à clairs, le visage de chaque personnage bien éclairé sur chaque plan, même la nuit ou pendant un concert ; une nuit se dit avec des bleus, des néons et des contre-jours, jamais avec une image sombre.",
		interior ? "- 2 à 3 lumières pratiques (point-light ou spot-light, shadow: true), une chaude et une froide, plus une lumière douce de face sur l'endroit où jouent les personnages (point-light à 2-3 m, range 0) ; glow sur les écrans et les lampes." : null,
		"- Chaque lumière atteint ce qu'elle éclaire : range au moins 1,5 fois sa distance à sa cible, ou 0 (sans limite). Un projecteur, une poursuite ou un spot de scène : spot-light placé haut (5 à 8 m dans une grande salle), aim sur le personnage ou la zone qu'il éclaire, range 0, angle 15 à 25°, intensité 10 à 20. Chaque lumière demandée dans « Lumière voulue » existe et touche sa cible.",
	].filter(Boolean).join("\n");
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The lights of a saved scene whose range stops before their target (a spot's aim, else the floor under the light). */
export function lightIssues(scene) {
	const issues = [];
	for (const o of scene?.objects ?? []) {
		const light = o?.renderer === "light" && !o.hidden ? o.light : null;
		const range = Number(light?.range) || 0;
		if (!light || range <= 0) continue;
		const at = { x: Number(o.x) || 0, y: Number(o.y) || 0, z: Number(o.z) || 0 };
		const aim = light.aim && Number.isFinite(Number(light.aim.x)) ? { x: Number(light.aim.x), y: Number(light.aim.y) || 0, z: Number(light.aim.z) || 0 } : { ...at, y: 0 };
		const reach = dist(at, aim);
		if (reach * 1.5 > range) issues.push(`la lumière « ${o.name || o.id} » n'éclaire presque plus sa cible (portée ${range} m pour ${reach.toFixed(1)} m) : range ${Math.ceil(reach * 1.5)} ou 0`);
	}
	return issues;
}
