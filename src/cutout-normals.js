// A line prepass (stage-finish.js, dualview.jsx) draws the whole set in one normal material: a mesh cut out by its
// texture's alpha (alphaTest: a VRoid top's long hem, a leaf card, lace) would leave its cut-away part in the normals and
// get outlined where nothing is drawn. withCutoutNormals runs a prepass with each such mesh in a normal material of its
// own that reads the same texture and drops the same pixels (it refuses the scene's override: material.allowOverride).
import * as THREE from "three";

const cutouts = new WeakMap(); // the colour material -> its normal material that cuts the same pixels

const isCutout = (material) => material?.alphaTest > 0 && material.map && material.visible !== false;

function cutoutNormals(material) {
	let normal = cutouts.get(material);
	if (normal && normal.userData.map === material.map && normal.userData.alphaTest === material.alphaTest) return normal;
	normal = new THREE.MeshNormalMaterial({ blending: THREE.NoBlending, side: material.side });
	normal.allowOverride = false;
	normal.userData = { map: material.map, alphaTest: material.alphaTest };
	normal.defines = { USE_UV: "" };
	normal.onBeforeCompile = (shader) => {
		shader.uniforms.cutMap = { value: material.map };
		shader.uniforms.cutAt = { value: material.alphaTest };
		shader.fragmentShader = shader.fragmentShader
			.replace("void main() {", "uniform sampler2D cutMap;\nuniform float cutAt;\nvoid main() {\n\tif ( texture2D( cutMap, vUv ).a < cutAt ) discard;");
	};
	normal.customProgramCacheKey = () => "cozy-cutout-normals";
	cutouts.get(material)?.dispose();
	cutouts.set(material, normal);
	return normal;
}

/** Runs `prepass` with every visible cut-out mesh of `scene` in its cutting normal material, then puts them back. */
export function withCutoutNormals(scene, prepass) {
	const swapped = [];
	scene.traverse((node) => {
		if (!node.isMesh || !node.visible) return;
		const materials = [node.material].flat();
		if (!materials.some(isCutout)) return;
		swapped.push([node, node.material]);
		node.material = Array.isArray(node.material) ? node.material.map((m) => (isCutout(m) ? cutoutNormals(m) : m)) : cutoutNormals(node.material);
	});
	try {
		return prepass();
	} finally {
		for (const [node, material] of swapped) node.material = material;
	}
}
