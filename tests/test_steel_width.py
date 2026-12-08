"""Bar width from the photo's edges: the scale no longer trusts the (too wide) mask."""

import numpy as np

from concrete_evidence.check import scale
from concrete_evidence.steel_width import add_steel_widths, steel_width_px


def photo_with_bars(xs, width=10, h=400, w=600, bar=60, bg=200, noise=6, seed=0):
    rng = np.random.default_rng(seed)
    img = np.full((h, w), bg, np.float32)
    for x in xs:
        img[:, x - width // 2 : x - width // 2 + width] = bar
    return np.clip(img + rng.normal(0, noise, img.shape), 0, 255).astype(np.float32)


def test_reads_the_steel_not_the_mask():
    gray = photo_with_bars([300], width=10)
    # the model's outline is 20 px wide (twice the steel), its axis runs down the bar
    assert abs(steel_width_px(gray, [[300, 20], [300, 380]], 20.0) - 10) <= 1


def test_light_bars_on_dark_background_too():
    gray = 255 - photo_with_bars([300], width=14)
    assert abs(steel_width_px(gray, [[300, 20], [300, 380]], 26.0) - 14) <= 1


def test_no_reading_without_contrast_or_on_a_short_piece():
    flat = np.full((400, 600), 128, np.float32)
    assert steel_width_px(flat, [[300, 20], [300, 380]], 20.0) is None
    assert steel_width_px(photo_with_bars([300]), [[300, 20], [300, 60]], 20.0) is None


def test_scale_comes_from_the_edges_so_spacing_reads_true():
    # 12 mm bars, 10 px wide, 150 mm apart = 125 px; outlines 20 px wide as the model draws them
    xs = [100, 225, 350, 475]
    gray = photo_with_bars(xs, width=10)
    img = np.repeat(gray[:, :, None], 3, axis=2).astype(np.uint8)
    dets = [
        {"class": "bar", "track_id": i, "axis_px": [[x, 20], [x, 380]], "thickness_px": 20.0, "width_px": 20.0}
        for i, x in enumerate(xs)
    ]
    sched = {"bar_diameter_mm": 12}
    mm_mask, _ = scale({"detections": [dict(d) for d in dets]}, sched)
    assert add_steel_widths(img, dets) == 4
    mm_edges, source = scale({"detections": dets}, sched)
    assert source == "diameter"
    assert round(125 * mm_mask) == 75  # before: the mask says 75 mm, half the truth
    assert abs(125 * mm_edges - 150) <= 15  # now: about 150 mm


def test_too_few_edge_readings_fall_back_to_the_mask():
    dets = [{"class": "bar", "thickness_px": 20.0, "steel_width_px": 10.0}, {"class": "bar", "thickness_px": 20.0}]
    assert scale({"detections": dets}, {"bar_diameter_mm": 12})[0] == 12 / 20
