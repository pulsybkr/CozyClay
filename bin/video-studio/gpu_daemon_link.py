"""Line-JSON link to the GPU Chrome daemon (modal-gpu-daemon.mjs), kept free of `modal` so tests can import it.

Each request carries a unique id that the daemon echoes in its reply; a reply with another id (or a stray line)
is skipped and counted. A request that ends without its own reply (Modal input cancelled, timeout, broken pipe)
kills the daemon's process group, so a late reply never reaches the next call and the next request starts a fresh
daemon. Without this, a cancelled call left the daemon working and the next call on the warm container read the
old job's reply (episode dd8f2vzcu3q, 2026-12-11: S3.mp4 written into another call's deleted temp dir).
"""

from __future__ import annotations

import collections
import json
import os
import queue
import signal
import subprocess
import sys
import threading
import time
import uuid
from typing import Any


def _pump(stream: Any, put: Any, eof: bool) -> None:
    for line in stream:
        put(line)
    if eof:
        put(None)


class DaemonLink:
    def __init__(self, argv: list[str], env: dict[str, str]) -> None:
        self.argv, self.env = argv, env
        self.proc: subprocess.Popen[str] | None = None
        self.skipped = 0
        self.starts = 0
        self._lines: queue.Queue[str | None] = queue.Queue()
        self._err: collections.deque[str] = collections.deque(maxlen=40)

    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def stderr_tail(self) -> str:
        return "".join(self._err)[-800:]

    def _next(self, deadline: float) -> str | None:
        try:
            return self._lines.get(timeout=max(0.0, deadline - time.monotonic()))
        except queue.Empty:
            raise TimeoutError from None

    def start(self, timeout_s: float = 180.0) -> dict[str, Any]:
        self.proc = subprocess.Popen(
            self.argv, env=self.env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, bufsize=1, start_new_session=True,
        )
        self.starts += 1
        self._lines, self._err = queue.Queue(), collections.deque(maxlen=40)
        threading.Thread(target=_pump, args=(self.proc.stdout, self._lines.put, True), daemon=True).start()
        threading.Thread(target=_pump, args=(self.proc.stderr, self._err.append, False), daemon=True).start()
        try:
            line = self._next(time.monotonic() + timeout_s)
        except TimeoutError:
            line = None
        if not line:
            err = self.stderr_tail()
            self.kill()
            raise RuntimeError(f"GPU Chrome daemon failed to start: {err}")
        return json.loads(line)

    def request(self, payload: dict[str, Any], timeout_s: float) -> dict[str, Any]:
        if not self.alive():
            self.start()
        assert self.proc is not None and self.proc.stdin is not None
        rid = uuid.uuid4().hex
        deadline = time.monotonic() + timeout_s
        answered = False
        try:
            self.proc.stdin.write(json.dumps({**payload, "id": rid}) + "\n")
            self.proc.stdin.flush()
            while True:
                line = self._next(deadline)
                if line is None:
                    return {"ok": False, "error": f"GPU Chrome daemon exited mid-call: {self.stderr_tail()}"}
                try:
                    reply = json.loads(line)
                except ValueError:
                    reply = None
                if isinstance(reply, dict) and reply.get("id") == rid:
                    answered = True
                    return reply
                self.skipped += 1
                print(f"gpu-daemon: skipped a line not for request {rid[:8]}: {line[:200]}", file=sys.stderr, flush=True)
        except TimeoutError:
            return {"ok": False, "code": "GPU_DAEMON_TIMEOUT", "error": f"GPU Chrome daemon gave no reply within {timeout_s:.0f} s (restarted)"}
        except OSError as error:
            return {"ok": False, "error": f"GPU Chrome daemon exited mid-call ({error}): {self.stderr_tail()}"}
        finally:
            if not answered:
                self.kill()

    def kill(self, grace_s: float = 5.0) -> None:
        proc, self.proc = self.proc, None
        if proc is None:
            return
        for sig in (signal.SIGTERM, signal.SIGKILL):
            try:
                os.killpg(proc.pid, sig)
            except (ProcessLookupError, PermissionError):
                pass
            try:
                proc.wait(timeout=grace_s)
            except subprocess.TimeoutExpired:
                pass

    def close(self) -> None:
        if self.alive() and self.proc is not None and self.proc.stdin is not None:
            try:
                self.proc.stdin.write('{"cmd":"shutdown"}\n')
                self.proc.stdin.close()  # EOF too: an open stdin pipe keeps node alive after the loop ends
                self.proc.wait(timeout=5)
            except Exception:
                pass
        self.kill()
