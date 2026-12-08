"""Hook check (EC8: stirrup hooks must be bent to 135 deg) on the stirrups found by the segmentation model.

Diego, Sun 6 Dec 2026.

  stirrup outline (v4)  ->  square crops along the whole outline  ->  hook classifier (YOLOv8m-cls)
  ->  none / hook_90 / hook_135 per crop  ->  nearby hook crops merged into one hook (majority vote)

Crop size follows the stirrup: side = max(48, 0.42 x short side of its min-area rectangle) x 1.5 (context),
one crop every 0.6 x side along the outline, resized to 320 px. A crop counts as a hook only when the
classifier is at least `thr` sure (default 0.8); below that it is "none". This keeps false alarms low.

Validation (crop level, 470 crops): says correctly whether a hook complies (135) or not in 93 % of crops;
it approves a non-complying crop as 135 in 2.4 % of cases; it finds 64 % of the 135 hooks.
A missed 135 hook ends up as "check by hand", which is the safe side.

One closure per stirrup (default): only the most confident hook spot of each stirrup is reported.

Several views: each photo is checked on its own (the views are not matched to each other). The cage
verdict follows the rule agreed for the demo: a 135 hook seen with confidence in any view counts as
"135 hooks present"; if no view shows one, the cage is flagged for a manual check.
"""
from collections import Counter

import cv2
import numpy as np

CLASSES = ("none", "hook_90", "hook_135")


class HookChecker:
    def __init__(self, weights, thr=0.8, imgsz=320, context=1.5, step=0.6, one_per_stirrup=True):
        from ultralytics import YOLO
        self.model = YOLO(weights)
        self.thr, self.imgsz, self.context, self.step = thr, imgsz, context, step
        self.one_per_stirrup = one_per_stirrup

    def crops_along(self, pts, h, w):
        """Square crop boxes (x0, y0, side) along a stirrup outline. Empty if the outline is too small or thin."""
        P = np.asarray(pts, np.float32)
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

    def check_stirrup(self, img, pts):
        """Hooks on one stirrup: list of dict(xy, cls, conf, votes)."""
        h, w = img.shape[:2]
        boxes = self.crops_along(pts, h, w)
        if not boxes:
            return []
        crops = [cv2.resize(img[y:y + s, x:x + s], (self.imgsz, self.imgsz)) for x, y, s in boxes]
        spots = []
        for (x, y, s), r in zip(boxes, self.model.predict(crops, imgsz=self.imgsz, verbose=False), strict=True):
            name, conf = self.model.names[r.probs.top1], float(r.probs.top1conf)
            if name != "none" and conf >= self.thr:
                spots.append((x + s / 2, y + s / 2, name, conf, s))
        # neighbouring hook crops (overlapping) are the same hook: cluster, then majority vote
        hooks = []
        for x, y, name, conf, s in spots:
            for hk in hooks:
                if abs(hk["sx"] - x) < s and abs(hk["sy"] - y) < s:
                    hk["v"].append((name, conf, x, y))
                    break
            else:
                hooks.append(dict(sx=x, sy=y, v=[(name, conf, x, y)]))
        out = []
        for hk in hooks:
            cls = Counter(n for n, *_ in hk["v"]).most_common(1)[0][0]
            mine = [v for v in hk["v"] if v[0] == cls]
            out.append(dict(xy=[int(np.mean([v[2] for v in mine])), int(np.mean([v[3] for v in mine]))],
                            cls=cls, conf=round(float(np.mean([v[1] for v in mine])), 2), votes=len(hk["v"])))
        if self.one_per_stirrup and len(out) > 1:
            # a closed stirrup has one closure: keep the most confident hook spot. Plain corners and laps
            # against other bars are often read as 90 deg at lower confidence (mock-up test, 8 Dec).
            best = max(out, key=lambda h: (h["conf"], h["votes"]))
            best["other_spots"] = len(out) - 1
            out = [best]
        return out


def verdict(per_view):
    """per_view: list (one per photo) of lists of hooks. Cage-level rule described in the module docstring."""
    n135 = [sum(h["cls"] == "hook_135" for h in hooks) for hooks in per_view]
    n90 = [sum(h["cls"] == "hook_90" for h in hooks) for hooks in per_view]
    if any(n135):
        status, text = "ok", "135 deg hooks seen"
    elif any(n90):
        status, text = "fix", "only 90 deg hooks seen: does not meet EC8 (135 deg required)"
    else:
        status, text = "check", "no hook seen with confidence: check by hand"
    return dict(status=status, text=text, hooks_135_per_view=n135, hooks_90_per_view=n90)


def draw_hooks(a, hooks, label):
    for hk in hooks:
        ok = hk["cls"] == "hook_135"
        col = (40, 150, 40) if ok else (0, 0, 200)
        cv2.circle(a, tuple(hk["xy"]), 26, col, 3)
        label(a, ("135 OK" if ok else "90 fix") + f" {hk['conf']:.2f}", (hk["xy"][0] + 30, hk["xy"][1] + 6),
              bg=col, s=.5)
    return a
