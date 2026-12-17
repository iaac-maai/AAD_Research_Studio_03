// The drawing reader's clean-up (lib/drawing.js): what the model says → schedule values, never a guess
import assert from "node:assert/strict";
import test from "node:test";
import { jsonIn, readColumns, toSchedule } from "../lib/drawing.js";

test("finds the JSON inside prose or fences", () => {
  assert.deepEqual(jsonIn('Here: ```json\n{"columns":[]}\n```'), { columns: [] });
  assert.equal(jsonIn("no json here"), null);
});

test("a column: values kept, bars per face from the total, bar spacing derived", () => {
  const c = toSchedule({ kind: "column", element: "MC1", column_mm: [300, 300], cover_mm: 30, bars_total: 8,
    bar_diameter_mm: 6, tie_diameter_mm: 6, tie_spacing_end_mm: 45, tie_spacing_middle_mm: 90, hook_angle: 135 });
  assert.equal(c.kind, "column");
  assert.equal(c.values.bar_count, 3);
  assert.deepEqual(c.values.tie_spacing_mm, { end: 45, middle: 90 });
  assert.equal(c.values.bar_spacing_mm, Math.round((300 - 60 - 12 - 6) / 2));
  assert.deepEqual(c.missing, ["clear_height_mm"]);
});

test("never a guess: values off the schema are dropped and listed as missing", () => {
  const c = toSchedule({ bar_diameter_mm: 7, cover_mm: 500, hook_angle: 100, column_mm: [400] });
  assert.deepEqual(c.values, {});
  assert.ok(["bar_diameter_mm", "cover_mm", "hook_angle", "column_mm"].every((k) => c.missing.includes(k)));
});

test("a bottom mat: bar size and spacing, no ties or hooks", () => {
  const [m] = readColumns('{"columns":[{"kind":"mat","element":"F1","bar_diameter_mm":"Ø6","bar_spacing_mm":"145",'
    + '"bars_per_direction":5,"tie_spacing_end_mm":45}]}');
  assert.equal(m.kind, "mat");
  assert.deepEqual(m.values, { element: "F1", bar_diameter_mm: 6, bar_spacing_mm: 145, bar_count: 5 });
  assert.deepEqual(m.missing, ["cover_mm"]);
});

test("not a drawing: nothing", () => {
  assert.deepEqual(readColumns('{"columns":[]}'), []);
  assert.deepEqual(readColumns("I can't read this"), []);
});

test("a short cage with its number of stirrups written: the whole cage is checked; a full column never is", () => {
  const c4 = { kind: "column", element: "C4", column_mm: [240, 240], bars_total: 4, bar_diameter_mm: 6, tie_diameter_mm: 6,
    tie_spacing_end_mm: 120, tie_spacing_middle_mm: 120, stirrups_total: 4 };
  assert.equal(toSchedule(c4).values.stirrup_count, 4);
  assert.deepEqual(toSchedule(c4).values.cage_mm, [240, 240]);
  assert.equal(toSchedule({ ...c4, stirrups_total: undefined }).values.cage_mm, undefined);
  assert.equal(toSchedule({ ...c4, stirrups_total: 25 }).values.stirrup_count, undefined); // 24 x 120 mm: 2.9 m tall
});
