"""Reference drawing of column cage C4 as built (Dec 2026): 4 corner Ø6 bars, 4 stirrups Ø6 at about 120 c/c
(rebuilt 14 Dec, wider so each stirrup reads whole in a photo), 135° hooks.
Values in blue come from the tape photos only (±5 mm): confirm them. Run with the concrete-evidence-2 venv
(matplotlib). Writes CAGE_C4_as_built.pdf / .png."""
import math
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Circle, Rectangle

HERE = os.path.dirname(os.path.abspath(__file__))
INK, GREY, RED, BLUE = "#111111", "#8a8a85", "#c8321f", "#1f4fb5"
FS, FSS = 7.5, 6.3

# ---- the as-built values (mm)
PHI = 6
C = 222                 # corner bars centre to centre (tape: 0 to 22.5 cm)
OUT = C + 3 * PHI       # stirrup outside: 240
BAR_L = 500             # corner bars
N, PITCH = 4, 120       # stirrups (tape photos, rebuilt cage: about 90, 210, 330, 450 above the table, ±15: TBC)
Z0 = 90                 # first stirrup above the bar end (TBC)
LEVELS = [Z0 + i * PITCH for i in range(N)]
TAIL = 60               # hook tail after the bend (tape: 60 to 70)
R_IN = 2 * PHI          # mandrel 4Ø
CUT = round(4 * (OUT - PHI) + 2 * TAIL + 2 * (math.radians(135) * (R_IN + PHI / 2) - 2 * (R_IN + PHI / 2)) / 1)

fig = plt.figure(figsize=(16.54, 11.69))
ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, 420); ax.set_ylim(0, 297); ax.axis("off"); ax.set_aspect("equal")
line = lambda pts, lw=1.0, c=INK, ls="-": ax.plot([p[0] for p in pts], [p[1] for p in pts], color=c, lw=lw, ls=ls,
                                                  solid_capstyle="round")
text = lambda x, y, s, fs=FS, c=INK, ha="left", w="normal", va="baseline": ax.text(x, y, s, fontsize=fs, color=c, ha=ha,
                                                                                    fontweight=w, va=va)
title = lambda x, y, s: text(x, y, s, 10, w="bold")


def dim(p, q, off, label, vertical=False, c=INK):
    if vertical:
        x = p[0] + off; line([(x, p[1]), (x, q[1])], 0.5, c); [line([(x - 1, y - 1), (x + 1, y + 1)], 0.6, c) for y in (p[1], q[1])]
        line([p, (x, p[1])], 0.3, GREY); line([q, (x, q[1])], 0.3, GREY)
        text(x + (1.5 if off > 0 else -1.5), (p[1] + q[1]) / 2, label, FSS, c, "left" if off > 0 else "right", va="center")
    else:
        y = p[1] + off; line([(p[0], y), (q[0], y)], 0.5, c); [line([(x - 1, y - 1), (x + 1, y + 1)], 0.6, c) for x in (p[0], q[0])]
        line([p, (p[0], y)], 0.3, GREY); line([q, (q[0], y)], 0.3, GREY)
        text((p[0] + q[0]) / 2, y + (1.2 if off > 0 else -3.4), label, FSS, c, "center")


# frame, the big label for the app's drawing reader, title block
ax.add_patch(Rectangle((8, 8), 404, 281, fill=False, lw=1.2))
ax.add_patch(Rectangle((14, 255), 392, 26, fill=False, lw=1.4))
text(18, 270, "COLUMN C4", 13, w="bold")
text(68, 270, f"4 Ø6 corner bars · stirrups cØ6 @ {PITCH} · 135° hooks", 13, w="bold")
text(18, 260, f"Column {OUT} × {OUT} outside the stirrups · 2 bars per face · bars {C} c/c · {N} stirrups · "
              f"hook tails {TAIL} (10Ø) · cover 30 when cast", 7.5)
ax.add_patch(Rectangle((292, 8), 120, 30, fill=False, lw=0.8))
text(295, 31, "COLUMN CAGE C4 · AS BUILT", 10, w="bold")
text(295, 25, "Concrete Evidence mock-up · reference drawing for the app", FSS)
text(295, 19, "Built Dec 2026 · all bars Ø6 · tied with wire, no welding", FSS)
text(295, 13, "Sheet 1/1 · Rev B (4 stirrups @ 120, was 6 @ 40) · 14/12/2026 · mm", FSS)

# ---- ELEVATION 1:2.5 (one face, as the app sees it)
k, ox, oy = 0.29, 95, 90
E = lambda x, z: (ox + x * k, oy + z * k)
title(14, 246, "ELEVATION 1:3.5 (face A, square-on)")
for x in (-C / 2, C / 2):
    line([E(x, 0), E(x, BAR_L)], 1.6)
for z in LEVELS:
    line([E(-OUT / 2, z), E(OUT / 2, z)], 1.2)
dim(E(-C / 2, BAR_L), E(C / 2, BAR_L), 6, f"{C}")
dim(E(C / 2, 0), E(C / 2, BAR_L), 30, f"{BAR_L}", vertical=True)
dim(E(-OUT / 2, LEVELS[0]), E(-OUT / 2, LEVELS[-1]), -10, f"{N - 1} × {PITCH} = {(N - 1) * PITCH}", vertical=True, c=BLUE)
dim(E(-OUT / 2, 0), E(-OUT / 2, LEVELS[0]), -10, f"{Z0} TBC", vertical=True, c=BLUE)
text(14, 88, "Stirrups square to the bars and evenly spaced. Photograph one face square-on, upright, against a plain wall:", FSS)
text(14, 84, "the app counts 2 bars per face and reads each hook; a cage lying on the table shows both faces at once.", FSS)

# ---- SECTION A-A 1:2 with the 135° hooks
k2, sx, sy = 0.33, 255, 200
S = lambda x, y: (sx + x * k2, sy + y * k2)
title(185, 246, "SECTION A-A 1:3 (stirrup with its 135° hook)")
h = (OUT - PHI) / 2
line([S(-h, h), S(-h, -h), S(h, -h), S(h, h), S(-h + 4, h)], 1.6)
for x in (-C / 2, C / 2):
    for y in (-C / 2, C / 2):
        ax.add_patch(Circle(S(x, y), PHI / 2 * k2 * 1.6, color=INK))
# the two hooks wrap the top-left corner bar and run 45° into the core
for a, b in [((-h, h), (-h + TAIL * 0.707, h - TAIL * 0.707)), ((-h + 6, h - 2), (-h + 6 + TAIL * 0.707, h - 2 - TAIL * 0.707))]:
    line([S(*a), S(*b)], 1.6, RED)
dim(S(-h, -h), S(h, -h), -8, f"{OUT} outside")
text(*S(-h + 18, h - 70), f"tails {TAIL} into the core, 45°", FSS, RED)

# ---- HOOK DETAIL 1:1
title(185, 145, "HOOK DETAIL 1:1: good (left) and the demo fault (right)")
hx, hy = 215, 105
ax.add_patch(Circle((hx, hy), PHI / 2, color=INK))
r = R_IN + PHI / 2
arc = [(hx + r * math.cos(math.radians(t)), hy + r * math.sin(math.radians(t))) for t in range(180, -46, -5)]
end = arc[-1]
tail = (end[0] - TAIL * math.cos(math.radians(45)) * 0.5, end[1] - TAIL * math.sin(math.radians(45)) * 0.5)
line([(hx - r, hy + 30)] + arc + [tail], 2.2, RED)
text(hx + 18, hy + 12, f"135°, mandrel 4Ø = {2 * R_IN}, tail ≥ 10Ø = 60", FSS, RED)
text(hx + 18, hy + 6, f"(measured about {TAIL}–70, TBC)", FSS, BLUE)
bx = 330
ax.add_patch(Circle((bx, hy), PHI / 2, color=INK))
line([(bx - r, hy + 30), (bx - r, hy - 2), (bx - r + 4, hy - 22)], 2.2, INK)   # runs past the bar: no U round it
text(bx - 12, hy - 30, f"DEMO FAULT: stirrup {N} (the last one)", FSS, w="bold")
text(bx - 12, hy - 35, "hook not bent round the corner bar (no U):", FSS)
text(bx - 12, hy - 40, "the app must say: check the hook of the last stirrup.", FSS)

# ---- BAR BENDING SCHEDULE
title(14, 80, "BAR BENDING SCHEDULE (ISO 4066)")
rows = [("Mark", "Ø", "No.", "Cut L", "Shape", "Where"),
        ("20", "6", "4", f"{BAR_L}", "straight", "corner bars, 222 c/c"),
        ("21", "6", f"{N}", f"~{CUT}", f"closed {OUT}×{OUT}, two 135° hooks", f"@ {PITCH} from z = {Z0} (TBC); no. {N}: hook not bent (demo)")]
for i, row in enumerate(rows):
    for x, cell in zip((14, 26, 34, 44, 58, 112), row):
        text(x, 72 - i * 7, cell, FSS, w="bold" if i == 0 else "normal")
line([(14, 70), (180, 70)], 0.4)
text(14, 46, "For the app: Column C4, 4 bars Ø6 (2 per face), 4 stirrups Ø6 @ 120, 135° hooks. Spacing chosen for clear photos: EC8 DCM would ask ≤ 48.", FSS)
text(14, 41, "Blue = read from the tape photos (±5 mm): confirm with a tape.", FSS, BLUE)

for ext in ("pdf", "png"):
    fig.savefig(os.path.join(HERE, f"CAGE_C4_as_built.{ext}"), dpi=200 if ext == "png" else None)
print("wrote CAGE_C4_as_built")
