"""Temporary: peak memory after each step on Linux."""
import resource, sys
import cv2, numpy as np
sys.path.insert(0, "02_model_server")
def mx(tag):
    with open("/proc/self/status") as f:
        rss = next(int(ln.split()[1]) / 1024 for ln in f if ln.startswith("VmRSS"))
    print(f"{tag:28s} peak {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024:6.0f}  now {rss:6.0f}", flush=True)
mx("python + numpy + cv2")
import onnxruntime  # noqa
mx("+ onnxruntime")
import gradio  # noqa
mx("+ gradio")
import app  # noqa
mx("+ app (models lazy)")
img = np.full((1200, 1600, 3), 150, np.uint8)
for x in range(200, 1500, 150):
    cv2.line(img, (x, 50), (x, 1150), (60, 70, 80), 14)
for y in range(150, 1100, 90):
    cv2.line(img, (100, y), (1500, y), (50, 60, 70), 6)
app.MODEL.predict(img, conf=0.25, max_det=500, retina_masks=True, verbose=False)
mx("bars predict (freed)")
from concrete_evidence.onnx_seg import OnnxSeg, session_options  # noqa
import onnxruntime as ort  # noqa
s = ort.InferenceSession(app.STIRRUP_MODEL._factory.__closure__[0].cell_contents if False else
                         str(next(__import__("pathlib").Path("/tmp").glob("x"))) if False else
                         app.download("best_s1024.onnx"), session_options(), providers=["CPUExecutionProvider"])
mx("stirrup session created")
x = np.random.rand(1, 3, 1024, 1024).astype(np.float32)
outs = s.run(None, {s.get_inputs()[0].name: x})
mx("stirrup raw run")
print([o.shape for o in outs])
del s, outs
from concrete_evidence.lazy import trim  # noqa
trim()
mx("freed + trim")
app.run(img, app.EXAMPLE_SCHEDULE, "end", "B")
mx("full app.run")
