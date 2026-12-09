"""Diego's 1024 px stirrup model on a server of its own, called like a local model.

On Render's free plan (512 MB) the main model server can't hold Gradio and run the 1024 px stirrup model:
on Linux Gradio alone takes about 200 MB and one stirrup run adds about 200 MB more, a peak of about 520 MB.
So the stirrup model runs on a second free server without Gradio (02_model_server/stirrup_server.py).
RemoteSeg sends it the photo and returns the same Result that OnnxSeg.predict returns, so the rest of the
pipeline doesn't change.
"""

from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import cv2
import numpy as np

from concrete_evidence.onnx_seg import Result


def to_json(res: Result) -> dict:
    """What the stirrup server sends back: boxes, scores, classes, outlines, class names, photo size."""
    return {
        "xyxy": res.boxes.xyxy.tolist(),
        "conf": res.boxes.conf.tolist(),
        "cls": res.boxes.cls.tolist(),
        "polygons": [np.asarray(p).tolist() for p in (res.masks.xy if res.masks else [])],
        "names": {str(k): v for k, v in res.names.items()},
        "shape": list(res.orig_shape),
    }


def from_json(d: dict) -> Result:
    xyxy = np.asarray(d["xyxy"], np.float32).reshape(-1, 4)
    polys = [np.asarray(p, np.float32).reshape(-1, 2) for p in d["polygons"]]
    names = {int(k): v for k, v in d["names"].items()}
    return Result(xyxy, np.asarray(d["conf"], np.float32), np.asarray(d["cls"], np.int64), polys, names,
                  tuple(d["shape"]))


class RemoteSeg:
    """`predict(bgr)` -> [Result], like OnnxSeg, but the model runs on the stirrup server at `url`."""

    def __init__(self, url: str, timeout: float = 150, tries: int = 3):
        url = url.strip().rstrip("/")
        self.url = url if "://" in url else f"https://{url}"
        self.timeout, self.tries = timeout, tries

    def release(self) -> None:
        """Nothing to free here: the model lives on the other server (same interface as Lazy)."""

    def wake(self) -> None:
        """Start the stirrup server waking up (free servers sleep), without waiting for it."""
        def ping():
            try:
                urllib.request.urlopen(self.url + "/", timeout=self.timeout).read()
            except (urllib.error.URLError, OSError):
                pass
        threading.Thread(target=ping, daemon=True).start()

    def predict(self, bgr: np.ndarray, conf: float = 0.25, iou: float = 0.5, max_det: int = 500, **_) -> list:
        ok, png = cv2.imencode(".png", bgr)  # lossless: the same pixels as a local run
        if not ok:
            raise ValueError("could not encode the photo for the stirrup server")
        q = urllib.parse.urlencode({"conf": conf, "iou": iou, "max_det": max_det})
        req = urllib.request.Request(f"{self.url}/predict?{q}", data=png.tobytes(), method="POST",
                                     headers={"Content-Type": "image/png"})
        err = None
        for i in range(self.tries):
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    return [from_json(json.loads(r.read()))]
            except urllib.error.HTTPError as e:  # 502/503 while the free server wakes: wait and try again
                err = e
                if e.code < 500:
                    break
            except (urllib.error.URLError, OSError) as e:
                err = e
            time.sleep(5 * (i + 1))
        raise RuntimeError(f"the stirrup server at {self.url} did not answer ({err})")
