// Explicit BT.709 matrix conversion and stream tagging for H.264 yuv420p exports: without these, ffmpeg converts RGB
// with BT.601 and leaves the MP4 untagged, shifting saturated reds and greens by up to 15/255 in BT.709 HD players.
export const BT709_VF = "scale=out_color_matrix=bt709:out_range=tv,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv";

export const BT709_ENCODE_ARGS = Object.freeze([
	"-colorspace", "bt709",
	"-color_primaries", "bt709",
	"-color_trc", "bt709",
	"-color_range", "tv",
]);
