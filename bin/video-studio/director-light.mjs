// The light of a set: what the build turn is told (a readable picture, contrast from colour rather than from black, a
// light that reaches what it lights) and what the gate checks in the saved scene (a light whose range stops short of its
// target: a light fades to nothing at its range, so a stage spot 2.7 m from its mark with a 4 m range barely lights it).

/** The build turn's light lines. interior: the set is closed (its practicals, its ambient). */
export function lightGuide({ interior }) {
	return [
		"- La lumière et la palette : une image lisible et colorée d'abord. stage.lighting.exposure 1,2 à 1,4 et ambient 0,4 à 0,5 au moins (0,9 à 1,4 si l'image est sombre ; ne la baisse jamais si elle est plus haute) (vise exposure 1,3, hemiSky blanc chaud #fff6ea, hemiGround clair #d9ccb8 pour éviter un plafond gris) ; le visage de chaque personnage bien éclairé sur chaque plan, même la nuit ou pendant un concert ; une nuit se dit avec des bleus, des néons et des contre-jours, jamais avec une image sombre. Grandes surfaces à teintes franches et distinctes entre murs, sol et meubles (saturation 0,25 à 0,50, valeur 0,60 à 0,88), plafond clair non blanc ; évite un bleu ou gris très pâle (S < 0,2, V > 0,8) qui sort neutre à l'image. Côté master, un étalonnage neon 0,3 peut relever la couleur si besoin, sans vignette. Garde la variété des plans (plans larges inclus, sans tout centrer sur un personnage).",
		interior ? "- Intérieur (lumières pratiques) : clé en spot-light (shadow: true) près d'une fenêtre ou d'une source, 0,4 à 0,6 m sous le plafond, aim sur le sol où jouent les personnages, angle 45 à 50°, intensité 80 à 120, range 0. Autres lampes en point-light (shadow: false), faible intensité (1,5 à 2), à plus d'un mètre sous le plafond ; glow sur les écrans et les lampes." : null,
		"- Chaque lumière atteint ce qu'elle éclaire : range au moins 1,5 fois sa distance à sa cible, ou 0 (sans limite). Réserve shadow: true aux spot-light ; une point-light reste toujours à shadow: false. Un projecteur, une poursuite ou un spot de scène : spot-light placé haut (5 à 8 m dans une grande salle), aim sur le personnage ou la zone qu'il éclaire, range 0, angle 15 à 25°, intensité 10 à 20. Chaque lumière demandée dans « Lumière voulue » existe et touche sa cible.",
	].filter(Boolean).join("\n");
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The lights of a saved scene with a shadowed point-light or a range that stops before their target (a spot's aim, else the floor under the light). */
export function lightIssues(scene) {
	const issues = [];
	for (const o of scene?.objects ?? []) {
		const light = o?.renderer === "light" && !o.hidden ? o.light : null;
		if (!light) continue;
		if (light.type === "point" && light.shadow === true) {
			issues.push(`la point-light « ${o.name || o.id} » a shadow: true : mets shadow: false (une point-light à ombre n'éclaire rien en intérieur ; réserve shadow: true aux spot-light)`);
		}
		const range = Number(light?.range) || 0;
		if (range <= 0) continue;
		const at = { x: Number(o.x) || 0, y: Number(o.y) || 0, z: Number(o.z) || 0 };
		const aim = light.aim && Number.isFinite(Number(light.aim.x)) ? { x: Number(light.aim.x), y: Number(light.aim.y) || 0, z: Number(light.aim.z) || 0 } : { ...at, y: 0 };
		const reach = dist(at, aim);
		if (reach * 1.5 > range) issues.push(`la lumière « ${o.name || o.id} » n'éclaire presque plus sa cible (portée ${range} m pour ${reach.toFixed(1)} m) : range ${Math.ceil(reach * 1.5)} ou 0`);
	}
	return issues;
}
