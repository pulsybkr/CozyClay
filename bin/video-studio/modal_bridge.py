"""Thin Python bridge called by Node (`modal-client.mjs` and `tools/modal-deploy.mjs`).

Never calls `modal run`. Uses `modal.Cls.from_name` / `modal.Function.from_name` against
the deployed `cozyclay` app, checks the content-based deployed version before every call,
uploads only changed files into volume `cozyclay-render` under `/episodes/<slug>/<hash>/`,
and applies runtime resource overrides (`gpu`, `cpu`, `memory`) via `with_options`.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import pathlib
import sys
from datetime import datetime, timezone
from typing import Any

import modal

APP_NAME = "cozyclay"
VOLUME_NAME = "cozyclay-render"
META_DICT_NAME = "cozyclay-meta"
META_KEY = "cozyclay"
DEPLOY_CMD = "node tools/modal-deploy.mjs"

TARGETS = {
    "render_share": ("cls", "RenderShare"),
    "stills": ("cls", "Stills"),
    "animate": ("function", "animate"),
    "master": ("function", "master"),
}


def _emit(prefix: str, payload: dict[str, Any]) -> None:
    print(f"{prefix} {json.dumps(payload)}", flush=True)


def _read_deployed_meta() -> dict[str, Any] | None:
    try:
        meta = modal.Dict.from_name(META_DICT_NAME, create_if_missing=False)
        val = meta.get(META_KEY)
        return val if isinstance(val, dict) else None
    except Exception:
        return None


def _lookup_target(fn_name: str):
    if fn_name not in TARGETS:
        raise ValueError(f"Fonction Modal inconnue: {fn_name!r} (attendu: {', '.join(TARGETS)})")
    kind, modal_name = TARGETS[fn_name]
    if kind == "cls":
        return kind, modal.Cls.from_name(APP_NAME, modal_name)
    return kind, modal.Function.from_name(APP_NAME, modal_name)


def _apply_options(kind: str, target: Any, resources: dict[str, Any] | None):
    if not resources:
        return target
    opts = {k: v for k, v in resources.items() if v is not None and k in ("gpu", "cpu", "memory")}
    if kind == "function":
        opts.pop("gpu", None)
    return target.with_options(**opts) if opts else target


def _verify_version(expected_version: str) -> dict[str, Any] | None:
    meta = _read_deployed_meta()
    deployed = str((meta or {}).get("version") or "")
    if not deployed:
        return {
            "ok": False,
            "code": "MODAL_NOT_DEPLOYED",
            "expectedVersion": expected_version,
            "deployedVersion": "",
            "error": (
                f"Application Modal `{APP_NAME}` non déployée (aucune version enregistrée) : "
                f"lance `{DEPLOY_CMD}`. Aucun déploiement automatique ni repli local."
            ),
        }
    if expected_version and deployed != expected_version:
        return {
            "ok": False,
            "code": "MODAL_VERSION_STALE",
            "expectedVersion": expected_version,
            "deployedVersion": deployed,
            "error": (
                f"Version Modal périmée (locale {expected_version[:16]}, déployée {deployed[:16]}) : "
                f"lance `{DEPLOY_CMD}`. Aucun redéploiement automatique ni repli local."
            ),
        }
    return None


def _sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _sync_episode_files(slug: str, files: dict[str, pathlib.Path], *, scope_hash: str) -> dict[str, Any]:
    """Upload only files missing or changed under `/episodes/<slug>/<scope_hash>/`."""
    vol = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)
    remote_root = f"/episodes/{slug}/{scope_hash}"
    manifest_remote = f"{remote_root}/.files.json"
    existing_hashes: dict[str, str] = {}
    try:
        chunks = b"".join(vol.read_file(manifest_remote))
        existing_hashes = json.loads(chunks.decode("utf-8"))
    except Exception:
        existing_hashes = {}

    local_hashes: dict[str, str] = {}
    to_upload: list[tuple[str, pathlib.Path]] = []
    for rel, local_path in sorted(files.items()):
        digest = _sha256_file(local_path)
        local_hashes[rel] = digest
        if existing_hashes.get(rel) != digest:
            to_upload.append((rel, local_path))

    uploaded: list[str] = []
    if to_upload:
        manifest_bytes = json.dumps({**existing_hashes, **local_hashes}, sort_keys=True).encode("utf-8")
        with vol.batch_upload(force=True) as batch:
            for rel, local_path in to_upload:
                batch.put_file(str(local_path), f"{remote_root}/{rel}")
                uploaded.append(rel)
            batch.put_file(io.BytesIO(manifest_bytes), manifest_remote)
    return {"remoteRoot": remote_root, "uploaded": uploaded, "skipped": [r for r in files if r not in uploaded]}


def _cmd_check(spec: dict[str, Any]) -> dict[str, Any]:
    local_version = str(spec.get("localVersion") or "")
    meta = _read_deployed_meta()
    deployed_version = str((meta or {}).get("version") or "")
    hydrated = False
    hydrate_error = ""
    try:
        _, cls_obj = _lookup_target("stills")
        cls_obj.hydrate()
        hydrated = True
    except Exception as exc:
        hydrate_error = str(exc)
    up_to_date = bool(hydrated and deployed_version and local_version and deployed_version == local_version)
    return {
        "ok": True, "app": APP_NAME, "deployed": hydrated and bool(deployed_version), "upToDate": up_to_date,
        "localVersion": local_version, "deployedVersion": deployed_version,
        "deployedAt": (meta or {}).get("deployedAt"), **({"hydrateError": hydrate_error} if hydrate_error else {}),
    }


def _cmd_record_deploy(spec: dict[str, Any]) -> dict[str, Any]:
    version = str(spec.get("version") or "")
    if not version:
        return {"ok": False, "error": "version is required"}
    now = datetime.now(timezone.utc).isoformat()
    meta = modal.Dict.from_name(META_DICT_NAME, create_if_missing=True)
    record = {"app": APP_NAME, "version": version, "deployedAt": now}
    meta[META_KEY] = record
    return {"ok": True, **record}


def _cmd_scale(spec: dict[str, Any]) -> dict[str, Any]:
    fn_name = str(spec.get("fn") or "")
    max_c = spec.get("maxContainers")
    window = spec.get("scaledownWindow")
    min_c = spec.get("minContainers")
    kind, target = _lookup_target(fn_name)
    kwargs: dict[str, Any] = {}
    if max_c is not None:
        kwargs["max_containers"] = int(max_c)
    if window is not None:
        kwargs["scaledown_window"] = int(window)
    if min_c is not None:
        kwargs["min_containers"] = int(min_c)
    if not kwargs:
        return {"ok": False, "error": "Provide at least one of --max, --window, or --min."}
    scalable = target() if kind == "cls" else target
    scalable.update_autoscaler(**kwargs)
    return {
        "ok": True, "app": APP_NAME, "fn": fn_name, **kwargs,
        "note": "Réglage appliqué à chaud via update_autoscaler ; un redéploiement (`node tools/modal-deploy.mjs`) remettra les valeurs du code.",
    }


def _cmd_render_share(spec: dict[str, Any]) -> dict[str, Any]:
    expected = str(spec.get("expectedVersion") or "")
    stale = _verify_version(expected)
    if stale:
        return stale
    slug = str(spec.get("slug") or "_default")
    project_path = pathlib.Path(spec["project"])
    project_hash = _sha256_file(project_path)[:20]
    sync_info = _sync_episode_files(slug, {"project.cclayproject": project_path}, scope_hash=project_hash)
    kind, cls_obj = _lookup_target("render_share")
    cls_obj = _apply_options(kind, cls_obj, spec.get("resources"))
    worker = cls_obj()
    shares = spec["shares"]
    done: list[str] = []
    failed: list[str] = []
    for share, res in zip(shares, worker.run.starmap([(slug, project_hash, share, expected) for share in shares], return_exceptions=True)):
        ids = [task["id"] for task in share["tasks"]]
        if isinstance(res, BaseException) or not res.get("ok"):
            failed.extend(ids)
            error = str(res) if isinstance(res, BaseException) else res.get("error")
            code = None if isinstance(res, BaseException) else res.get("code")
            _emit("SHARE", {"ok": False, "shots": ids, **({"code": code} if code else {}), "error": str(error)[-600:]})
            continue
        for shot_id, clip_bytes in res["clips"].items():
            pathlib.Path(spec["files"][shot_id]).write_bytes(clip_bytes)
            done.append(shot_id)
        _emit("SHARE", {"ok": True, "shots": ids, **{k: res.get(k) for k in ("webgl", "frames", "renderS", "totalS", "warm", "warmProject")}})
    return {"ok": not failed, "done": done, "failed": failed, "projectHash": project_hash, "sync": sync_info}


def _cmd_stills(spec: dict[str, Any]) -> dict[str, Any]:
    expected = str(spec.get("expectedVersion") or "")
    stale = _verify_version(expected)
    if stale:
        return stale
    slug = str(spec.get("slug") or "_default")
    project_path = pathlib.Path(spec["project"])
    project_hash = _sha256_file(project_path)[:20]
    sync_info = _sync_episode_files(slug, {"project.cclayproject": project_path}, scope_hash=project_hash)
    kind, cls_obj = _lookup_target("stills")
    cls_obj = _apply_options(kind, cls_obj, spec.get("resources"))
    res = cls_obj().run.remote(slug, project_hash, spec["payload"], expected)
    if not res.get("ok"):
        return res
    if spec["payload"].get("kind") == "motion_grid":
        grids_meta = {}
        for shot_id, entry in res["grids"].items():
            pathlib.Path(spec["files"][shot_id]).write_bytes(entry["bytes"])
            grids_meta[shot_id] = {k: v for k, v in entry.items() if k != "bytes"}
        return {"ok": True, "grids": grids_meta, "sync": sync_info, **{k: res.get(k) for k in ("webgl", "frames", "renderS", "totalS", "warm", "warmProject")}}
    for shot_id, img_bytes in res["images"].items():
        pathlib.Path(spec["files"][shot_id]).write_bytes(img_bytes)
    return {"ok": True, "done": list(res["images"].keys()), "sync": sync_info, **{k: res.get(k) for k in ("webgl", "count", "renderS", "totalS", "warm", "warmProject")}}


def _cmd_animate(spec: dict[str, Any]) -> dict[str, Any]:
    expected = str(spec.get("expectedVersion") or "")
    stale = _verify_version(expected)
    if stale:
        return stale
    slug = str(spec.get("slug") or "_default")
    kind, fn_obj = _lookup_target("animate")
    fn_obj = _apply_options(kind, fn_obj, spec.get("resources"))
    res = fn_obj.remote(slug, spec["job"], expected)
    if not res.get("ok"):
        return res
    out_dir = pathlib.Path(spec["outDir"])
    out_dir.mkdir(parents=True, exist_ok=True)
    if res.get("clipBytes"):
        (out_dir / "clip.json").write_bytes(res["clipBytes"])
    written_files: list[str] = []
    for fname, raw in (res.get("sheets") or {}).items():
        dst = out_dir / pathlib.Path(fname).name
        dst.write_bytes(raw)
        written_files.append(str(dst))
    report = dict(res.get("result") or {})
    report["files"] = written_files
    return {"ok": True, "result": report, "warm": bool(res.get("warm")), "compileS": res.get("compileS"), "totalS": res.get("totalS")}


def _volume_clip_names(slug: str, clips_hash: str) -> set[str]:
    if not clips_hash:
        return set()
    try:
        vol = modal.Volume.from_name(VOLUME_NAME, create_if_missing=False)
        return {entry.path.rsplit("/", 1)[-1] for entry in vol.listdir(f"/episodes/{slug}/{clips_hash}/clips")}
    except Exception:
        return set()


def _cmd_master(spec: dict[str, Any]) -> dict[str, Any]:
    expected = str(spec.get("expectedVersion") or "")
    stale = _verify_version(expected)
    if stale:
        return stale
    slug = str(spec.get("slug") or "_default")
    scope_hash = str(spec.get("scopeHash") or "default")
    clips_hash = str(spec.get("clipsProjectHash") or "")
    vol_clips = _volume_clip_names(slug, clips_hash)
    upload_map = {rel: pathlib.Path(p) for rel, p in (spec.get("files") or {}).items()}
    skipped_clips: list[str] = []
    for rel, p in (spec.get("clipFiles") or {}).items():
        fname = pathlib.Path(rel).name
        if fname.endswith(".mp4") and fname in vol_clips:
            skipped_clips.append(fname)
            continue
        upload_map[rel] = pathlib.Path(p)
    sync_info = _sync_episode_files(slug, upload_map, scope_hash=scope_hash)
    kind, fn_obj = _lookup_target("master")
    fn_obj = _apply_options(kind, fn_obj, spec.get("resources"))
    opts = {**(spec.get("options") or {}), **({"clipsProjectHash": clips_hash} if clips_hash else {})}
    res = fn_obj.remote(slug, scope_hash, opts, expected)
    if not res.get("ok"):
        return res
    out_mp4 = pathlib.Path(spec["outMp4"])
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    tmp_mp4 = out_mp4.with_suffix(".mp4.tmp")
    tmp_mp4.write_bytes(res["mp4Bytes"])
    tmp_mp4.replace(out_mp4)
    return {
        "ok": True,
        "result": res.get("result") or {},
        "report": res.get("report"),
        "sync": {**sync_info, "volumeClipsSkippedUpload": skipped_clips},
        "reusedVolumeClips": res.get("reusedVolumeClips", len(skipped_clips)),
        "warm": bool(res.get("warm")),
        "masterS": res.get("masterS"),
        "totalS": res.get("totalS"),
    }


HANDLERS = {
    "check": _cmd_check,
    "record-deploy": _cmd_record_deploy,
    "scale": _cmd_scale,
    "render_share": _cmd_render_share,
    "stills": _cmd_stills,
    "animate": _cmd_animate,
    "master": _cmd_master,
}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--action", required=True, choices=sorted(HANDLERS))
    parser.add_argument("--spec", required=True)
    args = parser.parse_args()
    spec = json.loads(pathlib.Path(args.spec).read_text("utf-8"))
    try:
        result = HANDLERS[args.action](spec)
    except Exception as exc:
        result = {"ok": False, "code": "MODAL_CALL_FAILED", "error": f"Modal {args.action} failed: {exc}"}
    _emit("RESULT", result)
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
