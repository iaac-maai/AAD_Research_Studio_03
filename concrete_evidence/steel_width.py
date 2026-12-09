"""A bar's width from the photo's own edges, not from its mask.

Why: the segmentation mask is built on a coarse grid (at 640 px one mask cell is about 13 photo pixels on a 2048 px
photo), so a thin bar's outline comes out about 1.5-2x wider than the steel. With no markers, the mm scale comes
from the scheduled bar diameter over that width, so every mm reading came out too small (Diego, 8 Dec: spacing 87
instead of 150 mm). On three real photos the steel's edges were 0.56-0.87 of the mask's width (median per photo).

How: along each straight segment of the bar's axis, sample brightness profiles at right angles to it, average them
in small groups (ribs and rust average out), and take the width at half contrast between the bar's middle and the
background on either side (full width at half maximum). The median over the groups is the bar's width. No reading
when the bar barely stands out from its background, or the edge runs off the sampled strip.
"""

from __future__ import annotations

import cv2
import numpy as np

MIN_CONTRAST = 12.0  # grey levels between the bar's middle and its background, below this: no reading


def steel_width_px(gray: np.ndarray, axis_px, thickness_px: float, per_segment: int = 40) -> float | None:
    """The bar's width in pixels from edges in a grey photo (float32), or None when it can't be read."""
    if not axis_px or len(axis_px) < 2 or not thickness_px:
        return None
    half_span = max(6.0, 1.5 * float(thickness_px))
    ts = np.arange(-half_span, half_span + 0.01, 0.5, dtype=np.float32)
    c, k = len(ts) // 2, max(2, len(ts) // 8)
    widths = []
    for a, b in zip(axis_px[:-1], axis_px[1:], strict=False):
        a, b = np.float32(a), np.float32(b)
        n = float(np.linalg.norm(b - a))
        if n < 3 * thickness_px:  # too short to sample away from the bends and ends
            continue
        u = (b - a) / n
        nrm = np.float32([-u[1], u[0]])
        p = a + np.linspace(0.15 * n, 0.85 * n, per_segment, dtype=np.float32)[:, None] * u
        xs = (p[:, None, 0] + ts[None, :] * nrm[0]).astype(np.float32)
        ys = (p[:, None, 1] + ts[None, :] * nrm[1]).astype(np.float32)
        prof = cv2.remap(gray, xs, ys, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        for group in np.array_split(prof, max(1, per_segment // 8)):
            q = group.mean(0)
            mid, bg = float(np.median(q[c - 2 : c + 3])), float(np.median(np.r_[q[:k], q[-k:]]))
            if abs(mid - bg) < MIN_CONTRAST:
                continue
            inside = (q - (mid + bg) / 2) * np.sign(mid - bg) > 0
            lo = hi = c
            while lo > 0 and inside[lo - 1]:
                lo -= 1
            while hi < len(q) - 1 and inside[hi + 1]:
                hi += 1
            if lo == 0 or hi == len(q) - 1:  # ran off the strip: a neighbour or a shadow, not this bar's edge
                continue
            widths.append((hi - lo + 1) * 0.5)
    return round(float(np.median(widths)), 1) if len(widths) >= 2 else None


def add_steel_widths(image: np.ndarray, dets: list[dict], cls: str = "bar") -> int:
    """Put steel_width_px on every bar that can be read. Returns how many were read."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).astype(np.float32) if image.ndim == 3 else image.astype(np.float32)
    n = 0
    for d in dets:
        if d.get("class") == cls and d.get("axis_px"):
            w = steel_width_px(gray, d["axis_px"], d.get("thickness_px"))
            if w:
                d["steel_width_px"] = w
                n += 1
    return n
