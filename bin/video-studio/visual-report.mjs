const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => entities[c]);
const count = (n, word) => n + " " + word + (n > 1 ? "s" : "");
const focusNames = new Map(Object.entries({
	face: "Visage", hands: "Mains", object: "Objet", pair: "Duo", space: "Décor",
	pov: "Vue subjective", shoulder: "Par-dessus l’épaule",
}));

function thumbnail({ png, label, frame, local }, id) {
	const caption = [id, label, "Image locale " + local, "Décor " + frame].map(esc).join(" · ");
	return `<button class="still" aria-label="Agrandir · ${caption}" title="${caption}">
		<img loading="lazy" src="data:image/png;base64,${Buffer.from(png).toString("base64")}" alt="${caption}">
		<span>${esc(label)} <b>${esc(local)}</b></span></button>`;
}

function panel({ id, subject, goal, focus, frames = [], issues = [], correction }) {
	const flags = issues.map(i => `<li><code>${esc(i.code)}</code> ${esc(i.message)}</li>`).join("");
	return `<article class="${flags ? "alert" : "normal"}">
		<header><h2>${esc(id)} ${esc(subject)}</h2><small>${esc(focusNames.get(focus) ?? focus)}</small></header>
		${goal ? `<p>${esc(goal)}</p>` : ""}
		${correction ? `<p>${correction.accepted ? "Recadrage retenu" : "Cadre initial conservé"} · ${count(correction.attempts.length, "essai")}</p>` : ""}
		${flags ? `<ul>${flags}</ul>` : ""}
		<div class="strip">${frames.map(f => thumbnail(f, id)).join("") || "Aucune capture disponible."}</div>
	</article>`;
}

const style = `
*{box-sizing:border-box}
body{margin:auto;padding:2rem clamp(1rem,4vw,3rem);max-width:1260px;background:#11161d;color:#eef2f5;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
h1,h2,p{margin:0}
h1{font-size:clamp(1.7rem,4vw,2.9rem);line-height:1.15;letter-spacing:-.03em;margin:.4rem 0 1rem}
h2{font-size:1.25rem}
p,small{color:#bdc9d6}
strong,code{color:#ffc480}
strong{font-size:.8rem;letter-spacing:.13em}
nav,header,footer{display:flex;align-items:center;justify-content:space-between;gap:.65rem;flex-wrap:wrap}
nav{padding:.8rem 0}
label{cursor:pointer;color:#ffc480}
input{accent-color:#ffc480;width:1rem;height:1rem;vertical-align:middle}
body:has(#alerts:checked) .normal{display:none}
article{border-top:1px solid #394251;padding:1.4rem 0 2rem}
ul{list-style:none;padding:.75rem 1rem;background:#35291d;color:#ffdfb8;border-left:3px solid #ffc480}
li+li{margin-top:.55rem}
code{font-size:.85em;margin-right:.65rem}
.strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,175px),1fr));gap:12px;margin-top:1rem}
button{color:inherit;background:#202936;border:0;border-radius:8px;cursor:pointer;font:inherit;padding:.45rem .8rem}
button:hover,button:focus-visible{outline:2px solid #ffc480}
button:disabled{opacity:.4;cursor:default}
.still{padding:0;overflow:hidden;cursor:zoom-in;display:flex;flex-direction:column;justify-content:space-between}
.still img{width:100%;height:auto;max-height:53vh;object-fit:contain;background:#090e13;flex:1}
span{display:flex;justify-content:space-between;gap:.5rem;padding:.6rem;font-size:.88rem;width:100%;text-align:left}
b{font-variant-numeric:tabular-nums;color:#a6e2d4}
dialog{background:#11161d;color:inherit;border:1px solid #394251;border-radius:12px;width:min(96vw,1100px);padding:1rem}
dialog::backdrop{background:#000d}
dialog img{width:100%;height:72vh;object-fit:contain;margin:.6rem 0}
@media(max-width:600px){.strip{grid-template-columns:repeat(2,minmax(0,1fr))}dialog img{height:60vh}}
`;

// Only the static controls are scripted. All episode data lives in escaped markup.
const controls = `
const modal = document.querySelector("dialog"), preview = modal.querySelector("img");
const [closeView, back, next] = modal.querySelectorAll("button");
let items, index;
function show(i) {
	if (!items[i]) return;
	index = i;
	preview.src = items[i].src;
	preview.alt = items[i].alt;
	modal.querySelector("output").textContent = preview.alt;
	back.disabled = i === 0;
	next.disabled = i === items.length - 1;
}
document.querySelector("main").onclick = event => {
	const button = event.target.closest(".still");
	if (!button) return;
	items = Array.from(document.querySelectorAll(".still img")).filter(img => img.getClientRects().length);
	show(items.indexOf(button.querySelector("img")));
	modal.showModal();
};
closeView.onclick = () => modal.close();
back.onclick = () => show(index - 1);
next.onclick = () => show(index + 1);
modal.onkeydown = e => {
	if (e.key === "ArrowLeft") back.click();
	if (e.key === "ArrowRight") next.click();
};
`;

export function visualReport({ slug, title, shots }) {
	const name = esc(title || slug);
	const alerts = shots.filter(s => s.issues?.length).length;
	const frames = shots.reduce((n, shot) => n + (shot.frames?.length ?? 0), 0);
	return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} · Contrôle visuel</title><style>${style}</style></head>
<body><strong>COZYCLAY · CONTRÔLE VISUEL</strong><h1>${name}</h1>
<p>Les numéros indiquent les images locales de chaque plan. Cliquez sur une image pour l’agrandir, puis utilisez les flèches du clavier pour comparer les captures.</p>
<nav>${count(shots.length, "plan")} · ${count(frames, "capture")}
<label><input id="alerts" type="checkbox" ${alerts ? "" : "disabled"}> Plans avec alertes (${alerts})</label></nav>
<main>${shots.map(panel).join("") || "Aucun plan à examiner."}</main>
<dialog aria-label="Capture agrandie"><header><output></output><button>Fermer</button></header>
<img alt=""><footer><button>← Précédente</button><button>Suivante →</button></footer></dialog>
<script>${controls}</script></body></html>`;
}
