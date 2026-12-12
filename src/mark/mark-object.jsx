/**
 * A mark record in the set: a flat painted shape (mark-record.js) lifted a hair above its surface and pulled forward in
 * depth so it never z-fights it. It takes no ink in the toon finish (userData.noInk), so no outline is drawn around
 * its rectangle or its edge. Growth is written onto the inner group by placeMarkGrowth (mark-geometry.js), once per frame, like a prop's place.
 */
import { useEffect, useMemo } from "react";
import { DoubleSide } from "three";
import { markGeometry } from "./mark-geometry.js";
import { MARK_LIFT } from "./mark-record.js";

export function MarkObject({ object }) {
	const geometry = useMemo(() => markGeometry(object.mark), [object.mark]);
	useEffect(() => () => geometry.dispose(), [geometry]);
	return (
		<group userData={{ markGrow: true }}>
			<mesh geometry={geometry} position={[0, MARK_LIFT, 0]} receiveShadow renderOrder={2} userData={{ noInk: true }}>
				<meshStandardMaterial color={object.color} roughness={0.6} metalness={0} side={DoubleSide} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
			</mesh>
		</group>
	);
}
