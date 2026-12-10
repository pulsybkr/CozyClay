#!/usr/bin/env node
// Lot A point 1 (bin/video-studio/motion-gate.mjs): normal hand/forearm contact (<= 60 mm) on a placed object is
// accepted without refusal; refusals on small objects or non-seats advise moving, shifting aside or holding (never
// "To sit on it", reserved for seats, beds and sofas); real body penetrations (e.g. 100 mm inside a table) stay refused.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HAND_TOUCH_MM, refusals, refusalText } from "../bin/video-studio/motion-gate.mjs";
import { videoMotionTools } from "../mcp/video-studio-motion.mjs";

const loadFixture = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(`./video-studio/fixtures/${name}`, import.meta.url)), "utf8"));

const xnly = loadFixture("p57-xnlyioidv-lettre.json");
const ujwh = loadFixture("p57-ujwhn9ajzkk-laptop.json");
const ep77 = loadFixture("p57-ep7708-table.json");

assert.equal(HAND_TOUCH_MM, 60, "normal hand/forearm touch allowance is 60 mm");

// 1. Real case from xnlyioidv-e S2: RightForeArm 52 mm inside placed lettre -> accepted
assert.deepEqual(refusals(xnly.cases.lettre_s2), [], "xnlyioidv-e S2: 52 mm RightForeArm on placed lettre is accepted");

// 2. Boundary around 60 mm on lettre: 60 mm accepted, 61 mm refused with move/hold advice (no sit)
const at60 = { ...xnly.cases.lettre_s2, rows: [{ ...xnly.cases.lettre_s2.rows[0], value: 60 }] };
assert.deepEqual(refusals(at60), [], "60 mm forearm contact on lettre is accepted");
const at61 = { ...xnly.cases.lettre_s2, rows: [{ ...xnly.cases.lettre_s2.rows[0], value: 61 }] };
const ref61 = refusals(at61);
assert.equal(ref61.length, 1, "61 mm forearm contact on lettre is refused");
assert.doesNotMatch(ref61[0].text, /To sit on it/i, "lettre refusal never advises sitting");
assert.match(ref61[0].text, /Move lettre aside.*hold/i, "lettre refusal advises moving aside or holding");

// 3. Real case from xnlyioidv-e S13: hanging lamp suspension_salon -> refused even at <= 60 mm, never advises sitting
const refSusp = refusals(xnly.cases.suspension_s13);
assert.equal(refSusp.length, 1, "suspension_salon 124 mm is refused");
assert.doesNotMatch(refSusp[0].text, /To sit on it/i, "suspension_salon never advises sitting");
assert.match(refSusp[0].text, /Move suspension_salon higher or aside/i, "suspension_salon advises moving higher or aside");
const susp55 = { ...xnly.cases.suspension_s13, rows: [{ ...xnly.cases.suspension_s13.rows[0], value: 55 }] };
assert.equal(refusals(susp55).length, 1, "hanging suspension at 55 mm is not dispensed as a placed object");

// 4. Real cases from ujwhn9ajzkk S1 (laptop, 2 parts, 78 mm Head) and S7 (phone, 51 mm Head)
const refLaptop = refusals(ujwh.cases.laptop_s1);
assert.equal(refLaptop.length, 1, "ujwhn9ajzkk S1: Head 78 mm inside laptop stays refused");
assert.doesNotMatch(refLaptop[0].text, /To sit on it/i, "laptop (even with 2 drawn parts) never advises sitting");
assert.match(refLaptop[0].text, /Move laptop aside.*hold/i, "laptop refusal advises moving aside or holding");

const laptopHand = {
	...ujwh.cases.laptop_s1,
	rows: [{ ...ujwh.cases.laptop_s1.rows[0], value: 56, note: "deepest part: RightForeArm; deeper than 18.9 mm on 10 frames, from f2 to f11" }],
};
assert.deepEqual(refusals(laptopHand), [], "placed laptop touched by RightForeArm at 56 mm is accepted");

const refPhone = refusals(ujwh.cases.phone_s7);
assert.equal(refPhone.length, 1, "ujwhn9ajzkk S7: Head 51 mm inside phone stays refused (not a hand/forearm)");
assert.doesNotMatch(refPhone[0].text, /To sit on it/i, "phone refusal never advises sitting");
assert.match(refPhone[0].text, /Move phone aside.*hold/i, "phone refusal advises moving aside or holding");

// 5. Real cases from ep-7708760859559955743: table_cuisine (58 mm hand accepted, 88 mm refused), table_r2_g (100 mm leg refused), chaise_papa (seat)
assert.deepEqual(refusals(ep77.cases.table_cuisine_s05_hand), [], "ep-7708 S05: RightForeArm 58 mm on table_cuisine is accepted");

const refTableDeep = refusals(ep77.cases.table_cuisine_s05_deep);
assert.equal(refTableDeep.length, 1, "ep-7708 S05: 88 mm inside table_cuisine stays refused");
assert.doesNotMatch(refTableDeep[0].text, /To sit on it/i, "table_cuisine never advises sitting");

const refTable100 = refusals(ep77.cases.table_r2_g_s11_100mm);
assert.equal(refTable100.length, 1, "ep-7708 S11: real defect 100 mm RightUpLeg inside table_r2_g stays refused");
assert.doesNotMatch(refTable100[0].text, /To sit on it/i, "table_r2_g never advises sitting");
assert.match(refTable100[0].text, /Move table_r2_g aside or stand char_a clear/i, "table_r2_g advises moving aside or standing clear");

// 6. Seats, beds and sofas KEEP "To sit on it"
const refChair = refusals(ep77.cases.chaise_papa_s04);
assert.equal(refChair.length, 1, "chaise_papa 213 mm is refused");
assert.match(refChair[0].text, /To sit on it: \[<frame>, "sit", \{on: "chaise_papa"\}\]/, "seat prop keeps To sit on it advice");

for (const seatId of ["canape_salon", "lit_enfant", "sofa", "bed", "fauteuil"]) {
	const [r] = refusals({ rows: [{ key: `inside:a>${seatId}`, who: "a", prop: seatId, value: 90, frame: 5, note: "deepest part: Hips" }] });
	assert.match(r.text, /To sit on it:/, `${seatId} is recognized as a seat/bed/sofa`);
}

// 7. Refusal header and MCP tool description carry the 60 mm rule
assert.match(refusalText(refTable100), /60 mm/, "refusalText states the 60 mm normal hand touch allowance");
const tools = videoMotionTools({ tool: (name, meta) => ({ name, ...meta }), text: (t) => t });
const animateTool = tools.find((t) => t.name === "video_animate_shot");
assert.match(animateTool.description, /60 mm.*seats, beds and sofas/i, "MCP video_animate_shot description documents the 60 mm rule and seat-only sit advice");

console.log("PASS verify-video-studio-p57 (small-object/hand-touch gate <= 60 mm, move/hold advice, sit reserved for seats, 3 real episode fixtures)");
