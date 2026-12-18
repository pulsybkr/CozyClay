// A gesture with no sound (lot V3b, 18/12; advice in video_sfx's and video_mixcheck's answers, never at plan time: the
// sound does not exist yet). The action text of a scene shot names a gesture that makes a noise (tear, slam, slap, drop, ring,
// laugh, shout, steps...) and no sound event falls in the shot's window.
import { resolveCue } from "./plan.mjs";
import { isCharacterShot } from "./shot-kind.mjs";

const plain = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
const GESTURE = /\b(dechir\w*|claqu\w*|gifl\w*|frapp\w*|cogn\w*|pos(?:e|es|ent|er)|jet(?:te|tent|er)|lanc\w*|tomb\w*|port(?:e|ent|er)|sonn\w*|vibr\w*|verre|rit|rient|rire|cri(?:e|ent|er)|hurl\w*|applaudi\w*|(?:des|ses|les|ces) pas|cour(?:t|ent|ir)|tear\w*|slam\w*|slap\w*|knock\w*|drop\w*|ring\w*|throw\w*|thrown|fall\w*|smash\w*|shatter\w*|punch\w*|kick\w*|clap\w*|scream\w*|shout\w*|laugh\w*|footstep\w*|run|runs|running|buzz\w*|glass)\b/;
const MARGIN = 3; // frames either side of a shot: a sound may lead or trail its picture a little

/** Sound-less gesture shots as one line each kind of fix, or []. sound: episode.sound; words: words.json. */
export function gestureSoundAdvice({ timeline, words = [], sound = {} }) {
	const fps = Number(timeline?.fps || 24), shotStarts = {};
	for (const seg of timeline?.segments ?? []) if (!Object.hasOwn(shotStarts, seg.shot)) shotStarts[seg.shot] = seg.startFrame;
	const at = (cue) => { try { return resolveCue(cue, words, { fps, prevFrame: 0, lead: 0, shotStarts }); } catch { return null; } };
	const events = (Array.isArray(sound?.events) ? sound.events : []).map((ev) => at(Array.isArray(ev) ? ev[0] : ev?.at ?? (ev?.atWord != null ? `w:${ev.atWord}` : ev?.time != null ? `s:${ev.time}` : ev?.frame != null ? `f:${ev.frame}` : 0))).filter((f) => f != null);
	const shots = new Map((timeline?.shots ?? []).map((s) => [s.id, s]));
	const bare = [];
	for (const [id, shot] of shots) {
		const match = isCharacterShot(shot) ? plain(shot.action).match(GESTURE) : null;
		if (!match) continue;
		const segs = (timeline.segments ?? []).filter((seg) => seg.shot === id);
		if (!segs.some((seg) => events.some((f) => f >= seg.startFrame - MARGIN && f <= seg.endFrame + MARGIN))) bare.push(`${id} (${match[1]})`);
	}
	if (!bare.length) return [];
	return [`Gestures with no sound: ${bare.slice(0, 6).join(", ")}${bare.length > 6 ? ` +${bare.length - 6}` : ""} name a noisy gesture and no sound event falls in their shot. Add an event on each (sound.events: [{ at: "<cue>", clip, gain }]); a sound the library lacks is generated with a prompt in sound.clips (video_sfx_library first; generating is expected, the credits are there). Keywords only: a gesture written in other words is not seen.`];
}
