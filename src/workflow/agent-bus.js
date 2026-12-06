// Where the Studio's Agent box can be reached from the rest of the page: the mounted panel's queue registers
// { send(text, options?), store } here (agent-queue.js connect), so a page feature such as the video director
// (video-director-client.js) can start a turn as if the user had typed it and follow it in the same chat store.
let current = null;
const watchers = new Set();

const tell = () => { for (const watcher of [...watchers]) watcher(current); };

/** registerStudioAgent({ send(text, options?), store }) -> unregister(). options: { model, effort, attachments } as a queued row's, null: the composer's. The last panel mounted wins. */
export function registerStudioAgent(agent) {
	current = agent;
	queueMicrotask(tell);
	return () => { if (current === agent) { current = null; tell(); } };
}

/** The Studio Agent box now: { send(text), store } or null when none is mounted. */
export const studioAgent = () => current;

/** watchStudioAgent(fn) -> unwatch(); fn(agent | null) whenever a box is mounted or goes away. */
export function watchStudioAgent(fn) {
	watchers.add(fn);
	return () => watchers.delete(fn);
}
