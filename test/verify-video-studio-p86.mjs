// The "too dark" exposure advice never lowers the light: it raises ambient (0,9 à 1,4) and never says to lower it or to
// set a neutral 0,4 à 0,5 (which darkens a set whose ambient was higher). The burnt-out advice keeps its direction.
import assert from "node:assert/strict";
import { exposureIssues } from "../bin/video-studio/exposure.mjs";
import { lightGuide } from "../bin/video-studio/director-light.mjs";
import { colorFadeIssues } from "../bin/video-studio/color-fade.mjs";

const advise = (luma) => exposureIssues([{ id: "S1", png: Buffer.alloc(0) }], { measure: () => luma })[0];
const dark = advise(30), burnt = advise(240);
assert.ok(advise(130) === undefined, "a clear picture raises nothing");

// Every ambient value the dark advice names is at least 0,9: it cannot propose less than a high current ambient.
const ambientValues = [...dark.matchAll(/ambient[^;,)]*?(\d,\d+)(?: à (\d,\d+))?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean).map((v) => Number(v.replace(",", ".")));
assert.ok(ambientValues.length >= 2, `dark names the ambient range: ${dark}`);
assert.ok(Math.min(...ambientValues) >= 0.9, `dark proposes no ambient under 0,9: ${ambientValues}`);
assert.doesNotMatch(dark, /ambient neutre|0,4 à 0,5|baisse[^;,]*ambient|abaisse(?!r)/i, "dark never says to lower ambient or to go neutral");
// A low current ambient is told to go up, a high one is told not to come down.
assert.match(dark, /remonte ambient à 0,9 à 1,4 si elle est plus basse/);
assert.match(dark, /jamais l'abaisser sur une image sombre/);
assert.match(dark, /spot-light \(shadow: true/);
assert.match(dark, /des murs et un sol plus clairs/);

// Burnt-out: direction unchanged (lamps down, exposure 1,2 à 1,3, moderate ambient).
assert.match(burnt, /baisse d'abord l'intensité des lampes/);
assert.match(burnt, /exposure vers 1,2 à 1,3/);
assert.match(burnt, /ambient neutre \(0,4 à 0,5\)/);

// The other texts agree: no general "ambient 0,4 à 0,5" as a target any more.
assert.match(lightGuide({ interior: true }), /ambient 0,4 à 0,5 au moins \(0,9 à 1,4 si l'image est sombre ; ne la baisse jamais si elle est plus haute\)/);
const fade = colorFadeIssues([{ id: "S1", size: "WS", png: execGray() }])[0];
assert.match(fade, /ambient au moins 0,4 à 0,5, sans baisser une plus haute/);

function execGray() {
	return execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=0x808080:s=64x64", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"], { maxBuffer: 1 << 20 });
}
import { execFileSync } from "node:child_process";
console.log("PASS verify-video-studio-p86 (dark advice raises ambient to 0,9-1,4 and never lowers it; burnt advice unchanged)");
