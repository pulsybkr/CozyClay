"""CozyClay unified deployed Modal application (`cozyclay`).

Deploy manually only via `node tools/modal-deploy.mjs` (never automatically).
Classes / functions:
  - RenderShare (GPU T4, max_containers=3): per-share clip rendering, Chrome warm via @modal.enter
  - Stills      (GPU T4, max_containers=3): video_stills & video_motion_grid, Chrome warm via @modal.enter
  (Steps 3 & 4 add CPU-only `animate` [max=4] and `master` [max=2].)
Volume `cozyclay-render` stores episode files under `/episodes/<slug>/<hash>/`.
No secrets are embedded in the image; the Modal token stays on the caller's machine.
"""

from __future__ import annotations

import json
import os
import pathlib
import shutil
import subprocess
import tempfile
import time
from collections.abc import Mapping
from typing import Any

import modal

APP_NAME = "cozyclay"
VOLUME_NAME = "cozyclay-render"
NODE_VERSION = "v24.14.0"
SCALEDOWN_WINDOW = 300
MIN_CONTAINERS = 0
MAX_RENDER_SHARE = 3
MAX_STILLS = 3
MAX_ANIMATE = 4
MAX_MASTER = 2

ROOT = pathlib.Path(__file__).resolve().parents[2] if modal.is_local() else pathlib.Path("/app")
DEPLOYED_VERSION = os.environ.get("COZYCLAY_MODAL_VERSION", "")

CPU_LIBS = ("ca-certificates", "curl", "xz-utils", "ffmpeg", "fonts-dejavu-core", "fonts-liberation")
GPU_LIBS = (
    "libasound2", "libatk-bridge2.0-0", "libatk1.0-0", "libcairo2", "libcups2", "libdbus-1-3",
    "libdrm2", "libegl1", "libgbm1", "libgl1", "libgles2", "libglvnd0", "libnspr4", "libnss3",
    "libpango-1.0-0", "libvulkan1", "libx11-6", "libx11-xcb1", "libxcb-dri3-0", "libxcb1",
    "libxcomposite1", "libxdamage1", "libxext6", "libxfixes3", "libxkbcommon0", "libxrandr2",
    "libxshmfence1", "mesa-vulkan-drivers",
)
IGNORE_PATTERNS = ["**/node_modules/**", "**/__pycache__/**", "**/*.pyc", "**/*.mp4", "**/demos/**", "**/engine-m3/**"]


def _resolve_dist_dir(root: pathlib.Path, env: Mapping[str, str] | None = None) -> pathlib.Path:
    environ = os.environ if env is None else env
    candidates = [
        pathlib.Path(environ["COZYCLAY_DIST_DIR"]).expanduser().resolve() if environ.get("COZYCLAY_DIST_DIR") else None,
        root / "dist",
        pathlib.Path(environ["COZYCLAY_PKG_ROOT"]).expanduser().resolve() / "dist" if environ.get("COZYCLAY_PKG_ROOT") else None,
    ]
    for cand in candidates:
        if cand and (cand / "app" / "index.html").exists():
            return cand
    return root / "dist"


def _attach_app_code(img: modal.Image, *, include_dist: bool) -> modal.Image:
    img = img.env({"COZYCLAY_DEPLOYED_VERSION": DEPLOYED_VERSION, "COZYCLAY_DIST_DIR": "/app/dist"})
    if not modal.is_local():
        return img
    img = img.add_local_dir(ROOT / "bin" / "video-studio", "/app/bin/video-studio", ignore=IGNORE_PATTERNS)
    for rel in ("bin/agent/video-journal.mjs", "bin/agent/motion-files.mjs", "bin/agent/asset-library/env.mjs"):
        f = ROOT / rel
        if f.exists():
            img = img.add_local_file(f, f"/app/{rel}")
    img = img.add_local_dir(ROOT / "src", "/app/src", ignore=IGNORE_PATTERNS)
    dist_dir = _resolve_dist_dir(ROOT)
    fonts_dir = ROOT / "public" / "fonts" if (ROOT / "public" / "fonts").exists() else dist_dir / "fonts"
    if fonts_dir.exists():
        img = img.add_local_dir(fonts_dir, "/app/public/fonts", ignore=IGNORE_PATTERNS)
    if include_dist and (dist_dir / "app" / "index.html").exists():
        img = img.add_local_dir(dist_dir, "/app/dist", ignore=IGNORE_PATTERNS)
    return img


cpu_base_image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install(*CPU_LIBS)
    .pip_install("Pillow", "numpy")
    .run_commands(
        f"curl -fsSL https://nodejs.org/dist/{NODE_VERSION}/node-{NODE_VERSION}-linux-x64.tar.xz | tar -xJ -C /opt",
        f"ln -sf /opt/node-{NODE_VERSION}-linux-x64/bin/node /usr/local/bin/node",
        f"ln -sf /opt/node-{NODE_VERSION}-linux-x64/bin/npm /usr/local/bin/npm",
        "mkdir -p /app && printf '{\"name\":\"cozyclay-modal\",\"private\":true,\"type\":\"module\"}\\n' > /app/package.json",
        "cd /app && npm install --no-audit --no-fund three@0.187.0 three-mesh-bvh@0.9.16 three-bvh-csg@0.0.18 jpeg-js@0.4.4",
    )
)

cpu_image = _attach_app_code(cpu_base_image, include_dist=False)

gpu_base_image = (
    cpu_base_image.apt_install(*GPU_LIBS)
    .run_commands(
        "curl -fsSLo /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb"
        " && apt-get update && apt-get install -y /tmp/chrome.deb && rm -f /tmp/chrome.deb",
    )
    .env({"NVIDIA_DRIVER_CAPABILITIES": "all"})
)

gpu_image = _attach_app_code(gpu_base_image, include_dist=True)

app = modal.App(APP_NAME)
volume = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)

BASE_FLAGS = "--no-sandbox --disable-dev-shm-usage --ignore-gpu-blocklist --enable-webgl"
GPU_FLAGS = (
    "--use-gl=angle --use-angle=vulkan --enable-features=Vulkan",
    "--use-gl=angle --use-angle=gl-egl",
    "--use-gl=egl",
)
DAEMON_SCRIPT = "/app/bin/video-studio/modal-gpu-daemon.mjs"


def _check_version(expected_version: str) -> dict[str, Any] | None:
    deployed = os.environ.get("COZYCLAY_DEPLOYED_VERSION", "")
    if expected_version and deployed and expected_version != deployed:
        return {
            "ok": False,
            "code": "MODAL_VERSION_STALE",
            "expectedVersion": expected_version,
            "deployedVersion": deployed,
            "error": (
                f"Version Modal périmée (locale {expected_version[:16]}, déployée {deployed[:16]}) : "
                "lance `node tools/modal-deploy.mjs`."
            ),
        }
    return None


def _probe_gpu_flags() -> tuple[str | None, list[dict[str, Any]]]:
    tried = []
    for flags in GPU_FLAGS:
        env = {**os.environ, "COZYCLAY_CHROME_FLAGS": f"{BASE_FLAGS} {flags}"}
        done = subprocess.run(["node", DAEMON_SCRIPT, "--probe"], env=env, capture_output=True, text=True, timeout=180)
        lines = [line for line in done.stdout.splitlines() if line.startswith("{")]
        res = json.loads(lines[-1]) if (done.returncode == 0 and lines) else {"ok": False, "error": (done.stderr or done.stdout)[-800:]}
        tried.append({"flags": flags, **res})
        if res.get("ok") and not res.get("software"):
            return flags, tried
    return None, tried


def _compose_grid(spec: dict[str, Any], out_path: str) -> dict[str, Any]:
    from PIL import Image, ImageDraw, ImageFont

    frames = spec["frames"]
    cols = max(1, int(spec["cols"]))
    rows = max(1, (len(frames) + cols - 1) // cols)
    tw, th = int(spec["tileW"]), int(spec["tileH"])
    pad, head, foot = 12, 68, 28
    sheet = Image.new("RGB", (pad + cols * (tw + pad), head + rows * (th + foot + pad) + pad), (18, 20, 28))
    draw = ImageDraw.Draw(sheet)

    def _font(sz: int):
        for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"):
            if os.path.exists(p):
                return ImageFont.truetype(p, sz)
        return ImageFont.load_default()

    draw.text((pad, 10), spec["title"], fill=(245, 245, 250), font=_font(20))
    draw.text((pad, 38), spec["subtitle"], fill=(170, 178, 196), font=_font(13))
    fl = _font(13)
    for i, item in enumerate(frames):
        r, c = divmod(i, cols)
        x, y = pad + c * (tw + pad), head + r * (th + foot + pad)
        tile = Image.open(item["imagePath"]).convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(tile, (x, y))
        draw.rectangle([x, y, x + tw - 1, y + th - 1], outline=(70, 82, 106), width=1)
        draw.text((x + 4, y + th + 6), item["label"], fill=(224, 228, 240), font=fl)
    sheet.save(out_path, "JPEG", quality=88)
    return {"width": sheet.width, "height": sheet.height, "frames": len(frames)}


class _GpuChromeWorker:
    """Base Modal class: probes GPU flags and launches Chrome once per container in @modal.enter()."""

    @modal.enter()
    def _enter(self) -> None:
        self._proc: subprocess.Popen[str] | None = None
        self._calls = 0
        self._flags, self._tried = _probe_gpu_flags()
        self._webgl = ""
        if self._flags:
            self._start_daemon()

    def _start_daemon(self) -> None:
        env = {**os.environ, "COZYCLAY_CHROME_FLAGS": f"{BASE_FLAGS} {self._flags}"}
        self._proc = subprocess.Popen(
            ["node", DAEMON_SCRIPT], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1,
        )
        assert self._proc.stdout is not None
        ready_line = self._proc.stdout.readline()
        if not ready_line:
            err = self._proc.stderr.read() if self._proc.stderr else ""
            raise RuntimeError(f"GPU Chrome daemon failed to start: {err[-800:]}")
        info = json.loads(ready_line)
        self._webgl = str(info.get("webgl") or "")

    def _request(self, payload: dict[str, Any]) -> dict[str, Any]:
        if not self._flags:
            return {"ok": False, "error": "no hardware WebGL in this container", "tried": self._tried}
        if self._proc is None or self._proc.poll() is not None:
            self._start_daemon()
        assert self._proc is not None and self._proc.stdin is not None and self._proc.stdout is not None
        self._proc.stdin.write(json.dumps(payload) + "\n")
        self._proc.stdin.flush()
        line = self._proc.stdout.readline()
        if not line:
            err = self._proc.stderr.read() if self._proc.stderr else ""
            self._proc = None
            return {"ok": False, "error": f"GPU Chrome daemon exited mid-call: {err[-800:]}"}
        return json.loads(line)

    @modal.exit()
    def _exit(self) -> None:
        if self._proc and self._proc.poll() is None:
            try:
                assert self._proc.stdin is not None
                self._proc.stdin.write('{"cmd":"shutdown"}\n')
                self._proc.stdin.flush()
                self._proc.wait(timeout=5)
            except Exception:
                self._proc.kill()


@app.cls(
    image=gpu_image, gpu="T4", timeout=3600, scaledown_window=SCALEDOWN_WINDOW,
    min_containers=MIN_CONTAINERS, max_containers=MAX_RENDER_SHARE, volumes={"/cache": volume},
)
class RenderShare(_GpuChromeWorker):
    @modal.method()
    def run(self, slug: str, project_hash: str, share: dict[str, Any], expected_version: str = "") -> dict[str, Any]:
        stale = _check_version(expected_version)
        if stale:
            return stale
        t0 = time.time()
        warm = self._calls > 0
        self._calls += 1
        volume.reload()
        ep_dir = pathlib.Path(f"/cache/episodes/{slug}/{project_hash}")
        project_path = ep_dir / "project.cclayproject"
        if not project_path.exists():
            return {"ok": False, "error": f"project missing on volume: {project_path}"}
        with tempfile.TemporaryDirectory(prefix=f"cozyclay-{slug}-") as tmp:
            report = self._request({
                "cmd": "render_share", "slug": slug, "projectHash": project_hash, "project": str(project_path),
                "fps": share["fps"], "captureOut": share.get("captureOut"), "occlusion": bool(share.get("occlusion")),
                "tasks": share["tasks"], "outDir": tmp, "requireGpu": True,
            })
            if not report.get("ok"):
                return {"ok": False, "error": report.get("error"), "flags": self._flags}
            clips_vol = ep_dir / "clips"
            clips_vol.mkdir(parents=True, exist_ok=True)
            clips = {}
            for task in share["tasks"]:
                src = pathlib.Path(tmp) / f"{task['id']}.mp4"
                clips[task["id"]] = src.read_bytes()
                shutil.copy2(src, clips_vol / f"{task['id']}.mp4")
            volume.commit()
        return {
            "ok": True, "clips": clips, "flags": self._flags, "warm": warm, "warmProject": report.get("warmProject", False),
            **{k: report.get(k) for k in ("webgl", "frames", "renderS")}, "totalS": round(time.time() - t0, 2),
        }


@app.cls(
    image=gpu_image, gpu="T4", timeout=900, scaledown_window=SCALEDOWN_WINDOW,
    min_containers=MIN_CONTAINERS, max_containers=MAX_STILLS, volumes={"/cache": volume},
)
class Stills(_GpuChromeWorker):
    @modal.method()
    def run(self, slug: str, project_hash: str, spec: dict[str, Any], expected_version: str = "") -> dict[str, Any]:
        stale = _check_version(expected_version)
        if stale:
            return stale
        t0 = time.time()
        warm = self._calls > 0
        self._calls += 1
        volume.reload()
        project_path = pathlib.Path(f"/cache/episodes/{slug}/{project_hash}/project.cclayproject")
        if not project_path.exists():
            return {"ok": False, "error": f"project missing on volume: {project_path}"}
        kind = spec.get("kind", "stills")
        with tempfile.TemporaryDirectory(prefix=f"cozyclay-stills-{slug}-") as tmp:
            if kind == "motion_grid":
                report = self._request({
                    "cmd": "motion_grid_frames", "slug": slug, "projectHash": project_hash, "project": str(project_path),
                    "captureOut": spec["captureOut"], "targets": spec["targets"], "outDir": tmp, "requireGpu": True,
                })
                if not report.get("ok"):
                    return {"ok": False, "error": report.get("error"), "flags": self._flags}
                grids = {}
                for target in spec["targets"]:
                    out_jpg = str(pathlib.Path(tmp) / f"{target['id']}.jpg")
                    frames = [{"imagePath": str(pathlib.Path(tmp) / f"{target['id']}_{s['index']}.png"), "label": s["label"]} for s in target["samples"]]
                    meta = _compose_grid({**target["gridMeta"], "frames": frames}, out_jpg)
                    grids[target["id"]] = {"bytes": pathlib.Path(out_jpg).read_bytes(), **meta}
                return {
                    "ok": True, "grids": grids, "flags": self._flags, "warm": warm, "warmProject": report.get("warmProject", False),
                    "webgl": report.get("webgl"), "frames": report.get("frames"), "renderS": report.get("renderS"), "totalS": round(time.time() - t0, 2),
                }
            report = self._request({
                "cmd": "stills", "slug": slug, "projectHash": project_hash, "project": str(project_path),
                "occlusion": bool(spec.get("occlusion")), "tasks": spec["tasks"], "outDir": tmp, "requireGpu": True,
            })
            if not report.get("ok"):
                return {"ok": False, "error": report.get("error"), "flags": self._flags}
            images = {task["id"]: (pathlib.Path(tmp) / f"{task['id']}.png").read_bytes() for task in spec["tasks"]}
        return {
            "ok": True, "images": images, "flags": self._flags, "warm": warm, "warmProject": report.get("warmProject", False),
            "webgl": report.get("webgl"), "count": len(images), "renderS": report.get("renderS"), "totalS": round(time.time() - t0, 2),
        }


_ANIMATE_CALLS = 0
ANIMATE_SCRIPT = "/app/bin/video-studio/modal-animate-job.mjs"


@app.function(
    image=cpu_image, timeout=600, scaledown_window=SCALEDOWN_WINDOW,
    min_containers=MIN_CONTAINERS, max_containers=MAX_ANIMATE,
)
def animate(slug: str, job: dict[str, Any], expected_version: str = "") -> dict[str, Any]:
    """CPU-only lowvis compilation and contact sheet rendering for video_animate_shot."""
    global _ANIMATE_CALLS
    stale = _check_version(expected_version)
    if stale:
        return stale
    t0 = time.time()
    warm = _ANIMATE_CALLS > 0
    _ANIMATE_CALLS += 1
    with tempfile.TemporaryDirectory(prefix=f"cozyclay-anim-{slug}-") as tmp:
        out_dir = pathlib.Path(tmp) / "out"
        out_dir.mkdir(parents=True, exist_ok=True)
        job_file = pathlib.Path(tmp) / "job.json"
        job_file.write_text(json.dumps({**job, "outDir": str(out_dir)}), "utf-8")
        c0 = time.time()
        done = subprocess.run(["node", ANIMATE_SCRIPT, str(job_file)], capture_output=True, text=True, timeout=540)
        compile_s = round(time.time() - c0, 2)
        lines = [line for line in done.stdout.splitlines() if line.startswith("{")]
        if done.returncode != 0 or not lines:
            return {"ok": False, "error": (done.stderr or done.stdout)[-1200:], "warm": warm, "totalS": round(time.time() - t0, 2)}
        report = json.loads(lines[-1])
        clip_path = out_dir / "clip.json"
        clip_bytes = clip_path.read_bytes() if clip_path.exists() else None
        sheets: dict[str, bytes] = {}
        for fname in report.get("files") or []:
            fpath = out_dir / pathlib.Path(fname).name
            if fpath.exists():
                sheets[fpath.name] = fpath.read_bytes()
    return {
        "ok": True,
        "result": report,
        "clipBytes": clip_bytes,
        "sheets": sheets,
        "warm": warm,
        "compileS": compile_s,
        "totalS": round(time.time() - t0, 2),
    }


_MASTER_CALLS = 0
MASTER_SCRIPT = "/app/bin/video-studio/modal-master-job.mjs"



def _stage_master_episode(src_dir: pathlib.Path, ep_dir: pathlib.Path, vol_clips: pathlib.Path | None) -> int:
    """Copy the uploaded master inputs, then link the volume's rendered clips for the shots not uploaded.

    The bridge uploads to out/clips only the clips missing from the volume (a later partial render writes a new
    projectHash folder holding just the shots it redid), so out/clips is kept; only the scope's own top-level
    clips/ (render outputs when the scope is the projectHash folder) is skipped. Returns the number of linked clips."""
    def ignore(dirpath: str, names: list[str]) -> set[str]:
        skip = {n for n in names if n in (".files.json", "project.cclayproject")}
        if pathlib.Path(dirpath) == src_dir and "clips" in names:
            skip.add("clips")
        return skip

    shutil.copytree(src_dir, ep_dir, ignore=ignore)
    clips_dst = ep_dir / "out" / "clips"
    clips_dst.mkdir(parents=True, exist_ok=True)
    linked = 0
    if vol_clips and vol_clips.exists():
        for mp4 in vol_clips.glob("*.mp4"):
            dst = clips_dst / mp4.name
            if not dst.exists():
                os.symlink(mp4, dst)
                linked += 1
    return linked

@app.function(
    image=cpu_image, timeout=1800, scaledown_window=SCALEDOWN_WINDOW,
    min_containers=MIN_CONTAINERS, max_containers=MAX_MASTER, volumes={"/cache": volume},
)
def master(slug: str, scope_hash: str, options: dict[str, Any], expected_version: str = "") -> dict[str, Any]:
    """CPU-only final assembly, mixing, and MP4 mastering on the volume; returns only the final MP4 and report."""
    global _MASTER_CALLS
    stale = _check_version(expected_version)
    if stale:
        return stale
    t0 = time.time()
    warm = _MASTER_CALLS > 0
    _MASTER_CALLS += 1
    volume.reload()
    src_dir = pathlib.Path(f"/cache/episodes/{slug}/{scope_hash}")
    if not src_dir.exists():
        return {"ok": False, "error": f"episode master inputs missing on volume: {src_dir}", "warm": warm}
    clips_hash = str(options.get("clipsProjectHash") or "")
    vol_clips = pathlib.Path(f"/cache/episodes/{slug}/{clips_hash}/clips") if clips_hash else None
    with tempfile.TemporaryDirectory(prefix=f"cozyclay-master-{slug}-") as tmp:
        work_root = pathlib.Path(tmp) / "root"
        ep_dir = work_root / "episodes" / slug
        reused = _stage_master_episode(src_dir, ep_dir, vol_clips)
        job_file = pathlib.Path(tmp) / "job.json"
        job_file.write_text(json.dumps({
            "rootDir": str(work_root),
            "slug": slug,
            "subtitles": options.get("subtitles", True),
            "targetLufs": options.get("targetLufs", -14),
            "truePeak": options.get("truePeak", -1.5),
        }), "utf-8")
        m0 = time.time()
        done = subprocess.run(["node", MASTER_SCRIPT, str(job_file)], capture_output=True, text=True, timeout=1700)
        master_s = round(time.time() - m0, 2)
        lines = [line for line in done.stdout.splitlines() if line.startswith("{")]
        if done.returncode != 0 or not lines:
            return {"ok": False, "error": (done.stderr or done.stdout)[-1200:], "warm": warm, "totalS": round(time.time() - t0, 2)}
        result = json.loads(lines[-1])
        mp4_path = pathlib.Path(result["finalMp4"])
        report_path = pathlib.Path(result["reportFile"])
        if not mp4_path.exists():
            return {"ok": False, "error": f"master produced no MP4 at {mp4_path}", "warm": warm}
        mp4_bytes = mp4_path.read_bytes()
        report = json.loads(report_path.read_text("utf-8")) if report_path.exists() else None
    return {
        "ok": True,
        "mp4Bytes": mp4_bytes,
        "report": report,
        "result": {k: v for k, v in result.items() if k not in ("finalMp4", "reportFile")},
        "reusedVolumeClips": reused,
        "warm": warm,
        "masterS": master_s,
        "totalS": round(time.time() - t0, 2),
    }
