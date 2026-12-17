// The schedule from a photo of the structural drawing (team/akanksha/SCHEDULE_FROM_PDF.md is the spec).
// A vision model on Cloudflare Workers AI (free daily allowance, no key) reads the drawing into JSON; this file
// turns that into schedule values the form accepts. Never a guess: a value that isn't on the drawing, or doesn't fit
// live/schedule.schema.json, is left out and listed in `missing`. The person confirms every value before a check.

import { fieldOk } from "./schedule.js";

export const DRAWING_MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";

export const PROMPT = `You read reinforced concrete drawings: COLUMNS (sections, elevations, bar schedules) and
MATS (the bottom or top mesh of a slab or footing). Return ONLY JSON, no prose: {"columns":[{...}]} with one object per
column or mat shown. Fields, all in millimetres: "kind" ("column" or "mat"),
"element" (the mark, e.g. "C1" or "F1"), "column_mm" ([width, depth], columns only), "cover_mm",
"bar_spacing_mm" (mats: the bar spacing, e.g. "Ø12 @ 150" or "Ø12 c/15" = 150), "bars_per_direction" (mats: if drawn),
"bars_total" (all main bars in the section), "bars_per_face" (if written or clearly drawn), "bar_diameter_mm",
"tie_diameter_mm" (stirrups / ties / cercos), "tie_spacing_end_mm" (end or critical zone), "tie_spacing_middle_mm",
"hook_angle" (90, 135 or 180), "stirrups_total" (how many stirrups / ties the column has in all: look for
"4 stirrups" in the text, the stirrup row's "No." in the bar schedule, or the numbers on the stirrups in the elevation), "cage_outside_mm" ([width, depth] outside the stirrups, if written), "clear_height_mm", "source_text" (the exact words or numbers you read them from).
Notation: "8Ø16" = 8 bars of 16 mm in total; "4H16" = 4 bars of 16 mm; "40x40" on Spanish drawings is cm = 400 x 400 mm;
"cØ8 c/15" or "Ø8 a 15" = ties 8 mm every 15 cm = 150 mm; "c/10-20" = 100 mm at the ends, 200 mm in the middle;
"Ø6 @ 45" = ties 6 mm every 45 mm; "r = 3 cm" or "cover 30" = cover 30 mm; one spacing only = the same in both zones.
A mat has no ties and no hooks: leave those out. "both ways" / "b.w." / "en ambas direcciones" = same bars each way.
Leave out any field that is not written or drawn. Never guess. Not a column drawing: {"columns":[]}.`;

const NUM = (v) => {
  const n = typeof v === "string" ? Number(v.replace(",", ".").replace(/[^\d.]/g, "")) : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// A spacing as written: "Ø6 @ 150" → 150, "Ø8 c/15" or "Ø8 a 15" (cm) → 150; a plain number stays as it is
const SPACING = (v) => {
  if (typeof v !== "string") return NUM(v);
  const m = v.match(/(?:@|c\/|a)\s*(\d+(?:[.,]\d+)?)/i);
  if (!m) return NUM(v);
  const n = NUM(m[1]);
  return n && /c\/|a/i.test(v) && n <= 50 ? n * 10 : n;
};

// The model's text → the JSON object in it (models sometimes wrap it in prose or ``` fences)
export function jsonIn(text) {
  if (text && typeof text === "object") return text;
  const s = String(text || "");
  const start = s.indexOf("{"), end = s.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(s.slice(start, end + 1)); } catch { return null; }
}

export const SHORT_CAGE_MM = 1000;

// One column as read → { values, source_text, missing }
export function toSchedule(c) {
  const v = {};
  const put = (k, x) => { if (x !== null && x !== undefined && fieldOk(k, x)) v[k] = x; };
  if (c.element) put("element", String(c.element).slice(0, 40));
  const size = Array.isArray(c.column_mm) ? c.column_mm.map(NUM) : [];
  if (size.length === 2 && size.every(Boolean)) put("column_mm", size);
  put("cover_mm", NUM(c.cover_mm));
  put("clear_height_mm", NUM(c.clear_height_mm));
  put("bar_diameter_mm", NUM(c.bar_diameter_mm));
  put("tie_diameter_mm", NUM(c.tie_diameter_mm));
  put("hook_angle", NUM(c.hook_angle));
  // bars per face: as written, else from the total for a square column with bars evenly round it (N/4 + 1)
  const mat = String(c.kind || "").toLowerCase() === "mat";
  if (mat) { // a mat: bar size and spacing as drawn, bars per direction if drawn; no column, ties or hooks
    put("element", v.element || "Mat");
    put("bar_spacing_mm", SPACING(c.bar_spacing_mm));
    const n = NUM(c.bars_per_direction);
    if (n && Number.isInteger(n)) put("bar_count", n);
    return { kind: "mat", values: v, source_text: String(c.source_text || "").slice(0, 300),
      missing: ["bar_diameter_mm", "bar_spacing_mm", "cover_mm"].filter((k) => !(k in v)) };
  }
  const total = NUM(c.bars_total);
  let face = NUM(c.bars_per_face);
  if (!face && total && total % 4 === 0 && v.column_mm && v.column_mm[0] === v.column_mm[1]) face = total / 4 + 1;
  if (face && Number.isInteger(face)) put("bar_count", face);
  const end = SPACING(c.tie_spacing_end_mm), mid = SPACING(c.tie_spacing_middle_mm);
  if (end || mid) put("tie_spacing_mm", { end: end || mid, middle: mid || end });
  // bar spacing, derived: (side - 2 cover - 2 tie - bar) / (bars per face - 1)
  if (v.column_mm && v.cover_mm && v.tie_diameter_mm && v.bar_diameter_mm && v.bar_count > 1) {
    put("bar_spacing_mm", Math.round((Math.min(...v.column_mm) - 2 * v.cover_mm - 2 * v.tie_diameter_mm
      - v.bar_diameter_mm) / (v.bar_count - 1)));
  }
  // A short cage, whole in one photo (a mock-up): the checker then counts all its bars and stirrups
  // (concrete_evidence/check.py, whole_cage). Only when the number of stirrups is on the drawing and they fill under 1 m.
  const n = NUM(c.stirrups_total);
  const out = Array.isArray(c.cage_outside_mm) ? c.cage_outside_mm.map(NUM) : [];
  const cage = out.length === 2 && out.every(Boolean) ? out : v.column_mm;
  if (n && Number.isInteger(n) && n >= 2 && cage && v.tie_spacing_mm && (n - 1) * v.tie_spacing_mm.middle <= SHORT_CAGE_MM) {
    v.stirrup_count = n;
    v.cage_mm = cage;
  }
  const wanted = ["element", "column_mm", "cover_mm", "bar_diameter_mm", "bar_count", "tie_diameter_mm",
    "tie_spacing_mm", "hook_angle", "clear_height_mm"];
  return { kind: "column", values: v, source_text: String(c.source_text || "").slice(0, 300),
    missing: wanted.filter((k) => !(k in v)) };
}

export function readColumns(modelText) {
  const j = jsonIn(modelText);
  // models sometimes split them: {"columns": [...], "mats": [...]}; take every list of objects, mats marked as mats
  const cols = Object.entries(j && typeof j === "object" ? j : {}).flatMap(([key, list]) => !Array.isArray(list) ? []
    : list.filter((c) => c && typeof c === "object").map((c) => (/mat/i.test(key) && !c.kind ? { ...c, kind: "mat" } : c)));
  return cols.filter((c) => c && typeof c === "object").map(toSchedule)
    .filter((c) => c.values.bar_diameter_mm || c.values.column_mm || c.values.tie_spacing_mm || c.values.bar_spacing_mm);
}

// A PDF, whatever the phone calls it: the file starts with "%PDF"
export function isPdf(bytes, type = "", name = "") {
  if (/pdf/i.test(type) || /\.pdf$/i.test(name)) return true;
  return bytes.length > 4 && String.fromCharCode(...bytes.slice(0, 4)) === "%PDF";
}

export const PDF_TEXT_MAX = 12000; // characters of the PDF's text given to the model (a schedule fits easily)

// The PDF's text, via Workers AI toMarkdown (free for PDFs). "" when it has none (a scan).
export async function pdfText(ai, bytes, name = "drawing.pdf") {
  const res = await ai.toMarkdown([{ name: /\.pdf$/i.test(name) ? name : "drawing.pdf",
    blob: new Blob([bytes], { type: "application/pdf" }) }]);
  const doc = Array.isArray(res) ? res[0] : res;
  const text = String(doc?.data ?? "").replace(/\n{3,}/g, "\n\n").trim();
  return text.length < 10 ? "" : text.slice(0, PDF_TEXT_MAX);
}
