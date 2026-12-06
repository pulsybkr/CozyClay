// ffmpeg filters for the editing effects of ONE segment. Items are { type, a, b, ... } with a and b in seconds of the segment's
// own output clock; the segment keeps its exact frame count (a freeze holds a frame and pushes the rest later, a slow motion
// reads less of the source: whatever does not fit is cut at the end). Sizes are scaled by min(width, height) / 1080, so a
// 1440x2560 or 2160x3840 master gets the same look as 1080x1920. Everything is a function of t / n: no randomness at render.
const q = (n) => Number(Number(n).toFixed(4));
const win = (a, b) => `between(t,${q(a)},${q(b)})`;
const en = (a, b) => `:enable='${win(a, b)}'`;
const prog = (a, b) => `clip((t-${q(a)})/${q(Math.max(b - a, 1e-3))},0,1)`;
const hexColor = (c, fallback) => { const v = String(c ?? fallback); return v.startsWith("#") ? `0x${v.slice(1)}` : v; };

/** A small deterministic generator (a per-item seed): the glitch frames look random and never change between renders. */
function lcg(seed) {
	let s = (seed * 2654435761) >>> 0;
	return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** Piecewise slow motion as setpts: pieces are { o0, o1, rate } in output seconds; the gaps between them play at 1x. */
function timeRemap(speeds) {
	const pieces = [];
	let at = 0;
	for (const s of speeds) {
		if (s.a > at + 1e-6) pieces.push({ o0: at, o1: s.a, rate: 1 });
		if (s.type === "slowmo") pieces.push({ o0: s.a, o1: s.b, rate: s.rate });
		else {
			const w = s.b - s.a, mid = (1 + s.rate) / 2;
			pieces.push({ o0: s.a, o1: s.a + w * 0.25, rate: mid }, { o0: s.a + w * 0.25, o1: s.a + w * 0.75, rate: s.rate }, { o0: s.a + w * 0.75, o1: s.b, rate: mid });
		}
		at = s.b;
	}
	let src = 0;
	const rows = pieces.map((p) => { const row = { ...p, s0: src, s1: src + (p.o1 - p.o0) * p.rate }; src = row.s1; return row; });
	let expr = `(${q(at)}+(T-${q(src)}))`;
	for (const r of rows.reverse()) expr = `if(lt(T,${q(r.s1)}),${q(r.o0)}+(T-${q(r.s0)})/${q(r.rate)},${expr})`;
	return `setpts='(${expr})/TB'`;
}

function whip(item, W, H, axes) {
	const sign = item.dir === "right" || item.dir === "down" ? -1 : 1;
	const axis = item.dir === "up" || item.dir === "down" ? "y" : "x";
	const size = axis === "x" ? W : H;
	axes[axis] = true;
	const span = Math.max(item.b - item.a, 1e-3);
	// leaving: the picture slides off (the window moves ahead, the content behind it); arriving: it slides in from the far side
	const offset = item.side === "out" ? `${size}*pow(${prog(item.a, item.b)},2)` : `-${size}*pow(1-${prog(item.a, item.b)},2)`;
	return { axis, term: `${sign}*(${offset})`, span };
}

/** The ordered ffmpeg filters of the effects `items` in a segment of `frames` frames (see the top of the file for the item shape). */
export function effectFilters(items, { width: W, height: H, fps, durationSec: D, frames }) {
	const m = Math.min(W, H), k = m / 1080;
	const time = [], color = [], post = [];
	const z = [], dx = [], dy = [];
	const speeds = items.filter((i) => i.type === "slowmo" || i.type === "speed_ramp").sort((x, y) => x.a - y.a);
	if (speeds.length) time.push(timeRemap(speeds), `fps=${fps}`);
	for (const f of items.filter((i) => i.type === "freeze").sort((x, y) => x.a - y.a)) {
		const n = Math.max(1, Math.round((f.b - f.a) * fps));
		time.push(`loop=loop=${n}:size=1:start=${Math.round(f.a * fps)}`, `setpts=N/(${fps}*TB)`);
	}
	time.push("tpad=stop_mode=clone:stop_duration=1", `trim=end_frame=${frames}`, "setpts=PTS-STARTPTS");

	const shake = (a, b, A, fx, fy) => { dx.push(`${q(A)}*sin(n*${fx})*${win(a, b)}`); dy.push(`${q(A)}*cos(n*${fy})*${win(a, b)}`); z.push(`${q(2 * A / m)}*${win(a, b)}`); };
	const axes = {}, whips = [];
	let seed = 0;
	for (const it of items) {
		seed += 1;
		const { type, a, b } = it;
		if (b <= a) continue;
		const s = it.strength;
		if (type === "shake") shake(a, b, s * k, 1.9, 2.3);
		else if (type === "jitter") shake(a, b, s * k, 2.7, 3.1);
		else if (type === "zoom_punch") z.push(`${q(s / 100)}*${win(a, b)}*sin(PI*(t-${q(a)})/${q(b - a)})`);
		else if (type === "push_in") z.push(`${q(s / 100)}*(1-pow(1-${prog(a, b)},2))`);
		else if (type === "crash_zoom") z.push(`${q(s / 100)}*(1-pow(1-${prog(a, b)},3))`);
		else if (type === "smash_zoom") {
			z.push(it.side === "out" ? `1.1*pow(${prog(a, b)},3)` : `0.9*pow(1-${prog(a, b)},2)`);
			color.push(`gblur=sigma=${q(0.012 * m)}:sigmaV=${q(0.012 * m)}:steps=2${en(it.side === "out" ? a + (b - a) * 0.4 : a, it.side === "out" ? b : a + (b - a) * 0.6)}`);
		} else if (type === "handheld") {
			const env = `clip(min((t-${q(a)})/${a < 0.01 ? 1e-4 : 0.25},(${q(b)}-t)/${b > D - 0.01 ? 1e-4 : 0.25}),0,1)`;
			const A = s * k;
			dx.push(`${q(A / 1.9)}*(sin(7.3*t)+0.6*sin(12.9*t+1.3)+0.3*sin(21.7*t+2.1))*${env}`);
			dy.push(`${q(A / 1.9 * 0.8)}*(cos(6.1*t)+0.6*sin(11.3*t+0.4)+0.3*sin(19.1*t+3.3))*${env}`);
			z.push(`${q(2 * A / m)}*${env}`);
		} else if (type === "impact") {
			const A = 20 * s * k, dec = `max(0,1-(t-${q(a)})/${q(b - a)})*${win(a, b)}`;
			dx.push(`${q(A)}*sin(n*2.3)*${dec}`);
			dy.push(`${q(A)}*cos(n*1.7)*${dec}`);
			z.push(`${q(0.06 * s)}*${dec}+${q(2 * A / m)}*${win(a, b)}`);
			color.push(`eq=brightness='${q(s)}*max(0,1-(t-${q(a)})/${q(Math.min(b - a, 2.5 / fps))})':eval=frame${en(a, a + 2.5 / fps)}`);
		} else if (type === "flash") {
			const col = it.color ?? "white";
			if (col === "white" || col === "black") color.push(`eq=brightness='${col === "black" ? "-" : ""}${q(s)}*max(0,1-(t-${q(a)})/${q(b - a)})':eval=frame${en(a, b)}`);
			else color.push(`drawbox=x=0:y=0:w=iw:h=ih:color=${hexColor(col)}@${q(s)}:t=fill${en(a, b)}`);
		} else if (type === "dip_black" || type === "dip_white") {
			const c = it.color ?? (type === "dip_white" ? "white" : "black");
			color.push(it.side === "out" ? `fade=t=out:st=${q(a)}:d=${q(b - a)}:color=${hexColor(c)}` : `fade=t=in:st=${q(a)}:d=${q(b - a)}:color=${hexColor(c)}`);
		} else if (type === "glitch") {
			const next = lcg(seed + Math.round(a * fps));
			for (let n = Math.round(a * fps); n < Math.round(b * fps); n += 1) {
				const amount = Math.max(1, Math.round(s * k * (0.4 + 0.6 * next())));
				const tear = Math.round(next() * 0.9 * H);
				color.push(`rgbashift=rh=${amount}:bh=${-amount}:rv=${Math.round(amount / 3)}:enable='eq(n,${n})'`, `eq=contrast=1.25:saturation=1.5:enable='eq(n,${n})'`, `drawbox=x=0:y=${tear}:w=iw:h=${Math.max(2, Math.round(0.035 * H))}:color=white@0.3:t=fill:enable='eq(n,${n})'`);
			}
		} else if (type === "vhs") {
			const A = Math.max(1, Math.round(3 * k * s)), line = Math.max(3, Math.round(4 * k));
			color.push(`rgbashift=rh=${A}:bh=${-A}${en(a, b)}`, `gblur=sigma=${q(0.9 * k * s)}:sigmaV=0.01${en(a, b)}`, `noise=alls=${Math.round(14 * s)}:allf=t+u:all_seed=${seed}${en(a, b)}`,
				`drawgrid=x=iw*3:y=0:w=iw*8:h=${line}:t=${Math.max(1, Math.round(k))}:c=black@${q(0.2 * s)}${en(a, b)}`, `eq=saturation=${q(1 + 0.25 * s)}:contrast=${q(1 + 0.08 * s)}${en(a, b)}`);
		} else if (type === "whip") {
			const w = whip(it, W, H, axes);
			whips.push(w);
			const sigma = q(0.05 * m), step = (b - a) / 3, strong = it.side === "out" ? [[a + step, a + 2 * step, 0.4], [a + 2 * step, b, 1]] : [[a, a + step, 1], [a + step, a + 2 * step, 0.4]];
			for (const [x0, x1, f] of strong) color.push(`gblur=sigma=${w.axis === "x" ? q(sigma * f) : 0.01}:sigmaV=${w.axis === "y" ? q(sigma * f) : 0.01}:steps=2${en(x0, x1)}`);
		}
	}
	const cam = [];
	if (z.length || dx.length || dy.length) {
		const ZE = z.join("+") || "0";
		cam.push(`scale=w='trunc(${W}*(1+${ZE})/2)*2':h='trunc(${H}*(1+${ZE})/2)*2':eval=frame:flags=bicubic`, `crop=${W}:${H}:x='(iw-ow)/2+${dx.join("+") || "0"}':y='(ih-oh)/2+${dy.join("+") || "0"}'`);
	}
	if (whips.length) {
		const sum = (axis) => whips.filter((w) => w.axis === axis).map((w) => w.term).join("+") || "0";
		post.push(`pad=${axes.x ? 3 * W : W}:${axes.y ? 3 * H : H}:${axes.x ? W : 0}:${axes.y ? H : 0}:color=black`, `crop=${W}:${H}:x='${axes.x ? `${W}+${sum("x")}` : 0}':y='${axes.y ? `${H}+${sum("y")}` : 0}'`);
	}
	return { time, cam, color, post };
}
