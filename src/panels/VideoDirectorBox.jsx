// "Réaliser toute la vidéo": one videoId or one idea, and the video director (src/workflow/video-director-client.js)
// sends the Studio's Agent box one focused request per step until the video is made. Lives in the Video Studio panel.
// « 2 décors en parallèle » opens a second Studio tab that builds and animates other sets at the same time.
import { useEffect, useState } from "react";
import VideoModelPicker from "./VideoModelPicker.jsx";
import { directorStatus, pauseDirector, runDirector, startDirector, subscribeDirector } from "../workflow/video-director-client.js";

export default function VideoDirectorBox({ videoId, aspect, voice, onStarted }) {
	const [idea, setIdea] = useState("");
	const [mp4, setMp4] = useState(true);
	const [parallel, setParallel] = useState(false);
	const [length, setLength] = useState(""); // "" = court (~1 min), else the target in seconds (a long episode, in acts)
	const [resolution, setResolution] = useState("1080p"); // the final clips' size (rendered on Modal with COZYCLAY_RENDER=modal)
	const [status, setStatus] = useState(directorStatus);
	const [err, setErr] = useState("");
	useEffect(() => subscribeDirector(setStatus), []);

	const start = async () => {
		setErr("");
		if (!videoId.trim() && !idea.trim()) { setErr("Entre un ID :8005 (champ du haut) ou une idée de vidéo."); return; }
		try { onStarted?.(await startDirector({ videoId: videoId.trim() || undefined, idea: idea.trim() || undefined, aspect, voice, mp4, lanes: parallel ? 2 : 1, resolution, ...(length ? { targetSec: Number(length) } : {}) })); setIdea(""); }
		catch (error) { setErr(error.message || String(error)); }
	};
	const active = status?.state === "running";
	const progress = status?.total ? ` (${status.index}/${status.total})` : "";

	return (
		<div className="vs-section vs-director">
			<VideoModelPicker />
			<textarea value={idea} onChange={(e) => setIdea(e.target.value)} rows={3} placeholder="Idée de vidéo (ou laisse vide et mets l'ID :8005 en haut). Ex : un ado rentre en retard, son père l'attend dans la cuisine…" />
			<div className="vs-director-row">
				<label>Durée <select value={length} onChange={(e) => setLength(e.target.value)}>
					<option value="">Courte (~1 min)</option><option value="300">5 min</option><option value="480">8 min</option><option value="720">12 min</option>
				</select></label>
				<label title="Taille des clips du rendu final ; le storyboard et les contrôles restent légers">Rendu final <select value={resolution} onChange={(e) => setResolution(e.target.value)}>
					<option value="1080p">1080p</option><option value="2k">2K</option><option value="4k">4K</option>
				</select></label>
			</div>
			<div className="vs-director-row">
				<label><input type="checkbox" checked={mp4} onChange={(e) => setMp4(e.target.checked)} /> Exporter le MP4 à la fin</label>
				<label title="Ouvre une 2e fenêtre Studio qui construit et anime d'autres décors en même temps : place-la à côté, sans la réduire (autorise les pop-ups pour ce site)."><input type="checkbox" checked={parallel} onChange={(e) => setParallel(e.target.checked)} /> 2 décors en parallèle</label>
				<button type="button" className="vs-btn accent" disabled={active} onClick={start}>Réaliser toute la vidéo</button>
				{active && <button type="button" className="vs-btn" onClick={pauseDirector}>Pause</button>}
				{status && !active && status.state !== "done" && <button type="button" className="vs-btn" onClick={() => runDirector(status.slug, { force: true })}>Reprendre</button>}
			</div>
			{status && (
				<small className="vs-director-status">
					{status.lane === "help" ? "Aide au réalisateur" : "Réalisateur"} « {status.slug} » : {status.label || "…"}{progress}{status.note ? ` — ${status.note}` : ""}
					{status.state === "done" && status.notes?.length && !status.note ? ` — ${status.notes.length} étape(s) restée(s) imparfaite(s) (voir out/director-report.md)` : ""}
				</small>
			)}
			{err && <small className="vs-director-status err">{err}</small>}
		</div>
	);
}
