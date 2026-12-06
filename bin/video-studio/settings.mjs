// Video Studio's model choices, kept across restarts in the Studio's config folder (video-studio.json):
//   chef   { model, effort }: the director's preparation, review and finish turns (the conductor)
//   worker { model, effort }: each set's build and shoot turns (the sub-agent of that set)
//   motion { model, effort }: the motion writer the motion tool runs (motion-engine.mjs reads COZYCLAY_MOTION_MODEL /
//                             COZYCLAY_MOTION_EFFORT at every run, so applying it to process.env takes effect at once)
// A role left empty keeps what it does today: the turn uses the Agent box's model, the motion writer its default.
// Model keys are the Studio's ("<provider>/<id>", as GET /agent/models lists them).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const ROLES = ["chef", "worker", "motion"];
const EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);

const settingsFile = (env = process.env) => env.COZYCLAY_VIDEO_SETTINGS || join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "cozyclay", "video-studio.json");

function clean(value) {
	const out = {};
	for (const role of ROLES) {
		const model = typeof value?.[role]?.model === "string" ? value[role].model.trim() : "";
		const effort = EFFORTS.has(value?.[role]?.effort) ? value[role].effort : null;
		if (model) out[role] = { model, ...(effort ? { effort } : {}) };
	}
	return out;
}

export function readVideoSettings(env = process.env) {
	const file = settingsFile(env);
	try { return existsSync(file) ? clean(JSON.parse(readFileSync(file, "utf8"))) : {}; } catch { return {}; }
}

/** The motion choice on the process environment the motion writer reads; none chosen: the variables this file set are cleared. */
export function applyMotionSettings(settings = readVideoSettings(), env = process.env) {
	const motion = settings.motion;
	const ours = env.COZYCLAY_VIDEO_MOTION_SET === "1";
	if (motion) {
		env.COZYCLAY_MOTION_MODEL = motion.model.slice(motion.model.indexOf("/") + 1); // the writer looks a bare id up on each sign-in
		if (motion.effort) env.COZYCLAY_MOTION_EFFORT = motion.effort; else if (ours) delete env.COZYCLAY_MOTION_EFFORT;
		env.COZYCLAY_VIDEO_MOTION_SET = "1";
	} else if (ours) {
		delete env.COZYCLAY_MOTION_MODEL;
		delete env.COZYCLAY_MOTION_EFFORT;
		delete env.COZYCLAY_VIDEO_MOTION_SET;
	}
}

export function writeVideoSettings(value, env = process.env) {
	const settings = clean(value);
	const file = settingsFile(env);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
	applyMotionSettings(settings, env);
	return settings;
}

/** The model a director step's turn runs on: the chef's for preparing and reviewing, the worker's for a set. */
export function stepAgent(kind, settings = readVideoSettings()) {
	const role = kind === "build" || kind === "shoot" ? settings.worker : settings.chef;
	return role ? { model: role.model, ...(role.effort ? { effort: role.effort } : {}) } : null;
}
