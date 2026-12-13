// Turns whatever a Modal call returned as an error (a string, a Buffer/Uint8Array, an array of byte values, or a string that
// carries a printed byte dump such as "112, 95, 49 ..." or "<Buffer 70 5f ...>") into readable text, and keeps the useful tail,
// so the agent reads the real ffmpeg / Chrome error instead of a column of numbers.
const DECIMAL_RUN = /(?:\b\d{1,3}\s*,\s*){11,}\d{1,3}\b/g;
const HEX_BUFFER = /<Buffer((?:\s+[0-9a-f]{2})+)(?:\s*\.\.\.\s*\d+\s+more\s+bytes?)?\s*>/gi;

const isBytes = (value) => value instanceof Uint8Array || (Array.isArray(value) && value.length > 0 && value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255));
const decode = (bytes) => Buffer.from(bytes).toString("utf8");

function decodeDumps(text) {
	return text
		.replace(HEX_BUFFER, (_all, hex) => decode(hex.trim().split(/\s+/).map((h) => parseInt(h, 16))))
		.replace(DECIMAL_RUN, (run) => {
			const nums = run.split(/\s*,\s*/).map(Number);
			return nums.every((n) => n <= 255) ? decode(nums) : run;
		});
}

/** Readable text for any Modal error payload, cut to its last `max` characters (whole lines when possible). */
export function modalErrorText(value, max = 600) {
	if (value == null) return "";
	let text;
	if (isBytes(value)) text = decode(value);
	else if (typeof value === "string") text = decodeDumps(value);
	else if (typeof value?.message === "string") text = decodeDumps(value.message);
	else text = decodeDumps(String(value));
	text = text.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim();
	if (text.length <= max) return text;
	const tail = text.slice(-max);
	const nl = tail.indexOf("\n");
	return (nl > -1 && nl < max / 3 ? tail.slice(nl + 1) : tail).trim();
}
