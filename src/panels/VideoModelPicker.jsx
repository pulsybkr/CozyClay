// The video director's models (bin/video-studio/settings.mjs): the chef that prepares and reviews, the worker each set's
// turns run on, the motion writer. "Comme l'Agent" leaves a role on the Agent box's model (or the motion writer's default).
import { useEffect, useState } from "react";

const ROLES = [
	["chef", "Chef (préparation, revue)"],
	["worker", "Exécutant (chaque décor)"],
	["motion", "Motion (gestes)"],
];

async function getJson(url, options) {
	const res = await fetch(url, options);
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
	return data;
}

export default function VideoModelPicker() {
	const [models, setModels] = useState([]);
	const [settings, setSettings] = useState({});
	const [err, setErr] = useState("");

	useEffect(() => {
		let alive = true;
		Promise.all([getJson("/agent/models"), getJson("/agent/video/settings")]).then(([listing, saved]) => {
			if (!alive) return;
			setModels((listing.providers ?? []).filter((p) => p.signedIn).flatMap((p) => p.models ?? []).filter((m) => m.key && !/lowvis/.test(m.key)));
			setSettings(saved.settings ?? {});
		}).catch((e) => { if (alive) setErr(e.message); });
		return () => { alive = false; };
	}, []);

	const save = async (next) => {
		setSettings(next); setErr("");
		try { setSettings((await getJson("/agent/video/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) })).settings ?? next); }
		catch (e) { setErr(e.message); }
	};
	const choose = (role, model) => {
		const entry = models.find((m) => m.key === model);
		const effort = settings[role]?.effort && entry?.efforts?.includes(settings[role].effort) ? settings[role].effort : entry?.defaultEffort;
		const next = { ...settings };
		if (model) next[role] = { model, ...(effort ? { effort } : {}) }; else delete next[role];
		save(next);
	};

	return (
		<div className="vs-models">
			{ROLES.map(([role, label]) => {
				const current = settings[role];
				const entry = models.find((m) => m.key === current?.model);
				return (
					<label key={role} className="vs-model-row">
						<span>{label}</span>
						<select value={current?.model ?? ""} onChange={(e) => choose(role, e.target.value)} aria-label={label}>
							<option value="">{role === "motion" ? "Par défaut" : "Comme l'Agent"}</option>
							{models.map((m) => <option key={m.key} value={m.key}>{m.label || m.id}</option>)}
						</select>
						{entry?.efforts?.length > 0 && (
							<select value={current?.effort ?? entry.defaultEffort ?? ""} onChange={(e) => save({ ...settings, [role]: { ...current, effort: e.target.value } })} aria-label={`${label} : effort`}>
								{entry.efforts.map((effort) => <option key={effort} value={effort}>{effort}</option>)}
							</select>
						)}
					</label>
				);
			})}
			{err && <small className="vs-director-status err">{err}</small>}
		</div>
	);
}
