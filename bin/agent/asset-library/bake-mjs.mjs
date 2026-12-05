// Sandboxed Polyfork parametric .mjs -> binary .glb baker + params/variant reader.
import { createHash } from "node:crypto";
import vm from "node:vm";
import * as THREE from "three";
import * as BufferGeometryUtils from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { isGlbMagic } from "../../../src/mesh-sniff.js";
import { polyforkDownloadHeaders } from "./polyfork.mjs";

const POLYFORK_BASE = "https://polyfork.dev";
const DEFAULT_TIMEOUT_MS = 15_000;
const VM_TIMEOUT_MS = 5_000;

function canonicalize(value) {
	if (Array.isArray(value)) return value.map(canonicalize);
	if (value && typeof value === "object") {
		return Object.fromEntries(
			Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]),
		);
	}
	return value;
}

export function canonicalParamsHash(params) {
	const stable = JSON.stringify(canonicalize(params ?? {}));
	return createHash("sha256").update(stable).digest("hex").slice(0, 12);
}

export function hasNonEmptyParams(params) {
	return Boolean(params && typeof params === "object" && !Array.isArray(params) && Object.keys(params).length > 0);
}

function summarizeKnob(name, spec) {
	if (!spec || typeof spec !== "object") return { name, type: "unknown" };
	const out = { name, type: spec.type ?? "unknown" };
	if (typeof spec.label === "string") out.label = spec.label;
	if (spec.default !== undefined) out.default = spec.default;
	if (Array.isArray(spec.options)) out.options = spec.options;
	if (Number.isFinite(Number(spec.min))) out.min = Number(spec.min);
	if (Number.isFinite(Number(spec.max))) out.max = Number(spec.max);
	if (Number.isFinite(Number(spec.step))) out.step = Number(spec.step);
	if (typeof spec.describe === "string" && spec.describe.trim()) {
		out.describe = spec.describe.replace(/\s+/g, " ").trim().slice(0, 180);
	}
	return out;
}

export async function fetchPolyforkParams({ id, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	if (typeof id !== "string" || !id.trim()) throw new Error("Polyfork asset id is required.");
	const trimmed = id.trim();
	const url = `${POLYFORK_BASE}/cdn/${encodeURIComponent(trimmed)}-params.json`;
	const response = await fetchImpl(url, {
		headers: { accept: "application/json", ...polyforkDownloadHeaders(apiKey) },
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (response.status === 404) return { id: trimmed, hasParams: false, knobs: [] };
	if (!response.ok) throw new Error(`Polyfork params HTTP ${response.status} for "${trimmed}".`);
	const data = await response.json();
	const rawParams = data?.params && typeof data.params === "object" ? data.params : {};
	const knobs = Object.entries(rawParams).map(([name, spec]) => summarizeKnob(name, spec));
	return { id: trimmed, hasParams: knobs.length > 0, knobs };
}

export async function resolvePolyforkVariant({ id, want, apiKey = null, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
	if (typeof id !== "string" || !id.trim()) throw new Error("Polyfork asset id is required.");
	if (typeof want !== "string" || !want.trim()) throw new Error("A variant description (`want`) is required.");
	const trimmed = id.trim();
	const url = `${POLYFORK_BASE}/api/assets/${encodeURIComponent(trimmed)}/variant?want=${encodeURIComponent(want.trim())}`;
	const response = await fetchImpl(url, {
		headers: { accept: "application/json", ...polyforkDownloadHeaders(apiKey) },
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (!response.ok) throw new Error(`Polyfork variant HTTP ${response.status} for "${trimmed}".`);
	const data = await response.json();
	return {
		id: trimmed,
		want: want.trim(),
		params: data?.params && typeof data.params === "object" && !Array.isArray(data.params) ? data.params : {},
		matched: Array.isArray(data?.matched) ? data.matched : [],
		confidence: typeof data?.confidence === "string" ? data.confidence : null,
	};
}

function rewritePolyforkModule(mjsSource) {
	if (typeof mjsSource !== "string" || !mjsSource.trim()) throw new Error("Empty Polyfork .mjs source.");
	let body = mjsSource
		.replace(/^\s*import\s+\*\s+as\s+(\w+)\s+from\s+["']three["'];?/gm, "const $1 = __THREE;")
		.replace(/^\s*import\s+\{([^}]+)\}\s+from\s+["']three\/(?:addons|examples\/jsm)\/utils\/BufferGeometryUtils\.js["'];?/gm, "const {$1} = __BGU;")
		.replace(/^\s*export\s+default\s+[^;\n]+;?/gm, "")
		.replace(/^\s*export\s+(?=(?:function|const|let|var)\s+)/gm, "");
	// Refuse any remaining static/dynamic imports so arbitrary external URLs or Node built-ins can never load.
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
	return {
		x: Number(size.x.toFixed(4)),
		y: Number(size.y.toFixed(4)),
		z: Number(size.z.toFixed(4)),
	};
}

/**
 * Execute a Polyfork parametric .mjs module inside an isolated vm context with ONLY Three.js + BufferGeometryUtils,
 * call createAsset(params), and bake the resulting THREE.Group into a standard binary GLB buffer.
 */
export async function bakePolyforkMjsToGlb({ id, mjsSource, params = {} } = {}) {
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
		{ timeout: VM_TIMEOUT_MS, filename: `polyfork:${id || "asset"}.mjs` },
	);
	if (typeof factory !== "function") throw new Error(`Polyfork module "${id}" did not define createAsset().`);
	const group = factory(params ?? {});
	if (!group || typeof group !== "object" || !group.isObject3D) {
		throw new Error(`Polyfork createAsset() for "${id}" did not return a THREE.Object3D.`);
	}
	const sizeM = measureGroup(group);
	ensureNodeFileReader();
	const exporter = new GLTFExporter();
	const arrayBuffer = await new Promise((resolve, reject) => {
		exporter.parse(group, resolve, reject, { binary: true });
	});
	const bytes = Buffer.from(arrayBuffer);
	if (!bytes.byteLength || !isGlbMagic(bytes)) {
		throw new Error(`GLTFExporter produced invalid GLB bytes for "${id}".`);
	}
	return { bytes, sizeM };
}
