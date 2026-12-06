// What the video director says and checks more for a long episode (length.mjs: format "long", a few minutes to a quarter
// of an hour): a script in acts on the seven-beat What If formula, a plan made act by act, sets that come back in later
// acts, a shoot cut into one motion call per act, a render that may need several calls. director-messages.mjs and
// director-gate.mjs call these; a short episode never reaches them.
import { existsSync } from "node:fs";
import { episodePaths, readEpisode, writeEpisode } from "./episode.mjs";
import { beatBudget, lengthProfile, normalizeLength, SPOKEN_WORDS_PER_SEC, targetWords } from "./length.mjs";
import { planEpisode } from "./plan.mjs";

const minutes = (sec) => `${Math.round(sec / 60)} minutes`;
const MOTION_BLOCK_SHOTS = 14; // beyond this many shots a set's motion is written act by act

/** The idea branch's script request, for a long target. */
export function longScriptRequest({ idea, targetSec }) {
	const budget = beatBudget(targetSec), profile = lengthProfile({ targetSec });
	const beats = budget.map((beat) => `   ${beat.n}. ${beat.label} : environ ${beat.sec} s, ${beat.words} mots. ${beat.brief}.`).join("\n");
	return `Écris le script de narration d'une vidéo LONGUE (environ ${minutes(targetSec)}, ${targetSec} s) à partir de cette idée : « ${idea} ». Compte ${targetWords(targetSec)} mots en tout (la voix dit environ ${String(SPOKEN_WORDS_PER_SEC).replace(".", ",")} mots par seconde) : compte-les avant d'appeler video_voice, chaque caractère coûte.
Structure en actes qui suivent la formule « What if » en sept temps, avec ce poids :
${beats}
Découpe les temps 3 et 4, les plus longs, en plusieurs actes d'environ 60 à 90 s chacun : environ ${profile.actHint} actes en tout, jamais un acte de plus de 2 minutes. Chaque acte monte d'un cran, a son lieu et son enjeu, et finit sur une relance.
Règles d'écriture : deuxième personne, présent, phrases courtes (3 à 8 mots) ; chaque phrase est une image qui se lit dans un plan sans texte à l'écran ; le pouvoir a son mot, dit à chaque démonstration ; une vraie donnée chiffrée et sourcée au temps 4 (fais le calcul, mets-le dans science: [{ claim, working, source }], jamais un chiffre inventé) ; finis sur une question ou une menace, jamais sur une résolution. Pas de vraie personne, pas de marque. Un lieu peut revenir dans plusieurs actes.
Le script est un tableau : une phrase par ligne, dans l'ordre de l'histoire, sans titre d'acte (tout ce qui est écrit est dit).`;
}

/** Added to the setup message's plan step for a long episode. */
export function longPlanRules({ slug, targetSec }) {
	const profile = lengthProfile({ targetSec });
	return `   - ÉPISODE LONG (~${minutes(targetSec)}, plusieurs centaines de mots, ${Math.round(targetSec / 2.7)} plans environ) : planifie ACTE PAR ACTE, pas en un seul appel. Un appel video_plan { slug: "${slug}", merge: true, acts: [{ id, title, beat, fromShot }], sets, shots, edit } par acte : il AJOUTE ses décors (sets, par id), ses plans (shots, par id), ses coupes (edit, dans l'ordre) et son acte à ce que l'épisode contient déjà. fromShot = l'id du premier plan de l'acte ; beat = le temps de la formule (cold-open, premise, fun, cost, notices, choice, cliffhanger). Donne à chaque plan un id unique et lisible (a3-07). Quand tous les actes sont posés, un dernier video_plan { slug: "${slug}" } sans rien d'autre compile et te donne pace.
   - Décors réutilisés : un lieu que l'histoire revisite dans un autre acte est le MÊME décor (même id dans sets, même environment), avec d'autres caméras ; ne crée jamais un second décor pour la même pièce. Ils seront construits une fois, au premier acte qui les visite. Compte 8 à 20 décors pour toute la vidéo.
   - Rythme : l'ouverture coupe vite (${profile.openingMinCutsPerMin} coupes par minute ou plus sur les ${profile.openingSec} premières secondes), puis des plans de 2,7 s en médiane ; un plan tenu jusqu'à ${profile.holdWarnSec} s n'est permis que s'il s'y passe quelque chose (action visible) et reste rare (moins de 10 % des plans). Chaque coupe change la taille de plan. Lis pace.warnings du dernier video_plan et corrige : ouverture lente, plan trop long, acte mou (moins de ${profile.minActCutsPerMin} coupes par minute), durée à plus de 20 % de la cible.`;
}

/** The set's place in the acts, for its build and shoot messages ("" when the episode has no acts). */
export function actsContext(timeline, setId, shots = []) {
	const acts = (timeline?.acts ?? []).filter((act) => act.sets.includes(setId));
	if (!acts.length) return { text: "", blocks: [] };
	const byAct = acts.map((act) => ({ act, shots: shots.filter((shot) => act.shotIds.includes(shot.id)) })).filter((block) => block.shots.length);
	const where = byAct.map(({ act, shots: ids }) => `acte ${act.id} « ${act.title} » (${ids.map((shot) => shot.id).join(", ")})`).join(" ; ");
	const revisit = byAct.length > 1 ? ` Ce lieu est revisité dans ${byAct.length} actes : c'est un seul décor, construit une fois, que les actes suivants montrent sous d'autres caméras. Pense à tous ces plans, de tous les actes.` : "";
	return { text: `\nCe décor sert dans : ${where}.${revisit}`, blocks: byAct };
}

/** The shoot message's motion instruction for a set with many shots: one call per act (the engine writes a few shots well, not forty). */
export function motionBlocksNote(blocks, shots) {
	if (shots.length <= MOTION_BLOCK_SHOTS || blocks.length < 2) return "";
	const lines = blocks.map(({ act, shots: inAct }) => `   - acte ${act.id} : images ${Math.min(...inAct.map((s) => s.start))}–${Math.max(...inAct.map((s) => s.end))}`);
	return `\n   Ce décor a ${shots.length} plans : au lieu d'un seul appel motion sur toute sa durée, fais un appel motion par acte, dans l'ordre, chacun sur les images de ses plans seulement (les personnages repartent d'où le bloc précédent les a laissés) :\n${lines.join("\n")}`;
}

export function longFinishNote() {
	return "\nLa vidéo est longue : le rendu des clips peut demander plusieurs appels. Si video_render_clips est coupé ou répond qu'il reste des plans, relance-le tel quel : les plans déjà rendus sont repris du cache, rien n'est refait. Ne rends pas de plans par script.";
}

/** What a long episode's plan must have beyond a short's, read from timeline.json. */
export function longSetupIssues(facts) {
	const timeline = facts.timeline;
	if (timeline?.format !== "long") return [];
	const issues = [], acts = timeline.acts ?? [];
	if (!acts.length) issues.push("épisode long sans actes : planifie acte par acte avec video_plan { merge: true, acts: [{ id, title, beat, fromShot }], … }");
	else if (acts.length < 5) issues.push(`${acts.length} actes seulement : la formule en demande au moins 5 (cold open, prémisse, partie amusante, moins amusante, menace, choix, cliffhanger)`);
	const target = Number(timeline.targetSec) || 0;
	if (target && Math.abs(timeline.durationSec - target) > target * 0.25) issues.push(`la vidéo dure ${Math.round(timeline.durationSec)} s pour une cible de ${target} s : réécris le script (episode.script) ou allonge la narration, puis relance video_voice et video_plan`);
	return issues;
}

/** The director's own choice of length wins over what the agent typed into video_create_episode: written into the episode, then planned again. */
export function ensureEpisodeLength(input, slug, rootDir) {
	const wanted = normalizeLength(input);
	if (wanted.format === "short" && !wanted.targetSec) return false;
	const paths = episodePaths(slug, { rootDir });
	if (!existsSync(paths.episodeFile)) return false;
	const { episode } = readEpisode(slug, { rootDir });
	if (episode.format === wanted.format && episode.targetSec === wanted.targetSec) return false;
	writeEpisode(slug, { ...episode, ...wanted }, { rootDir });
	if (existsSync(paths.timelineFile)) { try { planEpisode({ slug, rootDir }); } catch { /* the plan is redone by the agent's next video_plan */ } }
	return true;
}
