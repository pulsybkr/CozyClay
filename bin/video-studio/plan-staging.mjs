// Staging advice in video_plan's answer (never a refusal): the opening hook the agent declares (video_plan { hook }),
// recorded in timeline.json and compared with the last episodes of the same episodes/ folder, and the sets that no wide
// shot ever shows. The manual (manual.mjs) prints the same catalogue, so the advice and the instructions cannot drift.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { normalizeSizeKey } from "./framing.mjs";
import { isGraphicKind } from "./overlay-cues.mjs";
import { HOOK_HISTORY, HOOK_TYPES, HOOKS } from "./hook-catalogue.mjs";

const WIDE = new Set(["EWS", "WS", "MWS"]);
const TIGHT = new Set(["ECU", "CU", "MCU"]);

/** The hook a timeline opened on: the declared one, else what its first shot shows (the close-up + impact the old manual asked for). */
export function timelineHook(timeline) {
	const declared = timeline?.hook?.type ?? (typeof timeline?.hook === "string" ? timeline.hook : null);
	if (declared) return String(declared);
	const first = timeline?.segments?.[0];
	if (!first) return null;
	if (first.kind === "insert") return "mystery-object";
	if (first.kind === "screen") return "screen";
	const within = 2 * Number(timeline.fps || 24);
	const hit = (timeline.fx ?? []).some((fx) => (fx.type === "impact" || fx.type === "crash_zoom") && Number(fx.frame) <= within);
	return first.size && TIGHT.has(normalizeSizeKey(first.size)) && hit ? "close-impact" : null;
}

function declaredHook(raw) {
	if (raw === undefined || raw === null || raw === "") return null;
	const type = String(typeof raw === "object" ? raw.type ?? "" : raw).trim().toLowerCase();
	return { type, ...(typeof raw === "object" && raw.note ? { note: String(raw.note) } : {}), source: "declared" };
}

/** The hooks of the last HOOK_HISTORY other episodes of the folder (newest timeline.json first): [{ slug, hook }]. */
function recentHooks(paths) {
	const root = dirname(paths.dir);
	let names;
	try { names = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== paths.slug).map((d) => d.name); } catch { return []; }
	const dated = names.map((slug) => ({ slug, file: join(root, slug, "timeline.json") })).filter(({ file }) => existsSync(file))
		.map((item) => ({ ...item, at: statSync(item.file).mtimeMs })).sort((a, b) => b.at - a.at).slice(0, HOOK_HISTORY);
	return dated.map(({ slug, file }) => {
		try { return { slug, hook: timelineHook(JSON.parse(readFileSync(file, "utf8"))) }; } catch { return { slug, hook: null }; }
	});
}

function hookAdvice(hook, recent) {
	const out = [];
	if (!hook) return [`Conseil (hook) : déclare le hook d'ouverture dans video_plan { hook } (${HOOK_TYPES.join(", ")}), choisi pour cette histoire.`];
	if (!HOOKS[hook.type]) return [`Conseil (hook) : type de hook « ${hook.type} » inconnu ; types : ${HOOK_TYPES.join(", ")}.`];
	if (hook.source === "inferred") out.push(`Conseil (hook) : aucun hook déclaré ; l'ouverture se lit comme « ${hook.type} ». Déclare-le dans video_plan { hook }.`);
	const same = recent.filter((r) => r.hook === hook.type);
	if (same.length) {
		const used = new Set(recent.map((r) => r.hook));
		const fresh = HOOK_TYPES.filter((t) => !used.has(t));
		out.push(`Conseil (hook) : « ${hook.type} » ouvre déjà ${same.length} des ${recent.length} derniers épisodes du dossier (${same.map((r) => r.slug).join(", ")}). Si l'histoire s'y prête, varie avec un autre hook : ${fresh.join(", ")}.`);
	}
	return out;
}

/** Sets with at least one scene shot and no wide shot (EWS/WS/MWS) among their segments: [{ set, segments }]. */
export function setsWithoutWide(segments = []) {
	const bySet = new Map();
	for (const seg of segments) {
		if (isGraphicKind(seg.kind)) continue;
		const entry = bySet.get(seg.set) ?? { set: seg.set, segments: 0, scene: false, wide: false };
		entry.segments += 1;
		if (!seg.kind || seg.kind === "scene") entry.scene = true;
		if (seg.size && WIDE.has(normalizeSizeKey(seg.size))) entry.wide = true;
		bySet.set(seg.set, entry);
	}
	return [...bySet.values()].filter((e) => e.scene && !e.wide).map(({ set, segments: count }) => ({ set, segments: count }));
}

const varietyAdvice = (segments) => setsWithoutWide(segments).map(({ set, segments: n }) =>
	`Conseil (variété) : le décor « ${set} » n'a aucun plan d'ensemble (EWS, WS ou MWS) sur ses ${n} plan(s). Pose le lieu : un plan large, un B-roll de lieu (kind "broll" : la façade, un détail du lieu, l'extérieur) ou un angle en plongée / contre-plongée (view "high" | "low").`);

/** { hook, advice } for timeline.json and video_plan's answer: the declared (or inferred) hook and the staging advice. */
export function planStaging({ episode, segments, fx, fps, paths }) {
	const declared = declaredHook(episode?.hook);
	const inferredType = declared ? null : timelineHook({ segments, fx, fps });
	const hook = declared ?? (inferredType ? { type: inferredType, source: "inferred" } : null);
	return { hook, advice: [...hookAdvice(hook, recentHooks(paths)), ...varietyAdvice(segments)] };
}
