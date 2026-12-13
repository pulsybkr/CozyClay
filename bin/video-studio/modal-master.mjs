// Offloads video_master (segments, assembly, audio mix, final MP4) to the CPU-only Modal `master`
// function, reusing clips already stored on the `cozyclay-render` volume so only the final MP4 returns.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { ensureEpisodeDirs, readEpisode } from "./episode.mjs";
import { writeJsonAtomic } from "./episode-io.mjs";
import { masterEpisode } from "./master.mjs";
import { unfinishedWork } from "./master-unfinished.mjs";
import { callModalBridge, modalResourceOptions, spawnModalBridge } from "./modal-client.mjs";
import { computeModalVersion, isModalDeployIssue, modalDeployMessage } from "./modal-version.mjs";
import { modalErrorText } from "./modal-error-text.mjs";
import { createAbortError } from "./process-guard.mjs";
import { remoteRender } from "./render-remote.mjs";

function collectDir(baseDir, relPrefix, out) {
	if (!existsSync(baseDir)) return;
	const stack = [baseDir];
	while (stack.length) {
		const dir = stack.pop();
		for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) stack.push(full);
			else if (entry.isFile()) out[`${relPrefix}/${relative(baseDir, full).replaceAll("\\", "/")}`] = full;
		}
	}
}

/** Enumerate episode input files needed by remote `master`, plus any clips volume `projectHash`. */
export function collectMasterInputs(paths) {
	const files = {};
	for (const [rel, full] of [
		["episode.json", paths.episodeFile],
		["timeline.json", paths.timelineFile],
		["words.json", paths.wordsFile],
		["out/subtitles.ass", paths.subtitlesFile],
		["out/mixcheck.json", join(paths.outDir, "mixcheck.json")],
	]) {
		if (existsSync(full)) files[rel] = full;
	}
	for (const wav of ["voice.wav", "sfx.wav", "music.wav"]) {
		const full = join(paths.audioDir, wav);
		if (existsSync(full)) files[`audio/${wav}`] = full;
	}
	collectDir(join(paths.outDir, "overlays"), "out/overlays", files);
	const clipFiles = {};
	collectDir(paths.clipsDir, "out/clips", clipFiles);
	let clipsProjectHash = null;
	const manifestPath = join(paths.clipsDir, "manifest.json");
	if (existsSync(manifestPath)) {
		try {
			clipsProjectHash = JSON.parse(readFileSync(manifestPath, "utf8"))?.lastRender?.projectHash || null;
		} catch { /* ignore */ }
	}
	return { files, clipFiles, clipsProjectHash };
}

function makeModalError(res) {
	if (isModalDeployIssue(res)) {
		return Object.assign(new Error(modalDeployMessage(res)), { code: res.code, remote: res });
	}
	return Object.assign(new Error(`video_master sur Modal a échoué (aucun repli local silencieux ; COZYCLAY_RENDER=local pour rester en local) : ${modalErrorText(res?.error) || "erreur inconnue"}`), {
		code: res?.code || "MODAL_CALL_FAILED",
		remote: res,
	});
}

export async function masterEpisodeOnModal({
	slug, rootDir, subtitles = true, targetLufs = -14, truePeak = -1.5,
	env = process.env, signal = null, run = spawnModalBridge, version = null,
} = {}) {
	const { paths } = readEpisode(slug, { rootDir });
	ensureEpisodeDirs(paths);
	if (!existsSync(paths.timelineFile)) throw new Error(`Timeline missing for "${paths.slug}". Run plan first.`);
	const expectedVersion = version ?? computeModalVersion({ env }).version;
	const resources = modalResourceOptions("master", env);
	const { files, clipFiles, clipsProjectHash } = collectMasterInputs(paths);
	const scopeHash = clipsProjectHash || createHash("sha256").update(readFileSync(paths.timelineFile)).digest("hex").slice(0, 20);
	const res = await callModalBridge("master", {
		slug: paths.slug,
		scopeHash,
		clipsProjectHash,
		expectedVersion,
		resources,
		files,
		clipFiles,
		outMp4: paths.finalMp4,
		reportFile: paths.reportFile,
		options: { subtitles: subtitles !== false, targetLufs, truePeak },
	}, { slug: paths.slug, env, signal, run });
	if (res.aborted) throw createAbortError(signal, res.error || "Modal master aborted");
	if (!res.ok) throw makeModalError(res);
	// what is unfinished is read here: Modal has neither motions/ nor out/checks/
	const { unfinished, unfinishedWarning } = unfinishedWork(paths, JSON.parse(readFileSync(paths.timelineFile, "utf8")));
	const local = { unfinished, unfinishedWarning };
	if (res.report) writeJsonAtomic(paths.reportFile, { ...res.report, ...local });
	return {
		...(res.result ?? {}),
		...local,
		ok: true,
		slug: paths.slug,
		finalMp4: paths.finalMp4,
		reportFile: paths.reportFile,
		provider: "modal-cpu",
		warm: Boolean(res.warm),
		...(res.masterS != null ? { masterS: res.masterS } : {}),
		...(res.totalS != null ? { totalS: res.totalS } : {}),
		...(res.reusedVolumeClips ? { reusedVolumeClips: res.reusedVolumeClips } : {}),
	};
}

/** Route video_master to Modal CPU-only by default, or local masterEpisode when COZYCLAY_RENDER=local. */
export async function masterEpisodeAuto({
	slug, rootDir, subtitles = true, targetLufs = -14, truePeak = -1.5, journal = null,
	env = process.env, signal = null, onModal = masterEpisodeOnModal,
} = {}) {
	if (!remoteRender(env)) {
		return masterEpisode({ slug, rootDir, subtitles, targetLufs, truePeak, journal });
	}
	return onModal({ slug, rootDir, subtitles, targetLufs, truePeak, env, signal });
}
