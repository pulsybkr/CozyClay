import * as T from "three";
import { readVrmFace, bindFace, applyFace } from "../../src/vrm-face.js";
import { createVrmActing } from "../../src/vrm-acting.js";
import { skeletonFor } from "../../src/motion3/rigs/index.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildImportedRig } from "../../src/imported-rig-root.js";
import { carryPoseHands, carryPoseOnto } from "../../src/character-playback.js";
import { contactWeights } from "../../src/figure-arm-ik.js";
import { handCurlsAt } from "../../src/figure-hands.js";
import { holdEdgeWeight, heldObjectDelta, applyRigidDelta } from "../../src/figure-hand-frames.js";

const post = (path, body) => fetch("/" + path, { method: "POST", body });
const titles = ["Tasse", "Bouteille", "Téléphone", "Carton", "Échange sur table", "Échange en l’air"];
function shape(parent, size, pos, color, cylinder = false) {
	const geometry = cylinder ? new T.CylinderGeometry(size[0] / 2, size[0] / 2, size[1], 48) : new T.BoxGeometry(...size);
	const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color, roughness: 0.8 }));
	mesh.position.fromArray(pos);
	parent.add(mesh);
	return mesh;
}

async function render() {
	const { actors, shots, preview, skip } = await (await fetch("/data")).json();
	const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
	renderer.setSize(640, 642);
	const stage = new T.Scene(), loader = new GLTFLoader();
	for (const [i, a] of actors.entries()) {
		const gltf = await loader.loadAsync("/actor" + i);
		a.rig = buildImportedRig(gltf.scene, a.skin);
		const names = new Map();
		for (const [object, at] of gltf.parser.associations) if (object.isObject3D && Number.isInteger(at.nodes)) names.set(at.nodes, object.name);
		a.face = readVrmFace(gltf.parser.json, j => names.get(j) ?? gltf.parser.json.nodes?.[j]?.name ?? "");
		a.bound = bindFace(a.rig, a.face);
		stage.add(a.rig);
	}
	stage.background = new T.Color(0xc4d2d7);
	stage.add(new T.HemisphereLight(0xfffcf6, 0xf3eeee, 1.8));
	const sun = new T.DirectionalLight(0xfff4e3, 1.85);
	sun.position.set(-2, 4, 3);
	stage.add(sun);
	const grid = new T.GridHelper(12, 60, 0x829da1, 0xafc3ca);
	stage.add(grid);
	shape(stage, [1.2, 0.035, 0.6], [0, 0.7325, 0.55], 0xab896d);
	for (const x of [-0.57, 0.57]) for (const z of [0.3, 0.8]) shape(stage, [0.045, 0.72, 0.045], [x, 0.36, z], 0x51616a);
	const canvas = document.createElement("canvas");
	canvas.width = 1280; canvas.height = 720;
	const ctx = canvas.getContext("2d");
	const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
	function view(target, offset, width, x) {
		camera.zoom = 2 / width;
		camera.position.fromArray(target).add(new T.Vector3(...offset));
		camera.lookAt(...target);
		camera.updateProjectionMatrix();
		renderer.render(stage, camera);
		ctx.drawImage(renderer.domElement, x, 78);
	}
	for (const shot of shots) {
		const { i, tracks, item, prop, hand, holder } = shot;
		const cast = i >= 4 ? actors : [actors[i % 2]];
		const acting = tracks.map((clip, j) => createVrmActing(skeletonFor(clip.rig), { clip, seed: cast[j].name, face: cast[j].face }));
		for (const a of actors) a.rig.visible = cast.includes(a);
		const group = new T.Group();
		stage.add(group);
		for (const p of item.parts ?? [{ size: item.size, at: [0, 0, 0] }]) {
			shape(group, p.size, p.at, [0x03787c, 0x1261bd, 0x304353, 0xbf7438, 0x138078, 0x138078][i], i === 1);
		}
		if (i === 3) shape(group, [0.048, 0.201, 0.251], [0, 0, 0], 0xe7be86);
		if (i === 2) shape(group, [0.063, 0.131, 0.001], [0, 0, 0.006], 0x739bb6);
		for (const f of preview ? [4, i >= 4 ? 45 : 48] : Array.from({ length: 100 }, (_, n) => n)) {
			if (!preview && skip[100 * i + f]) continue;
			const pos = prop.pos.slice(f * 3, f * 3 + 3), quat = prop.quat.slice(f * 4, f * 4 + 4);
			const output = [0, 1].map(() => document.createElement("canvas"));
			for (const c of output) { c.width = 1280; c.height = 720; }
			for (const after of [0, 1]) {
				const hands = tracks.map((t, j) => {
					const actor = cast[j], hp = t.hips.slice(f * 3, f * 3 + 3);
					const qs = t.bones.map((_, b) => t.rot.slice(4 * (f * t.bones.length + b), 4 * (f * t.bones.length + b + 1)));
					const opts = { ikWeights: contactWeights(t.contacts, f), handCurls: handCurlsAt(t.handPoses, f),
						grasps: after ? t.grasps : null, graspFrame: f };
					const { quats, weights } = after ? acting[j](f, f, qs, opts.ikWeights) : { quats: qs, weights: {} };
					carryPoseOnto(actor.rig, actor.skin.model, t.rig, quats, hp, opts);
					applyFace(actor.bound, weights);
					return carryPoseHands(actor.skin.model, t.rig, quats, hp, opts);
				});
				const delta = heldObjectDelta(hands[holder ? holder[f] - 1 : 0], hand[f], holdEdgeWeight(hand, f, 3, holder));
				const located = applyRigidDelta(delta, pos, quat);
				group.position.fromArray(located.pos);
				group.quaternion.fromArray(located.quat);
				for (const d of [0, 1]) {
					if (d) view(i === 0 ? [pos[0], pos[1] - 0.075 * (tracks[0].grasps.frames[f]?.[0].sip?.weight ?? 0), pos[2]] : pos, i === 0 ? [3, 0.45, 1.3] : i >= 4 ? [0.25, 0.8, 2] : [-1.6, 1.1, 2], [0.61, 0.48, 0.36, 0.68, 0.62, 0.62][i], 0);
					else view([0, 0.91, 0.12], i === 0 ? [3, 0.7, 1.5] : i >= 4 ? [0, 0.55, 4] : [-1.4, 0.8, 3], 2.08, 0);
					output[d].getContext("2d").drawImage(canvas, 0, 78, 640, 642, after * 640, 78, 640, 642);
				}
			}
			for (const [d, c] of output.entries()) {
				const g = c.getContext("2d");
				g.fillStyle = "#142532"; g.fillRect(0, 0, 1280, 78); g.fillRect(639, 78, 2, 642);
				g.font = "bold 22px sans-serif";
				g.fillStyle = "#ebc69c"; g.fillText("AVANT", 26, 34);
				g.fillStyle = "#79e1bf"; g.fillText("APRÈS", 666, 34);
				g.fillStyle = "white"; g.font = "18px sans-serif";
				for (const x of [26, 666]) g.fillText(titles[i] + "    /    " + cast.map(a => a.name).join(" + "), x, 60);
				g.font = "17px monospace";
				g.fillText((d ? "RALENTI  0,5×" : "TEMPS RÉEL") + "    " + String(f).padStart(2, "0") + " / 99", 1005, 46);
				const blob = await new Promise(resolve => c.toBlob(resolve, "image/jpeg", 0.95));
				await post((d ? "detail-" : "wide-") + String(100 * i + f).padStart(3, "0"), blob);
			}
		}
		stage.remove(group);
	}
	await post("done");
}
render().catch(e => post("error", String(e) + "\n" + e.stack));
