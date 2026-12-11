// The opening hooks an episode can choose from, with no import so the manual, the tool schemas (mcp/video-studio.mjs,
// bin/agent/video-studio-tools.mjs) and the plan's advice (plan-staging.mjs) read one list.

/** The opening hooks an episode can choose from: id -> what the first 2 s show. */
export const HOOKS = Object.freeze({
	"close-impact": "a close-up on a face with an impact or a crash zoom fx on the first word",
	"mystery-object": "an insert on the key object of the story, the question before its answer",
	"wide-action": "a wide shot in full action: the place and the stakes at once",
	"pull-back": "a reveal pulling back from a detail to the whole situation: move pull from a close-up or an insert",
	"freeze-rewind": "a frozen frame, fx freeze, then a jump back in time told by a toast or a tag: \"3 jours plus tôt\"",
	pov: "a point-of-view shot: what a character sees, from its eyes",
	"sound-first": "a sound over 0.5 s of dark plate, then the picture: a first 0.5 s shot of kind \"title\" with no overlay, under a sound event",
	screen: "a type \"screen\" overlay showing the message or the post that sets the story off",
});
export const HOOK_TYPES = Object.freeze(Object.keys(HOOKS));
/** How many earlier episodes of the folder the hook is compared with. */
export const HOOK_HISTORY = 3;
