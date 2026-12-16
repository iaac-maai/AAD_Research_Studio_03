"""The whole check on one photo: what the model server and `pipeline.py analyse` run.

photo -> markers (mm scale) -> YOLO
outlines -> records in mm -> check against the schedule + Eurocode 8 -> fix list.

Live video is for aiming; this is for one photo someone uploads. The model is
passed in (anything with Ultralytics' `predict`), so the server loads it once and
tests can pass a stand-in.
"""

from __future__ import annotations

import cv2
import numpy as np

from .capture import counts, record, records_from_result
from .check import is_whole_cage
from .check import run as run_checks
from .markers import DEFAULT_MARKER_MM, MarkerDetector
from .steel_width import add_steel_widths

GREEN, RED = (60, 170, 60), (40, 40, 220)
STIRRUP = "stirrup"  # the models' own class name (the server renames it to "tie" for the checks)


def analyse(image: np.ndarray, schedule: dict, model, zone: str | None = None,
            face: str | None = None, conf: float = 0.25, imgsz: int = 640, marker_mm: float = DEFAULT_MARKER_MM,
            rename: dict | None = None, stirrup_model=None, hooks=None) -> dict:
    """Check one BGR photo. Returns the check result, the detections and an annotated BGR image.

    rename: model class -> our class, e.g. {"stirrup": "tie"} for Diego's model.
    stirrup_model: a second segmentation model for the stirrups (Diego's s1024). Then bars come from `model`
    only and stirrups from this one only, both in the photo's pixels.
    hooks: a hooks.HookClassifier. Then each stirrup's hook is found by the classifier (hooks.py) and the
    segmentation models' own hook pieces are left out. The result gains "hooks", the cage verdict.
    """
    markers = MarkerDetector(marker_mm)
    found = markers.find(image)
    mm = markers.mm_per_px(found)

    result = model.predict(image, imgsz=imgsz, conf=conf, max_det=500, retina_masks=True, verbose=False)[0]
    dets = records_from_result(result, mm)
    if stirrup_model is not None:  # bars from the main model, stirrups from the stirrup model
        dets = [d for d in dets if d["class"] != STIRRUP]
        sres = stirrup_model.predict(image, conf=conf, max_det=500, retina_masks=True, verbose=False)[0]
        dets += [d for d in records_from_result(sres, mm) if d["class"] == STIRRUP]
    if hooks is not None:
        dets = [d for d in dets if not str(d["class"]).startswith("hook_")]
    if not mm:  # no markers: the scale will come from the bars' width, so read it from the photo's edges
        add_steel_widths(image, dets)
    for i, d in enumerate(dets, 1):  # one photo, no tracking: number the pieces
        if d["track_id"] is None:
            d["track_id"] = i
    found_hooks = []
    if hooks is not None and not is_whole_cage(schedule):  # on a whole cage the hooks are for a person (check.py)
        for st in [d for d in dets if d["class"] == STIRRUP and d.get("polygon")]:
            for hk in hooks.check_stirrup(image, st["polygon"]):
                half = hk["side"] / 2
                box = (hk["xy"][0] - half, hk["xy"][1] - half, hk["xy"][0] + half, hk["xy"][1] + half)
                h = record(len(dets) + 1, hk["cls"], hk["conf"], box, mm)
                h.update({"stirrup_id": st["track_id"], "votes": hk["votes"], "source": "hook classifier"})
                dets.append(h)
                found_hooks.append(hk)
    for d in dets:
        d["class"] = (rename or {}).get(d["class"], d["class"])
    capture = {"mm_per_px": mm, "markers_seen": sorted(found), "detections": dets}
    check = run_checks(capture, schedule, zone=zone, face=face)

    out = {"check": check, "detections": dets, "counts": counts(dets), "markers_seen": sorted(found),
           "mm_per_px": mm and round(mm, 4), "annotated": annotate(image, dets, check, found)}
    if hooks is not None:
        from .hooks import verdict
        out["hooks"] = verdict([found_hooks])
    return out


def annotate(image: np.ndarray, dets: list[dict], check: dict, found: dict) -> np.ndarray:
    """The photo with every piece outlined: red if a fault names it, green otherwise, and its number."""
    view = image.copy()
    bad = {t for c in check["checks"] if c["status"] == "fail" for t in c.get("track_ids", [])}
    for d in dets:
        colour = RED if d["track_id"] in bad else GREEN
        if d.get("polygon"):
            pts = np.asarray(d["polygon"], dtype=np.int32).reshape(-1, 1, 2)
            cv2.polylines(view, [pts], True, colour, 2)
        else:
            cx, cy = d["centre_px"]
            w, h = d["size_px"]
            cv2.rectangle(view, (int(cx - w / 2), int(cy - h / 2)), (int(cx + w / 2), int(cy + h / 2)), colour, 2)
        cx, cy = (int(v) for v in d["centre_px"])
        cv2.putText(view, str(d["track_id"]), (cx, cy), cv2.FONT_HERSHEY_SIMPLEX, 0.6, colour, 2, cv2.LINE_AA)
    MarkerDetector.draw(view, found)
    return view
