"""Temporary: peak memory of the model server on Linux, like Render. Synthetic photo, no data in git."""
import json, os, resource, sys, time
import cv2, numpy as np
sys.path.insert(0, "02_model_server")
img = np.full((1200, 1600, 3), 150, np.uint8)
for x in range(200, 1500, 150):
    cv2.line(img, (x, 50), (x, 1150), (60, 70, 80), 14)
for y in range(150, 1100, 90):
    cv2.line(img, (100, y), (1500, y), (50, 60, 70), 6)
t = time.time()
import app  # noqa: E402  loads gradio and the models, like the server
loaded = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
for _ in range(3):
    out = app.run(img, app.EXAMPLE_SCHEDULE, "end", "B")
with open("/proc/self/status") as f:
    rss = next(int(ln.split()[1]) / 1024 for ln in f if ln.startswith("VmRSS"))
print(json.dumps({"setup": os.environ.get("SETUP"), "loaded_mb": round(loaded), "peak_mb":
      round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024), "rss_after_mb": round(rss),
      "s": round(time.time() - t, 1), "counts": out.get("counts")}))
