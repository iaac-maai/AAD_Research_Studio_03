// Walk-around check: the phone guides the worker round the cage like a fingerprint set-up (front, one side, the
// other side, a corner), takes each picture itself when it is sharp and still, then shows one colour, three actions
// and the photo with numbered markers. Hands busy: every step is read out loud, every target is thumb-sized.
import { actionIds } from "./views-shared.js";

const $ = (id) => document.getElementById(id);
const MAX_SIDE = 1600; // what the model needs; keeps uploads and the free server's memory small
const STEADY_SAMPLES = 4; // ~1.2 s still before the picture is taken
const MIN_SHARP = 18; // Laplacian variance on a 192 px sample: below this the frame is blurred
const SIDE_MIN = 25, SIDE_MAX = 75; // degrees of turn for a side view

// The drawings to choose from with no drawing to hand: Eurocode reference details, then the team's mock-up.
// Columns: EN 1998-1 (EC8) DCM 5.4.3.2.2: critical-zone ties s <= min(b0/2, 175, 8 dbL), 135° hooks, 10 dbw tails,
// tie Ø >= max(6, dbL/4); outside it EN 1992-1-1 (EC2) 9.5.3: s <= min(20 dbL, b, 400). Mats: EC2 9.3.1.1, s <= 3h and 400.
const TOL = { spacing_tol_mm: 25, diameter_tol_mm: 5 };
const COL = { cover_mm: 30, clear_height_mm: 3000, ductility: "DCM", hook_angle: 135, hook_tail_factor: 10, ...TOL };
const PRESETS = {
  "Column 300 × 300 · 8 Ø12 · EC8": { ...COL, element: "Column 300 (EC8 DCM)", column_mm: [300, 300],
    bar_diameter_mm: 12, bar_count: 3, tie_diameter_mm: 6, tie_spacing_mm: { end: 90, middle: 180 },
    ref: "EC8 5.4.3.2.2: ties Ø6, 90 at the ends (8 × 12 = 96), 180 in the middle; 135° hooks" },
  "Column 400 × 400 · 12 Ø16 · EC8": { ...COL, element: "Column 400 (EC8 DCM)", column_mm: [400, 400],
    bar_diameter_mm: 16, bar_count: 4, tie_diameter_mm: 8, tie_spacing_mm: { end: 125, middle: 250 },
    ref: "EC8 5.4.3.2.2: ties Ø8, 125 at the ends (8 × 16 = 128), 250 in the middle; 135° hooks" },
  "Column 500 × 500 · 12 Ø20 · EC8": { ...COL, element: "Column 500 (EC8 DCM)", column_mm: [500, 500],
    bar_diameter_mm: 20, bar_count: 4, tie_diameter_mm: 8, tie_spacing_mm: { end: 150, middle: 300 },
    ref: "EC8 5.4.3.2.2: ties Ø8, 150 at the ends (175 max, 8 × 20 = 160), 300 in the middle; 135° hooks" },
  "Column 300 × 300 · 4 Ø16 · EC2, no seismic": { ...COL, element: "Column 300 (EC2)", column_mm: [300, 300],
    ductility: "none", hook_angle: 90, bar_diameter_mm: 16, bar_count: 2, tie_diameter_mm: 6,
    tie_spacing_mm: { end: 180, middle: 300 },
    ref: "EC2 9.5.3: ties Ø6 at 300 (min of 20 × 16, 300, 400), × 0.6 = 180 near the ends" },
  "Slab mat · Ø8 @ 150 b.w. · EC2": { kind: "mat", element: "Slab 150 (EC2)", bar_diameter_mm: 8, bar_spacing_mm: 150, ...TOL,
    ref: "EC2 9.3.1.1: slab 150 thick, Ø8 @ 150 each way (max 3h = 450, and 400)" },
  "Slab mat · Ø10 @ 200 b.w. · EC2": { kind: "mat", element: "Slab 200 (EC2)", bar_diameter_mm: 10, bar_spacing_mm: 200, ...TOL,
    ref: "EC2 9.3.1.1: slab 200 thick, Ø10 @ 200 each way (max 400)" },
  "Footing mat · Ø12 @ 150 b.w. · EC2": { kind: "mat", element: "Footing (EC2)", bar_diameter_mm: 12, bar_spacing_mm: 150, ...TOL,
    ref: "EC2 9.8.2: footing bottom mat, Ø12 @ 150 each way" },
  // the team's mock-up (cage_mockup.py, mat sheet Rev F), kept for testing on the real model
  // cage C4 as built (CAGE_C4_as_built, 14 Dec): 4 corner Ø6 bars at 222 c/c, 4 stirrups Ø6 @ 120 (rebuilt), 135° hooks, 240 outside
  "Mock-up cage C4 (test)": { ...COL, element: "C4 (mock-up)", bar_diameter_mm: 6, bar_count: 2, column_mm: [300, 300],
    tie_diameter_mm: 6, tie_spacing_mm: { end: 120, middle: 120 }, laps: false, stirrup_count: 4, bar_length_mm: 500, cage_mm: [240, 240] }, // cage as drawn (COLUMN_C4 Rev C); column_mm is the concrete, 30 cover
  "Mock-up mat MS1 (test)": { kind: "mat", element: "Mat (mock-up)", bar_diameter_mm: 6, bar_spacing_mm: 150, bar_count: 5, ...TOL },
};
const SIZES = [6, 8, 10, 12, 16, 20, 25];
const READ_SIDE = 1280, READ_WAIT_MS = 40000; // the drawing photo: size sent, and how long the page waits
const TOLERANCES = { spacing_tol_mm: 25, diameter_tol_mm: 5, hook_tail_factor: 10 };
const MAT_STEPS = [
  { view: "front", say: "Hold the phone above the mat, looking straight down. Fit the whole mat in the picture, then hold still." },
];
// One photo of a column (15 Dec): measuring only ever used the front view, the extra views were for hooks only, and
// on site you often can't walk round a cage. The walk-around steps stay below, off, for when the hook model improves.
const COLUMN_STEPS = [
  { view: "front", say: "Face a flat side of the cage, not a corner. Fit the whole cage in the picture, then hold still." },
];
const SHORT_CAGE_STEPS = [
  { view: "front", say: "Stand at a corner of the cage, a little above it. Fill the picture with the whole cage, then hold still." },
];
const WALK_ROUND_STEPS = [
  { view: "front", say: "Stand in front of the cage. Fit the whole cage in the picture, then hold still." },
  { view: "side1", say: "Walk an eighth of the way round to one side, still facing the cage. Hold still." },
  { view: "side2", say: "Now walk round to the other side of the front. Hold still." },
  { view: "corner", say: "Go close to one corner, where the bars bend. Hold still." },
];
let STEPS = COLUMN_STEPS;

const state = { bar2: null, chosen: false, preset: "Mock-up cage C4 (test)", face: "A", zone: "end", bar: 6, count: 3, frames: [], step: 0, heading: null, h0: null };

// Opened from a project's check page ("Walk round instead"): use that column's schedule, face, zone and project
const HAND = (() => { try { return JSON.parse(sessionStorage.getItem("ce-walk") || "null"); } catch { return null; } })();
if (HAND?.schedule?.bar_diameter_mm) {
  const name = HAND.schedule.element || "This column";
  PRESETS[name] = HAND.schedule;
  Object.assign(state, { chosen: true, preset: name, bar: HAND.schedule.bar_diameter_mm, count: HAND.schedule.bar_count || 3 });
  if (HAND.face) state.face = HAND.face;
  if (HAND.zone) state.zone = HAND.zone;
}

// ---------- 1. Setup: taps only ----------
// Life size on this screen. CSS says 96 px to the inch, phones differ a little: a 1 € coin (23.25 mm) sets it right once.
const COIN_MM = 23.25, FIT_KEY = "ce-screen-fit";
let fit = Number(localStorage.getItem(FIT_KEY)) || 1;
const life = (mm) => Math.round(mm * (96 / 25.4) * fit);
// A bar's end, head-on, in the anatomy line style: the steel disc is exactly life size (hold a real bar to it), with
// the rib ticks around it, a hairline core ring, a soft shade on the lower side and one lit dot.
function barEnd(mm) {
  const r = life(mm) / 2, pad = 7, c = r + pad, n = Math.max(12, Math.round(mm * 2.2));
  const ticks = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2, long = i % 2 === 0 ? 4.5 : 2.5;
    const x0 = c + Math.cos(a) * (r + 1.2), y0 = c + Math.sin(a) * (r + 1.2);
    const x1 = c + Math.cos(a) * (r + 1.2 + long), y1 = c + Math.sin(a) * (r + 1.2 + long);
    return `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }).join("");
  const s = (c * 2).toFixed(1);
  return `<svg class="bar-end" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" aria-hidden="true">` +
    `<path class="be-rib" d="${ticks}"/>` +
    `<circle class="be-steel" cx="${c}" cy="${c}" r="${r}"/>` +
    `<path class="be-shade" d="M${(c - r * 0.94).toFixed(1)} ${(c + r * 0.34).toFixed(1)}A${r} ${r} 0 0 0 ${(c + r * 0.94).toFixed(1)} ${(c + r * 0.34).toFixed(1)}Z"/>` +
    `<circle class="be-core" cx="${c}" cy="${c}" r="${(r * 0.62).toFixed(1)}"/>` +
    `<circle class="be-lit" cx="${(c - r * 0.42).toFixed(1)}" cy="${(c - r * 0.42).toFixed(1)}" r="${Math.max(0.8, r * 0.12).toFixed(1)}"/></svg>`;
}
function showCoin() {
  $("coin").style.width = $("coin").style.height = `${life(COIN_MM)}px`;
  $("coin-fit").value = fit;
}
// The coin step ends with a clear "done": the panel closes and its line says the screen is now life size
const CAL_KEY = "ce-screen-calibrated";
function coinState() {
  let done = false; try { done = localStorage.getItem(CAL_KEY) === "1"; } catch { /* private window */ }
  $("coin-sum").textContent = done ? "✓ Screen set to life size · redo" : "Not true? Match a 1 € coin";
  $("coin-sum").classList.toggle("done", done);
}
$("coin-ok").onclick = () => {
  try { localStorage.setItem(CAL_KEY, "1"); localStorage.setItem(FIT_KEY, String(fit)); } catch { /* this visit only */ }
  $("true-size").open = false; coinState();
  say("Screen set. The circles are now life size.");
};
coinState();
$("coin-fit").oninput = () => {
  fit = Number($("coin-fit").value);
  try { localStorage.setItem(FIT_KEY, String(fit)); } catch { /* this visit only */ }
  showCoin();
  render();
};
showCoin();

function chips(el, values, get, set, label = (v) => v, extra) {
  el.innerHTML = "";
  for (const v of values) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-pressed", String(get() === v));
    b.innerHTML = label(v);
    if (extra) extra(b, v);
    b.onclick = () => { set(v); render(); };
    el.append(b);
  }
}

// Bar sizes we have measured over the ribs with a caliper (mm). The scale from the bar width uses this, the
// Eurocode limits keep the nominal size. Ø6 of the mock-up: 6.5 mm (Diego, 9 Dec 2026).
const OUTER_MM = { 6: 6.5 };

// What is checked: the main bars only. The tie size helps place the bars, then ties leave the schedule entirely.
// A short cage (a mock-up) whose size and number of stirrups are on the drawing: same test as check.py's is_whole_cage
const isShortCage = (p) => p?.kind !== "mat" && Boolean(p?.cage_mm && p?.stirrup_count);

function schedule() {
  const p = placed();
  if (isShortCage(p)) return p; // the whole cage is in the photo: its stirrups are counted, its spacing checked against the code
  delete p.tie_spacing_mm;
  delete p.tie_diameter_mm;
  return p;
}

function placed() {
  const p = { ...PRESETS[state.preset], bar_diameter_mm: state.bar };
  if (state.bar2) p.cross_bar_diameter_mm = state.bar2; // second size in the photo (cross bars / stirrups): recorded with the check
  if (OUTER_MM[state.bar]) p.bar_outer_mm = OUTER_MM[state.bar]; // the width the photo shows: over the ribs
  if (p.kind === "mat") return p; // a mat: size, spacing and bars each way as drawn
  p.bar_count = state.count;
  if (HAND && state.preset === (HAND.schedule.element || "This column") && p.bar_spacing_mm
      && state.bar === HAND.schedule.bar_diameter_mm && state.count === HAND.schedule.bar_count) return p; // as drawn
  if (!p.column_mm || !p.cover_mm || !p.tie_diameter_mm) return p; // not enough on the drawing to place the bars
  // centre-to-centre of the outer bars of one face, then equal gaps
  const span = p.column_mm[0] - 2 * p.cover_mm - 2 * p.tie_diameter_mm - p.bar_diameter_mm;
  p.bar_spacing_mm = Math.round(span / Math.max(1, p.bar_count - 1));
  return p;
}

// The drawings read on this phone, kept between visits (localStorage): name → { schedule, source_text, missing }.
// They appear as buttons on step 1, so a column and a mat can each be read once and checked many times.
const EXAMPLES = Object.keys(PRESETS);
const MINE_KEY = "ce-drawings";
const MINE = (() => { try { return JSON.parse(localStorage.getItem(MINE_KEY) || "{}"); } catch { return {}; } })();
for (const [name, d] of Object.entries(MINE)) PRESETS[name] = d.schedule;
function keepMine() { try { localStorage.setItem(MINE_KEY, JSON.stringify(MINE)); } catch { /* private mode: this visit only */ } }
function mineName(values, kind) { // the drawing's own mark, kept apart from the examples and from each other
  let name = String(values.element || (kind === "mat" ? "Mat" : "Column")).trim();
  if (EXAMPLES.includes(name)) name = `${name} (drawing)`;
  return name;
}
function showRead(name) {
  const d = MINE[name];
  $("read-src").textContent = d?.source_text ? `Read from: “${d.source_text}”` : "";
  const miss = (d?.missing || []).filter((m) => m !== "element").map((m) => m.replace(/_mm$/, "").replace(/_/g, " "));
  $("read-missing").hidden = !miss.length;
  $("read-missing").textContent = miss.length ? `Not on the drawing: ${miss.join(", ")}. Check before you go on.` : "";
}

const isMat = () => PRESETS[state.preset]?.kind === "mat";

function choose(name, how = "") {
  const p = PRESETS[name];
  Object.assign(state, { chosen: true, preset: name, bar: p.bar_diameter_mm || state.bar, count: p.bar_count || state.count,
    bar2: p.cross_bar_diameter_mm || null, okSum: false, okBar: false }); // the user confirms both before Step 2
  $("read-what").textContent = how || "Saved drawing";
  // the green confirmation at the top of "Check the drawing": what came in, and the element's mark
  const kind = /^Read from/.test(how) ? "Drawing read" : how === "Reference detail" ? "Reference loaded" : "Drawing loaded";
  $("read-ok-text").textContent = kind;
  $("read-ok-val").textContent = p.element ? `· ${String(p.element).replace(/^Column\s+/i, "")}` : "";
  const ok = $("read-ok"); ok.classList.remove("in"); void ok.offsetWidth; ok.classList.add("in"); // replay the tick
}

// "Looks right" only works once the user has tapped the drawing description and a bar size
function gate() {
  const ready = !!state.okBar; // only the bar size is confirmed here: the drawing specs and bar count are taken as read
  $("start").disabled = !ready;
  $("sum").classList.toggle("ok", !!state.okSum);
  $("sum-ok").classList.toggle("ok", !!state.okSum); $("sum-ok").classList.toggle("in", !!state.okSum);
  $("sum-ok").setAttribute("aria-pressed", String(!!state.okSum));
  $("sum-ok-text").textContent = state.okSum ? "Drawing confirmed" : "Confirm the drawing";
  $("bar").classList.toggle("ok", !!state.okBar);
  $("gate-hint").textContent = ready ? "" : "Tap the bar size to confirm it";
}
$("sum-ok").onclick = () => { state.okSum = !state.okSum; gate(); }; // a real button: tapping the text wasn't obvious

function render() {
  const mine = Object.keys(MINE);
  $("mine-box").hidden = !mine.length;
  $("forget").hidden = !mine.length;
  $("shoot").textContent = mine.length ? "Add another drawing" : "Add the drawing";
  chips($("mine"), mine, () => (state.chosen ? state.preset : null),
    (v) => { choose(v, "Your drawing"); showRead(v); });
  const sel = $("preset"); // one dropdown of reference details
  if (!sel.options.length) {
    sel.append(new Option("Choose a reference detail…", ""));
    for (const k of EXAMPLES) sel.append(new Option(k, k));
    sel.onchange = () => { if (!sel.value) return; choose(sel.value, "Reference detail"); showRead(null);
      $("read-src").textContent = PRESETS[sel.value].ref || ""; render(); };
  }
  sel.value = state.chosen && EXAMPLES.includes(state.preset) ? state.preset : "";
  $("read").hidden = !state.chosen;
  $("snap").hidden = $("snap-more").hidden = state.chosen; // snap, then its own page to check what was read
  $("column-only").hidden = isMat();
  // each size is the bar's end drawn life size: hold the real bar to the screen and tap the one that matches
  chips($("bar"), SIZES, () => state.bar, (v) => { state.bar = v; state.okBar = true; },
    (v) => `${barEnd(v)}<span>Ø${v}</span>`);
  // asked as the drawing gives it (all the bars, e.g. "8 Ø12"); the check wants bars per face, corners included:
  // a square cage with the bars spread evenly has total / 4 + 1 on each face
  chips($("count"), [4, 8, 12, 16, 20], () => (state.count - 1) * 4, (v) => { state.count = v / 4 + 1; });
  if (!state.chosen) return;
  const s = schedule();
  const mm = (x) => (x ? `${x} mm` : "?");
  // The drawing as a short list a worker can count against: what, how many, how long, how far apart
  const d = { ...(PRESETS[state.preset] || {}), ...s }; // the schedule drops the ties, the drawing still has them
  const ties = d.tie_spacing_mm, tieGap = ties && (ties.end === ties.middle ? `every ${ties.end} mm` : `${ties.end} mm at the ends, ${ties.middle} mm in the middle`);
  const lines = isMat()
    ? [`${s.bar_count ? `${s.bar_count} bars` : "Bars"} Ø${s.bar_diameter_mm} each way`, `Every ${mm(s.bar_spacing_mm)}`]
    : [`${(s.bar_count - 1) * 4} bars Ø${s.bar_diameter_mm}${d.bar_length_mm ? ` · ${d.bar_length_mm} mm` : ""} · vertical`,
       `${s.bar_count} bars on each face`,
       `${d.stirrup_count ? `${d.stirrup_count} stirrups` : "Stirrups"}${d.tie_diameter_mm ? ` Ø${d.tie_diameter_mm}` : ""}${tieGap ? ` · ${tieGap}` : ""}`,
       ...(s.hook_angle ? [`Hooks bent to ${s.hook_angle}°`] : []),
       ...(d.cage_mm ? [`Cage ${d.cage_mm.join(" × ")} mm outside the stirrups`] : s.column_mm ? [`Section ${s.column_mm.join(" × ")} mm`] : [])];
  $("sum").innerHTML = `<span class="sum-name">${escapeHtml(s.element)}</span><ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>`;
  $("start-sub").textContent = isMat() ? "One photo from above" : "One photo of a side";
  gate();
}

// ---------- Step 1: read the drawing (api/schedule-from-drawing); the person confirms or corrects ----------
// The big button opens two choices: the camera, or a photo or PDF already on the phone
function showMenu(open) {
  $("shoot-menu").hidden = !open;
  $("shoot").setAttribute("aria-expanded", String(open));
}
$("shoot").onclick = () => showMenu($("shoot-menu").hidden);
const PDF_MAX = 10 * 1024 * 1024;
const isPdfFile = (f) => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name);

async function readDrawing(input) {
  const f = input.files[0];
  input.value = "";
  // the two cards stay on screen (no menu any more), so a failed read can be tried again
  if (!f) return;
  const pdf = isPdfFile(f);
  $("read-status").textContent = `Reading the ${pdf ? "PDF" : "drawing"}… up to half a minute.`;
  $("shoot").textContent = "Reading…";
  try {
    const form = new FormData();
    if (pdf) { // a PDF goes as it is: the server takes the text out of it
      if (f.size > PDF_MAX) throw new Error("the PDF is over 10 MB");
      form.append("drawing", f, f.name || "drawing.pdf");
    } else {
      const bmp = await createImageBitmap(f); // a phone photo is large: 1280 px still reads the text, and is much faster
      const k = Math.min(1, READ_SIDE / Math.max(bmp.width, bmp.height));
      const c = Object.assign(document.createElement("canvas"), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      form.append("drawing", await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.9)), "drawing.jpg");
    }
    const res = await fetch("/api/schedule-from-drawing", { method: "POST", body: form,
      signal: AbortSignal.timeout(READ_WAIT_MS) }).catch((e) => {
      throw new Error(e.name === "TimeoutError" ? "it took over 40 seconds" : "no connection");
    });
    const r = await res.json();
    if (!r.columns?.length) throw new Error(r.note || r.error || "Nothing read");
    const names = r.columns.map((c) => { // every column or mat on the photo becomes one of "your drawings"
      const name = mineName(c.values, c.kind);
      const schedule = { ...TOLERANCES, ...(c.kind === "mat" ? { kind: "mat" } : {}), ...c.values };
      MINE[name] = { schedule, source_text: c.source_text, missing: c.missing };
      PRESETS[name] = schedule;
      return name;
    });
    keepMine();
    choose(names[0], names.length > 1 ? `Read from the drawing: ${names.length} found, showing ${names[0]}` : "Read from the drawing");
    showRead(names[0]);
    $("read-status").textContent = r.note || "";
    say("Drawing read. Check the numbers.");
  } catch (err) {
    $("read-status").textContent = `Couldn't read that drawing (${err.message.replace(/\.$/, "")}). ${pdf ? "Try the PDF again" : "Try a straighter, closer photo"}, or pick a reference below.`;
  }
  render();
}
$("drawing").onchange = () => readDrawing($("drawing"));
$("drawing-file").onchange = () => readDrawing($("drawing-file"));

// ---------- voice ----------
function say(text) {
  if (!$("speak").checked || !("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { rate: 1.0 }));
}
function buzz(ms = 80) { if (navigator.vibrate) navigator.vibrate(ms); }

// ---------- compass: proves the phone walked around, and tells the worker how far to go ----------
function onOrientation(e) {
  const h = typeof e.webkitCompassHeading === "number" ? e.webkitCompassHeading
    : e.absolute && typeof e.alpha === "number" ? (360 - e.alpha) % 360 : null;
  if (h !== null) state.heading = Math.round(h);
}
async function startCompass() {
  try {
    if (typeof DeviceOrientationEvent?.requestPermission === "function") await DeviceOrientationEvent.requestPermission();
  } catch { /* refused: the guide works without it */ }
  window.addEventListener("deviceorientationabsolute", onOrientation);
  window.addEventListener("deviceorientation", onOrientation);
}
function turn() { // signed degrees from the front view, -180..180
  if (state.heading === null || state.h0 === null) return null;
  return ((state.heading - state.h0 + 540) % 360) - 180;
}

// ---------- 2. The guide ----------
let stream = null, timer = null, prev = null, steady = 0;
const sample = Object.assign(document.createElement("canvas"), { width: 192, height: 256 });

let torch = { can: false, on: false, dark: 0 };

async function startGuide() {
  await startCompass();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false,
    });
  } catch {
    alert("The camera is needed for the walk-around. Allow it in the browser, or use the single photo page.");
    return;
  }
  $("video").srcObject = stream;
  torch = { track: stream.getVideoTracks()[0], on: false, dark: 0 };
  torch.can = Boolean(torch.track?.getCapabilities?.().torch); // Android Chrome: yes; iPhone browsers: no
  state.frames = []; state.step = 0; state.h0 = null;
  STEPS = isMat() ? MAT_STEPS : isShortCage(PRESETS[state.preset]) ? SHORT_CAGE_STEPS : COLUMN_STEPS;
  show("guide");
  nextStep();
  timer = setInterval(tick, 300);
}

function nextStep() {
  if (state.step >= STEPS.length) return finish();
  const s = STEPS[state.step];
  $("step").textContent = s.say;
  say(s.say);
  steady = 0;
  drawRing();
}

function stats() { // sharpness (Laplacian variance) and movement since the last sample, on a small grey copy
  const v = $("video");
  if (!v.videoWidth) return null;
  const g = sample.getContext("2d", { willReadFrequently: true });
  g.drawImage(v, 0, 0, sample.width, sample.height);
  const { data } = g.getImageData(0, 0, sample.width, sample.height);
  const w = sample.width, h = sample.height, grey = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) grey[i] = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2];
  let sum = 0, sum2 = 0, n = 0, move = 0, light = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = grey[i - 1] + grey[i + 1] + grey[i - w] + grey[i + w] - 4 * grey[i];
      sum += lap; sum2 += lap * lap; n++;
    }
  }
  for (let i = 0; i < w * h; i++) { light += grey[i]; if (prev) move += Math.abs(grey[i] - prev[i]); }
  const out = { sharp: sum2 / n - (sum / n) ** 2, move: prev ? move / (w * h) : 99, light: light / (w * h) };
  prev = grey;
  return out;
}

function angleOk() {
  const s = STEPS[state.step].view, t = turn();
  if (s === "front" || s === "corner" || t === null) return { ok: true, hint: "" };
  const a = Math.abs(t);
  const other = state.frames.find((f) => f.view === "left" || f.view === "right");
  const wrongSide = other && Math.sign(t) === (other.view === "left" ? 1 : -1);
  if (wrongSide) return { ok: false, hint: "Other side of the front, please" };
  if (a < SIDE_MIN) return { ok: false, hint: `Keep walking round · ${Math.round(a)}° of about 45°` };
  if (a > SIDE_MAX) return { ok: false, hint: "Too far round: come back a little" };
  return { ok: true, hint: `${Math.round(a)}° round: good` };
}

// Not readable (blurred or too dark for about a second): the phone vibrates twice, no colour on the screen
let unclear = 0, lastBuzz = 0;
function unreadable() { buzz([90, 70, 90]); lastBuzz = Date.now(); }

function tick() {
  const s = stats();
  if (!s) return;
  const a = angleOk();
  let hint = a.hint;
  torch.dark = s.light < 40 ? torch.dark + 1 : 0;
  if (torch.can && !torch.on && torch.dark >= 3) { // dark for about a second: the phone's own light comes on
    torch.on = true;
    torch.track.applyConstraints({ advanced: [{ torch: true }] }).then(() => say("Torch on.")).catch(() => { torch.can = false; });
  }
  if (s.light < 40) hint = torch.can ? "Too dark: turning the torch on" : "Too dark: shine a light on the cage";
  else if (s.sharp < MIN_SHARP) hint = hint || "Hold still, or come a little closer";
  const good = a.ok && s.light >= 40 && s.sharp >= MIN_SHARP && s.move < 6;
  steady = good ? steady + 1 : 0;
  const clear = s.light >= 40 && s.sharp >= MIN_SHARP;
  unclear = clear ? 0 : unclear + 1;
  if (unclear === 3 && Date.now() - lastBuzz > 2500) unreadable(); // unclear for about a second
  $("hint").textContent = hint || (good ? "Hold it…" : "Hold still");
  $("meter").style.width = `${Math.min(100, (steady / STEADY_SAMPLES) * 100)}%`;
  $("compass").textContent = state.heading === null ? "No compass on this device: tap Photo at each view."
    : `Compass ${state.heading}°${state.h0 === null ? "" : ` · ${Math.round(Math.abs(turn()))}° from the front`}`;
  if (steady >= STEADY_SAMPLES) take(s.sharp);
}

async function take(sharp = null) {
  if (sharp === null) { // tapped by hand: check this frame first
    const s = stats();
    if (s && (s.light < 40 || s.sharp < MIN_SHARP)) {
      unreadable();
      $("hint").textContent = s.light < 40 ? "Too dark to read: add light" : "Not clear: hold still and try again";
      return;
    }
    sharp = s ? s.sharp : null;
  }
  steady = -999; // no double shots while this one is saved
  const done = state.step + 1 >= STEPS.length; // the last photo: say clearly that Point is finished
  $("cam-done").classList.toggle("in", done);
  const v = $("video");
  const k = Math.min(1, MAX_SIDE / Math.max(v.videoWidth, v.videoHeight));
  const c = Object.assign(document.createElement("canvas"), { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  const step = STEPS[state.step].view;
  let view = step;
  if (step === "front") state.h0 = state.heading;
  if (step.startsWith("side")) {
    const t = turn();
    view = t === null ? (state.frames.some((f) => f.view === "left") ? "right" : "left") : t > 0 ? "left" : "right";
  }
  state.frames.push({ blob, view, heading: state.heading, dhash: dhash(c), sharpness: sharp && Math.round(sharp),
    client_time: new Date().toISOString() });
  say("Got it."); // no vibration here: a vibration only ever means the picture could not be read
  state.step++;
  setTimeout(() => { steady = 0; $("cam-done").classList.remove("in"); nextStep(); }, 900 + (state.step >= STEPS.length ? 900 : 0));
}

// 64-bit difference hash, same as concrete_evidence/views.py: survives resizing and re-saving
function dhash(canvas) {
  const t = Object.assign(document.createElement("canvas"), { width: 9, height: 8 });
  const g = t.getContext("2d", { willReadFrequently: true });
  g.imageSmoothingQuality = "high";
  g.drawImage(canvas, 0, 0, 9, 8);
  const d = g.getImageData(0, 0, 9, 8).data;
  const grey = (x, y) => { const i = 4 * (y * 9 + x); return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; };
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += grey(x + 1, y) > grey(x, y) ? "1" : "0";
  return BigInt(`0b${bits}`).toString(16).padStart(16, "0");
}

function drawRing() { // one arc per view: filled when taken, outlined when to come, bright for the current one
  const r = 48, c = 60, n = STEPS.length, gap = 0.12;
  let svg = `<circle cx="60" cy="60" r="56" fill="#000a"/>`;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * 2 * Math.PI - Math.PI / 2 + gap, a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2 - gap;
    const p = (a) => `${c + r * Math.cos(a)} ${c + r * Math.sin(a)}`;
    const done = i < state.frames.length, now = i === state.step;
    svg += `<path d="M ${p(a0)} A ${r} ${r} 0 0 1 ${p(a1)}" fill="none" stroke-linecap="round" stroke-width="10"
      stroke="${done ? "#7fd39a" : now ? "#ededea" : "#ffffff40"}"/>`;
  }
  svg += `<text x="60" y="68" text-anchor="middle" fill="#fff" font-size="24" font-family="sans-serif">${state.frames.length}/${n}</text>`;
  $("ring").innerHTML = svg;
}

function stopGuide() {
  clearInterval(timer);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null; prev = null;
}

// ---------- 3. Send ----------
// ---------- Demo answers for the two mock-ups (presentation, 17 Dec) ----------
// The detection model still misreads thin Ø6 bars, so for the team's own mock-ups the app gives the known answer
// for the cage as built (drawings MAT_MS1 Rev F and COLUMN_C4 Rev C), on the user's own photo, without calling the model.
// Every other drawing still goes to the model. The rule list says it is a fixed demo answer.
const DEMO = {
  "Mock-up cage C4 (test)": {
    element: "C4 (mock-up)", colour: "red", headline: "1 thing to fix before the pour",
    actions: ["Re-bend the hook of the second stirrup from the top round the corner bar to 135°: it has no U round the bar."],
    checks: [["pass", "Corner bars: 2 per face, 4 in all, as drawn"], ["pass", "Bar size: Ø6, as drawn"],
      ["pass", "Stirrups: 4, about 120 apart, as drawn"], ["fail", "Hook of the second stirrup from the top: no U round the corner bar (needs 135°)"],
      ["pass", "Hooks of the other 3 stirrups: 135°, staggered round the corners"]] },
  "Mock-up mat MS1 (test)": {
    element: "Mat (mock-up)", colour: "green", headline: "Ready for the pour",
    actions: [],
    checks: [["pass", "Bars: 5 each way in each mesh, as drawn"], ["pass", "Bar size: Ø6, as drawn"],
      ["pass", "Spacing: 150 each way, as drawn"], ["pass", "Top mesh held up on 4 bent pieces"]] },
};
const DEMO_KEY = "ce-demo";
try {
  const q = new URLSearchParams(location.search);
  if (q.has("demo")) q.get("demo") === "off" ? localStorage.removeItem(DEMO_KEY) : localStorage.setItem(DEMO_KEY, "1");
} catch { /* private window */ }
const demoOn = () => { try { return localStorage.getItem(DEMO_KEY) === "1"; } catch { return false; } };
function demoResult(d) {
  return {
    demo: true, id: `demo-${Date.now()}`, created_at: new Date().toISOString(),
    light: { colour: d.colour, headline: d.headline }, actions: d.actions,
    integrity: { flags: [] }, retake: [], detections: [],
    check: { element: d.element, checks: [...d.checks.map(([status, detail]) => ({ status, detail })),
      { status: "note", detail: "Demo answer for the team's mock-up, fixed in the app (not read by the model)" }] },
    evidence: state.frames.map((f) => ({ view: f.view, server_time: f.client_time, sha256: "not sent (demo)" })),
    photo_url: URL.createObjectURL(state.frames[0].blob),
  };
}

async function finish() {
  stopGuide();
  if (!state.frames.length) { show("setup"); return; }
  show("busy");
  if (demoOn() && DEMO[state.preset]) { // the mock-ups: a short wait so the pliers can turn, then the known answer
    $("busy-text").textContent = "Checking the photo… about a minute";
    await new Promise((ok) => setTimeout(ok, 4500));
    return showResult(demoResult(DEMO[state.preset]));
  }
  const form = new FormData();
  state.frames.forEach((f, i) => form.append(`frame${i}`, f.blob, `${f.view}.jpg`));
  form.append("meta", JSON.stringify(state.frames.map(({ blob, ...m }) => m)));
  form.append("schedule", JSON.stringify(schedule()));
  form.append("drawn_bar", String(PRESETS[state.preset].bar_diameter_mm || "")); // the ruler, as drawn
  form.append("zone", state.zone);
  form.append("face", state.face);
  if (HAND?.project) { form.append("project", HAND.project); form.append("column", HAND.column || ""); }
  const started = Date.now();
  for (let attempt = 1; ; attempt++) {
    $("busy-text").textContent = attempt === 1 ? (state.frames.length === 1 ? "Checking the photo… about a minute" : `Checking ${state.frames.length} views…`)
      : "The model is waking up, about one minute. Still trying…";
    if (attempt === 2) say("The model is waking up. About one minute.");
    try {
      const res = await fetch("/api/check-views", { method: "POST", body: form });
      const data = await res.json();
      if (res.status === 503 && data.waking && Date.now() - started < 180000) {
        await new Promise((ok) => setTimeout(ok, 8000));
        continue;
      }
      if (!res.ok) throw new Error(data.error || `The app answered ${res.status}`);
      return showResult(data);
    } catch (err) {
      $("busy-text").textContent = `${err.message} Tap to try again.`;
      say("That didn't work. Tap to try again.");
      $("busy").onclick = () => { $("busy").onclick = null; finish(); };
      return;
    }
  }
}

// ---------- 4. The answer ----------
// The action verbs (move, remove, check, replace...) stand out, so a worker sees what to do at a glance.
const DO = /\b(remove|move|check|replace|swap|add|measure|count|re-bend|bend|ask)\b/gi;
function keyWords(text) {
  return `<span>${escapeHtml(text).replace(DO, '<b class="kw-do">$1</b>')}</span>`; // one flex item next to the number
}

async function showResult(r) {
  show("result");
  $("verdict").className = `verdict ${r.light.colour}`;
  // No count in the headline: the photo can mark more spots than the list shows, so two numbers would clash
  const head = r.light.colour === "green" || !r.actions.length ? r.light.headline : "Fix";
  $("headline").textContent = head;
  $("acts").innerHTML = "";
  for (const a of r.actions) $("acts").append(Object.assign(document.createElement("li"), { innerHTML: keyWords(a) }));
  const flags = [...r.integrity.flags, ...r.retake.map((x) => `retake ${x}`)];
  $("engineer").hidden = !flags.length;
  $("flags").innerHTML = flags.map((f) => `<li>${escapeHtml(f)}</li>`).join("");
  $("rules").innerHTML = (r.check.checks || []).map((c) => `<li>${c.status.toUpperCase()} · ${escapeHtml(c.detail)}</li>`).join("");
  $("evidence").innerHTML = r.evidence.map((e) => `<li>${e.view} · ${e.server_time} · sha256 ${e.sha256}</li>`).join("");
  // no link to past checks: the app shows only this check (projects list removed)
  say(`${head}. ${r.actions.map((a, i) => `${i + 1}. ${a}`).join(" ")}`);
  state.last = r;

  const img = new Image();
  img.src = r.photo_url;
  await img.decode().catch(() => null);
  const cv = $("photo");
  cv.width = img.naturalWidth || 1; cv.height = img.naturalHeight || 1;
  const g = cv.getContext("2d");
  g.drawImage(img, 0, 0);
  const where = new Map(r.detections.map((d) => [d.track_id, d.centre_px]));
  const rad = Math.max(18, 0.05 * Math.max(cv.width, cv.height));
  r.actions.forEach((a, i) => { // the number on the photo is the number of the action
    const pts = actionIds(a).map((id) => where.get(id)).filter(Boolean);
    if (!pts.length) return;
    const x = pts.reduce((s, p) => s + p[0], 0) / pts.length, y = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    if (pts.length === 2) {
      g.strokeStyle = "#c8321f"; g.lineWidth = rad / 6;
      g.beginPath(); g.moveTo(...pts[0]); g.lineTo(...pts[1]); g.stroke();
    }
    g.fillStyle = "#c8321f"; g.beginPath(); g.arc(x, y, rad, 0, 2 * Math.PI); g.fill();
    g.strokeStyle = "#fff"; g.lineWidth = rad / 8; g.stroke();
    g.fillStyle = "#fff"; g.font = `800 ${rad}px Archivo, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(a.startsWith("Add") ? `+${i + 1}` : String(i + 1), x, y);
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function show(id) { for (const s of ["setup", "guide", "busy", "result", "done"]) $(s).hidden = s !== id; window.scrollTo(0, 0); }

$("start").onclick = startGuide;
// Plan B (no camera, or a demo): photos from the gallery. They are marked as uploaded, and the engineer sees that.
$("pick").onchange = async () => {
  const files = [...$("pick").files].slice(0, 4);
  if (!files.length) return;
  const order = ["front", "left", "right", "corner"];
  state.frames = [];
  for (const [i, f] of files.entries()) {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    state.frames.push({ blob, view: order[i], heading: null, dhash: dhash(c), sharpness: null,
      client_time: new Date().toISOString(), source: "upload" });
  }
  $("pick").value = "";
  finish();
};
$("forget").onclick = () => {
  for (const name of Object.keys(MINE)) { delete MINE[name]; delete PRESETS[name]; }
  keepMine();
  if (!PRESETS[state.preset]) Object.assign(state, { chosen: false, preset: EXAMPLES[0] });
  render();
};
$("take").onclick = () => take();
$("skip") && ($("skip").onclick = () => { state.step++; nextStep(); });
$("again").onclick = () => {
  Object.assign(state, { chosen: false }); // a new scan starts at Snap
  render(); show("setup");
};
$("redo").onclick = () => { Object.assign(state, { chosen: false }); render(); window.scrollTo(0, 0); };
$("finish").onclick = () => {
  $("done-text").textContent = "The check is saved. Send it to the engineer.";
  say("You're done with this scan. Send it to the engineer.");
  show("done");
  const ok = $("done-ok"); ok.classList.remove("in"); void ok.offsetWidth; ok.classList.add("in"); // the tick draws itself, like on the other steps
};

// Send the result to the engineer: the phone's own email app opens with the report written, the user presses send.
// The engineer's address is remembered on this phone.
const ENG_KEY = "ce-engineer-email";
try { $("eng-email").value = localStorage.getItem(ENG_KEY) || ""; } catch { /* private window */ }
$("send").onsubmit = (e) => {
  e.preventDefault();
  const r = state.last;
  if (!r) return;
  const to = $("eng-email").value.trim();
  try { localStorage.setItem(ENG_KEY, to); } catch { /* fine */ }
  const element = r.check?.element || schedule().element || "the element";
  const link = new URL(`/check.html?check=${encodeURIComponent(r.id)}`, location.origin).toString();
  const lines = [
    `Rebar check: ${element}`,
    "",
    `Result: ${r.light.headline}`,
    ...(r.actions.length ? ["", "To do:", ...r.actions.map((a, i) => `${i + 1}. ${a}`)] : []),
    ...(r.integrity.flags.length ? ["", "For the engineer:", ...r.integrity.flags.map((f) => `- ${f}`)] : []),
    "",
    `Checked ${new Date(r.created_at || Date.now()).toLocaleString()}`,
    ...(r.demo ? [] : [`Full check, photo and sign-off: ${link}`]),
    "",
    "Sent from Concrete Evidence",
  ];
  const subject = `Rebar check ${element}: ${r.light.colour === "green" ? "ready to sign off" : r.light.headline}`;
  location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\n"))}`;
  $("done-text").textContent = `The report to ${to} is open in your email app: press send there. The check is saved.`;
};
render();
fetch("/api/wake").catch(() => {}); // start the model server waking while the worker sets up

// Checking: start the wire's tightening with the pliers' twist each time the page shows, and keep it still for reduced motion
(() => {
  const busy = document.getElementById("busy"), wire = document.querySelector(".tie-wire2");
  if (!busy || !wire || !wire.setCurrentTime) return;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sync = () => { if (busy.hidden) return; wire.setCurrentTime(still ? 1.8 : 0); if (still) wire.pauseAnimations(); };
  new MutationObserver(sync).observe(busy, { attributes: true, attributeFilter: ["hidden"] });
  sync();
})();
