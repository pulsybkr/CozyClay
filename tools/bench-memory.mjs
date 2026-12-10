#!/usr/bin/env node
// Memory benchmark for Video Studio (hors CI): samples PSS (/proc/<pid>/smaps_rollup on Linux)
// or RSS (other OS) per process family: node_mcp, chrome, ffmpeg, python_modal.
// Scenarios: 1ep (default), 2ep (2 parallel), 3ep (3 parallel), leak30 (30 sequential calls on 1 server).
// Never replays a full episode and never deletes user data (uses a scratch temp dir unless --slug is read-only).
// --real renders the scratch episode for real (headless Chrome stills and clips, ffmpeg subtitles and master; the voice
// stays mock) so chrome and ffmpeg are measured; --render local|modal picks where (modal: python_modal is the bridge).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const requireMcp = createRequire(new URL("../mcp/package.json", import.meta.url));
const { Client } = requireMcp("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = requireMcp("@modelcontextprotocol/sdk/client/stdio.js");

const SERVER = fileURLToPath(new URL("../mcp/server.mjs", import.meta.url));
const FAMILIES = ["node_mcp", "chrome", "ffmpeg", "python_modal"];

function parseArgs(argv) {
	const opts = { scenario: "1ep", slug: null, rootDir: null, intervalMs: 150, outFile: null, real: false, render: "local" };
	for (let i = 0; i < argv.length; i += 1) {
		const a = argv[i];
		if (a === "--scenario") opts.scenario = argv[++i] || "1ep";
		else if (a === "--slug") opts.slug = argv[++i] || null;
		else if (a === "--root") opts.rootDir = argv[++i] || null;
		else if (a === "--interval") opts.intervalMs = Math.max(50, Number(argv[++i]) || 150);
		else if (a === "--out") opts.outFile = argv[++i] || null;
		else if (a === "--real") opts.real = true;
		else if (a === "--render") opts.render = argv[++i] || "local";
		else if (a === "-h" || a === "--help") {
			console.log("Usage: node tools/bench-memory.mjs [--scenario 1ep|2ep|3ep|leak30] [--slug <existing>] [--root <dir>] [--interval 150] [--out file.json] [--real] [--render local|modal]");
			process.exit(0);
		} else throw new Error(`Option inconnue: ${a}`);
	}
	if (!["1ep", "2ep", "3ep", "leak30"].includes(opts.scenario)) throw new Error(`Scénario inconnu: ${opts.scenario}`);
	if (!["local", "modal"].includes(opts.render)) throw new Error(`Rendu inconnu: ${opts.render} (local ou modal)`);
	return opts;
}

function classifyFamily(cmd) {
	const c = String(cmd || "").toLowerCase();
	if (/\b(?:google-chrome|chromium|chrome)\b/.test(c)) return "chrome";
	if (/\b(?:ffmpeg|ffprobe)\b/.test(c)) return "ffmpeg";
	if (/\b(?:python|python3|modal)\b/.test(c)) return "python_modal";
	if (/\bnode\b/.test(c)) return "node_mcp";
	return null;
}

function readLinuxProcTable() {
	const procs = new Map();
	for (const name of readdirSync("/proc")) {
		if (!/^\d+$/.test(name)) continue;
		const pid = Number(name);
		try {
			const status = readFileSync(`/proc/${pid}/status`, "utf8");
			const ppidMatch = /^PPid:\s+(\d+)/m.exec(status);
			const rssMatch = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
			const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0+/g, " ").trim();
			let kb = rssMatch ? Number(rssMatch[1]) : 0;
			let metric = "RSS";
			try {
				const rollup = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
				const pss = /^Pss:\s+(\d+)\s+kB/m.exec(rollup);
				if (pss) { kb = Number(pss[1]); metric = "PSS"; }
			} catch { /* fallback to VmRSS if smaps_rollup restricted */ }
			procs.set(pid, { pid, ppid: ppidMatch ? Number(ppidMatch[1]) : 0, kb, metric, cmd: cmdline });
		} catch { /* process exited during scan */ }
	}
	return procs;
}

function readPosixProcTable() {
	const procs = new Map();
	const out = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,command="], { encoding: "utf8", timeout: 5000 });
	for (const line of out.split(/\r?\n/)) {
		const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line);
		if (!m) continue;
		const pid = Number(m[1]);
		procs.set(pid, { pid, ppid: Number(m[2]), kb: Number(m[3]), metric: "RSS", cmd: m[4] });
	}
	return procs;
}

function descendantsOf(procs, rootPids) {
	const children = new Map();
	for (const p of procs.values()) {
		if (!children.has(p.ppid)) children.set(p.ppid, []);
		children.get(p.ppid).push(p.pid);
	}
	const seen = new Set();
	const queue = [...rootPids].filter((pid) => procs.has(pid));
	while (queue.length) {
		const cur = queue.shift();
		if (seen.has(cur)) continue;
		seen.add(cur);
		for (const next of children.get(cur) ?? []) queue.push(next);
	}
	return [...seen].map((pid) => procs.get(pid)).filter(Boolean);
}

function createSampler(getRootPids, intervalMs) {
	const isLinux = process.platform === "linux" && existsSync("/proc");
	const stats = Object.fromEntries(FAMILIES.map((f) => [f, { sumKb: 0, peakKb: 0, samples: 0, maxCount: 0, firstKb: null, lastKb: null }]));
	let totalSumKb = 0, totalPeakKb = 0, totalSamples = 0, metric = isLinux ? "PSS" : "RSS";

	const tick = () => {
		const roots = getRootPids();
		if (!roots.length) return;
		const table = isLinux ? readLinuxProcTable() : readPosixProcTable();
		const tree = descendantsOf(table, roots);
		if (!tree.length) return;
		const byFam = Object.fromEntries(FAMILIES.map((f) => [f, { kb: 0, count: 0 }]));
		let totalKb = 0;
		for (const proc of tree) {
			if (proc.metric === "PSS") metric = "PSS";
			const fam = classifyFamily(proc.cmd);
			if (!fam) continue;
			byFam[fam].kb += proc.kb;
			byFam[fam].count += 1;
			totalKb += proc.kb;
		}
		totalSamples += 1;
		totalSumKb += totalKb;
		if (totalKb > totalPeakKb) totalPeakKb = totalKb;
		for (const fam of FAMILIES) {
			const s = stats[fam], cur = byFam[fam];
			if (cur.count === 0) continue;
			s.samples += 1;
			s.sumKb += cur.kb;
			if (cur.kb > s.peakKb) s.peakKb = cur.kb;
			if (cur.count > s.maxCount) s.maxCount = cur.count;
			if (s.firstKb === null) s.firstKb = cur.kb;
			s.lastKb = cur.kb;
		}
	};

	const timer = setInterval(tick, intervalMs);
	timer.unref?.();
	return {
		tick,
		stop() {
			clearInterval(timer);
			tick();
			const toMb = (kb) => Number((kb / 1024).toFixed(2));
			const families = {};
			for (const fam of FAMILIES) {
				const s = stats[fam];
				families[fam] = {
					samples: s.samples,
					maxProcesses: s.maxCount,
					peakMb: toMb(s.peakKb),
					avgMb: s.samples ? toMb(s.sumKb / s.samples) : 0,
					...(s.firstKb !== null ? { firstMb: toMb(s.firstKb), lastMb: toMb(s.lastKb), deltaMb: toMb(s.lastKb - s.firstKb) } : {}),
				};
			}
			return {
				platform: process.platform,
				metric,
				samples: totalSamples,
				total: { peakMb: toMb(totalPeakKb), avgMb: totalSamples ? toMb(totalSumKb / totalSamples) : 0 },
				families,
			};
		},
	};
}

async function openMcpClient(rootDir, livePort, render) {
	const client = new Client({ name: "cozyclay-bench-memory", version: "1.0.0" });
	const transport = new StdioClientTransport({
		command: process.execPath,
		args: [SERVER, "--live-port", String(livePort)],
		env: {
			...process.env,
			COZYCLAY_PROJECT_ROOT: rootDir,
			COZYCLAY_VIDEO_SETTINGS: join(rootDir, "video-studio.json"),
			COZYCLAY_VIDEO_SOURCE_CHECK: "off",
			COZYCLAY_JUDGE: "off",
			COZYCLAY_RENDER: render,
			COZYCLAY_VROID: "off",
		},
	});
	await client.connect(transport);
	const pid = transport.pid ?? transport._process?.pid ?? null;
	const call = async (name, args) => {
		const res = await client.callTool({ name, arguments: args });
		if (res.isError) throw new Error(`${name} failed: ${res.content?.[0]?.text ?? ""}`);
		return res;
	};
	return { client, pid, call, close: () => client.close().catch(() => {}) };
}

async function runMiniEpisode(client, { rootDir, slug, readOnlyExisting = false, real = false }) {
	await client.call("video_manual", {});
	if (readOnlyExisting) {
		await client.call("video_sfx_library", { rootDir });
		await client.call("video_journal", { slug, rootDir });
		return { mode: "read-only-existing", slug, calls: 3 };
	}
	await client.call("video_create_episode", { slug, rootDir, title: `Bench ${slug}`, script: ["Un plan court.", "Deux mots."] });
	await client.call("video_voice", { slug, rootDir, mock: true });
	await client.call("video_plan", {
		slug, rootDir,
		sets: { salon: { name: "Salon", cast: "Léo" } },
		shots: [
			{ id: "S1", set: "salon", size: "MS", view: "front", move: "static", subject: "Léo", action: "parle" },
			{ id: "S2", set: "salon", kind: "broll", size: "CU", view: "front", move: "static", focus: "table", action: "table" },
		],
		edit: [{ at: "start", shot: "S1" }, { at: "Deux", shot: "S2" }],
	});
	await client.call("video_sync_scene", { slug, rootDir });
	await client.call("video_stills", { slug, rootDir, mock: !real, scale: 0.25 });
	await client.call("video_storyboard", { slug, rootDir });
	await client.call("video_render_clips", { slug, rootDir, mock: !real, scale: 0.25 });
	if (!real) return { mode: "scratch-mini", slug, calls: 8 };
	await client.call("video_subtitles", { slug, rootDir });
	await client.call("video_master", { slug, rootDir });
	return { mode: "scratch-real", slug, calls: 10 };
}

const opts = parseArgs(process.argv.slice(2));
const scratch = opts.slug ? null : mkdtempSync(join(tmpdir(), "cozyclay-bench-mem-"));
const workRoot = opts.slug ? resolve(opts.rootDir || process.cwd()) : scratch;
const activePids = new Set();
const sampler = createSampler(() => [...activePids], opts.intervalMs);
const t0 = Date.now();
const clients = [];

try {
	let detail;
	if (opts.scenario === "1ep") {
		const c = await openMcpClient(workRoot, 5701, opts.render);
		clients.push(c);
		if (c.pid) activePids.add(c.pid);
		sampler.tick();
		detail = await runMiniEpisode(c, { rootDir: workRoot, slug: opts.slug || "bench-ep1", readOnlyExisting: Boolean(opts.slug), real: opts.real });
	} else if (opts.scenario === "2ep" || opts.scenario === "3ep") {
		const n = opts.scenario === "2ep" ? 2 : 3;
		const opened = await Promise.all(Array.from({ length: n }, (_, i) => openMcpClient(workRoot, 5710 + i, opts.render)));
		for (const c of opened) { clients.push(c); if (c.pid) activePids.add(c.pid); }
		sampler.tick();
		detail = await Promise.all(opened.map((c, i) => runMiniEpisode(c, { rootDir: workRoot, slug: `bench-p${i + 1}`, real: opts.real })));
	} else {
		const c = await openMcpClient(workRoot, 5720, opts.render);
		clients.push(c);
		if (c.pid) activePids.add(c.pid);
		await runMiniEpisode(c, { rootDir: workRoot, slug: opts.slug || "bench-leak", readOnlyExisting: Boolean(opts.slug) });
		for (let i = 0; i < 30; i += 1) {
			await c.call("video_manual", {});
			if (i % 5 === 0) sampler.tick();
		}
		detail = { calls: 30, slug: opts.slug || "bench-leak" };
	}
	const memory = sampler.stop();
	const report = { ok: true, scenario: opts.scenario, real: opts.real, render: opts.render, durationMs: Date.now() - t0, detail, memory };
	const json = `${JSON.stringify(report, null, 2)}\n`;
	if (opts.outFile) writeFileSync(opts.outFile, json, "utf8");
	process.stdout.write(json);
} finally {
	sampler.stop();
	await Promise.all(clients.map((c) => c.close()));
	if (scratch) rmSync(scratch, { recursive: true, force: true });
}
