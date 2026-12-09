"""A length fault is only an order for the crew when it is clear even with the photo's measuring margin."""
from concrete_evidence.check import DEFAULTS, too_close

S = {**DEFAULTS, "spacing_tol_mm": 25, "tie_tol_mm": 10}


def item(check, measured, expected):
    return {"check": check, "status": "fail", "detail": "x", "measured": measured, "expected": expected,
            "track_ids": [1, 2]}


def test_near_the_limit_goes_to_the_engineer():
    out = too_close(item("tie_spacing", 220, 200), S, "diameter")  # 220 could be 165: inside 200 + 10
    assert out["status"] == "unknown" and out["near_limit"] and "engineer decides" in out["detail"]
    assert out["track_ids"] == [1, 2] and out["measured"] == 220


def test_far_outside_stays_a_fault():
    assert too_close(item("tie_spacing", 400, 200), S, "diameter")["status"] == "fail"  # 400 - 25% = 300 > 210
    assert too_close(item("spacing", 300, 111), S, "diameter")["status"] == "fail"
    assert too_close(item("hook_tail", 20, 60), S, "diameter")["status"] == "fail"  # 20 + 25% = 25 < 60


def test_short_readings_near_the_minimum_go_to_the_engineer():
    assert too_close(item("hook_tail", 50, 60), S, "diameter")["status"] == "unknown"
    assert too_close(item("lap_length", 280, 300), S, "diameter")["status"] == "unknown"


def test_markers_measure_the_scale_so_no_margin():
    assert too_close(item("tie_spacing", 220, 200), S, "markers")["status"] == "fail"


def test_counts_and_angles_are_not_lengths():
    assert too_close(item("bar_count", 2, 3), S, "diameter")["status"] == "fail"
    assert too_close(item("hook_angle", 90, 135), S, "diameter")["status"] == "fail"
    passed = {**item("spacing", 111, 111), "status": "pass"}
    assert too_close(passed, S, "diameter") is passed


def test_a_mat_has_no_tie_or_hook_rules():
    from concrete_evidence.check import run
    hook = {"class": "hook_90", "track_id": 9, "length_px": 40}
    bar = {"class": "bar", "track_id": 1, "width_px": 10}
    capture = {"mm_per_px": 1.0, "detections": [bar, hook]}
    mat = run(capture, {"kind": "mat", "bar_diameter_mm": 6, "bar_spacing_mm": 145})
    assert not any(c["check"].startswith("hook") for c in mat["checks"])
    cage = run(capture, {"bar_diameter_mm": 6})
    assert any(c["check"] == "hook_angle" for c in cage["checks"])


def test_no_tie_rules_when_the_schedule_has_no_tie_spacing(monkeypatch):
    """The 3-step app checks the main bars only: without tie spacing, no tie item at all (hooks still checked)."""
    from concrete_evidence import check
    monkeypatch.setattr(check, "scale", lambda capture, s: (1.0, "markers"))  # measurable, so tie rules could run
    run = check.run
    schedule = {"element": "MC1", "column_mm": [300, 300], "cover_mm": 30, "bar_diameter_mm": 6, "bar_count": 3,
                "bar_spacing_mm": 111, "hook_angle": 135, "ductility": "DCM"}
    capture = {"detections": [], "image_size": [1000, 1000]}
    names = {i["check"] for i in run(capture, schedule)["checks"]}
    assert "tie_spacing" not in names and "hooks" in names
    with_ties = {**schedule, "tie_spacing_mm": {"end": 45, "middle": 90}}
    assert "tie_spacing" in {i["check"] for i in run(capture, with_ties)["checks"]}
    assert not any("ties every" in i["detail"] for i in run(capture, schedule)["checks"])
