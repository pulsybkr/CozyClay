/**
 * The plate a screen record wears: a flat, unlit quad on the record's screen face (screen-plate-geometry.js) that shows the
 * feed's picture (screen-feed.js) in its frames and nothing outside them, so the record is as authored out of range. It takes no
 * ink (userData.noInk), writes no shadow, and is lit by the take's level for the record (placeScreenPlate, once per frame, from
 * SceneObject's place pass): level 0 leaves the dark screen of the record, 1 shows the picture as drawn.
 */
import { useEffect, useMemo } from "react";
import { trackLevel } from "../object-travel.js";
import { createScreenFeed } from "./screen-feed.js";
import { platePlacement } from "./screen-plate-geometry.js";

export function ScreenPlate({ object }) {
	const faces = object.screen?.[0]?.face ?? null;
	const place = useMemo(() => platePlacement(object, faces), [object, faces]);
	const feed = useMemo(() => createScreenFeed(object.screen, place.aspect), [object.screen, place.aspect]);
	useEffect(() => { feed.load(); return () => feed.dispose(); }, [feed]);
	return (
		<mesh position={place.position} rotation={place.rotation} scale={[place.size[0], place.size[1], 1]} visible={false} renderOrder={3} userData={{ noInk: true, screenFeed: feed }}>
			<planeGeometry args={[1, 1]} />
			<meshBasicMaterial map={feed.texture} toneMapped={false} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
		</mesh>
	);
}

/** Show or hide the record's plate for this frame, at the record's level (the take's lvl track). */
export function placeScreenPlate(group, object, frame, take) {
	if (!object.screen) return;
	const mesh = group.children.find((child) => child.userData?.screenFeed);
	if (!mesh) return;
	const level = trackLevel(object.id, frame, take);
	mesh.visible = level > 0.001 && mesh.userData.screenFeed.show(frame);
	if (mesh.visible) mesh.material.color.setScalar(level);
}
