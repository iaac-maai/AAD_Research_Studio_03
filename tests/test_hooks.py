"""Hook check and the three-model join, with stand-in models (no ONNX files needed)."""

import numpy as np

from concrete_evidence import hooks as hooks_mod
from concrete_evidence.hooks import HookClassifier, verdict
from concrete_evidence.infer import analyse


def square(x0, y0, side):
    return [[x0, y0], [x0 + side, y0], [x0 + side, y0 + side], [x0, y0 + side]]


class StandInClassifier(HookClassifier):
    """HookClassifier without a session: says hook_135 at 0.95 near (hx, hy), else none."""

    def __init__(self, hx, hy, cls="hook_135", **kw):
        self.names = ["hook_135", "hook_90", "none"]
        self.imgsz, self.batch_fixed, self.batch = 320, False, 8
        self.thr, self.context, self.step, self.one_per_stirrup = 0.8, 1.5, 0.6, kw.get("one_per_stirrup", True)
        self.hx, self.hy, self.cls = hx, hy, cls

    def classify(self, bgr, boxes):
        out = []
        for x, y, s in boxes:
            near = abs(x + s / 2 - self.hx) < s and abs(y + s / 2 - self.hy) < s
            p = [0.0, 0.0, 1.0]
            if near:
                p = [0.95, 0.03, 0.02] if self.cls == "hook_135" else [0.03, 0.95, 0.02]
            out.append(p)
        return np.asarray(out)


def test_crops_follow_the_outline_and_skip_thin_or_tiny_ones():
    hc = StandInClassifier(0, 0)
    boxes = hc.crops_along(square(100, 100, 200), 600, 600)
    assert boxes and all(s == int(max(48, 0.42 * 200) * 1.5) for _, _, s in boxes)
    assert hc.crops_along(square(10, 10, 20), 600, 600) == []  # too small
    assert hc.crops_along([[0, 0], [400, 0], [400, 40], [0, 40]], 600, 600) == []  # a bar, not a stirrup


def test_one_hook_per_stirrup_at_its_most_confident_spot():
    img = np.zeros((600, 600, 3), np.uint8)
    found = StandInClassifier(300, 100).check_stirrup(img, square(100, 100, 200))
    assert len(found) == 1 and found[0]["cls"] == "hook_135" and found[0]["conf"] == 0.95
    assert StandInClassifier(-999, -999).check_stirrup(img, square(100, 100, 200)) == []  # nothing sure enough


def test_cage_verdict():
    assert verdict([[{"cls": "hook_90"}], [{"cls": "hook_135"}]])["status"] == "ok"  # 135 in any view
    assert verdict([[{"cls": "hook_90"}]])["status"] == "fix"
    assert verdict([[]])["status"] == "check"


class _Arr:
    def __init__(self, a):
        self.a = np.asarray(a)

    def tolist(self):
        return self.a.tolist()

    def int(self):
        return _Arr(self.a.astype(int))

    def __len__(self):
        return len(self.a)


class StandInSeg:
    """A segmentation model that returns fixed pieces: [(class name, polygon)]."""

    names = {0: "bar", 1: "hook_135", 2: "hook_90", 3: "stirrup"}

    def __init__(self, pieces):
        self.pieces = pieces

    def predict(self, image, **_):
        ids = {v: k for k, v in self.names.items()}
        xyxy = [
            [min(p[0] for p in q), min(p[1] for p in q), max(p[0] for p in q), max(p[1] for p in q)]
            for _, q in self.pieces
        ]
        boxes = type(
            "B",
            (),
            {
                "xyxy": _Arr(xyxy),
                "cls": _Arr([ids[c] for c, _ in self.pieces]),
                "conf": _Arr([0.9] * len(self.pieces)),
                "id": None,
                "__len__": lambda s: len(xyxy),
            },
        )()
        masks = type("M", (), {"xy": [np.asarray(q, np.float32) for _, q in self.pieces]})()
        return [type("R", (), {"boxes": boxes, "masks": masks, "names": self.names})()]


def bar(x):
    return [[x - 8, 50], [x + 8, 50], [x + 8, 550], [x - 8, 550]]


def test_bars_from_the_main_model_stirrups_from_the_stirrup_model_hooks_from_the_classifier():
    img = np.zeros((600, 600, 3), np.uint8)
    main = StandInSeg(
        [("bar", bar(100)), ("bar", bar(250)), ("stirrup", square(400, 400, 50)), ("hook_90", square(5, 5, 30))]
    )
    stirrups = StandInSeg([("bar", bar(500)), ("stirrup", square(100, 100, 200))])
    out = analyse(
        img,
        {"bar_diameter_mm": 16, "hook_angle": 135},
        main,
        rename={"stirrup": "tie"},
        stirrup_model=stirrups,
        hooks=StandInClassifier(300, 100),
    )
    assert out["counts"] == {"bar": 2, "tie": 1, "hook_135": 1}
    hook = next(d for d in out["detections"] if d["class"] == "hook_135")
    tie = next(d for d in out["detections"] if d["class"] == "tie")
    assert hook["stirrup_id"] == tie["track_id"] and hook["source"] == "hook classifier"
    assert out["hooks"]["status"] == "ok"
    hook_items = [c for c in out["check"]["checks"] if c["check"] in ("hooks", "hook_angle")]
    assert hook_items and hook_items[0]["status"] == "pass" and "not measured" in hook_items[0]["detail"]


def test_a_90_degree_hook_fails_the_135_rule():
    img = np.zeros((600, 600, 3), np.uint8)
    stirrups = StandInSeg([("stirrup", square(100, 100, 200))])
    out = analyse(
        img,
        {"bar_diameter_mm": 16, "hook_angle": 135},
        StandInSeg([("bar", bar(500))]),
        rename={"stirrup": "tie"},
        stirrup_model=stirrups,
        hooks=StandInClassifier(300, 100, cls="hook_90"),
    )
    assert out["hooks"]["status"] == "fix"
    assert [c["status"] for c in out["check"]["checks"] if c["check"] == "hook_angle"] == ["fail"]


def test_one_model_still_works_as_before():
    img = np.zeros((600, 600, 3), np.uint8)
    out = analyse(img, {"bar_diameter_mm": 16}, StandInSeg([("bar", bar(100)), ("hook_135", square(300, 300, 40))]))
    assert out["counts"] == {"bar": 1, "hook_135": 1} and "hooks" not in out
    assert hooks_mod.HOOK_CLASSES == ("hook_135", "hook_90")
