// A prop in a body's hands, as the inside measure (inside.mjs) reads it from the engine's own state (aux.holders,
// aux.grips): which forearms hold it on a frame, and which parts of that body are not told with it. A hand that holds,
// carries, pushes or places a prop has it at its forearm (the engine moves the prop with the hand); a body that holds a
// bouquet, a book or a sign against itself (kneeling with it, hugging it) has it against the chest, the neck, the head
// or the other arm as well. So on the frames a body holds a prop, its holding forearms are not told with that prop, and
// its other parts above the hips (spine, chest, neck, head, arms) are not told with it up to HELD_DEEPEST deep: deeper,
// the prop goes through the trunk and the part is told as any other. The hips and the legs of that body, every other
// body and every other prop are measured as ever.
import { INDEX as J } from "../rig17.js";

/** How deep (m) a held prop may sit in the upper body of the body that holds it before that part is told. */
export const HELD_DEEPEST = 0.2;
const FOREARM = [J.LeftForeArm, J.RightForeArm];
const UPPER = new Set(["Spine", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand"].map(n => J[n]));

/** The forearms of character c's hands that hold prop id on frame f (null: none). Who holds a prop on a frame: a
 *  character id, or "<id>:<side>" joined by "+" for hands of several (share.js); a prop in one hand alone names its hand
 *  in aux.grips; any other hold of c's (a carry, a push, a place) is both hands. */
export function holdingArms(aux, id, f, c) {
	const own = String(aux.holders?.[id]?.[f] ?? "").split("+").filter(h => h === c || h.startsWith(`${c}:`));
	if (!own.length) return null;
	const grip = aux.grips?.[id]?.[f], sides = own.flatMap(h => (h === c ? (grip?.c === c ? [grip.hand] : [0, 1]) : [h.endsWith(":L") ? 0 : 1]));
	return new Set(sides.map(i => FOREARM[i]));
}

/** Whether the part on joint `joint` of a body is not told with a prop it holds on that frame (arms: holdingArms, null
 *  when it does not hold it): another part above the hips than its holding forearms, as deep as depth() (m, worked out
 *  only for such a part) or less than HELD_DEEPEST. */
export const heldOff = (arms, joint, depth) => !!arms && UPPER.has(joint) && depth() <= HELD_DEEPEST;
