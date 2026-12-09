"""Hook check on each stirrup: Diego's hook classifier (team/diego/hook_check.py) on ONNX Runtime.

    stirrup outline -> square crops along it -> classifier: hook_135 / hook_90 / none per crop
    -> overlapping hook crops vote -> the most confident hook spot per stirrup (one closure each)

Same steps and numbers as HookChecker.check_stirrup, without Ultralytics, so it fits the free server:
crop side = max(48, 0.42 x the short side of the stirrup's min-area rectangle) x 1.5, one crop every
0.6 x side, resized to 320, RGB 0-1. A crop counts as a hook only at >= 0.8 (false alarms stay low; a
missed 135 hook ends as "check by hand", the safe side).

Each hook becomes a detection named hook_135 or hook_90 with the crop square as its box, so
check.check_hooks reads it like a hook the segmentation model found. The classifier gives the bend,
not the tail length: these hooks carry no outline, so their tail is not measured.
"""

from __future__ import annotations

import ast
from collections import Counter

import cv2
import numpy as np

HOOK_CLASSES = ("hook_135", "hook_90")


class HookClassifier:
    """The exported classifier (1x3x320x320 RGB 0-1 in, 1x3 probabilities out)."""

    def __init__(
        self,
        path: str,
        thr: float = 0.8,
        context: float = 1.5,
        step: float = 0.6,
        one_per_stirrup: bool = True,
        batch: int = 8,
    ):
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.enable_cpu_mem_arena = False  # hand memory back after each photo: Render has 512 MB
        opts.enable_mem_pattern = False
        self.session = ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])
        meta = self.session.get_modelmeta().custom_metadata_map
        names = ast.literal_eval(meta["names"]) if "names" in meta else {0: "hook_135", 1: "hook_90", 2: "none"}
        self.names = [names[i] for i in sorted(names)]
        inp = self.session.get_inputs()[0]
        self.input, self.imgsz = inp.name, int(inp.shape[-1]) if isinstance(inp.shape[-1], int) else 320
        self.batch_fixed = isinstance(inp.shape[0], int)  # a static export takes one crop at a time
        self.thr, self.context, self.step, self.one_per_stirrup, self.batch = thr, context, step, one_per_stirrup, batch

    def crops_along(self, pts, h: int, w: int) -> list[tuple[int, int, int]]:
        """Square crop boxes (x0, y0, side) along a stirrup outline. Empty if the outline is too small or thin."""
        P = np.asarray(pts, np.float32).reshape(-1, 2)
        if len(P) < 3:
            return []
        (_, _), (rw, rh), _ = cv2.minAreaRect(P)
        if min(rw, rh) < 30 or max(rw, rh) / max(min(rw, rh), 1) > 4:
            return []
        side = int(max(48, 0.42 * min(rw, rh)) * self.context)
        closed = np.vstack([P, P[:1]])
        cum = np.r_[0, np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))]
        out = []
        for d in np.arange(0, cum[-1], side * self.step):
            k = int(np.clip(np.searchsorted(cum, d) - 1, 0, len(P) - 1))
            x0, y0 = int(P[k][0] - side / 2), int(P[k][1] - side / 2)
            if 0 <= x0 and 0 <= y0 and x0 + side <= w and y0 + side <= h:
                out.append((x0, y0, side))
        return out

    def classify(self, bgr: np.ndarray, boxes) -> np.ndarray:
        """Class probabilities per crop box, (n, 3) in the order of self.names."""
        x = (
            np.stack(
                [
                    cv2.cvtColor(cv2.resize(bgr[y : y + s, x0 : x0 + s], (self.imgsz, self.imgsz)), cv2.COLOR_BGR2RGB)
                    for x0, y, s in boxes
                ]
            )
            .transpose(0, 3, 1, 2)
            .astype(np.float32)
            / 255.0
        )
        n = 1 if self.batch_fixed else self.batch
        return np.concatenate([self.session.run(None, {self.input: x[i : i + n]})[0] for i in range(0, len(x), n)])

    def check_stirrup(self, bgr: np.ndarray, pts) -> list[dict]:
        """Hooks on one stirrup: [{xy, cls, conf, votes, side}] (at most one with one_per_stirrup)."""
        h, w = bgr.shape[:2]
        boxes = self.crops_along(pts, h, w)
        if not boxes:
            return []
        probs = self.classify(bgr, boxes)
        spots = []
        for (x, y, s), p in zip(boxes, probs, strict=True):
            k = int(np.argmax(p))
            name, conf = self.names[k], float(p[k])
            if name in HOOK_CLASSES and conf >= self.thr:
                spots.append((x + s / 2, y + s / 2, name, conf, s))
        hooks = []  # neighbouring hook crops (overlapping) are the same hook: cluster, then majority vote
        for x, y, name, conf, s in spots:
            for hk in hooks:
                if abs(hk["sx"] - x) < s and abs(hk["sy"] - y) < s:
                    hk["v"].append((name, conf, x, y, s))
                    break
            else:
                hooks.append({"sx": x, "sy": y, "v": [(name, conf, x, y, s)]})
        out = []
        for hk in hooks:
            cls = Counter(v[0] for v in hk["v"]).most_common(1)[0][0]
            mine = [v for v in hk["v"] if v[0] == cls]
            out.append(
                {
                    "xy": [int(np.mean([v[2] for v in mine])), int(np.mean([v[3] for v in mine]))],
                    "cls": cls,
                    "conf": round(float(np.mean([v[1] for v in mine])), 2),
                    "votes": len(hk["v"]),
                    "side": int(mine[0][4]),
                }
            )
        if self.one_per_stirrup and len(out) > 1:  # a closed stirrup has one closure: its most confident spot
            best = max(out, key=lambda k: (k["conf"], k["votes"]))
            best["other_spots"] = len(out) - 1
            out = [best]
        return out


def verdict(per_view: list[list[dict]]) -> dict:
    """Cage-level hook verdict over one or more photos: ok (a 135 hook seen), fix (only 90), check (none)."""
    n135 = [sum(h["cls"] == "hook_135" for h in hooks) for hooks in per_view]
    n90 = [sum(h["cls"] == "hook_90" for h in hooks) for hooks in per_view]
    if any(n135):
        return {"status": "ok", "text": "135 degree hooks seen", "hooks_135": sum(n135), "hooks_90": sum(n90)}
    if any(n90):
        return {
            "status": "fix",
            "text": "only 90 degree hooks seen: Eurocode 8 asks for 135 degrees",
            "hooks_135": 0,
            "hooks_90": sum(n90),
        }
    return {"status": "check", "text": "no hook seen with confidence: check by hand", "hooks_135": 0, "hooks_90": 0}
