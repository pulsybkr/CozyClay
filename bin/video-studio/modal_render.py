"""CozyClay episode clips on Modal cloud GPUs: the built Studio (dist/) in headless Chrome on an NVIDIA GPU, one GPU per
share of the shots (render-remote.mjs makes the shares, a scene's shots together), each share's clips sent back.

    modal run bin/video-studio/modal_render.py --mode probe              which WebGL renderer the GPU container gets
    modal run bin/video-studio/modal_render.py --mode clips --job J.json the clips of J (render-remote.mjs writes it)

J: { "project": <.cclayproject>, "gpu": "T4", "shares": [{ "fps", "captureOut", "tasks": [{ id, sceneId, shotRow,
startF, frameCount }] }], "files": { <task id>: <clip.mp4> } }. The project goes once into the volume cozyclay-render,
named by its content's hash; the Studio and the render code are mounted from this checkout (run `npm run build` first).
The container's Chrome is the same Google Chrome as a local render; each share first tries GPU flags until WebGL reports a
hardware renderer, and refuses to draw in software (render-job.mjs).
"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import subprocess
import tempfile
import time
from collections.abc import Mapping
from typing import Any

import modal

# this checkout here; in the container the file stands alone (its code and Studio are mounted under /app)
ROOT = pathlib.Path(__file__).resolve().parents[2] if modal.is_local() else pathlib.Path("/app")
APP_NAME = "cozyclay-render"
NODE = "v24.14.0"
RENDER_CODE = ("headless-studio.mjs", "clip-frames.mjs", "render-job.mjs", "process-guard.mjs")


def _resolve_dist_dir(root: pathlib.Path, env: Mapping[str, str] | None = None, *, require: bool = False) -> pathlib.Path:
    """Resolve the built Studio dist/ directory from COZYCLAY_DIST_DIR, root/dist, or COZYCLAY_PKG_ROOT/dist."""
    environ = os.environ if env is None else env
    candidates: list[pathlib.Path] = []
    if environ.get("COZYCLAY_DIST_DIR"):
        candidates.append(pathlib.Path(environ["COZYCLAY_DIST_DIR"]).expanduser().resolve())
    candidates.append(root / "dist")
    if environ.get("COZYCLAY_PKG_ROOT"):
        candidates.append(pathlib.Path(environ["COZYCLAY_PKG_ROOT"]).expanduser().resolve() / "dist")
    seen: list[pathlib.Path] = []
    for cand in candidates:
        if cand in seen:
            continue
        seen.append(cand)
        if (cand / "app" / "index.html").exists():
            return cand
    if require:
        checked = ", ".join(str(c / "app" / "index.html") for c in seen)
        raise SystemExit(f"no built Studio in dist/ (checked: {checked}): run npm run build")
    return root / "dist"


DIST_DIR = _resolve_dist_dir(ROOT) if modal.is_local() else pathlib.Path("/app/dist")

app = modal.App(APP_NAME)
volume = modal.Volume.from_name("cozyclay-render", create_if_missing=True)

LIBS = (
    "ca-certificates", "curl", "xz-utils", "ffmpeg", "fonts-dejavu-core", "fonts-liberation", "libasound2",
    "libatk-bridge2.0-0", "libatk1.0-0", "libcairo2", "libcups2", "libdbus-1-3", "libdrm2", "libegl1", "libgbm1",
    "libgl1", "libgles2", "libglvnd0", "libnspr4", "libnss3", "libpango-1.0-0", "libvulkan1", "libx11-6",
    "libx11-xcb1", "libxcb-dri3-0", "libxcb1", "libxcomposite1", "libxdamage1", "libxext6", "libxfixes3",
    "libxkbcommon0", "libxrandr2", "libxshmfence1", "mesa-vulkan-drivers",
)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install(*LIBS)
    .run_commands(
        f"curl -fsSL https://nodejs.org/dist/{NODE}/node-{NODE}-linux-x64.tar.xz | tar -xJ -C /opt",
        f"ln -sf /opt/node-{NODE}-linux-x64/bin/node /usr/local/bin/node",
        "curl -fsSLo /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb"
        " && apt-get update && apt-get install -y /tmp/chrome.deb && rm -f /tmp/chrome.deb",
    )
    # the NVIDIA runtime gives a container its graphics (EGL, Vulkan) libraries only when asked to
    .env({"NVIDIA_DRIVER_CAPABILITIES": "all"})
)
if modal.is_local():
    for _name in RENDER_CODE:
        image = image.add_local_file(ROOT / "bin" / "video-studio" / _name, f"/app/bin/video-studio/{_name}")
    if (DIST_DIR / "app" / "index.html").exists():
        image = image.add_local_dir(DIST_DIR, "/app/dist")

BASE_FLAGS = "--no-sandbox --disable-dev-shm-usage --ignore-gpu-blocklist --enable-webgl"
GPU_FLAGS = (
    "--use-gl=angle --use-angle=vulkan --enable-features=Vulkan",
    "--use-gl=angle --use-angle=gl-egl",
    "--use-gl=egl",
)
JOB = "/app/bin/video-studio/render-job.mjs"


def _node(args: list[str], flags: str, timeout: int) -> dict[str, Any]:
    env = {**os.environ, "COZYCLAY_CHROME_FLAGS": f"{BASE_FLAGS} {flags}"}
    done = subprocess.run(["node", JOB, *args], env=env, capture_output=True, text=True, timeout=timeout)
    lines = [line for line in done.stdout.splitlines() if line.startswith("{")]
    if done.returncode != 0 or not lines:
        return {"ok": False, "error": (done.stderr or done.stdout)[-1200:]}
    return json.loads(lines[-1])


def _gpu_flags() -> tuple[str | None, list[dict[str, Any]]]:
    """The first flag set whose WebGL renderer is the GPU's, with what each tried set reported."""
    tried = []
    for flags in GPU_FLAGS:
        res = _node(["--probe"], flags, 300)
        tried.append({"flags": flags, **res})
        if res.get("ok") and not res.get("software"):
            return flags, tried
    return None, tried


def _smi() -> str:
    try:
        return subprocess.check_output(["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"], text=True).strip()
    except Exception as exc:  # noqa: BLE001
        return f"nvidia-smi: {exc}"


@app.function(image=image, gpu="T4", timeout=900, scaledown_window=60)
def probe() -> dict[str, Any]:
    flags, tried = _gpu_flags()
    return {"nvidia_smi": _smi(), "flags": flags, "tried": tried}


# a frame costs ~0.43 s on a T4, most of it the page encoding its PNG on one thread: more CPUs do not help (measured)
# at most this many GPUs at once, whatever the number of shares (COZYCLAY_MODAL_MAX_GPUS, default 10): the rest wait their turn
MAX_GPUS = int(os.environ.get("COZYCLAY_MODAL_MAX_GPUS", "10"))


@app.function(image=image, gpu="T4", timeout=3600, scaledown_window=60, volumes={"/cache": volume}, max_containers=MAX_GPUS)
def render_share(project_key: str, share: dict[str, Any]) -> dict[str, Any]:
    t0 = time.time()
    flags, tried = _gpu_flags()
    if not flags:
        return {"ok": False, "error": "no hardware WebGL in this container", "tried": tried, "nvidia_smi": _smi()}
    with tempfile.TemporaryDirectory() as tmp:
        job = {**share, "project": f"/cache/projects/{project_key}", "outDir": tmp, "requireGpu": True}
        job_file = pathlib.Path(tmp) / "job.json"
        job_file.write_text(json.dumps(job), "utf-8")
        report = _node([str(job_file)], flags, 3500)
        if not report.get("ok"):
            return {"ok": False, "error": report.get("error"), "flags": flags}
        clips = {task["id"]: (pathlib.Path(tmp) / f"{task['id']}.mp4").read_bytes() for task in share["tasks"]}
    return {"ok": True, "clips": clips, "flags": flags, **{k: report.get(k) for k in ("webgl", "frames", "renderS")}, "totalS": round(time.time() - t0, 1)}


def _upload_project(path: pathlib.Path) -> str:
    data = path.read_bytes()
    key = f"{hashlib.sha256(data).hexdigest()[:20]}.cclayproject"
    try:
        known = {entry.path.rsplit('/', 1)[-1] for entry in volume.listdir("/projects")}
    except Exception:  # noqa: BLE001 (no folder yet)
        known = set()
    if key not in known:
        with volume.batch_upload(force=True) as batch:
            batch.put_file(str(path), f"/projects/{key}")
        print(json.dumps({"uploaded": key, "mb": round(len(data) / 1e6, 1)}), flush=True)
    return key


@app.local_entrypoint()
def main(mode: str = "probe", job: str = "") -> None:
    if mode == "probe":
        print("RESULT " + json.dumps(probe.remote()), flush=True)
        return
    if mode != "clips":
        raise SystemExit(f"unknown mode {mode!r}: probe | clips")
    _resolve_dist_dir(ROOT, require=True)
    spec = json.loads(pathlib.Path(job).read_text("utf-8"))
    key = _upload_project(pathlib.Path(spec["project"]))
    render = render_share.with_options(gpu=spec.get("gpu") or "T4")
    shares, done, failed = spec["shares"], [], []
    for share, res in zip(shares, render.starmap([(key, share) for share in shares], return_exceptions=True)):
        ids = [task["id"] for task in share["tasks"]]
        if isinstance(res, BaseException) or not res.get("ok"):
            failed.extend(ids)
            error = str(res) if isinstance(res, BaseException) else res.get("error")
            print("SHARE " + json.dumps({"ok": False, "shots": ids, "error": str(error)[-600:]}), flush=True)
            continue
        for shot_id, clip in res["clips"].items():
            pathlib.Path(spec["files"][shot_id]).write_bytes(clip)
            done.append(shot_id)
        print("SHARE " + json.dumps({"ok": True, "shots": ids, **{k: res.get(k) for k in ("webgl", "frames", "renderS", "totalS")}}), flush=True)
    print("RESULT " + json.dumps({"ok": not failed, "done": done, "failed": failed}), flush=True)
