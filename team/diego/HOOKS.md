# Hook check: 90° vs 135° (EC8)

Diego, 6 Dec 2026, mock-up test added 8 Dec.

## Mock-up test (8 Dec): the result to show

Photos of our own mock-up (6 mm ribbed bars, 5×5 mat and loose stirrups), stirrups found by the segmentation
model, then the hook check with one closure per stirrup:

| Photos | v4 stirrups | s1024 stirrups |
|---|---|---|
| Loose stirrups with a 135° hook (11 photos, front and ±45°) | 7 / 11 | **11 / 11** |
| Stirrups with a straight 90° lap (4 photos), flagged "fix" | 4 / 4 | **4 / 4** |
| Stirrups lying on the 5×5 mat (10 stirrups, 4 photos) | 6 / 10 | 7 / 10 |
| Non-complying stirrups approved as 135° | 0 | **0** |

- **One closure per stirrup** (new default in `hook_check.py`): a closed stirrup has one closure, so only its most
  confident hook spot is reported. Before, plain corners and laps against other bars were often reported as 90°.
- Fails on close-ups of a single corner (no whole stirrup to follow) and, on the mat, bar crossings can look like
  laps.
- Recommended setup: **bars from v4, stirrups and hooks from s1024**
  (`measure_cage.py --weights best_v4.pt --stirrup-weights best_s1024.pt --hooks hook_cls.pt`). s1024 outlines
  stirrups better but misses some bars of the mat in close top views (photo 02: 6 of 10 bars, v4: 10 of 10). EC8 asks for stirrup hooks bent to 135°. This step checks it on every stirrup found by model v4.

## How it works

1. **v4** finds the stirrup outlines (it was not changed: the v5 experiment that added hook classes to the
   segmentation model scored worse on bars and stirrups, so v4 stays).
2. **Crops along the whole outline** of each stirrup: square side = max(48, 0.42 × short side of the stirrup's
   min-area rectangle) × 1.5 for context, one crop every 0.6 × side, resized to 320 px.
3. **Hook classifier** (YOLOv8m-cls) says `none`, `hook_90` or `hook_135` per crop. A crop counts as a hook only
   at ≥ 0.8 confidence.
4. Overlapping hook crops are merged into one hook (majority vote).
5. One closure per stirrup: only the most confident hook spot of each stirrup is kept.

Code: `hook_check.py`, called from `measure_cage.py --hooks hook_cls.pt [--views left.jpg right.jpg]`.
Extra views are used for hooks only (slanted photos distort the scale, so measuring stays on the front photo).
Cage verdict: a 135° hook seen with confidence in any view → "135 deg hooks seen"; only 90° → "fix";
nothing → "check by hand".

Training data: about 2,000 crops from ROI-1555 photos, labelled and reviewed by hand in two rounds
(rule: hook = bend + tail; if one side is 135° and the other 90°, the crop is 90°, the worst wins).
Training notebook: `train_hooks_kaggle.ipynb` (5 variants on Kaggle, T4 GPU).

## Results

Crop level, 470 validation crops (m model, 1.5 context):

| Measure | Value |
|---|---|
| Says correctly whether a crop complies (135°) or not | **93 %** (test 93 %) |
| Exact class (none / 90 / 135) | 69 % (test 70 %) |
| Non-complying crops approved as 135° (the dangerous error) | **2.4 %** |
| 135° hooks found | 64 % (the rest are flagged for a manual check) |

Note: most crops are not 135°, so a model that always said "does not comply" would already get 87 % on the
"complies" measure. The useful numbers are the last two.

Whole photos (9 validation photos, 18 hooks): 15 of 18 flagged as hooks (10 with the right angle, 5 of 135°
read as 90°), 3 false-alarm spots, about 5 s per photo on CPU including v4.

| Variant | Valid complies | Test complies | Valid exact | Test exact |
|---|---|---|---|---|
| n, context 1.0 | .894 | .921 | .655 | .624 |
| n, context 1.5 | .896 | .914 | .670 | .677 |
| s, context 1.5 | .911 | .948 | .668 | .697 |
| **m, context 1.5 (chosen)** | **.934** | .930 | **.691** | .697 |
| n, context 1.5 + synthetic crops | .917 | .925 | .683 | .665 |

## Tests without retraining (6 Dec)

- **Threshold:** calling 135° from 0.2 confidence finds 76 % of 135° hooks but approves 5.8 % of non-complying
  crops. Kept the current rule (a wrong approval is the dangerous error).
- **Rotation averaging (TTA):** no gain (135° found drops from 64 % to 58 %). Not used.
- **More "no hook" corners in training:** tried before, exact class dropped to 65 %. Not used.
- **SAM 2.1 on v4 stirrup boxes:** stirrup mask mAP50 at full resolution 0.061 → 0.112 (80 test photos with
  stirrups). Better outlines, about 10 s more per photo. Not in the app yet.

## Limits (say these in the demo)

- **New scenes:** on the test photos (other sites: floor and robot-arm scenes) only 3 of 28 135° hooks are found.
  It stays on the safe side (they are flagged for review), but it does not generalise to new scenes yet. The fab-lab
  mock-up is the real test; if needed, a short fine-tune on 30–50 mock-up photos.
- Tie-wire knots are not checked.

## For the app (Akshat)

`hook_cls_m.onnx` (63 MB, shared outside the repo): input `images` 1×3×320×320, RGB, 0–1, plain resize of a
square crop; output 1×3 probabilities in the order **hook_135, hook_90, none**. Same answers as the .pt on 20 of 20
test crops. Crop rule as above (or call `hook_check.py` on the server).

Next: `train_kaggle_seg1024.ipynb` trains v4 at 1024 px and a bigger model (s) to improve the stirrup outlines.
