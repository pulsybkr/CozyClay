// Child-process side of the Polyfork .mjs baker. The parent (bake-mjs.mjs) spawns this file with an empty
// environment, an empty temporary cwd, a hard kill deadline and, where Node supports it, the permission model.
// That process is the security boundary: node:vm below only keeps the module's globals small, it is not a sandbox.
// Protocol: stdin = JSON { id, mjsSource, params }; stdout = JSON { sizeM, glb (base64) }; errors on stderr + exit 1.
import vm from "node:vm";
import * as THREE from "three";
import * as BufferGeometryUtils from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

function rewritePolyforkModule(mjsSource) {
	if (typeof mjsSource !== "string" || !mjsSource.trim()) throw new Error("Empty Polyfork .mjs source.");
	const body = mjsSource
		.replace(/^\s*import\s+\*\s+as\s+(\w+)\s+from\s+["']three["'];?/gm, "const $1 = __THREE;")
		.replace(/^\s*import\s+\{([^}]+)\}\s+from\s+["']three\/(?:addons|examples\/jsm)\/utils\/BufferGeometryUtils\.js["'];?/gm, "const {$1} = __BGU;")
		.replace(/^\s*export\s+default\s+[^;\n]+;?/gm, "")
		.replace(/^\s*export\s+(?=(?:function|const|let|var)\s+)/gm, "");
	// Refuse any remaining static/dynamic imports: a clear error beats a vm SyntaxError.
	if (/^\s*import\s+/m.test(body) || /\bimport\s*\(/.test(body)) {
		throw new Error("Unsupported import statement in Polyfork .mjs module.");
	}
	return body;
}

function ensureNodeFileReader() {
	if (typeof globalThis.FileReader !== "undefined") return;
	globalThis.FileReader = class NodeFileReader {
		readAsArrayBuffer(blob) {
			Promise.resolve(blob.arrayBuffer()).then(
				(buf) => {
					this.result = buf;
					this.onloadend?.();
				},
				(err) => {
					this.error = err;
					this.onerror?.(err);
				},
			);
		}
	};
}

function measureGroup(group) {
	group.updateMatrixWorld(true);
	const box = new THREE.Box3().setFromObject(group);
	if (box.isEmpty()) return null;
	const size = box.getSize(new THREE.Vector3());
	return { x: Number(size.x.toFixed(4)), y: Number(size.y.toFixed(4)), z: Number(size.z.toFixed(4)) };
}

async function bake({ id, mjsSource, params }) {
	const body = rewritePolyforkModule(mjsSource);
	const sandbox = Object.assign(Object.create(null), {
		__THREE: THREE,
		__BGU: BufferGeometryUtils,
		Math, Number, String, Boolean, Array, Object, Set, Map,
		Float32Array, Uint16Array, Uint32Array, Int32Array, Int16Array, Uint8Array,
		Error, TypeError, RangeError, isFinite, isNaN, parseInt, parseFloat,
		console: { log() {}, warn() {}, error() {} },
	});
	const factory = vm.runInNewContext(
		`(function(){\n"use strict";\n${body}\nreturn typeof createAsset === "function" ? createAsset : null;\n})()`,
		sandbox,
		{ filename: `polyfork:${id || "asset"}.mjs` },
	);
	if (typeof factory !== "function") throw new Error(`Polyfork module "${id}" did not define createAsset().`);
	const group = factory(params ?? {});
	if (!group || typeof group !== "object" || !group.isObject3D) {
		throw new Error(`Polyfork createAsset() for "${id}" did not return a THREE.Object3D.`);
	}
	const sizeM = measureGroup(group);
	ensureNodeFileReader();
	const arrayBuffer = await new Promise((resolve, reject) => {
		new GLTFExporter().parse(group, resolve, reject, { binary: true });
	});
	return { sizeM, glb: Buffer.from(arrayBuffer).toString("base64") };
}

async function main() {
	const chunks = [];
	for await (const chunk of process.stdin) chunks.push(chunk);
	const request = JSON.parse(Buffer.concat(chunks).toString("utf8"));
	const result = await bake(request);
	process.stdout.write(JSON.stringify(result), () => process.exit(0));
}

main().catch((error) => {
	process.stderr.write(String(error?.message ?? error).slice(0, 2000), () => process.exit(1));
});
