"""Synthetic Ø6 mats seen from above, with exact bar outlines (YOLO-seg, class 0 = bar).

Built for the failure in the 14 Dec phone test: thin Ø6 bars on a double mesh, photographed from above
at a slight angle, came back from the bar model in pieces. Each image here is one or two meshes of thin
bars (default Ø6 at 150 mm, like Frank's mat and our mock-up), the top mesh offset 10-25 mm beside the
bottom one, on a white table, a concrete floor or plywood, with a soft contact shadow. The camera looks
down from 0.45-1.6 m, tilted 0-30 degrees. Some mats have a bar missing or shifted, so the model also
sees irregular meshes. Every bar is one instance; the parts hidden under crossing bars are bridged, so a
bar is one polygon from end to end (that is what we want the model to learn: one bar, not pieces).

    PYOPENGL_PLATFORM=egl python make_mats.py --n 200 --out mats_out --seed 11
"""
from __future__ import annotations

import argparse
import math
import os
import sys
from pathlib import Path

os.environ.setdefault("PYOPENGL_PLATFORM", "egl")
import cv2
import numpy as np
import pyrender

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ce_boxes import mask_to_polygon, yolo_line  # noqa: E402
from make_cages import bridge, look_at, noise, tube  # noqa: E402

W, H = 1280, 960
STEEL = [(0.32, 0.30, 0.29), (0.40, 0.36, 0.33), (0.45, 0.33, 0.25), (0.27, 0.27, 0.28)]  # grey, worn, rusty


def build_mat(rng):
    """Bars of one or two meshes as (name, mesh, colour). Units: metres, y up, mat on y = 0."""
    d = float(rng.choice([0.006, 0.006, 0.006, 0.008]))  # mostly Ø6, some Ø8
    r = d / 2
    sp = float(rng.choice([0.10, 0.15, 0.15, 0.15, 0.20]))
    nx, nz = int(rng.integers(4, 8)), int(rng.integers(4, 8))
    over = rng.uniform(0.03, 0.06)  # bar ends past the last crossing
    lx, lz = (nz - 1) * sp + 2 * over, (nx - 1) * sp + 2 * over
    meshes = 2 if rng.random() < 0.75 else 1
    shift = rng.uniform(0.010, 0.025) * rng.choice([-1, 1])  # top mesh beside the bottom one, seen from above
    lift = rng.choice([2 * d, rng.uniform(0.02, 0.06)])  # stacked straight on, or on chairs
    col = STEEL[int(rng.integers(len(STEEL)))]
    out = []
    for m in range(meshes):
        y0 = m * (2 * d + lift) + r
        dx = dz = shift * m
        xs = [-(nx - 1) * sp / 2 + i * sp + dx for i in range(nx)]
        zs = [-(nz - 1) * sp / 2 + j * sp + dz for j in range(nz)]
        if rng.random() < 0.15:  # a missing bar
            xs.pop(int(rng.integers(len(xs))))
        if rng.random() < 0.15:  # a shifted bar
            k = int(rng.integers(len(zs)))
            zs[k] += rng.uniform(0.03, 0.06) * rng.choice([-1, 1])
        for x in xs:  # bars along z, lower layer of this mesh
            wob = rng.uniform(-0.004, 0.004)
            pts = [[x, y0, -lz / 2], [x + wob, y0, 0], [x, y0, lz / 2]]
            c = np.clip(np.array(col) * rng.uniform(0.9, 1.1), 0, 1)
            out.append(("bar", tube(pts, r, 12), tuple(c)))
        for z in zs:  # bars along x, upper layer of this mesh
            wob = rng.uniform(-0.004, 0.004)
            pts = [[-lx / 2, y0 + d, z], [0, y0 + d, z + wob], [lx / 2, y0 + d, z]]
            c = np.clip(np.array(col) * rng.uniform(0.9, 1.1), 0, 1)
            out.append(("bar", tube(pts, r, 12), tuple(c)))
    return out, max(lx, lz)


def surface(rng):
    """What the mat lies on, as seen from above."""
    kind = rng.choice(["white_table", "concrete", "plywood", "tiles"], p=[.35, .3, .2, .15])
    if kind == "white_table":
        g = rng.uniform(0.86, 0.97)
        img = np.ones((H, W, 3), np.float32) * np.array([g, g, g * rng.uniform(0.97, 1.0)])
        img *= (0.96 + 0.04 * noise(rng, H, W, 200))[..., None]
    elif kind == "concrete":
        g = 0.55 + 0.15 * noise(rng, H, W, 80) + 0.07 * noise(rng, H, W, 5)
        img = np.dstack([g * rng.uniform(.95, 1.05), g, g * rng.uniform(.9, 1.0)])
    elif kind == "plywood":
        base = np.array(rng.choice([[0.78, 0.62, 0.42], [0.86, 0.74, 0.52], [0.66, 0.52, 0.36]]))
        grain = 0.9 + 0.1 * cv2.resize(rng.random((H // 2, 3)).astype(np.float32), (W, H))
        img = np.ones((H, W, 3), np.float32) * base * grain[..., None]
    else:
        g = rng.uniform(0.7, 0.9)
        img = np.ones((H, W, 3), np.float32) * g
        s = int(rng.integers(120, 260))
        for x in range(0, W, s):
            img[:, x:x + 2] *= 0.8
        for y in range(0, H, s):
            img[y:y + 2] *= 0.8
    return np.clip(img, 0, 1)


def render_one(rng, renderer):
    inst, size = build_mat(rng)
    scene = pyrender.Scene(bg_color=[0, 0, 0, 0], ambient_light=rng.uniform(0.3, 0.55, 3))
    nodes = []
    for _cls, mesh, col in inst:
        mat = pyrender.MetallicRoughnessMaterial(baseColorFactor=[*col, 1.0], metallicFactor=rng.uniform(0.3, 0.7),
                                                 roughnessFactor=rng.uniform(0.45, 0.85))
        nodes.append(scene.add(pyrender.Mesh.from_trimesh(mesh, material=mat, smooth=False)))
    # camera: from above, 0-30 degrees off vertical, the whole mat or a close part of it
    target = np.array([rng.uniform(-0.15, 0.15) * size, 0.0, rng.uniform(-0.15, 0.15) * size])
    dist = rng.uniform(0.45, 1.6) * max(0.6, size / 0.75)
    tilt, az = math.radians(rng.uniform(0, 30)), rng.uniform(0, 2 * math.pi)
    eye = target + dist * np.array([math.sin(tilt) * math.cos(az), math.cos(tilt), math.sin(tilt) * math.sin(az)])
    pose = look_at(eye, target)
    if tilt < math.radians(5):  # straight down: look_at's 'up' is degenerate, roll the camera instead
        roll = rng.uniform(0, 2 * math.pi)
        R = np.array([[math.cos(roll), 0, -math.sin(roll)], [0, 1, 0], [math.sin(roll), 0, math.cos(roll)]])
        f = np.array([0, -1.0, 0])
        rr = R @ np.array([1.0, 0, 0])
        u = np.cross(rr, f)
        pose = np.eye(4)
        pose[:3, 0], pose[:3, 1], pose[:3, 2], pose[:3, 3] = rr, u, -f, eye
    scene.add(pyrender.PerspectiveCamera(yfov=math.radians(rng.uniform(55, 70)), aspectRatio=W / H), pose=pose)
    sun = look_at(target + np.array([rng.uniform(-1, 1), rng.uniform(1.5, 3), rng.uniform(-1, 1)]), target)
    scene.add(pyrender.DirectionalLight(color=[1.0, rng.uniform(.92, 1), rng.uniform(.85, 1)],
                                        intensity=rng.uniform(2.5, 5)), pose=sun)
    color, depth = renderer.render(scene, flags=pyrender.RenderFlags.RGBA)
    labels = []
    for nd in nodes:
        nd.mesh.is_visible = False
    for (cls, _, _), nd in zip(inst, nodes, strict=True):
        nd.mesh.is_visible = True
        d = renderer.render(scene, flags=pyrender.RenderFlags.DEPTH_ONLY)
        nd.mesh.is_visible = False
        vis = (d > 0) & (np.abs(d - depth) < 1e-3)
        if vis.sum() < 40:
            continue
        labels.append((cls, vis.astype(np.uint8)))
    for nd in nodes:
        nd.mesh.is_visible = True
    # compose: surface, a soft contact shadow, the steel, light changes and phone noise
    bg = surface(rng)
    a = color[..., 3].astype(np.float32) / 255.0
    off = rng.integers(2, 9, 2) * rng.choice([-1, 1], 2)
    sh = np.roll(a, (int(off[0]), int(off[1])), axis=(0, 1))
    sh = cv2.GaussianBlur(sh, (0, 0), rng.uniform(1.5, 4.0)) * rng.uniform(0.25, 0.55)
    bg = bg * (1 - sh[..., None])
    img = color[..., :3].astype(np.float32) / 255.0 * a[..., None] + bg * (1 - a[..., None])
    grad = np.linspace(rng.uniform(0.85, 1.0), rng.uniform(0.9, 1.1), W, dtype=np.float32)[None, :, None]
    img = np.clip(img * grad * rng.uniform(0.8, 1.15) + rng.normal(0, rng.uniform(0.004, 0.02), img.shape), 0, 1)
    if rng.random() < 0.4:
        img = cv2.GaussianBlur(img, (0, 0), rng.uniform(0.5, 1.3))
    return (img[..., ::-1] * 255).astype(np.uint8), labels


def to_lines(labels):
    lines = []
    for _cls, m in labels:
        poly = mask_to_polygon(bridge(m), min_area=30, eps=1.0)
        if poly is None or len(poly) < 4:
            continue
        lines.append(yolo_line(0, poly, W, H))
    return lines


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=200)
    ap.add_argument("--out", default="mats_out")
    ap.add_argument("--seed", type=int, default=11)
    a = ap.parse_args()
    out = Path(a.out)
    (out / "images").mkdir(parents=True, exist_ok=True)
    (out / "labels").mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(a.seed)
    renderer = pyrender.OffscreenRenderer(W, H)
    done = 0
    while done < a.n:
        img, labels = render_one(rng, renderer)
        lines = to_lines(labels)
        if len(lines) < 3:
            continue
        name = f"mat_{a.seed}_{done:04d}"
        cv2.imwrite(str(out / "images" / f"{name}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 90])
        (out / "labels" / f"{name}.txt").write_text("\n".join(lines) + "\n")
        done += 1
        if done % 20 == 0:
            print(done, flush=True)
    renderer.delete()


if __name__ == "__main__":
    main()
