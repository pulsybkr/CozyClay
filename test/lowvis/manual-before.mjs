// The writer's manual as it was before its rare words were told on use and the report rode on fields (prompt.mjs
// manualPart, manual-parts.mjs, harness.mjs): each part's detail put back where its line stands, the line rows back
// after the jump row, the sentence of THE TOOL on such detail out, and, where the variant has words, the gate sentence,
// the Missing line and the Install line as they were. The tests that pin the manual of before compare through it, so the
// rest of the text is shown byte-equal.
import { manualPart } from "../../src/lowvis/pi/prompt.mjs";

const LAUNCH = "    launch {to?:[x,z], heading?, vel?:[x,y,z]}   the body leaves the ground: from this frame to its next body action its\n    hips fly the path gravity gives, as high as that time in the air takes them, and it comes down on to, facing heading;\n    or it leaves with the velocity vel (m/s) and comes down where gravity brings it (detail on use).";
const LINES = "  Lines: a scene prop { id, line: { length, thick }, at, turn? } (no size) is a line: a rope, cable, strap. Its keys\n    tie {at, to, over?} | over {to} | untie {at?, to?} | hide | show, a hand's hold {prop: lineId, hand, at?} and\n    target {on: lineId, at}: at is metres along it from one end, to is {on: propId, at?}, {joint, of, at?} or\n    {world: [x,y,z]} (detail on use).";
const ON_USE = " A word marked (detail on use) has its detail told once: with the request when the scene or the motion you start from has it, else in the answer to the first call whose scene or spec has it.";
const REPORT = "\n3. Then send report, missing and install with your last call (the tool says what each is).";
const OLD_REPORT = "\n3. Then report in 2 or 3 sentences in the user's language (or as your last call's report), and end with one line:\nMissing: <what the engine could not express, or none>";
const INSTALL = "\nYour last compile is installed once you report; to keep it out, put the line Install: no before the Missing line and say why.";
// the lines on keys that pass a shared target, before a pose came to close a gap of 1 to 3 frames (flow.js joinKeys)
const FLOW_NOW = `    before it in that field ends, the field passes that target without stopping, at the speed the targets before and
    after give (per coordinate, a hand's in the body frame, within its most per frame; none in a coordinate that
    turns back there); one that starts while the key before still blends goes on with the part of the field's speed
    toward its target. A pose with no ease or fast whose keys there all start the same 1 to 3 frames (at most over/3)
    after such blends end starts that much earlier (hands only to body-frame points, no foot or elbow key, no verb
    but pose in the gap or on its frame, its look or aim key before ended; each target's frame stays). Not so: blends
    to or from "rest", of carry or place start and end at a stop; a hold's blend stops on its place.`;
const FLOW_WAS = `    before it in that field ends, the field is at the earlier key's target on that frame and passes it without
    stopping, at the speed the targets before and after give (per coordinate, a hand's in the body frame and no more
    than lets it be on that target on that frame at the most a hand moves per frame; none in a coordinate that turns
    back there); such a key that starts while the key before it still blends starts where the field's move of the
    frame before takes it and goes on with the part of that speed that goes toward its own target. Not so: a blend
    to "rest" and the blends of carry and place start from a stop and stop on their targets, a blend from "rest"
    starts at rest, and a hold's blend of a hand to its place stops on it.`;

// the lines lot V5 added (stiff arms): where "rest" hangs, the way back after a let-go (engine.js) and the arm row (prompt.mjs ARM_ROW)
// the level verb lot C4ab added to the prop layer (engine.js: how lit a prop is)
const LEVEL = text => text.replace(/\n +level \{to, over\?[^]*?\[30, "level", \{to: 1, over: 4\}\]\]/, "");
// the seat-high sit lot 1 of 2026-12-12 told (engine.js: sit {on} takes the seat, not the backrest)
const SEAT = text => text.replace(/sits on its highest seat-high part top under the hips \(0\.35-0\.74 m, scale 1; else the\n( +)highest top, told\) \(sit \{on, part\}: on that part's top\); on any/, (_, pad) => `sits on the highest part top under the hips (sit {on, part}: on that\n${pad}part's top), and on any`);
// the examples lot C1 added at the end of the SPEC text (engine.js: tip, launch, hide/show, {joint, of}, ride)
const EXAMPLES = text => text.replace(/\nExamples: a change the story tells[^]*?it stays on\)/, "");
// the alive layer lot V1 added to the upper layer (engine.js: breath, weight shift, drift; still: true)
const ALIVE = text => text.replace(/\n +A body whose feet and pelvis hold still[^]*?\(over 12 frames; at once on frame 0\)\./, "");
// the follow layer lot V2 added right after it (engine.js: succession and overshoot of free gestures)
const FOLLOW = text => text.replace(/\n +A free gesture is not a slide of every joint at once[^]*?as for the alive layer above\./, "");
// the travel response lot added after it (engine.js: the chest anticipates turns and stops on foot)
const TRAVEL = text => text.replace(/\n +A body that walks, runs or turns on foot[^]*?the clip of before\./, "");
const ARMS = text => EXAMPLES(text).replace(/\n +"rest": the hand hangs by the body[^]*?\(the arm row tells one held over 1 s\)/, "").replace(/\n +a hand a release or a place leaves holding nothing[^]*?its elbow has a target/, "").replace(/\n- arm held out \(advice only\)[^\n]*/, "");

// the grips and the give lot M2 added after hold (engine.js, grips.js)
const GRIPS = text => text.replace(/\n +hold \{prop, hand, grip\}[^]*?Nothing to write for to\. Example: [^\n]*/, "");
// the gestures between two bodies lot M4 added after give (engine.js, pairs.js)
const PAIRS = text => text.replace(/\n +touch \{to, where: [^]*?Example: a: \[\[20, "touch"[^\n]*/, "");

/** The text of systemPrompt(variant, off, ...) as the manual of before had it. */
export function manualBefore(text, variant = "base", off = []) {
	const part = name => manualPart(name, variant, off), [line, rows] = part("line").split("\nIts rows (THE NUMBERS):");
	let t = PAIRS(GRIPS(TRAVEL(FOLLOW(ALIVE(ARMS(LEVEL(SEAT(text)))))))).replace(FLOW_NOW, () => FLOW_WAS).replace(LAUNCH, () => `    ${part("launch")}`).replace(LINES, () => `  Lines: a scene prop { id, line: { length, thick }, at, turn? } (no size) is a line: a rope, cable, strap. The engine\n${line.replace(/^Lines: the engine\n/, "")}`)
		.replace(" mass: its kilograms (detail on use).", () => ` ${part("mass")}`).replace(ON_USE, "").replace(/(\n- jump between two frames: [^\n]*)/, (_, jump) => `${jump}${rows}`);
	if (part("tilt")) t = t.replace(/\nIn pose: tilt: \[pitch, roll\][^\n]*\(detail on use\)\./, () => `\n${part("tilt")}`);
	if (part("body")) t = t.replace(/ A character's scale is the size of its body, from [^\n]*?\(detail on use\)\./, () => ` ${part("body")}`);
	if (t.includes(REPORT)) t = t.replace("Numbers and pictures are information; the one gate is the report's (its field says when it is taken).", "Numbers and pictures are information, not a gate.").replace("leave it and name it in missing.", "leave it and name it in the Missing line.").replace(REPORT, `${OLD_REPORT}${variant === "studio" ? INSTALL : ""}`);
	return t;
}
