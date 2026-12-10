// Live hub path routing for episode-scoped lanes: /live (default global lane) and /live/<slug>.
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** Parse a WebSocket upgrade request URL into `{ ok, lane }` where `lane` is `null` for `/live` or lowercase slug for `/live/<slug>`. */
export function parseLiveLane(rawUrl = "/live") {
	let pathname;
	try {
		pathname = new URL(String(rawUrl || "/live"), "http://127.0.0.1").pathname;
	} catch {
		return { ok: false, lane: null };
	}
	if (pathname === "/live" || pathname === "/live/") return { ok: true, lane: null };
	if (!pathname.startsWith("/live/")) return { ok: false, lane: null };
	const rest = pathname.slice("/live/".length).replace(/\/+$/, "");
	if (!rest || rest.includes("/") || !SLUG_RE.test(rest)) return { ok: false, lane: null };
	return { ok: true, lane: rest.toLowerCase() };
}

/** WebSocketServer `verifyClient` callback accepting `/live` and `/live/<slug>`. */
export function verifyLiveClient(info) {
	return parseLiveLane(info?.req?.url).ok;
}

/** Filter connected workspace handles to those belonging to `lane` (null lane returns all handles for backward compatibility). */
export function handlesInLane(editors, workspaceLanes, lane = null) {
	if (!lane) return [...editors.keys()];
	return [...editors.keys()].filter((handle) => (workspaceLanes.get(handle) ?? null) === lane);
}

/** True when `controllerLane` should receive events/status for an editor in `editorLane`. */
export function laneMatches(controllerLane, editorLane) {
	return !controllerLane || controllerLane === (editorLane ?? null);
}

/** Build the WebSocket URL for a live hub lane (`/live` or `/live/<slug>`). */
export function liveLaneUrl(port, slug = null) {
	const lane = slug ? String(slug).trim().toLowerCase() : "";
	if (lane && !SLUG_RE.test(lane)) throw new Error(`Invalid live lane slug "${slug}".`);
	return `ws://127.0.0.1:${port}/live${lane ? `/${lane}` : ""}`;
}
