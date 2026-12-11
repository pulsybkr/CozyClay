// The /live/<slug> lane an editor tab joins on the live hub (mcp/live-lane.mjs is the hub's half): `?lane=<slug>` in
// the Studio URL. An MCP session started with COZYCLAY_LIVE_LANE=<slug> on a port another session owns reaches only
// the tabs of its lane, so several CLIs share one port, each on its own project.
const LANE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const resolveLiveLane = (search = globalThis.location?.search ?? "") => {
	const lane = new URLSearchParams(search).get("lane")?.trim().toLowerCase();
	return lane && LANE_RE.test(lane) ? lane : null;
};
