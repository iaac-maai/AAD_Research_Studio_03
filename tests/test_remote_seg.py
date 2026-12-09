"""The stirrup server and RemoteSeg give back exactly what the model found, over real HTTP."""

import sys
import threading
from http.server import HTTPServer
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "02_model_server"))

from concrete_evidence.onnx_seg import Result  # noqa: E402
from concrete_evidence.remote_seg import RemoteSeg, from_json, to_json  # noqa: E402


class FakeModel:
    def __init__(self):
        self.seen = None

    def predict(self, img, conf=0.25, iou=0.5, max_det=500):
        self.seen = (img.shape, conf, max_det)
        poly = np.float32([[10, 10], [50, 10], [50, 20]])
        return [Result(np.float32([[10, 10, 50, 20]]), np.float32([0.8]), np.int64([1]), [poly],
                       {0: "bar", 1: "stirrup"}, img.shape[:2])]


def test_json_round_trip_keeps_everything():
    res = FakeModel().predict(np.zeros((40, 60, 3), np.uint8))[0]
    back = from_json(to_json(res))
    assert back.boxes.xyxy.tolist() == res.boxes.xyxy.tolist()
    assert back.boxes.cls.int().tolist() == [1]
    assert back.names == {0: "bar", 1: "stirrup"} and back.orig_shape == (40, 60)
    assert np.allclose(back.masks.xy[0], res.masks.xy[0])


def test_no_detections_round_trip():
    empty = Result(np.zeros((0, 4), np.float32), np.zeros(0), np.zeros(0, np.int64), [], {0: "bar"}, (5, 5))
    back = from_json(to_json(empty))
    assert len(back.boxes) == 0 and back.masks is None


def test_remote_predict_over_http():
    from stirrup_server import make_handler

    model = FakeModel()
    srv = HTTPServer(("127.0.0.1", 0), make_handler(model))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        remote = RemoteSeg(f"http://127.0.0.1:{srv.server_port}", timeout=10, tries=1)
        img = np.random.default_rng(0).integers(0, 255, (120, 160, 3), np.uint8)
        res = remote.predict(img, conf=0.3, max_det=50, retina_masks=True, verbose=False)[0]
        assert model.seen == ((120, 160, 3), 0.3, 50)  # the photo arrived whole, settings passed on
        assert res.boxes.conf.tolist() == [np.float32(0.8)]
        assert res.names[1] == "stirrup"
    finally:
        srv.shutdown()
