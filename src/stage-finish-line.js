// The frame pass of the finish (stage-finish.js): its shader and the options a look can turn on, all off by default.
// An option at its default leaves its code out of the shader (a define per option), so the default frame is the one
// drawn before the options existed. Options, for the owner to compare (2026-12-11):
// - line.tint: 0-1, the ink moves from line.color to a dark version of the surface's own colour (a coloured line);
// - line.outer: the outline (depth) kernel's width as a multiple of the crease kernel's (1: the same width);
// - line.wobble: how far the line strays, in pixels of a frame 1080 rows tall; it changes every line.wobbleHold frames;
// - line.breakup: 0-1, how much of the line noise takes away (a broken, pencilled line), on the same frame steps;
// - rim: 0-1, a light along the edge of what stands in front of something farther (it lifts a figure off the set);
// - contact: 0-1, a hard dark patch where an upward face meets something standing or lying on it (feet, props).
// The three-tone shading is a surface option: surface.bands.steps 3 (stage-finish-surface.js).
import * as THREE from "three";
import { drawingFrame } from "./motion/playback-frame-store.js";

export const FINISH_VERTEX = "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }";
// The line kernel is the viewport's (dualview.jsx EDGE_FRAGMENT): a Sobel over log depth, owned by the nearer side, and one over the normals.
export const FINISH_FRAGMENT = `
uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D tMarks;
uniform float hasMarks;
uniform float markReach;
uniform vec2 texel;
uniform vec3 lineColor;
uniform float lineAmount;
uniform float lineWidth;
uniform float creaseAmount;
uniform float saturation;
uniform float cameraNear;
uniform float cameraFar;
uniform float lineTint;
uniform float outerWidth;
uniform float wobble;
uniform float breakup;
uniform float lineSeed;
uniform float rimAmount;
uniform float rimReach;
uniform float contactAmount;
uniform float contactRadius;
uniform vec2 projScale;
uniform vec3 viewUp;
uniform mat4 inverseProjection;
varying vec2 vUv;
float linearDepth( float value ) {
	float z = value * 2.0 - 1.0;
	return ( 2.0 * cameraNear * cameraFar ) / ( cameraFar + cameraNear - z * ( cameraFar - cameraNear ) );
}
float depthTexel( vec2 uv ) { return linearDepth( texture2D( tDepth, uv ).x ); }
// an empty pixel of the prepass (alpha 0) faces the camera
vec3 normalTexel( vec2 uv ) { vec4 n = texture2D( tNormal, uv ); return mix( vec3( 0.0, 0.0, 1.0 ), n.xyz * 2.0 - 1.0, step( 0.5, n.a ) ); }
// The kernel's taps sit a fraction of a pixel out as often as not (the width follows the frame's height), so they blend
// the four texels around them: a nearest lookup would round every width to whole pixels, thicker or thinner than asked.
// Depth texels are not filterable, hence by hand.
float depthAt( vec2 uv ) {
	vec2 p = uv / texel - 0.5, f = fract( p ), o = ( floor( p ) + 0.5 ) * texel;
	return mix( mix( depthTexel( o ), depthTexel( o + vec2( texel.x, 0.0 ) ), f.x ), mix( depthTexel( o + vec2( 0.0, texel.y ) ), depthTexel( o + texel ), f.x ), f.y );
}
vec3 normalAt( vec2 uv ) {
	vec2 p = uv / texel - 0.5, f = fract( p ), o = ( floor( p ) + 0.5 ) * texel;
	return mix( mix( normalTexel( o ), normalTexel( o + vec2( texel.x, 0.0 ) ), f.x ), mix( normalTexel( o + vec2( 0.0, texel.y ) ), normalTexel( o + texel ), f.x ), f.y );
}
vec3 toLinear( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, c ) ); }
// An object's own lines (line geometry, drawn one pixel wide into tMarks where they are seen) in the look's ink: spread
// over the kernel's own reach, so a line drawn on a flat face comes out as wide as a crease the normals give.
float ink( vec2 at, vec2 x, vec2 y ) {
	if ( hasMarks < 0.5 ) return 0.0;
	vec2 a = x * markReach, b = y * markReach;
	float m = max( texture2D( tMarks, at ).r, max( max( texture2D( tMarks, at + a ).r, texture2D( tMarks, at - a ).r ), max( texture2D( tMarks, at + b ).r, texture2D( tMarks, at - b ).r ) ) );
	m = max( m, max( max( texture2D( tMarks, at + a + b ).r, texture2D( tMarks, at - a - b ).r ), max( texture2D( tMarks, at + a - b ).r, texture2D( tMarks, at - a + b ).r ) ) );
	// a one-pixel line that falls between two pixels covers each by half: that is still the whole line
	return smoothstep( 0.1, 0.5, m );
}
#if defined( LINE_WOBBLE ) || defined( LINE_BREAKUP )
float lineHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
// value noise over cells, seeded by the frame step
float lineNoise( vec2 uv, float cells ) {
	vec2 p = uv * vec2( texel.y / texel.x, 1.0 ) * cells + lineSeed * 17.31, i = floor( p ), f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( lineHash( i ), lineHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( lineHash( i + vec2( 0.0, 1.0 ) ), lineHash( i + 1.0 ), f.x ), f.y );
}
#endif
#ifdef FINISH_CONTACT
vec3 viewAt( vec2 uv ) { vec4 v = inverseProjection * vec4( uv * 2.0 - 1.0, texture2D( tDepth, uv ).x * 2.0 - 1.0, 1.0 ); return v.xyz / v.w; }
// the share of a disc of contactRadius metres round an upward face that something just above it fills
float contactAt( vec2 uv ) {
	float up = smoothstep( 0.6, 0.85, dot( normalTexel( uv ), viewUp ) );
	if ( up <= 0.0 ) return 0.0;
	vec3 p = viewAt( uv );
	vec2 reach = projScale * contactRadius / max( - p.z, 0.05 );
	float filled = 0.0;
	for ( int i = 0; i < 16; i ++ ) {
		float a = float( i ) * 2.39996, r = sqrt( ( float( i ) + 0.5 ) / 16.0 );
		vec3 d = viewAt( uv + vec2( cos( a ), sin( a ) ) * r * reach ) - p;
		filled += smoothstep( 0.01, 0.04, dot( d, viewUp ) ) * ( 1.0 - smoothstep( 0.5 * contactRadius, contactRadius, length( d ) ) );
	}
	return up * smoothstep( 0.08, 0.25, filled / 16.0 );
}
#endif
#ifdef FINISH_RIM
// how far this pixel lies inside the edge of something in front of a farther thing, on the side the light comes from
float rimAt( vec2 uv, float z ) {
	float lit = 0.0;
	for ( int i = 0; i < 8; i ++ ) {
		float a = float( i ) * 0.785398;
		vec2 dir = vec2( cos( a ), sin( a ) );
		float side = 0.3 + 0.7 * max( 0.0, dot( dir, vec2( -0.5, 0.866 ) ) );
		lit = max( lit, side * smoothstep( 0.04, 0.12, ( depthAt( uv + dir * texel * rimReach ) - z ) / max( z, 0.5 ) ) );
	}
	return lit;
}
#endif
// The outline from depth at kernel offsets dx, dy, drawn on the nearer side only (owner)
float outline( vec2 at, vec2 dx, vec2 dy, float centerZ ) {
	float zL = depthAt( at - dx ), zR = depthAt( at + dx ), zB = depthAt( at - dy ), zT = depthAt( at + dy );
	float owner = 1.0 - step( min( min( zL, zR ), min( zB, zT ) ) + max( 0.002, centerZ * 0.0015 ), centerZ );
	float dTL = log2( 1.0 + depthAt( at - dx + dy ) ), dTR = log2( 1.0 + depthAt( at + dx + dy ) ), dBL = log2( 1.0 + depthAt( at - dx - dy ) ), dBR = log2( 1.0 + depthAt( at + dx - dy ) );
	float dL = log2( 1.0 + zL ), dR = log2( 1.0 + zR ), dB = log2( 1.0 + zB ), dT = log2( 1.0 + zT );
	float depthEdge = length( vec2( dTL + 2.0 * dL + dBL - dTR - 2.0 * dR - dBR, dTL + 2.0 * dT + dTR - dBL - 2.0 * dB - dBR ) );
	return smoothstep( 0.055, 0.16, depthEdge ) * owner;
}
void main() {
	vec3 color = texture2D( tColor, vUv ).rgb;
	vec2 at = vUv;
	#ifdef LINE_WOBBLE
		at += ( vec2( lineNoise( vUv, 16.0 ), lineNoise( vUv + 0.37, 16.0 ) ) - 0.5 ) * 2.0 * wobble * texel;
	#endif
	vec2 x = vec2( texel.x * lineWidth, 0.0 ), y = vec2( 0.0, texel.y * lineWidth );
	float centerZ = depthAt( at );
	#ifdef FINISH_CONTACT
		color *= 1.0 - 0.7 * contactAmount * contactAt( vUv );
	#endif
	#ifdef FINISH_RIM
		color = 1.0 - ( 1.0 - color ) * ( 1.0 - vec3( 1.0, 0.96, 0.88 ) * 0.6 * rimAmount * rimAt( vUv, depthAt( vUv ) ) );
	#endif
	#ifdef LINE_OUTER
		// the outline over the whole band from the crease's width to outerWidth times it: three kernel widths, no gap between
		float depthLine = max( outline( at, x, y, centerZ ), max( outline( at, x * ( 0.5 + 0.5 * outerWidth ), y * ( 0.5 + 0.5 * outerWidth ), centerZ ), outline( at, x * outerWidth, y * outerWidth, centerZ ) ) );
	#else
		float depthLine = outline( at, x, y, centerZ );
	#endif
	vec3 nL = normalAt( at - x ), nR = normalAt( at + x ), nB = normalAt( at - y ), nT = normalAt( at + y );
	float fade = mix( 0.42, 1.0, clamp( 3.0 / max( centerZ, 0.001 ), 0.0, 1.0 ) );
	vec3 nTL = normalAt( at - x + y ), nTR = normalAt( at + x + y ), nBL = normalAt( at - x - y ), nBR = normalAt( at + x - y );
	vec3 normalX = nTL + 2.0 * nL + nBL - nTR - 2.0 * nR - nBR, normalY = nTL + 2.0 * nT + nTR - nBL - 2.0 * nB - nBR;
	float normalEdge = sqrt( dot( normalX, normalX ) + dot( normalY, normalY ) );
	float edge = max( max( depthLine, smoothstep( 0.7, 1.7, normalEdge ) * creaseAmount ), ink( at, x, y ) );
	#ifdef LINE_BREAKUP
		edge *= 1.0 - breakup * smoothstep( 0.5, 0.72, lineNoise( vUv, 34.0 ) );
	#endif
	vec3 inkColor = lineColor;
	#ifdef LINE_TINT
		// the pixel a line is drawn on is the nearer side's (owner): the line takes that surface's colour, darkened
		vec3 dark = texture2D( tColor, at ).rgb * 0.32;
		inkColor = mix( lineColor, clamp( mix( vec3( dot( dark, vec3( 0.2126, 0.7152, 0.0722 ) ) ), dark, 1.6 ), 0.0, 1.0 ), lineTint );
	#endif
	color = mix( color, inkColor, edge * lineAmount * fade );
	color = mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, saturation );
	// the output target stores sRGB and encodes on write: hand it linear
	gl_FragColor = vec4( toLinear( clamp( color, 0.0, 1.0 ) ), 1.0 );
}`;

/** The defines of the frame pass for `look`: one per option away from its default. */
export function finishDefines(look) {
	const line = look?.line ?? {}, defines = {};
	if (line.tint > 0) defines.LINE_TINT = "";
	if (line.outer > 0 && line.outer !== 1) defines.LINE_OUTER = "";
	if (line.wobble > 0) defines.LINE_WOBBLE = "";
	if (line.breakup > 0) defines.LINE_BREAKUP = "";
	if (look?.rim > 0) defines.FINISH_RIM = "";
	if (look?.contact > 0) defines.FINISH_CONTACT = "";
	return defines;
}

const value = (initial) => ({ value: initial });
/** The uniforms of the options (stage-finish.js adds them to the pass's own). */
export const optionUniforms = () => ({
	lineTint: value(0), outerWidth: value(1), wobble: value(0), breakup: value(0), lineSeed: value(0), rimAmount: value(0), rimReach: value(2),
	contactAmount: value(0), contactRadius: value(0.22), projScale: value(new THREE.Vector2(1, 1)), viewUp: value(new THREE.Vector3(0, 1, 0)), inverseProjection: value(new THREE.Matrix4()),
});

/** Puts `look`'s options on `material` (its defines, recompiled only when the set of options changes) and their uniforms. */
export function setFinishOptions(material, look, output, camera) {
	const defines = finishDefines(look), stamp = Object.keys(defines).join(",");
	if ((material.userData.finishOptions ?? "") !== stamp) {
		material.defines = defines;
		material.userData.finishOptions = stamp;
		material.needsUpdate = true;
	}
	if (!stamp) return;
	const u = material.uniforms, line = look.line, rows = output.height / 1080;
	u.lineTint.value = line.tint ?? 0;
	u.outerWidth.value = line.outer ?? 1;
	u.wobble.value = (line.wobble ?? 0) * rows;
	u.breakup.value = line.breakup ?? 0;
	// a hand-drawn line is redrawn every few frames, not every frame
	u.lineSeed.value = Math.floor(drawingFrame() / Math.max(1, line.wobbleHold ?? 3)) % 997;
	u.rimAmount.value = look.rim ?? 0;
	u.rimReach.value = 2 * rows;
	u.contactAmount.value = look.contact ?? 0;
	const p = camera.projectionMatrix.elements;
	u.projScale.value.set(0.5 * p[0], 0.5 * p[5]);
	u.inverseProjection.value.copy(camera.projectionMatrixInverse);
	u.viewUp.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
}
