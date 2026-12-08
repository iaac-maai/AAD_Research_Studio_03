# Evals: is the check right?

Unit tests (`tests/`) check that the code does what we wrote. Evals check that **the answer is right**:
run the check on cases where we know the truth, and count how often it agrees.

```
python evals/run.py
```

prints each case (`ok` or `FAIL` and why), then the totals:

| Number | What it means |
|---|---|
| cases right | every rule and every measurement in the case agrees with the truth |
| rules agreed | per rule (bar count, spacing, bar size, laps, ties...): pass/fail as the truth says |
| **false alarms** | the check says fault, the truth says none. Costs the site time and trust |
| **misses** | the check says fine, the truth says fault. The dangerous one: it gets concreted in |
| bar count right | counted bars = bars on site |
| spacing error | measured gap minus taped gap, in mm (average and worst) |

The full report is written to `runs/evals/latest.json`. CI runs the synthetic cases on every push
(`tests/test_evals.py`): a change that breaks the measuring fails the build.

## Three sources of cases

| Kind | Where | Tests | Truth from |
|---|---|---|---|
| synthetic | `evals/cases/synthetic/` (in git) | measuring + check, perfect outlines | drawn in code (`evals/make_synthetic.py`) |
| review | `evals/private/reviews/` (not in git) | the check, on the model's real outlines | the engineer's confirm / reject in the app (`evals/from_reviews.py`) |
| photo | `evals/private/photos/<case>/` (not in git) | the whole chain: model, outlines, measuring, check | a tape measure on site |

**The feedback loop:** each fault an engineer rejects in the app is a false alarm. `python evals/from_reviews.py`
turns every reviewed check in D1 into a review case. It stays `FAIL` in the report until the check is fixed,
and every confirmed fault guards against a fix that would hide a real fault. The decisions become evals
first, not training data: the eval tells us what to fix (the model, the measuring or the rule).

## Making a photo case (on site, 10 minutes)

1. Take the photo the app would get (markers in view if you have them).
2. With a tape: count the bars, measure every gap between neighbouring bars (left to right), note the bar size.
3. Make a folder `evals/private/photos/<site>-<element>-<face>/` with the photo and a `case.json`:

```json
{
  "kind": "photo",
  "photo": "photo.jpg",
  "source": "site visit 2026-12-02, Girona, column C3 face A",
  "schedule": {"element": "C3", "bar_diameter_mm": 16, "bar_count": 4, "bar_spacing_mm": 150},
  "zone": "end",
  "expect": {
    "checks": {"bar_count": "pass", "spacing": "fail"},
    "measured": {"bar_count": 4, "spacing_mm": [148, 152, 205], "diameter_mm": 16}
  },
  "tolerance": {"spacing_mm": 10}
}
```

`checks` is what a careful inspector would decide per rule (`pass`, `fail` or `unknown`); leave out rules you
didn't check. `measured` is the tape; `spacing_mm` is a list of gaps left to right, or one number if all are
the same. Default tolerances: spacing 10 mm, bar size 2 mm, bar count exact.

Photo cases download the model from Hugging Face (`iaac-maai/concrete-evidence-rebar`) the first time; pass
`--model path/to/best.onnx` to use a local one.

## What to aim for

Start with 20 photo cases from 3 or more sites (different light, rust, clutter, with and without markers).
Then report the numbers with every change, so the team and the customer see whether a change helped:
"spacing within 10 mm on 18 of 20 photos, 1 false alarm, 0 misses" is the 2D story to sell before 3D.

## Labelled datasets (real photos the model never trained on)

```
python evals/dataset_eval.py <yolo-seg folder> --split test --n 150 [--model best_s1024.onnx --revision refs/pr/3]
```

matches the model's bar outlines to the labelled ones (IoU ≥ 0.5) and reports **found** (recall: a missed bar is a
missed fault), **right** (precision: a ghost bar is a false alarm) and how often the **bar count** is exact or within
one. The dataset needs **one outline per bar** (Diego's Roboflow test set, exported as YOLO-seg, is the right one).

Checked and not usable for this: ConRebSeg (its `exposed_rebar` outlines are patches of exposed mesh in tunnels,
not single bars: recall comes out 0 on 120 photos for that reason, not because of the model).
