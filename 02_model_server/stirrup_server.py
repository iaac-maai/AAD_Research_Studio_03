"""Stirrup server: Diego's 1024 px stirrup model alone, on a second free Render server, without Gradio.

Why: on the free 512 MB plan the main server can't hold Gradio (about 200 MB) and run this model (about
200 MB more) at once. Here, without Gradio, the peak is far lower. The main server calls it through
concrete_evidence/remote_seg.py when STIRRUP_URL is set.

  GET  /                          -> "ok" (health check, and how the main server wakes it)
  POST /predict?conf=&iou=&max_det=   body: the photo as PNG or JPEG -> JSON (boxes, scores, outlines)

Settings, from the environment: MODEL_REPO, STIRRUP_FILE (default best_s1024.onnx), MODEL_REVISION,
STIRRUP_PATH (a local file instead), PORT. Run locally: python 02_model_server/stirrup_server.py
"""

import json
import os
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from concrete_evidence.onnx_seg import OnnxSeg  # noqa: E402
from concrete_evidence.remote_seg import to_json  # noqa: E402

MAX_BYTES = 30 * 2**20


def memory() -> str:
    """Now and peak memory, from Linux (Render's logs show it per photo); empty elsewhere."""
    try:
        with open("/proc/self/status") as f:
            v = {ln.split(":")[0]: int(ln.split()[1]) // 1024 for ln in f if ln.startswith(("VmRSS", "VmHWM"))}
        return f"memory {v['VmRSS']} MB, peak {v['VmHWM']} MB"
    except OSError:
        return ""


def model_path() -> str:
    if os.environ.get("STIRRUP_PATH"):
        return os.environ["STIRRUP_PATH"]
    from huggingface_hub import hf_hub_download
    return hf_hub_download(os.environ["MODEL_REPO"], os.environ.get("STIRRUP_FILE", "best_s1024.onnx"),
                           revision=os.environ.get("MODEL_REVISION") or None)


def make_handler(model):
    class Handler(BaseHTTPRequestHandler):
        def _send(self, code: int, body: bytes, kind: str = "application/json"):
            self.send_response(code)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):  # noqa: N802
            self._send(200, b"ok", "text/plain")

        def do_HEAD(self):  # noqa: N802
            self.send_response(200)
            self.end_headers()

        def do_POST(self):  # noqa: N802
            url = urlparse(self.path)
            if url.path != "/predict":
                return self._send(404, b'{"error": "POST /predict"}')
            n = int(self.headers.get("Content-Length") or 0)
            if not 0 < n <= MAX_BYTES:
                return self._send(413, b'{"error": "send one photo, at most 30 MB"}')
            img = cv2.imdecode(np.frombuffer(self.rfile.read(n), np.uint8), cv2.IMREAD_COLOR)
            if img is None:
                return self._send(400, b'{"error": "not an image"}')
            q = {k: v[0] for k, v in parse_qs(url.query).items()}
            res = model.predict(img, conf=float(q.get("conf", 0.25)), iou=float(q.get("iou", 0.5)),
                                max_det=int(q.get("max_det", 500)))[0]
            self._send(200, json.dumps(to_json(res)).encode())
            print(f"photo {img.shape[1]}x{img.shape[0]}: {len(res.boxes)} found, {memory()}", flush=True)

        def log_message(self, fmt, *args):  # one short line per request
            sys.stderr.write(f"{self.command} {self.path.split('?')[0]} {args[1] if len(args) > 1 else ''}\n")

    return Handler


def main():
    print(f"starting, {memory()}", flush=True)
    path = model_path()
    print(f"model file ready, {memory()}", flush=True)
    model = OnnxSeg(path)
    print(f"model loaded, {memory()}", flush=True)
    port = int(os.environ.get("PORT", 7861))
    print(f"stirrup server on :{port}", flush=True)
    HTTPServer(("0.0.0.0", port), make_handler(model)).serve_forever()  # one photo at a time: memory stays low


if __name__ == "__main__":
    main()
