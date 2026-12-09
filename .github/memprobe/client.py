"""Temporary: send the synthetic photo to the stirrup server 3 times."""
import sys
import cv2
import numpy as np
sys.path.insert(0, ".")
from concrete_evidence.remote_seg import RemoteSeg
img = np.full((1200, 1600, 3), 150, np.uint8)
for x in range(200, 1500, 150):
    cv2.line(img, (x, 50), (x, 1150), (60, 70, 80), 14)
for y in range(150, 1100, 90):
    cv2.line(img, (100, y), (1500, y), (50, 60, 70), 6)
r = RemoteSeg("http://127.0.0.1:7861", timeout=120, tries=1)
for _ in range(3):
    print(len(r.predict(img)[0].boxes), "found")
