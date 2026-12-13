import assert from "node:assert/strict";
import { visualReport } from "../../bin/video-studio/visual-report.mjs";

const attack = '"><script>alert(1)</script>&';
const frame = { label: attack, png: Buffer.from([1, 2, 3]), frame: 41, local: 12 };
const html = visualReport({ slug: "demo", title: attack, shots: [
	{ id: "S1", subject: attack, focus: "hands", goal: attack, frames: [frame], issues: [{ code: attack, message: attack }] },
	{ id: attack, focus: attack, frames: [], issues: [] },
] });
assert.doesNotMatch(html, /<script>alert/);
assert.match(html, /&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;&amp;/);
assert.match(html, /2 plans · 1 capture/);
assert.match(html, /Plans avec alertes \(1\)/);
assert.match(html, /data:image\/png;base64,AQID/);
assert.match(html, /Image locale 12 · Décor 41/);
assert.match(html, /Mains/);
assert.match(html, /Aucune capture disponible/);
assert.equal(html.match(/<article class="alert">/g).length, 1);
assert.equal(html.match(/<script>/g).length, 1);
assert.match(html, /modal.showModal\(\)/);
const empty = visualReport({ slug: "demo", shots: [] });
assert.match(empty, /<h1>demo<\/h1>/);
assert.match(empty, /Aucun plan à examiner/);
assert.match(empty, /type="checkbox" disabled/);
console.log("PASS visual report, local images, escaping and missing captures");
