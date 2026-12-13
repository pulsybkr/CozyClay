// The Studio protocol accepts ids of the form ^[A-Za-z0-9][A-Za-z0-9._:-]*$ only (src/studio-agent-protocol.js). A character or
// object id an agent wrote from a name ("Émilie", "grand vase") is turned into one here, so video_stills never fails later on
// Modal with StudioProtocolError; the name itself stays in `subject` / `name`.
const VALID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

/**
 * { id, changed } for a raw id. Valid ids stay as they are. Otherwise: accents stripped, spaces and slashes become "-", other
 * invalid characters are dropped, a leading symbol is cut; empty results fall back to `fallback`. A result already in `taken`
 * gets "-2", "-3"... so two names never share an id; the same name always gives the same id.
 */
export function toProtocolId(raw, { taken = new Set(), fallback = "item" } = {}) {
	const text = String(raw ?? "");
	if (VALID.test(text)) return { id: text, changed: false };
	let base = text.normalize("NFD").replace(/\p{M}+/gu, "").replace(/[\s/\\]+/g, "-").replace(/[^A-Za-z0-9._:-]/g, "").replace(/^[^A-Za-z0-9]+/, "").replace(/-{2,}/g, "-");
	if (!base) base = fallback;
	let id = base;
	for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
	return { id, changed: true };
}
