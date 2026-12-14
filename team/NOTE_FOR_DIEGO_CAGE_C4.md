# Cage C4 test, 14 Dec: what the hook model needs

**The cage (drawing: `mockup/two_part/CAGE_C4_as_built.pdf`):** 4 corner Ø6 bars at 222 c/c, 4 stirrups Ø6 at about 120 c/c (rebuilt the same day: wider, so each stirrup reads whole),
240 outside, 135° hooks. **Demo fault: stirrup 4 (the last one), its hook is not bent round the corner bar (no U).**
The app must say: "Check the hook of the 4th stirrup from the top of the photo: it isn't bent round the bar to 135°".

**What the live server read on 8 phone photos (cage lying on the table, `/predict`, best.onnx + hook_cls_m.onnx at 188add6):**

| photo | bars | ties | hooks | what it said |
|---|---|---|---|---|
| top, oblique | 5 | 3 | 1 × 90 | 3 bars, move bars, re-bend top hook |
| close-up, hook corner | 4 | 1 | 1 × 90 | add 2 bars, re-bend right hook |
| from above, long | 6 | 1 | none | 3 bars, false short laps |
| close-up, blurred | 7 | 1 | none | 3 bars, false laps |
| close-up, hooks | 6 | 0 | none | add 1 bar, false laps |
| side, 6 stirrups | 4 | 8 | 1 × 90 | 3 bars, re-bend left hook |
| close-up, hook | 10 | 1 | 1 × 90 | 4 bars |
| from above, square | 15 | 3 | none | 4 bars |

- **135° was never read, on any photo.** Good 135° hooks came back as 90° four times. So today the app can't tell the
  good stirrups from stirrup 6.
- Bars are over-counted (3–4 per face, 2 expected): the photos look through the cage at both faces.
- Stirrups at 40 c/c overlap in the photo: 1–3 found, 6 there.

**Asks:**
1. Add our Ø6 hooks to the hook classifier's training: the good 135° ones (tail into the core) and the unbent one,
   close-ups like photos 2, 5 and 7. We can shoot more on request.
2. Tell us if `best_s1024.onnx` (stirrups) does better on the side view than best.onnx.

**Done on our side (not merged):** fault wording "Check the hook of the Nth stirrup…" (PR #78 branch);
`laps: false` in the schedule turns the lap check off (the cage has no laps); the app's C4 preset sends it.
We'll re-shoot the cage upright against a plain wall, one face square-on.
