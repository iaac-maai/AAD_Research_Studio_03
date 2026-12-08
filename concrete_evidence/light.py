"""Bad light: even out a dark or flat photo before the model sees it. OFF unless the server sets LIGHT_FIX=1.

Tested on renders darkened to dusk (9 Dec 2026): it brings back bars the model lost (one view 2 -> 5 at this setting,
10 at stronger ones) but can also add a few that are not there, so it stays off until real dark site photos have been
checked. The phone's torch (capture.js) is the first answer to bad light.

Site photos at dusk, under a slab or in shadow come out dark and flat, and thin bars disappear into the background.
CLAHE (contrast-limited adaptive histogram equalisation) on the lightness channel only lifts the shadows and the local
contrast without changing the colours or blowing out the bright parts. Applied only when the photo is dark or flat,
so a good photo goes to the model exactly as taken. The measuring (steel_width.py) still reads the corrected photo's
edges; the bar size the worker taps stays the ruler.
"""

from __future__ import annotations

import cv2
import numpy as np

DARK = 50   # mean lightness (0-255) below which the photo is lifted (a dim but readable photo is left alone)
FLAT = 15   # standard deviation of lightness below which it is lifted


def fix_light(image: np.ndarray, clip: float = 1.5, tiles: int = 8) -> tuple[np.ndarray, dict]:
    """BGR photo -> (photo for the model, {"corrected": bool, "brightness": mean, "contrast": std})."""
    lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
    lum = lab[:, :, 0]
    mean, std = float(lum.mean()), float(lum.std())
    info = {"corrected": False, "brightness": round(mean), "contrast": round(std)}
    if mean >= DARK and std >= FLAT:
        return image, info
    lab[:, :, 0] = cv2.createCLAHE(clipLimit=clip, tileGridSize=(tiles, tiles)).apply(lum)
    info["corrected"] = True
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR), info
