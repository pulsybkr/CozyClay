import { Shape, ShapeGeometry } from "three";
import { markOutline } from "./mark-outline.js";
import { markGrowthAt } from "./mark-record.js";

/** The flat geometry of a normalized mark: its polygons on the local XZ plane, facing +y (the surface normal). */
export function markGeometry(mark) {
	// a Shape lives in x/y; rotating it by -90 degrees about x lays it in x/z with the face up, so y becomes -z
	const shapes = markOutline(mark).map((polygon) => new Shape(polygon.map(([x, z]) => ({ x, y: -z }))));
	return new ShapeGeometry(shapes.length ? shapes : [new Shape()]).rotateX(-Math.PI / 2);
}

/** Scales the mark's inner group to its growth at `frame` and hides it before it starts. */
export function placeMarkGrowth(group, object, frame) {
	const inner = group.children.find((child) => child.userData?.markGrow);
	if (!inner) return;
	const grown = markGrowthAt(object.mark, frame);
	inner.visible = grown > 0;
	inner.scale.setScalar(Math.max(grown, 1e-4));
}
