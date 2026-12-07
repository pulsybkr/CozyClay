import { useCallback, useEffect, useRef, useState } from "react";
import "./video-studio.css";
import VideoDirectorBox from "./VideoDirectorBox.jsx";
import { listenDirectorEvents } from "../workflow/video-director-client.js";
import { liveSyncAction, openLiveProject } from "./video-live-sync.js";

async function apiJson(url, options) {
	const res = await fetch(url, options);
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
	return data;
}

export default function VideoStudioPanel({ open, onClose }) {
	const [episodes, setEpisodes] = useState([]);
	const [slug, setSlug] = useState("");
	const [detail, setDetail] = useState(null);
	const [videoId, setVideoId] = useState("");
	const [title, setTitle] = useState("");
	const [aspect, setAspect] = useState("9:16");
	const [voice, setVoice] = useState("hugo");
	const [busy, setBusy] = useState("");
	const [msg, setMsg] = useState("");
	const [err, setErr] = useState("");
	const [rev, setRev] = useState(0);
	const [liveSync, setLiveSync] = useState(true);

	// The listener reads the panel's state through refs: its closure lives as long as the event stream.
	const openRef = useRef(open), slugRef = useRef(slug);
	useEffect(() => { openRef.current = open; slugRef.current = slug; }, [open, slug]);

	// Live sync: an Agent update of the episode shown in this open panel reloads its project in the viewport (video-live-sync.js).
	useEffect(() => {
		if (!liveSync || typeof EventSource === "undefined") return undefined;
		let alive = true;
		let inFlight = false;
		let pending = null;
		const applyLive = async (ev) => {
			if (!alive || liveSyncAction({ open: openRef.current, slug: slugRef.current, ev }).kind !== "open") return; // decided again when it runs
			if (inFlight) { pending = ev; return; }
			inFlight = true;
			try {
				await openLiveProject({ slug: ev.slug, sceneId: ev.sceneId });
				if (alive) setRev((r) => r + 1);
			} catch (e) { if (alive) setErr(e.message || String(e)); } finally {
				inFlight = false;
				if (pending && alive) { const next = pending; pending = null; applyLive(next); }
			}
		};
		const es = new EventSource("/agent/video/events");
		es.onmessage = (m) => {
			let ev;
			try { ev = JSON.parse(m.data); } catch { return; }
			const action = liveSyncAction({ open: openRef.current, slug: slugRef.current, ev });
			if (action.kind === "open") applyLive(ev);
			else if (action.kind === "refresh" && alive) {
				setRev((r) => r + 1);
				if (action.select) setSlug(action.select);
				apiJson("/agent/video/episodes").then((data) => { if (alive) setEpisodes(data.episodes || []); }).catch((e) => { if (alive) setErr(e.message); });
			}
		};
		return () => { alive = false; es.close(); };
	}, [liveSync]);

	useEffect(() => listenDirectorEvents(), []); // video_direct (Agent) -> the director runs in this page

	const refreshList = useCallback(async (selectSlug = null) => {
		try {
			const data = await apiJson("/agent/video/episodes");
			const rows = data.episodes || [];
			setEpisodes(rows);
			const next = selectSlug || slug || rows[0]?.slug || "";
			if (next) setSlug(next);
		} catch (e) { setErr(e.message); }
	}, [slug]);

	const refreshDetail = useCallback(async (target) => {
		if (!target) { setDetail(null); return; }
		try {
			const data = await apiJson(`/agent/video/episodes/${encodeURIComponent(target)}`);
			setDetail(data);
		} catch (e) { setErr(e.message); }
	}, []);

	useEffect(() => {
		if (!open) return undefined;
		let alive = true;
		apiJson("/agent/video/episodes").then((data) => {
			if (!alive) return;
			const rows = data.episodes || [];
			setEpisodes(rows);
			setSlug((cur) => cur || rows[0]?.slug || "");
		}).catch((e) => { if (alive) setErr(e.message); });
		return () => { alive = false; };
	}, [open]);

	useEffect(() => {
		if (!open || !slug) return undefined;
		let alive = true;
		apiJson(`/agent/video/episodes/${encodeURIComponent(slug)}`).then((data) => {
			if (alive) setDetail(data);
		}).catch((e) => { if (alive) setErr(e.message); });
		return () => { alive = false; };
	}, [open, slug]);

	if (!open) return null;

	const withBusy = async (label, fn) => {
		setBusy(label); setErr(""); setMsg("");
		try { await fn(); }
		catch (e) { setErr(e.message || String(e)); }
		finally { setBusy(""); }
	};

	const handleCreate = () => withBusy("Création…", async () => {
		if (!videoId.trim() && !title.trim()) throw new Error("Entre un Video ID (:8005) ou un titre.");
		const created = await apiJson("/agent/video/episodes", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ videoId: videoId.trim() || undefined, title: title.trim() || undefined, aspect, voice }),
		});
		setVideoId(""); setTitle("");
		await refreshList(created.slug);
		setDetail(created);
		setMsg(`Épisode "${created.slug}" créé (${created.scriptBeats} phrases).`);
	});

	const runStep = (step, label, extra = {}) => withBusy(label, async () => {
		const res = await apiJson(`/agent/video/episodes/${encodeURIComponent(slug)}/run`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ step, ...extra }),
		});
		setDetail(res.status);
		setRev((r) => r + 1);
		await refreshList(slug);
		setMsg(`${label} terminé.`);
	});

	const openInStudio = () => withBusy("Chargement 3D…", async () => {
		const res = await fetch(`/agent/video/episodes/${encodeURIComponent(slug)}/project`);
		if (!res.ok) throw new Error("Aucun projet 3D synchronisé (lance Sync 3D d'abord).");
		const text = await res.text();
		if (!window.__cozyclayProject?.open) throw new Error("Studio 3D non prêt.");
		const opened = await window.__cozyclayProject.open(text);
		if (!opened?.ok) throw new Error(`Échec ouverture (${opened?.reason || "inconnu"}).`);
		setMsg("Projet 3D chargé dans le viewport.");
	});

	const saveFromStudio = () => withBusy("Sauvegarde 3D…", async () => {
		if (!window.__cozyclayProject?.export) throw new Error("Studio 3D non prêt.");
		const serialized = await window.__cozyclayProject.export(detail?.title || slug);
		await apiJson(`/agent/video/episodes/${encodeURIComponent(slug)}/project`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: serialized,
		});
		await refreshDetail(slug);
		setMsg("Scène Studio sauvegardée dans l'épisode.");
	});

	const copyAgentPrompt = () => {
		const idPart = detail?.videoId ? ` (videoId :8005 = ${detail.videoId})` : "";
		const prompt = `Réalise toute la vidéo de l'épisode "${slug}"${idPart} en ${detail?.aspect || aspect} avec video_direct ${detail?.videoId ? `{ videoId: "${detail.videoId}" }` : `{ idea: "${detail?.title || slug}" }`}, puis termine ton tour : le réalisateur t'enverra les étapes une par une.`;
		navigator.clipboard?.writeText(prompt).then(() => setMsg("Prompt copié ! Colle-le dans le panneau Agent.")).catch(() => setMsg(prompt));
	};

	const f = detail?.files || {};
	const pill = (ok, text) => <span className={`vs-pill ${ok ? "ok" : ""}`}>{ok ? "✓" : "·"} {text}</span>;

	return (
		<div className="vs-backdrop" role="dialog" aria-label="Video Studio">
			<div className="vs-modal">
				<div className="vs-head">
					<strong>Video Studio 3D</strong>
					<label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6, marginLeft: "auto", marginRight: 12 }}>
						<input type="checkbox" checked={liveSync} onChange={(e) => setLiveSync(e.target.checked)} />
						Live viewport
					</label>
					<button type="button" className="vs-close" onClick={onClose} aria-label="Fermer">✕</button>
				</div>

				<div className="vs-section vs-create">
					<input value={videoId} onChange={(e) => setVideoId(e.target.value)} placeholder="ID :8005 (optionnel)" />
					<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="ou Titre d'épisode" />
					<select value={aspect} onChange={(e) => setAspect(e.target.value)} aria-label="Format">
						<option value="9:16">9:16 Short</option>
						<option value="16:9">16:9 Paysage</option>
					</select>
					<select value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Voix">
						<option value="hugo">Hugo</option>
						<option value="lea">Léa</option>
					</select>
					<button type="button" className="vs-btn primary" disabled={!!busy} onClick={handleCreate}>Créer</button>
				</div>

				<VideoDirectorBox videoId={videoId} aspect={aspect} voice={voice} onStarted={(started) => { setVideoId(""); setSlug(started); refreshList(started); }} />

				<div className="vs-section vs-picker">
					<select value={slug} onChange={(e) => setSlug(e.target.value)} aria-label="Épisode actif">
						{!episodes.length && <option value="">Aucun épisode</option>}
						{episodes.map((ep) => <option key={ep.slug} value={ep.slug}>{ep.slug} ({ep.aspect}{ep.videoId ? ` · #${ep.videoId}` : ""})</option>)}
					</select>
					<button type="button" className="vs-btn" disabled={!!busy} onClick={() => refreshList(slug)}>↻</button>
					{slug && <button type="button" className="vs-btn" disabled={!!busy} onClick={copyAgentPrompt}>Copier prompt Agent</button>}
				</div>

				{detail && (
					<div className="vs-body">
						<div className="vs-meta">
							<div><b>{detail.title}</b> · <code>{detail.aspect}</code>{detail.timeline ? ` · ${detail.timeline.durationSec}s (${detail.timeline.segments} coupes)` : ""}</div>
							<div className="vs-pills">
								{pill(f.voice, "Voix")} {pill(f.timeline, "Timeline")} {pill(f.project, "3D")}
								{pill(f.storyboard, "Storyboard")} {pill(f.sfx, "SFX")} {pill(f.finalMp4, "MP4")}
							</div>
						</div>

						<div className="vs-actions">
							<button type="button" className="vs-btn" disabled={!!busy} onClick={() => runStep("voice", "Synthèse voix :8005")}>1. Voix</button>
							<button type="button" className="vs-btn" disabled={!!busy} onClick={() => runStep("plan", "Timeline")}>2. Plan</button>
							<button type="button" className="vs-btn" disabled={!!busy} onClick={() => runStep("sync", "Sync 3D")}>3. Sync 3D</button>
							<button type="button" className="vs-btn" disabled={!!busy || !f.project} onClick={openInStudio}>Ouvrir Studio</button>
							<button type="button" className="vs-btn" disabled={!!busy} onClick={saveFromStudio}>Sauver Studio → Ep</button>
							<button type="button" className="vs-btn" disabled={!!busy || !f.timeline} onClick={() => runStep("stills", "Stills 3D").then(() => runStep("board", "Storyboard"))}>4. Storyboard</button>
							<button type="button" className="vs-btn" disabled={!!busy || !f.timeline} onClick={() => runStep("sfx", "SFX & Mix")}>5. SFX</button>
							<button type="button" className="vs-btn" disabled={!!busy || !f.voice} onClick={() => runStep("mixcheck", "Mixcheck")}>Mixcheck</button>
							<button type="button" className="vs-btn accent" disabled={!!busy || !f.project} onClick={() => runStep("export_mp4", "Export MP4 (-14 LUFS)")}>6. Exporter MP4</button>
							{f.finalMp4 && (
								<a className="vs-btn primary" href={`/agent/video/episodes/${encodeURIComponent(slug)}/file/final?download=1&v=${rev}`} download={`${slug}-final.mp4`}>Télécharger MP4</a>
							)}
						</div>

						{f.finalMp4 && (
							<div className="vs-preview">
								<video key={`mp4-${rev}`} controls src={`/agent/video/episodes/${encodeURIComponent(slug)}/file/final?v=${rev}`} />
								{detail.report?.loudness?.integratedLufs != null && (
									<small>Master: {detail.report.width}×{detail.report.height} · {detail.report.durationSec}s · {detail.report.loudness.integratedLufs} LUFS</small>
								)}
							</div>
						)}
						{!f.finalMp4 && f.storyboard && (
							<div className="vs-preview">
								<img src={`/agent/video/episodes/${encodeURIComponent(slug)}/file/storyboard?v=${rev}`} alt="Storyboard" />
							</div>
						)}
					</div>
				)}

				{(busy || msg || err) && (
					<div className={`vs-status ${err ? "err" : ""}`}>{busy || err || msg}</div>
				)}
			</div>
		</div>
	);
}
