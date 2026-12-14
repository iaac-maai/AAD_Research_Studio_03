import json

import pytest

from concrete_evidence.capture import record, shape
from concrete_evidence.check import load_schedule, run, scale, summary
from tests.conftest import ROOT

SCHEDULE = {"element": "C1", "bar_diameter_mm": 16, "bar_count": 4, "bar_spacing_mm": 150,
            "spacing_tol_mm": 10, "diameter_tol_mm": 4, "tie_diameter_mm": 8, "hook_angle": 135, "hook_tail_factor": 10}



def acts(r):
    """The fix lines without the 'check the hooks by hand' line that photos without hooks always get."""
    from concrete_evidence.fixes import HOOKS_BY_HAND
    return [f for f in r["fixes"] if f != HOOKS_BY_HAND]

def bar_poly(x, width=16, length=600, y0=100):
    """A vertical bar outline at x (px), as a mask polygon."""
    return [[x - width / 2, y0], [x + width / 2, y0], [x + width / 2, y0 + length], [x - width / 2, y0 + length]]


def bar(tid, x, mm_per_px=1.0, width=16):
    p = bar_poly(x, width)
    xs, ys = [q[0] for q in p], [q[1] for q in p]
    return record(tid, "bar", 0.9, (min(xs), min(ys), max(xs), max(ys)), mm_per_px, p)


def hook(tid, cls="hook_135", length=100):
    p = [[500, 50], [500 + length, 50], [500 + length, 58], [500, 58]]
    return record(tid, cls, 0.8, (500, 50, 500 + length, 58), 1.0, p)


def capture(dets, mm_per_px=1.0):
    return {"mm_per_px": mm_per_px, "detections": dets}


def statuses(result, name):
    return [c["status"] for c in result["checks"] if c["check"] == name]


def test_shape_finds_length_width_and_direction():
    s = shape(bar_poly(100))
    assert s["length_px"] == pytest.approx(600) and s["width_px"] == pytest.approx(16)
    assert min(abs(s["angle_deg"] - 90), abs(s["angle_deg"] - 270)) < 1  # vertical bar


def test_cage_as_scheduled_has_no_faults():
    dets = [bar(i, 100 + 150 * i) for i in range(4)] + [hook(9)]
    r = run(capture(dets), SCHEDULE)
    assert r["faults"] == 0, summary(r)
    assert r["review"]["status"] == "pending"  # never approved without a person
    assert statuses(r, "spacing") == ["pass"] and statuses(r, "bar_count") == ["pass"]


def test_missing_bar_shows_in_count_and_spacing():
    dets = [bar(0, 100), bar(1, 250), bar(3, 550)]  # bar 2 at x=400 is missing
    r = run(capture(dets), SCHEDULE)
    assert statuses(r, "bar_count") == ["fail"]
    gaps = [c for c in r["checks"] if c["check"] == "spacing"]
    assert len(gaps) == 1 and gaps[0]["measured"] == pytest.approx(300) and gaps[0]["track_ids"] == [1, 3]
    assert "missing or shifted" in gaps[0]["detail"]


def test_shifted_bar_is_a_spacing_fault():
    dets = [bar(0, 100), bar(1, 280), bar(2, 400), bar(3, 550)]  # bar 1 is 30 mm off
    r = run(capture(dets), SCHEDULE)
    assert [c["track_ids"] for c in r["checks"] if c["status"] == "fail"] == [[0, 1], [1, 2]]


def test_wrong_bar_size():
    dets = [bar(0, 100), bar(1, 250, width=10), bar(2, 400), bar(3, 550)]
    r = run(capture(dets), SCHEDULE)
    fails = [c for c in r["checks"] if c["check"] == "bar_size" and c["status"] == "fail"]
    assert [c["track_ids"] for c in fails] == [[1]]


def test_90_degree_hook_and_short_tail():
    dets = [bar(i, 100 + 150 * i) for i in range(4)] + [hook(8, "hook_90"), hook(9, length=40)]
    r = run(capture(dets), SCHEDULE)
    assert {c["check"] for c in r["checks"] if c["status"] == "fail"} == {"hook_angle", "hook_tail"}
    tail = next(c for c in r["checks"] if c["check"] == "hook_tail")
    assert tail["expected"] == 80 and tail["track_ids"] == [9]  # 10 x 8 mm tie


def test_scale_from_bar_diameter_without_markers():
    dets = [bar(i, 100 + 75 * i, mm_per_px=None, width=8) for i in range(4)]  # 16 mm bars drawn 8 px wide
    mm, source = scale({"mm_per_px": None, "detections": dets}, SCHEDULE)
    assert source == "diameter" and mm == pytest.approx(2.0)
    r = run({"mm_per_px": None, "detections": dets}, SCHEDULE)
    assert statuses(r, "bar_size") == ["unknown"]  # can't check size with size as the scale
    assert statuses(r, "spacing") == ["pass"]  # 75 px x 2 mm/px = 150 mm


def test_nothing_to_measure():
    r = run({"detections": [{"class": "tie", "track_id": 1}]}, SCHEDULE)
    assert r["scale"]["source"] == "none" and r["checks"][0]["status"] == "unknown"


def test_example_schedule_loads_and_needs_diameter(tmp_path):
    s = load_schedule(ROOT / "live" / "schedule_example.json")
    assert s["bar_diameter_mm"] == 16 and s["hook_angle"] == 135
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps({"bar_count": 4}))
    with pytest.raises(ValueError):
        load_schedule(bad)


def test_one_shifted_bar_gives_one_fix():
    from concrete_evidence.check import run
    sched = {"element": "C1", "bar_diameter_mm": 16, "bar_count": 3, "bar_spacing_mm": 88, "spacing_tol_mm": 10}
    r = run(capture([bar(0, 100), bar(1, 223), bar(2, 276)]), sched, face="C")  # middle bar 35 mm off
    assert len([c for c in r["checks"] if c["check"] == "spacing"]) == 2
    assert acts(r) == ["Move the 2nd bar from the left of the photo 35 mm to the left, then check with a tape "
                          "(gaps 123 and 53 mm, should be 88 mm)."]
    assert r["fix_ids"][0] == [1]  # the photo marker goes on that bar


def test_a_missing_bar_is_not_read_as_shifted():
    from concrete_evidence.check import run
    sched = {"element": "C1", "bar_diameter_mm": 16, "bar_count": 4, "bar_spacing_mm": 100, "spacing_tol_mm": 10}
    r = run(capture([bar(0, 100), bar(1, 200), bar(2, 400)]), sched)  # 200 mm gap: bar missing
    assert ("Add a bar between the 2nd and 3rd bar from the left of the photo "
            "(the gap is 200 mm, the drawing has 100 mm)." in r["fixes"])


def test_small_bar_deviations_are_not_faults():
    from concrete_evidence.check import run
    sched = {"element": "C1", "bar_diameter_mm": 16, "bar_count": 3, "bar_spacing_mm": 100}  # default tolerances
    r = run(capture([bar(0, 100), bar(1, 215), bar(2, 300)]), sched)  # middle bar 15 mm off: camera noise level
    assert r["faults"] == 0
    r = run(capture([bar(0, 100), bar(1, 240), bar(2, 300)]), sched)  # 40 mm off: clearly out of place
    assert acts(r) == ["Move the 2nd bar from the left of the photo 40 mm to the left, then check with a tape "
                          "(gaps 140 and 60 mm, should be 100 mm)."]


def test_example_schedules_only_use_fields_the_schema_knows():
    root = ROOT / "live"
    known = set(json.loads((root / "schedule.schema.json").read_text())["properties"])
    for name in ("schedule_example.json", "schedule_mockup.json"):
        assert set(json.loads((root / name).read_text())) <= known, name


def test_scale_uses_the_outer_diameter_over_the_ribs_when_given():
    from concrete_evidence.check import outer_diameter
    dets = [{"class": "bar", "steel_width_px": 20.0} for _ in range(3)]
    nominal, _ = scale({"detections": [dict(d) for d in dets]}, {"bar_diameter_mm": 6})
    ribs, source = scale({"detections": dets}, {"bar_diameter_mm": 6, "bar_outer_mm": 6.5})
    assert source == "diameter"
    assert nominal == 6 / 20 and ribs == 6.5 / 20
    assert outer_diameter({"bar_diameter_mm": 12}) == 12.0


def test_a_mat_counts_top_and_bottom_mesh_bars_as_one_position():
    """Two meshes: each top bar lies 15-20 mm beside a bottom bar. A pair is one position, not an extra bar."""
    from concrete_evidence.check import run
    sched = {"element": "MS1", "kind": "mat", "bar_diameter_mm": 6, "bar_count": 5, "bar_spacing_mm": 150}
    xs = [100, 250, 400, 550, 700]
    bars = [bar(i, x, width=6) for i, x in enumerate(xs)] + [bar(10 + i, x + 18, width=6) for i, x in enumerate(xs)]
    r = run(capture(bars), sched)
    assert r["faults"] == 0, r["fixes"]
    assert not [c for c in r["checks"] if c["check"] == "lap_length"]  # meshes cross, they don't lap


def test_a_column_still_counts_bars_close_together():
    """Only a mat merges close bars: in a column two bars 18 mm apart are two bars."""
    from concrete_evidence.check import run
    sched = {"element": "C1", "bar_diameter_mm": 16, "bar_count": 3, "bar_spacing_mm": 100}
    r = run(capture([bar(0, 100), bar(1, 118), bar(2, 200), bar(3, 300)]), sched)
    assert any(c["check"] == "bar_count" and c["status"] == "fail" for c in r["checks"])


def test_a_gap_off_on_its_own_says_how_far_to_move():
    from concrete_evidence.fixes import instructions
    item = {"check": "spacing", "status": "fail", "measured": 120.0, "expected": 150, "track_ids": [4, 7],
            "between": [2, 3], "side": "left"}
    assert instructions({"checks": [item]}) == [
        "Move the 2nd and 3rd bar from the left of the photo 30 mm further apart, then check with a tape "
        "(now 120 mm, should be 150 mm)."]


def test_a_reading_too_close_to_call_asks_for_a_tape():
    from concrete_evidence.fixes import instructions
    item = {"check": "spacing", "status": "unknown", "near_limit": True, "measured": 128.0, "expected": 150,
            "track_ids": [4, 7], "between": [2, 3], "side": "top"}
    assert instructions({"checks": [item]}) == [
        "Measure between the 2nd and 3rd bar from the top of the photo with a tape: it should be 150 mm "
        "(the photo reads about 128 mm)."]


def _tilted_piece(tid, x, y0, length, tilt_deg=4.0, width=8, mm_per_px=1.0):
    """A piece of a near-vertical bar: the bar starts at (x, 0) and leans tilt_deg; this piece spans y0..y0+length."""
    import math
    dx = math.tan(math.radians(tilt_deg))
    x0, x1 = x + dx * y0, x + dx * (y0 + length)
    p = [[x0 - width / 2, y0], [x0 + width / 2, y0], [x1 + width / 2, y0 + length], [x1 - width / 2, y0 + length]]
    xs, ys = [q[0] for q in p], [q[1] for q in p]
    return record(tid, "bar", 0.6, (min(xs), min(ys), max(xs), max(ys)), mm_per_px, p)


def test_pieces_of_one_bar_are_one_position_even_in_a_tilted_photo():
    # 5 bars at 150 mm, the photo leans 4 degrees; bars 2 and 4 came back in three pieces each (thin Ø6 bars).
    # Placing pieces by their own centre read gaps of ~120-180 mm and extra bars; by their axis, all gaps are 150.
    dets = []
    for k, x in enumerate([100, 250, 400, 550, 700]):
        if k in (1, 3):
            dets += [_tilted_piece(10 * k + j, x, y0, 300) for j, y0 in enumerate((0, 420, 840))]
        else:
            dets.append(_tilted_piece(10 * k, x, 0, 1150))
    sched = {**SCHEDULE, "bar_count": 5, "bar_diameter_mm": 8, "diameter_tol_mm": 4}
    r = run(capture(dets), sched)
    assert statuses(r, "bar_count") == ["pass"]
    assert statuses(r, "spacing") == ["pass"]


def test_mat_double_mesh_joins_only_close_bars():
    # A mat at 75 mm: the top and bottom bar of one position lie 18 mm apart, so they are one position;
    # the cap (0.3 x 75 = 22.5 mm) keeps the real 75 mm gaps apart, which a plain 40 mm rule would still do,
    # but at 75 mm spacing a 30 mm offset bar must not be swallowed.
    xs = [100, 118, 175, 193, 250, 268]
    dets = [bar(i, x, width=8) for i, x in enumerate(xs)]
    sched = {**SCHEDULE, "kind": "mat", "bar_count": 3, "bar_spacing_mm": 75, "bar_diameter_mm": 8,
             "diameter_tol_mm": 4, "double_mm": 40}
    r = run(capture(dets), sched)
    assert statuses(r, "bar_count") == ["pass"]
    assert statuses(r, "spacing") == ["pass"]
    moved = [bar(i, x, width=8) for i, x in enumerate([100, 118, 205, 250, 268])]  # a bar 30 mm off its place
    r2 = run(capture(moved), sched)
    assert "fail" in statuses(r2, "spacing")


def hbar(tid, y, width=6, length=760, x0=60):
    """A horizontal bar outline at y (px): the other way of a mat."""
    p = [[x0, y - width / 2], [x0 + length, y - width / 2], [x0 + length, y + width / 2], [x0, y + width / 2]]
    xs, ys = [q[0] for q in p], [q[1] for q in p]
    return record(tid, "bar", 0.9, (min(xs), min(ys), max(xs), max(ys)), 1.0, p)


MAT = {"element": "MS1", "kind": "mat", "bar_diameter_mm": 6, "bar_count": 5, "bar_spacing_mm": 150}
XS = [100, 250, 400, 550, 700]


def mat(extra=(), move=None):
    """Frank's mat from above: two meshes, both ways, each top bar 18 mm beside its bottom bar."""
    xs = [x + (move[1] if move and i == move[0] else 0) for i, x in enumerate(XS)]
    dets = [bar(i, x, width=6) for i, x in enumerate(xs)] + [bar(10 + i, x + 18, width=6) for i, x in enumerate(xs)]
    dets += [hbar(20 + i, y - 20) for i, y in enumerate(XS)] + [hbar(30 + i, y - 2) for i, y in enumerate(XS)]
    dets += [bar(40 + k, x, width=6) for k, x in enumerate(extra)]
    return capture(dets)


def test_mat_as_built_passes_both_ways():
    r = run(mat(), MAT)
    assert r["faults"] == 0, r["fixes"]
    assert len([c for c in r["checks"] if c["check"] == "bar_count"]) == 2  # each way counted


def test_mat_extra_bar_in_a_space_says_remove_it():
    r = run(mat(extra=[325]), MAT)  # a 6th bar halfway between the 2nd and 3rd
    assert r["fixes"][0] == ("Remove the 3rd bar from the left of the photo: it is an extra bar, between two bars "
                             "that are already 150 mm apart (the drawing has 150 mm).")
    assert r["fix_ids"][0] == [40] and len(acts(r)) == 1


def test_mat_extra_bar_outside_says_remove_it():
    r = run(mat(extra=[790]), MAT)  # a 6th bar 72 mm past the last pair
    assert r["fixes"][0].startswith("Remove the 6th bar from the left of the photo: it is an extra bar")
    assert len(r["fixes"]) == 1


def test_mat_bar_out_of_place_says_how_far_to_move_it():
    r = run(mat(move=(2, 50)), MAT)  # the middle bar pair 50 mm to the right
    assert acts(r) == ["Move the 3rd bar from the left of the photo 50 mm to the left, then check with a tape "
                          "(gaps 200 and 100 mm, should be 150 mm)."]


def test_a_schedule_without_laps_gets_no_lap_lines():
    """The mock-up cage has no laps: bars side by side in the photo must not read as short laps."""
    from concrete_evidence.check import run
    sched = {"element": "C4", "bar_diameter_mm": 16, "bar_count": 2, "bar_spacing_mm": 100, "laps": False}
    r = run(capture([bar(0, 100), bar(1, 200)]), sched)
    assert not [c for c in r["checks"] if c["check"] == "lap_length"]
