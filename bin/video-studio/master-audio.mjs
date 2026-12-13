// The master's sound: the stems mixed, then two-pass EBU R128 loudness normalisation (master.mjs).
import { execFileSync } from "node:child_process";
import { requirePython } from "./preflight.mjs";
import { execTimeoutMs } from "./process-guard.mjs";

function parseLoudnormJson(stderrText) {
	const matches = stderrText.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/g);
	if (!matches?.length) return null;
	try { return JSON.parse(matches[matches.length - 1]); } catch { return null; }
}

/** Mixes the stems to `outWav` at the target loudness: { integratedLufs, truePeakDbtp, lra?, normalized }. */
export function masterAudioMix(stems, durationSec, outWav, { targetI = -14, targetTp = -1.5, targetLra = 11 } = {}) {
	const inputs = [];
	const chains = [];
	stems.forEach((st, idx) => {
		inputs.push("-i", st.path);
		chains.push(`[${idx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${st.vol.toFixed(4)},apad=whole_dur=${durationSec.toFixed(3)}[a${idx}]`);
	});
	const mixLabels = stems.map((_, i) => `[a${i}]`).join("");
	const filterMix = `${chains.join(";")};${mixLabels}amix=inputs=${stems.length}:duration=first:normalize=0,atrim=0:${durationSec.toFixed(3)}[pre]`;

	const preWav = `${outWav}.pre.wav`;
	execFileSync("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", filterMix, "-map", "[pre]", "-c:a", "pcm_s16le", preWav], { stdio: "pipe", timeout: execTimeoutMs(300_000) });

	// Pass 1: EBU R128 loudness analysis (capture ffmpeg stderr cleanly)
	requirePython([], { step: "master (loudness)" });
	const probe = execFileSync("python3", ["-c", `
import subprocess, sys
p = subprocess.run(["ffmpeg", "-y", "-i", sys.argv[1], "-af", sys.argv[2], "-f", "null", "-"], capture_output=True, text=True)
sys.stdout.write(p.stderr)
`, preWav, `loudnorm=I=${targetI}:TP=${targetTp}:LRA=${targetLra}:print_format=json`], { encoding: "utf8", timeout: execTimeoutMs(300_000) });
	const measured = parseLoudnormJson(probe);

	const inputI = Number(measured?.input_i);
	const isSilent = !measured || !Number.isFinite(inputI) || inputI <= -65;
	if (isSilent) {
		execFileSync("ffmpeg", ["-y", "-v", "error", "-i", preWav, "-c:a", "pcm_s16le", outWav], { stdio: "pipe", timeout: execTimeoutMs(180_000) });
		return { integratedLufs: Number.isFinite(inputI) ? inputI : -70, truePeakDbtp: Number(measured?.input_tp) || -70, normalized: false };
	}

	const afPass2 = `loudnorm=I=${targetI}:TP=${targetTp}:LRA=${targetLra}:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true:print_format=json`;
	const pass2Stderr = execFileSync("python3", ["-c", `
import subprocess, sys
p = subprocess.run(["ffmpeg", "-y", "-i", sys.argv[1], "-af", sys.argv[2], "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", sys.argv[3]], capture_output=True, text=True, check=True)
sys.stdout.write(p.stderr)
`, preWav, afPass2, outWav], { encoding: "utf8", timeout: execTimeoutMs(300_000) });
	const finalStats = parseLoudnormJson(pass2Stderr);
	return {
		integratedLufs: Number(finalStats?.output_i ?? targetI),
		truePeakDbtp: Number(finalStats?.output_tp ?? targetTp),
		lra: Number(finalStats?.output_lra ?? targetLra),
		normalized: true,
	};
}
