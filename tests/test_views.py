"""Guided walk-around: quality gate, fingerprints against reused photos, the walk itself, and the traffic light."""

import numpy as np

from concrete_evidence.views import actions, analyse_views, dhash, hamming, heading_spread, integrity, light, quality


def cage_photo(seed=0, shift=0):
    rng = np.random.default_rng(seed)
    img = np.full((480, 640, 3), 190, np.uint8)
    for x in range(80 + shift, 600, 120):
        img[:, x : x + 12] = 50
    img[::97, :] = 60
    return np.clip(img + rng.normal(0, 4, img.shape), 0, 255).astype(np.uint8)


def test_quality_gate_says_why():
    assert quality(cage_photo())["ok"]
    blurred = np.full((480, 640, 3), 128, np.uint8)
    why = quality(blurred)["retake"]
    assert any("blurred" in w for w in why)
    assert any("too dark" in w for w in quality(np.full((480, 640, 3), 10, np.uint8))["retake"])
    assert any("no cage" in w for w in quality(cage_photo(), dets=[{"class": "bar"}])["retake"])


def test_same_photo_survives_jpeg_and_resize_but_another_scene_does_not():
    import cv2

    a = cage_photo()
    ok, j = cv2.imencode(".jpg", cv2.resize(a, (320, 240)), [cv2.IMWRITE_JPEG_QUALITY, 60])
    again = cv2.imdecode(j, cv2.IMREAD_COLOR)
    assert hamming(dhash(a), dhash(again)) <= 5
    other = np.rot90(cage_photo(seed=3)).copy()
    assert hamming(dhash(a), dhash(other)) > 5


def test_reused_photo_and_no_walk_are_flagged():
    h = dhash(cage_photo())
    frames = [
        {"view": "front", "dhash": h, "heading": 10},
        {"view": "left", "dhash": h, "heading": 12},
        {"view": "right", "dhash": dhash(np.rot90(cage_photo(5)).copy()), "heading": 14},
    ]
    flags = integrity(frames, earlier=[{"dhash": h, "check_id": "abc", "element": "C2", "created_at": "2026-12-01"}])
    text = " ".join(flags["flags"])
    assert "same photo" in text and "earlier check (abc, C2, 2026-12-01)" in text and "did not walk" in text
    assert heading_spread([350, 10, 40]) == 50 and heading_spread([5]) is None


def test_traffic_light_and_at_most_three_actions():
    check = {"checks": [{"check": "bar_count", "status": "fail"}], "fixes": ["a", "b", "c", "d"]}
    assert light(check, None, True, [])["colour"] == "red"
    assert actions(check, None) == ["a", "b", "c"]
    ok = {"checks": [{"check": "bar_count", "status": "pass"}], "fixes": []}
    assert light(ok, None, True, [])["colour"] == "green"
    assert light(ok, None, True, ["reused"])["colour"] == "amber"
    assert light(ok, {"status": "fix"}, True, [])["colour"] == "red"
    assert actions(ok, {"status": "fix"})[0].startswith("Check the stirrup hooks: none is bent round the bar to 135")


class OneBarModel:
    names = {0: "bar"}

    def predict(self, image, **_):
        return [type("R", (), {"boxes": [], "masks": None, "names": self.names})()]


def test_analyse_views_measures_the_front_only(monkeypatch):
    import concrete_evidence.views as v

    seen = []

    def fake_analyse(img, schedule, model, **kw):
        seen.append(img.shape)
        return {
            "check": {"checks": [], "fixes": []},
            "detections": [{"class": "bar"}, {"class": "bar"}],
            "counts": {"bar": 2},
            "markers_seen": [],
            "mm_per_px": None,
            "annotated": img,
        }

    monkeypatch.setattr(v, "analyse", fake_analyse)
    monkeypatch.setattr(v, "records_from_result", lambda r, mm: [{"class": "bar"}, {"class": "bar"}])
    frames = [
        {"image": cage_photo(1), "view": "left", "heading": 300},
        {"image": cage_photo(2, 30), "view": "front", "heading": 340},
        {"image": np.rot90(cage_photo(3)).copy(), "view": "right", "heading": 20},
    ]
    out = analyse_views(frames, {"bar_diameter_mm": 12}, OneBarModel())
    assert len(seen) == 1 and [x["view"] for x in out["views"]] == ["left", "front", "right"]
    assert out["integrity"]["walk_deg"] == 80 and out["light"]["colour"] == "green"


def test_markers_go_where_the_action_is():
    from concrete_evidence.views import _IDS, mark_actions

    assert _IDS.search("Add a bar between bars 12 and 9 (gap 301 mm)").group(1) == "12 and 9"
    img = np.zeros((400, 600, 3), np.uint8)
    dets = [{"track_id": 1, "centre_px": [100, 200]}, {"track_id": 2, "centre_px": [300, 200]}]
    out = mark_actions(img, dets, ["Add a bar between bars 1 and 2 (gap 300 mm, should be 150 mm)."])
    assert out[200, 200].any() and not out[20, 20].any()  # marker halfway between the bars, nothing elsewhere


def test_markers_skip_numbers_that_are_not_detections():
    """A fix can name a number that is no detection (a size); the check must still answer, not crash."""
    import numpy as np

    from concrete_evidence.views import mark_actions

    img = np.zeros((100, 100, 3), np.uint8)
    dets = [{"track_id": 1, "centre_px": (20, 50)}]
    out = mark_actions(img, dets, ["Move tie 288 closer to the next one."])
    assert out.shape == img.shape


def test_the_hook_line_gets_a_marker_on_each_90_degree_hook():
    from concrete_evidence.views import actions_with_ids, mark_actions

    ok = {"checks": [{"check": "bar_count", "status": "pass"}], "fixes": [], "fix_ids": []}
    (text, ids), = actions_with_ids(ok, {"status": "fix"}, hook_ids=[7, 8, 9])
    assert text.startswith("Check the stirrup hooks") and ids == [7, 8, 9]
    img = np.zeros((400, 600, 3), np.uint8)
    dets = [{"track_id": 7, "centre_px": [50, 50]}, {"track_id": 8, "centre_px": [550, 50]},
            {"track_id": 9, "centre_px": [300, 350]}]
    out = mark_actions(img, dets, [text], [ids])
    assert out[50, 50].any() and out[50, 550].any() and out[350, 300].any()  # a marker on every hook
