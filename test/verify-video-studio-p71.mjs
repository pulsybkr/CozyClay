#!/usr/bin/env node
// Lot C point 6 (p71): video_mixcheck on ok: false tells exactly what to fix (reason, message, fix, suggestions with
// culprit event/ambience/music targets and suggested gains, next), feeds rich details into the episode journal, and
// applying the suggested gains brings the mix back to ok: true.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEpisode, readEpisode, writeEpisode } from "../bin/video-studio/episode.mjs";
import { generateEpisodeVoice } from "../bin/video-studio/nouveau-voice.mjs";
import { planEpisode } from "../bin/video-studio/plan.mjs";
import { buildEpisodeSfx } from "../bin/video-studio/sfx.mjs";
import { describeMixFailures, runEpisodeMixcheck } from "../bin/video-studio/mixcheck.mjs";
import { summarizeResult } from "../bin/video-studio/journal.mjs";
import { createToolHandlers } from "../mcp/tool-handlers.mjs";

// 1. Unit checks on describeMixFailures (event, ambience, music, fallback)
{
	assert.equal(describeMixFailures({ flags: [] }), null);
	const timeline = {
		fps: 24,
		segments: [
			{ shot: "S1", set: "salon", startFrame: 0, endFrame: 48 },
			{ shot: "S2", set: "rue", startFrame: 48, endFrame: 96 },
		],
	};
	const sound = {
		clips: { boom: ["hit", 1.0], amb_rue: ["street", 2.0], theme: ["synth", 4.0] },
		events: [{ at: "S1+12", clip: "boom", gain: 0.8 }],
		ambiences: { rue: { clip: "amb_rue", gain: 0.3 } },
		music: { clip: "theme", gain: 0.25 },
	};
	const out = describeMixFailures({
		marginDb: 3,
		sound,
		timeline,
		flags: [
			{ timeSec: 0.6, frame: 14, shot: "S1", stem: "sfx", voiceDb: -20, stemDb: -18, deltaDb: 2.0 },
			{ timeSec: 2.4, frame: 58, shot: "S2", stem: "sfx", voiceDb: -22, stemDb: -23, deltaDb: -1.0 },
			{ timeSec: 1.0, frame: 24, shot: "S1", stem: "music", voiceDb: -20, stemDb: -21, deltaDb: -1.0 },
		],
	});
	assert.equal(out.reason, "mix_masking");
	assert.equal(out.suggestions.length, 3, `expected event + ambience + music suggestions: ${JSON.stringify(out.suggestions)}`);
	const evS = out.suggestions.find((s) => s.target === "sound.events[0]");
	const ambS = out.suggestions.find((s) => s.target === "sound.ambiences.rue");
	const musS = out.suggestions.find((s) => s.target === "sound.music");
	assert.ok(evS && evS.clip === "boom" && evS.suggestedGain < evS.currentGain, `event suggestion: ${JSON.stringify(evS)}`);
	assert.ok(ambS && ambS.clip === "amb_rue" && ambS.suggestedGain < ambS.currentGain, `ambience suggestion: ${JSON.stringify(ambS)}`);
	assert.ok(musS && musS.clip === "theme" && musS.suggestedGain < musS.currentGain, `music suggestion: ${JSON.stringify(musS)}`);
	assert.equal(out.fix.length, 3);
	assert.match(out.message, /3 passages couvrent la voix.*sound\.events\[0\].*boom/);
	assert.match(out.next, /video_sfx.*video_mixcheck/);

	// Fallback when episode.sound has no matching events/ambiences
	const fb = describeMixFailures({
		marginDb: 3, sound: {}, timeline,
		flags: [{ timeSec: 0.8, frame: 19, shot: "S1", stem: "sfx", voiceDb: -20, stemDb: -19, deltaDb: 1.0 }],
	});
	assert.equal(fb.fix.length, 1);
	assert.match(fb.fix[0], /sfx sur S1.*0,8 s.*baisse le gain/);
}

// 2. End-to-end real ffmpeg + numpy mixcheck + MCP tool + journal summary + applying suggested gains
const tmpRoot = mkdtempSync(join(tmpdir(), "cozyclay-p71-"));
const fakeCache = join(tmpRoot, "sfx-cache");
const fakeLib = join(tmpRoot, "ext-lib");
mkdirSync(fakeCache, { recursive: true });
mkdirSync(fakeLib, { recursive: true });

try {
	const tone = (freq, dur, file) => execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `sine=frequency=${freq}:duration=${dur}`, "-c:a", "libmp3lame", file]);
	tone(440, 1.0, join(fakeLib, "boom_hit-11112222.mp3"));
	tone(330, 2.0, join(fakeLib, "bed_pulse-33334444.mp3"));
	const env = { ...process.env, COZYCLAY_SFX_CACHE: fakeCache, COZYCLAY_SFX_DIR: fakeLib };

	createEpisode({
		rootDir: tmpRoot, slug: "p71-mix", title: "Mix Advice", lang: "fr", aspect: "9:16",
		script: ["Léo avance dans la rue.", "Boumm ! Un bruit énorme résonne."],
	});
	await generateEpisodeVoice({ slug: "p71-mix", rootDir: tmpRoot, mock: true });
	const { episode, paths } = readEpisode("p71-mix", { rootDir: tmpRoot });
	execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=4.2", "-af", "volume=3.0", "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", paths.voiceWav]);
	episode.sets = { rue: { name: "Rue" } };
	episode.shots = [
		{ id: "S1", set: "rue", size: "WS", view: "front" },
		{ id: "S2", set: "rue", size: "CU", view: "front" },
	];
	episode.edit = [{ at: "start", shot: "S1" }, { at: "Boumm", shot: "S2" }];
	episode.sound = {
		events: [{ at: "S2", clip: "boom_hit", gain: 0.95 }],
		music: { clip: "bed_pulse", gain: 0.85 },
	};
	writeEpisode("p71-mix", episode, { rootDir: tmpRoot });
	planEpisode({ slug: "p71-mix", rootDir: tmpRoot });
	await buildEpisodeSfx({ slug: "p71-mix", rootDir: tmpRoot, env });

	const failed = runEpisodeMixcheck({ slug: "p71-mix", marginDb: 3.0, rootDir: tmpRoot });
	assert.equal(failed.ok, false, "loud SFX + loud music must fail mixcheck");
	assert.equal(failed.reason, "mix_masking");
	assert.ok(typeof failed.message === "string" && failed.message.includes("boom_hit") && failed.message.includes("bed_pulse"), `message must name culprits: ${failed.message}`);
	assert.ok(Array.isArray(failed.fix) && failed.fix.length >= 2, `fix must list culprits: ${JSON.stringify(failed.fix)}`);
	assert.ok(Array.isArray(failed.suggestions) && failed.suggestions.length >= 2);
	assert.match(failed.next, /video_sfx.*video_mixcheck/);

	// Saved out/mixcheck.json carries the same actionable fields
	const saved = JSON.parse(readFileSync(failed.reportFile, "utf8"));
	assert.equal(saved.reason, "mix_masking");
	assert.equal(saved.message, failed.message);
	assert.deepEqual(saved.fix, failed.fix);

	// MCP video_mixcheck returns the actionable payload & journal summarizes it with real detail (never bare "ok: false")
	const mcpTool = createToolHandlers().find((h) => h.name === "video_mixcheck");
	assert.ok(mcpTool && /ok: false/.test(mcpTool.description), "MCP video_mixcheck description documents ok: false guidance");
	const mcpResp = await mcpTool.handler({ slug: "p71-mix", marginDb: 3.0, rootDir: tmpRoot });
	const mcpBody = JSON.parse(mcpResp.content[0].text);
	assert.equal(mcpBody.ok, false);
	assert.equal(mcpBody.reason, "mix_masking");
	assert.ok(mcpBody.fix.length >= 2);

	const logged = summarizeResult(mcpResp);
	assert.equal(logged.ok, false);
	assert.notEqual(logged.error, "ok: false", "journal must never log bare 'ok: false' when mixcheck fails");
	assert.match(logged.error, /mix_masking.*boom_hit/);
	assert.ok(logged.fix?.count >= 2, `journal logs fix summary: ${JSON.stringify(logged)}`);
	assert.match(logged.next, /video_sfx/);

	// Apply the exact suggested gains from video_mixcheck -> mixcheck passes!
	const evSug = failed.suggestions.find((s) => s.target === "sound.events[0]");
	const musSug = failed.suggestions.find((s) => s.target === "sound.music");
	assert.ok(evSug?.suggestedGain && musSug?.suggestedGain);
	episode.sound.events[0].gain = evSug.suggestedGain;
	episode.sound.music.gain = musSug.suggestedGain;
	writeEpisode("p71-mix", episode, { rootDir: tmpRoot });
	await buildEpisodeSfx({ slug: "p71-mix", rootDir: tmpRoot, env });

	const clean = runEpisodeMixcheck({ slug: "p71-mix", marginDb: 3.0, rootDir: tmpRoot });
	assert.equal(clean.ok, true, `applying suggested gains must pass mixcheck, got: ${JSON.stringify(clean.fix ?? clean.flags)}`);
	assert.equal(clean.flagCount, 0);
	assert.equal(clean.reason, undefined);
	assert.equal(clean.fix, undefined);
	assert.equal(clean.message, undefined);

	console.log("PASS verify-video-studio-p71 (Lot C point 6: actionable video_mixcheck on ok: false, journal summary, suggested gains pass)");
} finally {
	rmSync(tmpRoot, { recursive: true, force: true });
}
