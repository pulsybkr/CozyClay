/**
 * Where the plate that shows a screen's picture sits on a record: pure numbers, in the record's own (unscaled) frame, so the
 * record's scale squashes the plate with it. The plate lies on the face of the record's box with the most area (the thin
 * side is the face's normal: a TV, a laptop lid, a slab), turned to +Z when the box is as thin one way as another (the front
 * of a record at rest), or on the face a feed names ("+z", "-x", "+y"...). The box is footprint width x height x footprint
 * depth, centred on the record's x and z, standing on its y (the primitives and the imported meshes both are built so).
 */
const PLATE_LIFT_M = 0.0015;
const AXES = ["x", "y", "z"];

/** { axis, sign, size: [w, h], position, rotation, aspect } of the plate for a record and an optional face ("+z", "-x"...). */
export function platePlacement(object, face = null) {
	const scale = [object.scaleX ?? 1, object.scaleY ?? 1, object.scaleZ ?? 1].map((s) => Math.abs(s) || 1);
	const box = [object.footprint?.width ?? 1, object.height ?? 1, object.footprint?.depth ?? 1];
	const world = box.map((side, i) => side * scale[i]);
	let axis = 2;
	if (/^[+-][xyz]$/.test(face ?? "")) axis = AXES.indexOf(face[1]);
	else for (const i of [0, 1]) if (world[i] < world[axis] - 1e-9) axis = i;
	const sign = face && /^[+-][xyz]$/.test(face) && face[0] === "-" ? -1 : 1;
	const lift = PLATE_LIFT_M / scale[axis], centre = [0, box[1] / 2, 0], position = [...centre];
	position[axis] += sign * (box[axis] / 2 + lift);
	const across = axis === 2 ? [0, 1] : axis === 0 ? [2, 1] : [0, 2];
	const rotation = axis === 2 ? [0, sign < 0 ? Math.PI : 0, 0] : axis === 0 ? [0, (sign * Math.PI) / 2, 0] : [(-sign * Math.PI) / 2, 0, 0];
	return { axis: AXES[axis], sign, size: across.map((i) => box[i]), position, rotation, aspect: world[across[0]] / Math.max(1e-9, world[across[1]]) };
}
