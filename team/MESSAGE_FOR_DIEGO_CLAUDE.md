Context: I'm working with Akshat on Concrete Evidence (repo iaac-maai/AAD_Research_Studio_03). Diego owns the detection models and their inference. Please help Diego with the three items below. Take each one in order, and ask Diego before changing anything.

## 1. Review PR #76 (crew instructions)
https://github.com/iaac-maai/AAD_Research_Studio_03/pull/76

The PR changes only rules and wording: `concrete_evidence/check.py`, `fixes.py`, `views.py` and `02_model_server/app.py`. It doesn't touch the models.
- Fix lines now name bars by position ("the 3rd bar from the left"), give a direction and a distance, and ask for a tape check when a reading is too close to call.
- A wrong hook reads "Bend not correct: re-bend the hook at the top left to 135°".
- On a mat (`kind: "mat"`), parallel bars closer than `double_mm` (40 mm) count as one position: a top-mesh bar lies beside a bottom-mesh bar. Mats also skip the lap check.
- New field `check.fix_ids`: the track ids for each fix line. The photo markers use it instead of reading ids out of the text.

Please check:
- the wording;
- the 40 mm mat rule;
- that `fix_ids` matches what Diego's views and markers expect.

The full test suite passes and ruff is clean. Render redeploys from `main`, so merging the PR is what puts it live.

## 2. The bar masks on thin Ø6 bars are fragmented
Phone test on 14 Dec at 11:30, check id `ae2211a9-b52a-4f52-b8d5-ad0a198ae0c5` in D1 (`checks`, and `files` for `result.json`):
- **The mat:** Frank's as-built mat, two meshes of 5 Ø6 @ 150 each way, 750 × 750, on a white table. The photo was taken from above at a slight angle.
- **The scale:** 0.65 mm/px, taken from the bar diameter (no markers in view).
- **13 bar pieces, conf 0.42–0.67.** The bars along x were found whole, about 1100 px long. The bars along y were found only in pieces of 205–517 px, where a full bar is about 1150 px.
- **The result:** the centre of each piece stands in for its bar, so the spacing is read wrong. That gives false "gap 241 mm, add a bar" and "gap 67 mm" lines.
- **Likely cause:** `best.onnx` is a static 640 export, so the photo is shrunk to 640. A Ø6 bar is then only about 6–9 px wide. On top of that, the top and bottom mesh bars lie side by side, 15–20 mm apart.

Options, for Diego to choose:
1. **Join collinear pieces into one bar before the check:** same angle within `parallel_deg`, axes on one line, gap along the axis under some limit. This is rules only.
2. **Tiled inference:** overlapping crops, each run at 640, with the masks merged afterwards. The model stays the same, but this touches his inference code.
3. **More training data:** Ø6 mats and doubled meshes from above, as a next training run. This is his call only.

## 3. Hugging Face: the live models sit on an unmerged revision
`render.yaml` pins `MODEL_REVISION=188add6ad959879bd8ba25b1668ca5b21bcfbeb8` of `iaac-maai/concrete-evidence-rebar`. That revision has `best_s1024.onnx` and `hook_cls_m.onnx` (8 Dec), but `main` is still at 53010fe (3 Dec, `best.onnx` only).

Merging that pull request on the Hub would make the model card match what the app runs. Then the pin could move to the new `main`.

Never commit weights, data, photos, `.env` or `.dev.vars`, and no AI co-author lines in commits.
