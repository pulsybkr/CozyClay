// Peak head turns, arm travel and finger flexion changes between adjacent
// frames. Use the same cast order and shot sequence as interaction-reel.mjs.
import { readFileSync } from "node:fs";
import { registerCastRigs } from "../../src/character-rig.js";
import { clipTrack } from "../../src/lowvis/studio/take.js";
import { dist, mul, T } from "../../src/motion3/compiler/math.js";
import { fixtures, scene, palms } from "./interaction-scenes.mjs";

const [file, first, second] = process.argv.slice(2);
const { members } = JSON.parse(readFileSync(file, "utf8"));
const actors = registerCastRigs([first, second].map(name => members[name].skin));
const rotation = (a, b) => {
	const r = mul(T(a), b);
	return 180 / Math.PI * Math.acos(Math.max(-1, Math.min(1, (r[0][0] + r[1][1] + r[2][2] - 1) / 2)));
};
const local = (pose, j) => mul(T(pose.out.R[pose.sk.parent[j]]), pose.out.R[j]);
function peaks(track, actor) {
	let prev;
	const result = {};
	function peak(k, v, f, bone) {
		if (!result[k] || v > result[k].v) result[k] = { v, f, bone };
	}
	for (let f = 0; f < track.frameCount; f++) {
		const now = palms(track, actor.model, f);
		if (prev) {
			const { sk, out } = now;
			peak("head", rotation(prev.out.R[sk.index.Head], out.R[sk.index.Head]), f, "Head");
			for (const side of ["Left", "Right"]) {
				const hand = sk.index[side + "Hand"];
				peak("hand", 1000 * dist(prev.out.P[hand], out.P[hand]), f, side);
				for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) for (let n = 1; n <= 3; n++) {
					const j = sk.index[side + "Hand" + finger + n];
					if (j !== undefined) peak("finger", rotation(local(now, j), local(prev, j)), f, sk.names[j]);
				}
			}
		}
		prev = now;
	}
	return Object.values(result).map(({ v, f, bone }) => v.toFixed(1) + "@" + f + "/" + bone).join(" ");
}

for (const [i, [id, size]] of fixtures.entries()) {
	const { clip, spec, item } = scene(id, size);
	for (const j of clip.characters.keys()) {
		const actor = actors[clip.characters.length > 1 ? j : i % 2];
		const track = clipTrack(clip, j, { spec, scene: { props: [item] }, existing: { props: { bottle: { cylinder: true } } } });
		console.log(id, j, peaks({ ...track, grasps: null }, actor), "=>", peaks(track, actor));
	}
}
