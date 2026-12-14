"""Several views of one cage, taken in a guided walk-around (front, left 45°, right 45°, a close-up of a corner).

    frames ──► quality gate per frame (sharp? light? a cage in view?) ──► retake hints for the guide
           ├─► front frame: the full check (count, spacing, size, ties, hooks): measuring needs a straight view
           ├─► every frame: pieces seen, and hooks when the hook classifier is loaded (hooks show best at 45°)
           └─► integrity: a fingerprint (dHash) per frame, views that are the same photo, the walk-around's angle

Why several views: one photo hides bars behind bars and shows hooks edge-on. Diego's hook check wants the front plus
both 45° views; the guide on the phone asks for each until it has them (like enrolling a fingerprint).

Why the integrity block: the photo is the evidence the engineer signs on. A contractor could send last week's photo of
a good cage, or the same photo twice. The fingerprints let the app find a photo already used in an earlier check,
and the compass headings show the phone really moved around the cage. They flag for the engineer; they never pass
or fail the cage on their own.
"""

from __future__ import annotations

import re

import cv2
import numpy as np

from .capture import counts, records_from_result
from .fixes import HOOKS_BY_HAND
from .infer import analyse

VIEWS = ("front", "left", "right", "corner")
MIN_SHARPNESS = 60.0  # variance of the Laplacian at 640 px: below this the photo is too blurred to outline bars
MIN_LIGHT, MAX_LIGHT = 40, 235  # mean grey level: too dark (under a slab) or washed out (sun on the lens)
SAME_PHOTO_BITS = 5  # dHash bits apart: at or below this two frames are the same photo (or a re-shot screen)
MIN_BAR_PX = 5.0  # a bar thinner than this (at 1600 px) can't be measured: the photo was taken too far away
MIN_WALK_DEG = 50.0  # compass spread over the views: less and the side views were not taken from the side


def _small_gray(bgr: np.ndarray, side: int = 640) -> np.ndarray:
    g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY) if bgr.ndim == 3 else bgr
    s = side / max(g.shape[:2])
    return cv2.resize(g, None, fx=s, fy=s, interpolation=cv2.INTER_AREA) if s < 1 else g


def sharpness(bgr: np.ndarray) -> float:
    return round(float(cv2.Laplacian(_small_gray(bgr), cv2.CV_64F).var()), 1)


def dhash(bgr: np.ndarray) -> str:
    """64-bit difference hash: survives resizing and JPEG, changes when the scene changes."""
    g = cv2.resize(_small_gray(bgr), (9, 8), interpolation=cv2.INTER_AREA)
    bits = (g[:, 1:] > g[:, :-1]).flatten()
    return f"{int(''.join('1' if b else '0' for b in bits), 2):016x}"


def hamming(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count("1")


def quality(bgr: np.ndarray, dets: list[dict] | None = None) -> dict:
    """Is this frame usable? With the reasons a guide can say out loud ('hold still', 'more light')."""
    sharp, light = sharpness(bgr), float(_small_gray(bgr).mean())
    why = []
    if sharp < MIN_SHARPNESS:
        why.append("blurred: hold the phone still")
    if light < MIN_LIGHT:
        why.append("too dark: turn on the light")
    if light > MAX_LIGHT:
        why.append("too bright: turn away from the sun")
    if dets is not None and sum(d["class"] in ("bar", "stirrup", "tie") for d in dets) < 2:
        why.append("no cage found: step back so the whole face is in view")
    widths = [d.get("steel_width_px") or d.get("thickness_px") for d in dets or [] if d["class"] == "bar"]
    widths = [w for w in widths if w]
    if len(widths) >= 2 and float(np.median(widths)) * 1600 / max(bgr.shape[:2]) < MIN_BAR_PX:
        why.append("bars too thin in the picture: come closer")
    return {"sharpness": sharp, "light": round(light), "ok": not why, "retake": why}


def heading_spread(headings: list[float | None]) -> float | None:
    """The smallest arc of the compass that holds every heading, in degrees (None without two headings)."""
    h = sorted(x % 360 for x in headings if x is not None)
    if len(h) < 2:
        return None
    gaps = [h[i + 1] - h[i] for i in range(len(h) - 1)] + [360 - h[-1] + h[0]]
    return round(360 - max(gaps), 1)


def integrity(frames: list[dict], earlier: list[dict] | None = None) -> dict:
    """Flags for the engineer: views that are the same photo, a photo used in an earlier check, no walk-around."""
    flags = []
    hashes = [f["dhash"] for f in frames]
    for i in range(len(hashes)):
        for j in range(i + 1, len(hashes)):
            if hamming(hashes[i], hashes[j]) <= SAME_PHOTO_BITS:
                flags.append(f"the {frames[i]['view']} and {frames[j]['view']} views look like the same photo")
    for f in frames:
        for e in earlier or []:
            if hamming(f["dhash"], e["dhash"]) <= SAME_PHOTO_BITS:
                flags.append(
                    f"the {f['view']} view matches a photo from an earlier check ({e.get('check_id', '?')}, "
                    f"{e.get('element') or 'element ?'}, {e.get('created_at', '')[:10]})"
                )
                break
    spread = heading_spread([f.get("heading") for f in frames])
    if spread is not None and len(frames) >= 3 and spread < MIN_WALK_DEG:
        flags.append(f"the views were taken within {spread:g}° of each other: the phone did not walk around the cage")
    return {"flags": flags, "dhash": hashes, "walk_deg": spread, "ok": not flags}


def light(check: dict, hooks: dict | None, quality_ok: bool, flags: list[str]) -> dict:
    """The one thing a worker reads first: red (a fault to fix), amber (an engineer must look), green (nothing found).
    Green never means 'pour': the engineer still signs off."""
    fails = [c for c in check["checks"] if c["status"] == "fail"]
    unknown = [c for c in check["checks"] if c["status"] == "unknown"]
    if fails or (hooks and hooks["status"] == "fix"):
        n = len(fails) + (
            1 if hooks and hooks["status"] == "fix" and not any(c["check"] == "hook_angle" for c in fails) else 0
        )
        return {"colour": "red", "headline": f"{n} thing{'s' if n != 1 else ''} to fix before the pour"}
    if flags or not quality_ok or unknown or (hooks and hooks["status"] == "check"):
        return {"colour": "amber", "headline": "The engineer needs to look at this one"}
    return {"colour": "green", "headline": "No faults found: send to the engineer to sign off"}


def actions(check: dict, hooks: dict | None, limit: int = 3) -> list[str]:
    """At most `limit` plain instructions, most important first (the full list stays in the result)."""
    return [t for t, _ in actions_with_ids(check, hooks, limit)]


def actions_with_ids(check: dict, hooks: dict | None, limit: int = 3,
                     hook_ids: list | None = None) -> list[tuple[str, list]]:
    """The same lines, each with the track ids of the bars it is about (for the photo markers). hook_ids: the
    front photo's 90 degree hooks, so the cage-level hook line gets its marker too."""
    texts = list(check.get("fixes") or [])
    ids = list(check.get("fix_ids") or [[] for _ in texts])
    out = list(zip(texts, ids, strict=False))
    if hooks and hooks.get("hooks_135", 0) + hooks.get("hooks_90", 0):  # another view read the hooks: no by-hand line
        out = [(t, i) for t, i in out if t != HOOKS_BY_HAND]
    if hooks and hooks["status"] == "fix" and not any("135" in t for t, _ in out):
        out.insert(0, ("Check the stirrup hooks: none is bent round the bar to 135° (only 90° hooks seen).",
                       list(hook_ids or [])))
    by_hand = [x for x in out if x[0] == HOOKS_BY_HAND]
    if by_hand and out.index(by_hand[0]) >= limit:  # the hooks are the demo: keep that line in the top 3
        out.remove(by_hand[0])
        out.insert(limit - 1, by_hand[0])
    return out[:limit]


ORANGE, WHITE, DARK = (42, 99, 226), (255, 255, 255), (28, 25, 23)
_IDS = re.compile(r"\b(?:bars?|hook|tie)\s+(\d+(?:\s+and\s+\d+)*)")


def mark_actions(image: np.ndarray, dets: list[dict], acts: list[str], ids: list[list] | None = None) -> np.ndarray:
    """Big numbered markers on the photo where each action is: between two bars (a missing bar goes there), on a
    bar to move or check. The number matches the action line, so a worker can act from the picture alone."""
    view = image.copy()
    where = {d.get("track_id"): d["centre_px"] for d in dets if d.get("centre_px")}
    r = max(18, int(0.03 * max(view.shape[:2])))
    for n, text in enumerate(acts, 1):
        if ids is not None and n <= len(ids):  # the ids that come with the line (check.fix_ids)
            tracks = ids[n - 1]
        else:  # older lines name the ids in the text: "bars 12 and 9"
            m = _IDS.search(text)
            tracks = [int(t) for t in re.findall(r"\d+", m.group(1))] if m else []
        # .get: a number can name a size, not a detection; skip it rather than fail the whole check
        pts = [where.get(t) for t in tracks]
        pts = [p for p in pts if p is not None]
        if not pts:
            continue
        if len(pts) == 2:
            cv2.line(view, tuple(int(v) for v in pts[0]), tuple(int(v) for v in pts[1]), ORANGE, max(2, r // 6))
        # one or two bars: one marker (between two bars); more (e.g. every 90 degree hook): a marker on each
        spots = [np.mean(pts, axis=0)] if len(pts) <= 2 else pts
        label = f"+{n}" if text.startswith("Add") else str(n)
        scale = r / 22
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_DUPLEX, scale, 2)
        for spot in spots:
            x, y = (int(v) for v in spot)
            cv2.circle(view, (x, y), r, ORANGE, -1, cv2.LINE_AA)
            cv2.circle(view, (x, y), r, WHITE, max(2, r // 8), cv2.LINE_AA)
            cv2.putText(view, label, (x - tw // 2, y + th // 2), cv2.FONT_HERSHEY_DUPLEX, scale, WHITE, 2,
                        cv2.LINE_AA)
    return view


def analyse_views(
    frames: list[dict],
    schedule: dict,
    model,
    zone: str | None = None,
    face: str | None = None,
    rename: dict | None = None,
    earlier: list[dict] | None = None,
    **model_kw,
) -> dict:
    """frames: [{"image": BGR array, "view": "front"|"left"|"right"|"corner", "heading": degrees or None}].
    earlier: fingerprints from earlier checks [{"dhash", "check_id", "element", "created_at"}] to catch reused photos.
    model_kw: stirrup_model= and hooks= when the server has them (passed on to infer.analyse)."""
    if not frames:
        raise ValueError("no frames")
    front_i = next((i for i, f in enumerate(frames) if f.get("view") == "front"), 0)
    per_view, hook_views = [], []
    hooks_model = model_kw.get("hooks")
    front_out = None
    for i, f in enumerate(frames):
        img = f["image"]
        if i == front_i:
            out = analyse(img, schedule, model, zone=zone, face=face, rename=rename, **model_kw)
            dets, front_out = out["detections"], out
        else:  # side views: what is in view, and hooks; no measuring (a slanted view distorts the scale)
            res = model.predict(img, conf=0.25, max_det=500, retina_masks=True, verbose=False)[0]
            dets = records_from_result(res, None)
            for d in dets:
                d["class"] = (rename or {}).get(d["class"], d["class"])
            if hooks_model is not None:
                stirrup_model = model_kw.get("stirrup_model")
                if stirrup_model is not None:
                    sres = stirrup_model.predict(img, conf=0.25, max_det=500, retina_masks=True, verbose=False)[0]
                    st = [d for d in records_from_result(sres, None) if d["class"] == "stirrup"]
                else:
                    st = [d for d in dets if d["class"] in ("stirrup", "tie")]
                found = [hk for d in st if d.get("polygon") for hk in hooks_model.check_stirrup(img, d["polygon"])]
                hook_views.append(found)
        q = quality(img, dets)
        per_view.append(
            {
                "view": f.get("view") or VIEWS[min(i, len(VIEWS) - 1)],
                "heading": f.get("heading"),
                "counts": counts(dets),
                "quality": q,
                "dhash": dhash(img),
            }
        )
    if front_out is not None and "hooks" in front_out and hooks_model is not None:
        front_hooks = [{"cls": d["class"]} for d in front_out["detections"] if str(d["class"]).startswith("hook_")]
        hook_views.insert(0, front_hooks)
    hooks = None
    if hooks_model is not None:
        from .hooks import verdict

        hooks = verdict(hook_views)
    integ = integrity(per_view, earlier)
    quality_ok = all(v["quality"]["ok"] for v in per_view)
    check = front_out["check"]
    hook_90 = [d["track_id"] for d in front_out["detections"] if d.get("class") == "hook_90" and "track_id" in d]
    paired = actions_with_ids(check, hooks, hook_ids=hook_90)
    acts = [t for t, _ in paired]
    return {
        "light": light(check, hooks, quality_ok, integ["flags"]),
        "actions": acts,
        "check": check,
        "hooks": hooks,
        "views": per_view,
        "integrity": integ,
        "retake": [f"{v['view']}: {r}" for v in per_view for r in v["quality"]["retake"]],
        "front": {k: front_out[k] for k in ("detections", "counts", "markers_seen", "mm_per_px")},
        "annotated": mark_actions(front_out["annotated"], front_out["detections"], acts, [i for _, i in paired]),
    }
