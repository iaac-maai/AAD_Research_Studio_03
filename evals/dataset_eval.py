"""Real-photo eval on a labelled dataset the model never trained on: does it find the bars, and count them right?

    python evals/dataset_eval.py D:/data/conrebseg_yolo --split test --n 150

For each photo (YOLO-seg labels, every outline = one bar): run the model, match its bar outlines to the
labelled ones (mask overlap, IoU >= 0.5, one to one), and report
  found      labelled bars the model found (recall)       a missed bar is a missed fault
  right      model bars that are real bars (precision)    a ghost bar is a false alarm
  count      photos where the bar count is exact / within one
Photos with fewer than `--min-bars` labelled bars are skipped (nothing to count). Results: runs/evals/dataset.json.
The photos and labels stay outside git (licences): only the numbers are kept.
"""

from __future__ import annotations

import argparse
import json
import random
import sys
import time
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from concrete_evidence.capture import records_from_result  # noqa: E402


def keep(line: str, cls: set[str] | None) -> bool:
    """A label line counts as a bar if its class is one of cls (None = every class)."""
    v = line.split()
    return bool(v) and (cls is None or v[0] in cls)


def label_masks(txt: Path, h: int, w: int, cls: set[str] | None = None) -> list[np.ndarray]:
    out = []
    for line in txt.read_text().splitlines():
        v = line.split()
        if len(v) < 7 or not keep(line, cls):
            continue
        pts = (np.float32(v[1:]).reshape(-1, 2) * [w, h]).round().astype(np.int32)
        m = np.zeros((h, w), np.uint8)
        cv2.fillPoly(m, [pts], 1)
        out.append(m)
    return out


def poly_mask(poly, h, w):
    m = np.zeros((h, w), np.uint8)
    cv2.fillPoly(m, [np.asarray(poly, np.int32).reshape(-1, 1, 2)], 1)
    return m


def match(pred: list[np.ndarray], truth: list[np.ndarray], thr: float = 0.5) -> int:
    """How many truth masks get a predicted mask with IoU >= thr (greedy, one to one, best first)."""
    pairs = []
    for i, p in enumerate(pred):
        for j, t in enumerate(truth):
            inter = np.logical_and(p, t).sum()
            if inter:
                iou = inter / np.logical_or(p, t).sum()
                if iou >= thr:
                    pairs.append((iou, i, j))
    used_p, used_t = set(), set()
    for _, i, j in sorted(pairs, reverse=True):
        if i not in used_p and j not in used_t:
            used_p.add(i)
            used_t.add(j)
    return len(used_t)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("data", help="a YOLO-seg dataset folder with images/<split> and labels/<split>")
    ap.add_argument("--split", default="test")
    ap.add_argument("--n", type=int, default=150)
    ap.add_argument("--min-bars", type=int, default=2)
    ap.add_argument("--cls", default="0",
                    help="label classes that are bars, comma-separated, or 'all' (v3: 0 = bar, 3 = stirrup)")
    ap.add_argument("--model", default="best.onnx", help="file in the Hugging Face repo, or a local path")
    ap.add_argument("--repo", default="iaac-maai/concrete-evidence-rebar")
    ap.add_argument("--revision", default=None)
    ap.add_argument("--max-side", type=int, default=1600, help="photos are downscaled to this, as the app does")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--out", default="runs/evals/dataset.json")
    a = ap.parse_args(argv)

    from concrete_evidence.onnx_seg import OnnxSeg

    path = a.model
    if not Path(path).exists():
        from huggingface_hub import hf_hub_download

        path = hf_hub_download(a.repo, a.model, revision=a.revision)
    model = OnnxSeg(path)

    root = Path(a.data)
    labels = sorted((root / "labels" / a.split).glob("*.txt"))
    cls = None if a.cls == "all" else set(a.cls.split(","))
    labels = [t for t in labels if sum(1 for ln in t.read_text().splitlines() if keep(ln, cls)) >= a.min_bars]
    random.Random(a.seed).shuffle(labels)
    labels = labels[: a.n]
    rows, t0 = [], time.time()
    for t in labels:
        img_path = next((root / "images" / a.split).glob(t.stem + ".*"), None)
        if img_path is None:
            continue
        img = cv2.imread(str(img_path))
        s = min(1.0, a.max_side / max(img.shape[:2]))
        if s < 1:
            img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        h, w = img.shape[:2]
        truth = label_masks(t, h, w, cls)
        dets = records_from_result(model.predict(img, conf=0.25, max_det=500, retina_masks=True)[0], None)
        bars = [d for d in dets if d["class"] == "bar" and d.get("polygon")]
        pred = [poly_mask(d["polygon"], h, w) for d in bars]
        tp = match(pred, truth)
        rows.append({"photo": t.stem, "truth": len(truth), "pred": len(pred), "matched": tp})
    n_t, n_p, n_m = (sum(r[k] for r in rows) for k in ("truth", "pred", "matched"))
    res = {
        "dataset": str(root.name), "split": a.split, "classes": a.cls, "model": a.model, "photos": len(rows),
        "bars_labelled": n_t, "bars_found_by_model": n_p,
        "found_recall": round(n_m / max(n_t, 1), 3), "right_precision": round(n_m / max(n_p, 1), 3),
        "count_exact": round(sum(r["pred"] == r["truth"] for r in rows) / max(len(rows), 1), 3),
        "count_within_1": round(sum(abs(r["pred"] - r["truth"]) <= 1 for r in rows) / max(len(rows), 1), 3),
        "count_mean_abs_error": round(float(np.mean([abs(r["pred"] - r["truth"]) for r in rows])), 2),
        "seconds_per_photo": round((time.time() - t0) / max(len(rows), 1), 2),
        "rows": rows,
    }
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(res, indent=1))
    print(json.dumps({k: v for k, v in res.items() if k != "rows"}, indent=1))


if __name__ == "__main__":
    main()
