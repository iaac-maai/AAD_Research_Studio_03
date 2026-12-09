<h1 align="center">Concrete Evidence · the models</h1>

<p align="center">
Three models that find the steel in a phone photo of a cage and read its hooks<br>
Diego Alpízar (data and models) · with Akshat Dayal (app) and Akanksha (Eurocode rules)<br>
IAAC MaAI · AAD Research Studio 03 · 2026–27
</p>

<p align="center">
<a href="RESULTS.md"><img alt="Bars: YOLOv8n-seg at 640 px" src="https://img.shields.io/badge/bars-YOLOv8n--seg_640-3a6fd8?style=flat-square"></a>
<a href="RESULTS.md"><img alt="Stirrups: YOLOv8s-seg at 1024 px" src="https://img.shields.io/badge/stirrups-YOLOv8s--seg_1024-f08c00?style=flat-square"></a>
<a href="HOOKS.md"><img alt="Hooks: YOLOv8m-cls on 320 px crops" src="https://img.shields.io/badge/hooks-YOLOv8m--cls_320-2f9e44?style=flat-square"></a>
<a href="https://huggingface.co/iaac-maai/concrete-evidence-rebar"><img alt="Models on Hugging Face as ONNX" src="https://img.shields.io/badge/models-Hugging_Face_·_ONNX-111111?style=flat-square&logo=huggingface&logoColor=white"></a>
<a href="DATASET_CHECKS.md"><img alt="Data: 2,760 outlined photos" src="https://img.shields.io/badge/data-2,760_outlined_photos-111111?style=flat-square"></a>
<a href="train_kaggle_seg1024.ipynb"><img alt="Trained on Kaggle T4 GPUs" src="https://img.shields.io/badge/trained_on-Kaggle_T4-111111?style=flat-square&logo=kaggle&logoColor=white"></a>
</p>

A column cage is checked by eye before the pour, and the faults that matter most are easy to miss: a stirrup
closed with a 90° hook where Eurocode 8 asks for 135°, or bars further apart than the schedule says. This folder
holds the part of Concrete Evidence that looks at the photo. One phone photo goes to two segmentation models at
the same time: **v4** outlines every straight bar, **s1024** outlines every stirrup with its hook tails. A third
model, the **hook classifier**, walks each stirrup in square crops and says *135°, 90° or no hook*. Plain code
then joins their answers, measures the spacing and gives a verdict per stirrup. The app shows it; a person
confirms it.

<p align="center"><b>Two models find the steel, a third reads the hooks, rules decide, a person confirms.</b></p>

**[Models on Hugging Face](https://huggingface.co/iaac-maai/concrete-evidence-rebar)** ·
[results](RESULTS.md) · [hook check](HOOKS.md) · [how it works](#how-it-works) · [run it](#run-it) ·
[where we are](#where-we-are-8-dec-2026)

## The problem

- **Hooks.** Stirrups in columns must close with 135° hooks (EC8) so they hold the bars when the concrete cracks
  in an earthquake. A 90° hook looks almost the same in a photo and is the classic fault.
- **Spacing.** Bars and stirrups further apart than the schedule weaken the column; nobody re-measures every gap.
- **No site.** We had no site access, so every training photo had to be open data, a dataset we got permission
  for, a synthetic render or our own fab-lab mock-up (6 mm ribbed bars).

## How it works

```mermaid
flowchart LR
  P[/"Phone photo<br>front, close"/] --> V4["Model 1 · v4<br>YOLOv8n-seg, 640 px"]
  P --> S["Model 2 · s1024<br>YOLOv8s-seg, 1024 px"]
  V4 -->|bars only| J{{"Join 1<br>filter + add lists"}}
  S -->|stirrups only| J
  S -->|each stirrup outline| C["Square crops<br>along the outline"]
  C --> H["Model 3 · hook classifier<br>YOLOv8m-cls, 320 px"]
  H --> R["Vote + one closure<br>per stirrup"]
  J --> B{{"Join 2<br>pieces → whole bars"}}
  B --> M["Measure<br>spacing px → mm"]
  R --> M
  M --> O[["JSON + checked image<br>status ok / fix / check"]]
  O --> A(["Akshat's app<br>a person confirms"])
  classDef m1 fill:#e6eefc,stroke:#3a6fd8,color:#0c2d6b
  classDef m2 fill:#fff1dc,stroke:#f08c00,color:#5c3500
  classDef m3 fill:#e6f5e9,stroke:#2f9e44,color:#14431f
  class V4 m1
  class S m2
  class H,R m3
```

### What each model does

| | Model | Reads | Returns | Used for |
|---|---|---|---|---|
| 1 | **v4** · YOLOv8n-seg, 3.4 M parameters | the whole photo at 640 px | an outline and a label (`bar`, `stirrup`) per object | **bars**: count, direction, spacing |
| 2 | **s1024** · YOLOv8s-seg, 11.8 M parameters | the whole photo at 1024 px | the same, with finer outlines | **stirrups**, hook tails included |
| 3 | **hook classifier** · YOLOv8m-cls | 320 px square crops along a stirrup | 3 probabilities: `hook_135`, `hook_90`, `none` | **hooks** |

Models 1 and 2 run side by side on the same photo. Model 3 runs after model 2, because it only looks where model 2
found a stirrup. Both segmentation models can find bars *and* stirrups; we keep from each what it does best.

### When they meet: two joins, no blending

Nothing is averaged and no pixels are mixed (`measure_cage.py`):

1. **Join 1, lists.** Each segmentation model returns a list of `(label, outline)` in the pixels of the original
   photo. v4's stirrups and s1024's bars are dropped and the two lists are added. On mock-up photo 12: v4 found
   10 bars + 2 stirrups, s1024 8 bars + 1 stirrup; the joined list is **10 bars + 1 stirrup**.
2. **Join 2, pieces.** A bar hidden in the middle comes out in two pieces. Each piece gets a fitted line, pieces are
   grouped by direction, and pieces whose lines cross a reference line through the centre at the same point
   become one bar.
3. **Measure.** Bars of one direction are sorted by that crossing; a spacing is the distance between neighbours,
   converted with *mm = px × bar diameter ÷ bar width in px*.
4. **Hooks** are stored inside the stirrup they belong to; the cage verdict is `ok` (a 135° hook seen with
   confidence, in any view), `fix` (only 90°) or `check` (nothing seen with confidence).

### The hook check

```mermaid
flowchart LR
  O["Stirrup outline<br>from s1024"] --> Q["Square crops<br>side = max(48, 0.42 × short side) × 1.5<br>one every 0.6 × side"]
  Q --> K["Classifier<br>135° / 90° / none"]
  K --> T{"≥ 0.8 ?"}
  T -->|no| N["no hook"]
  T -->|yes| G["Overlapping crops vote"]
  G --> X["Keep the most confident<br>hook of the stirrup"]
```

A closed stirrup has one closure, so only its most confident hook spot is reported; plain corners and laps against
other bars are often read as 90° at lower confidence. The threshold stays at 0.8 because the dangerous error is
approving a hook that does not comply: a missed 135° hook goes to a manual check instead.

## Where AI is used

| Step | AI? | What decides |
|---|---|---|
| Finding bars and their outlines | yes | v4 |
| Finding stirrups and their outlines | yes | s1024 |
| Saying whether a crop holds a 135° or 90° hook | yes | hook classifier |
| Joining lists, joining pieces, fitting axis lines | no | geometry in `measure_cage.py` |
| Spacing in mm, pass or fail against the schedule | no | rules and tolerance |
| Hook verdict per cage (ok / fix / check) | no | rules in `hook_check.py` |
| Approving the cage | no | a person, in the app |

## Data

Roboflow dataset version 3, 2,760 photos with every bar and stirrup outlined:

| Source | Train | Valid | Test | Licence |
|---|---|---|---|---|
| Roboflow Universe real photos (rebar-seg, SiteVision) | 585 | 89 | 63 | CC BY 4.0 |
| ROI-1555 site photos | 1,133 | 126 | 290 | used with the authors' permission, research only |
| Web photos (Wikimedia Commons, Flickr) | 0 | 0 | 54 | CC0 / CC BY / CC BY-SA, credited in [`sources.csv`](sources.csv) |
| Synthetic cages (300) + mock-up renders (120) | 420 | 0 | 0 | ours ([`synthetic/`](synthetic/), [`SYNTHETIC.md`](SYNTHETIC.md)) |

- Pieces of one bar in ROI-1555 merged into whole objects ([`roi1555_to_yolo.py`](roi1555_to_yolo.py),
  [`ROI1555.md`](ROI1555.md)); stirrups labelled as `bar` in public sets relabelled by shape
  ([`fix_bent_bars.py`](fix_bent_bars.py)); test photos corrected by hand. Details in
  [`DATASET_CHECKS.md`](DATASET_CHECKS.md), [`LABELLING.md`](LABELLING.md) and [`explainers/`](explainers/README.md).
- Hook crops: about 2,000 crops of corners and hooks from those photos, reviewed by hand in two rounds. Rule: a hook
  is a bend plus its tail; if one side is 135° and the other 90°, the crop is 90° (the worst wins).
- No photos, datasets or weights in this repo. Weights live on Hugging Face; photos in Roboflow and the team Drive.

## Training

| Model | Start | Data | Where | Notebook |
|---|---|---|---|---|
| v4 | fine-tuned from v2, 60 epochs, best epoch 50 | dataset version 3 | Kaggle, T4 | settings in [`RESULTS.md`](RESULTS.md) |
| s1024 | COCO-pretrained YOLOv8s-seg, imgsz 1024 | dataset version 3 | Kaggle, T4 | [`train_kaggle_seg1024.ipynb`](train_kaggle_seg1024.ipynb) |
| hook classifier | 5 variants (n / s / m, context 1.0 / 1.5, ± synthetic crops); m with 1.5 context won | hook crops | Kaggle, T4 | [`train_hooks_kaggle.ipynb`](train_hooks_kaggle.ipynb) |

v5, a segmentation model with hook classes of its own, was tried and dropped: it got worse on bars and stirrups.

## Where we are (8 Dec 2026)

**Test photos (407), mask mAP50:**

| | v4 | s1024 |
|---|---|---|
| Bar outline | 0.678 | 0.695 |
| Stirrup outline | 0.229 | **0.371** |
| Time per photo, laptop CPU | 0.1 s | 0.6 s |

**Hook classifier, 470 validation crops:** says correctly whether a crop complies in **93 %**; approves a
non-complying crop as 135° in **2.4 %**; finds 64 % of the 135° hooks (the rest go to a manual check).

**Our mock-up** (6 mm ribbed bars, 33 photos), stirrups from s1024:

| Photos | Result |
|---|---|
| Loose stirrups with a 135° hook (11, front and ±45°) | **11 / 11** found (with v4 stirrups: 7 / 11) |
| Stirrups with a straight 90° lap (4) | **4 / 4** flagged `fix` |
| Stirrups lying on the 5 × 5 mat (10) | 7 / 10 |
| Non-complying stirrups approved as 135° | **0** |
| Bars of the 5 × 5 mat, top views without the tape | 10 / 10 with v4 (s1024 misses some: 6–8 / 10) |

**What it does not do yet:**

- **Scale in mm.** Spacing in pixels is right and even (563–580 px on the mat), but the mm values read low
  (~87 mm instead of 150): the bar width is taken from the mask, which is about twice the real bar. Next: measure
  the width from the photo's edges, use the effective diameter over the ribs (~6.6 mm for 6 mm bars) and check the
  error with a printed marker.
- **New scenes.** On test photos from other sites the classifier finds few 135° hooks (it stays on the safe side).
- **Crossings.** A stirrup lying on other bars: crossings can look like laps.
- **Tie-wire knots** are not checked.
- The tape measure in a photo can be taken for a bar; keep it out of the frame for the check.

## Run it

```bash
pip install ultralytics opencv-python scikit-image huggingface_hub
huggingface-cli download iaac-maai/concrete-evidence-rebar best_v4.pt best_s1024.pt hook_cls_m.pt --local-dir models

python team/diego/measure_cage.py front.jpg \
  --weights models/best_v4.pt --stirrup-weights models/best_s1024.pt \
  --hooks models/hook_cls_m.pt --views left.jpg right.jpg \
  --diameter 6.6 --spacing 150 --out result
```

`result.jpg` shows the bar axes, the spacings and each stirrup with "135 OK" or "90 fix"; `result.json` holds
`bars`, `spacing`, `stirrups` (each with its `hooks`) and `hook_check` (`status`, `text`). The side views are only
used for hooks: slanted photos distort the scale.

For the app (no PyTorch): `best.onnx` (v4, 640), `best_s1024.onnx` (1024) and `hook_cls_m.onnx` (320) run in ONNX
Runtime. The classifier output is already a softmax, in the order `hook_135, hook_90, none`.

## Files in this folder

| File | What it is |
|---|---|
| [`RESULTS.md`](RESULTS.md) | every training run, its scores and what changed |
| [`HOOKS.md`](HOOKS.md) | the hook check: method, results, mock-up test, limits, notes for the app |
| [`measure_cage.py`](measure_cage.py) | the reference pipeline: joins, axis lines, spacing, stirrups, hooks, JSON + image |
| [`hook_check.py`](hook_check.py) | crops along a stirrup, classifier, vote, one closure, cage verdict |
| [`train_kaggle_seg1024.ipynb`](train_kaggle_seg1024.ipynb), [`train_hooks_kaggle.ipynb`](train_hooks_kaggle.ipynb) | training notebooks for s1024 and the hook classifier |
| [`DATASET_CHECKS.md`](DATASET_CHECKS.md), [`LABELLING.md`](LABELLING.md), [`sources.csv`](sources.csv) | which datasets, their licences, how they were labelled, photo credits |
| [`roi1555_to_yolo.py`](roi1555_to_yolo.py), [`fix_bent_bars.py`](fix_bent_bars.py), [`hooks_from_stirrups.py`](hooks_from_stirrups.py), [`prelabel_web_photos.py`](prelabel_web_photos.py), [`box_to_polygons.ipynb`](box_to_polygons.ipynb) | data conversion and label clean-up |
| [`synthetic/`](synthetic/), [`SYNTHETIC.md`](SYNTHETIC.md) | the synthetic cage generator |
| [`explainers/`](explainers/README.md) | the problems we hit and how we solved them (figures in the team Drive) |

## Licence

The code in this repo is under the [GNU AGPL v3](../../LICENSE). ROI-1555 photos are used with the authors'
permission for research only; the models trained on them are for this research project. Public datasets and web
photos are credited in [`sources.csv`](sources.csv) and [`DATASET_CHECKS.md`](DATASET_CHECKS.md).
