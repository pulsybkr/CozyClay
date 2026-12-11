/**
 * A second MCP session on a live port another session already owns (another CLI's MCP server, or the Studio) drives
 * that hub as a controller (LIVE-PROTOCOL.md, "Controller role") instead of staying blind: a live tool goes to the
 * owner, which runs its own registry tool against the editor of this session's lane (COZYCLAY_LIVE_LANE=<slug>, an
 * editor tab opened with ?lane=<slug>). With no editor in the lane the tool runs here, in memory: the owner's
 * in-memory scene is never shared between sessions.
 */
import { connectController, discoverEndpoint } from "../bin/live/client.mjs";
import { parseLiveLane } from "./live-lane.mjs";

/** COZYCLAY_LIVE_LANE as a lane slug; an invalid value is refused rather than silently widened to every editor. */
export function liveLaneFromEnv(env = process.env) {
	const raw = String(env.COZYCLAY_LIVE_LANE ?? "").trim();
	if (!raw) return null;
	const parsed = parseLiveLane(`/live/${raw}`);
	if (!parsed.ok) throw new Error(`COZYCLAY_LIVE_LANE "${raw}" is not a lane slug (letters, digits, - and _).`);
	return parsed.lane;
}

export function createLiveRelay({ port, lane = null, connect = connectController, discover = discoverEndpoint } = {}) {
	let link = null;
	const open = () => (link ??= Promise.resolve()
		.then(() => connect({ port, token: discover(port).token, lane }))
		.catch((error) => { link = null; throw error; }));
	const send = async (frame) => {
		const controller = await open();
		let reply;
		try {
			reply = await controller.request(frame);
		} catch (error) {
			// The owner went away or restarted: the next call discovers it again.
			link = null;
			controller.close();
			throw error;
		}
		if (!reply.ok) throw Object.assign(new Error(reply.error?.message ?? "The live hub refused the request."), { code: reply.error?.code });
		return reply.value;
	};
	const editors = async () => {
		try {
			return (await send({ type: "status" })).editors ?? [];
		} catch {
			return [];
		}
	};
	const statusText = (list) => {
		const where = `port ${port}${lane ? `, lane "${lane}"` : ""}`;
		const rows = list.map((entry) => {
			const label = [entry.meta?.project, entry.meta?.scene].filter(Boolean).join(" / ");
			return `  ${entry.handle}${label ? ` — ${label}` : ""}`;
		});
		return `Live editor connected through the hub another session owns (${where}). Workspaces:\n${rows.join("\n")}`;
	};
	return {
		port,
		lane,
		editors,
		/** Run a registry tool in the hub owner, routed to this lane's editor (live_status answers from this lane's status). */
		async callTool(name, args = {}, list = null) {
			if (name === "live_status") return { content: [{ type: "text", text: statusText(list ?? await editors()) }] };
			const { workspace_handle: workspaceHandle, ...rest } = args;
			return send({ type: "tool", name, args: rest, ...(workspaceHandle === undefined ? {} : { workspaceHandle }) });
		},
		close() {
			void link?.then((controller) => controller.close(), () => {});
			link = null;
		},
	};
}

/** Wrap a tool so it runs in the hub owner while `getRelay()` gives a relay whose lane has an editor; else here. */
export const relayFirst = (name, run, getRelay) => async (args = {}) => {
	const relay = getRelay();
	const list = relay ? await relay.editors() : [];
	return list.length ? relay.callTool(name, args, list) : run(args);
};
