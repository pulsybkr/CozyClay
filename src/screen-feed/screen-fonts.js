/**
 * The faces a screen's SVG needs inside its own <style>: an SVG drawn as an image cannot see the page's fonts, so the
 * bundled woff2 files (public/fonts, the folder the flat overlays are drawn with, overlay-render.mjs) are fetched once and
 * written into the SVG as data URIs. Only the faces the SVG names are added (the emoji faces only for a symbol outside Latin).
 */
const FACES = [
	["CCMono", "jetbrains-mono-400-latin.woff2", "400", "normal"],
	["CCMono", "jetbrains-mono-500-latin.woff2", "500", "normal"],
	["CCTitle", "inter-latin.woff2", "100 900", "normal"],
	["CCHand", "caveat-latin.woff2", "400 700", "normal"],
	["CCSerif", "instrument-serif-latin.woff2", "400", "normal"],
	["CCEmoji", "noto-emoji-symbols.woff2", "400", "normal"],
	["CCEmoji", "noto-emoji-faces.woff2", "400", "normal"],
];
const NON_LATIN = /[^\s\u0021-\u024F\u2000-\u206F\u2190-\u21FF]/u;
const files = new Map();

function toBase64(buffer) {
	const bytes = new Uint8Array(buffer);
	let text = "";
	for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(text);
}

const fontUrl = (file) => `${import.meta.env?.BASE_URL ?? "/"}fonts/${file}`.replace(/^\/{2,}/, "/");

/** The woff2 as a data URI (cached); null when it cannot be fetched (the SVG then falls back to the page-less default face). */
function faceData(file) {
	if (!files.has(file)) {
		files.set(file, fetch(fontUrl(file)).then((res) => (res.ok ? res.arrayBuffer() : null)).then((buffer) => (buffer ? `data:font/woff2;base64,${toBase64(buffer)}` : null), () => null));
	}
	return files.get(file);
}

/** The @font-face rules the SVG's text needs. */
async function fontCssFor(svg) {
	const wanted = FACES.filter(([family]) => (family === "CCEmoji" ? NON_LATIN.test(svg) : svg.includes(family)));
	const rules = await Promise.all(wanted.map(async ([family, file, weight, style]) => {
		const data = await faceData(file);
		return data ? `@font-face{font-family:'${family}';font-weight:${weight};font-style:${style};src:url(${data}) format('woff2');}` : "";
	}));
	return rules.join("");
}

/** The same SVG with its faces inside: <svg ...><style>faces</style>... */
export async function withFonts(svg) {
	const css = await fontCssFor(svg);
	return css ? svg.replace(/^(<svg[^>]*>)/, `$1<style>${css}</style>`) : svg;
}
