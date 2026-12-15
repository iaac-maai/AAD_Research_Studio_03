// Concrete Evidence page: build the schedule with a form, send one photo to /api/check, show the result, save each
// person's decision. Same API as before (see 03_app/README.md); only the page changed.

const $ = (id) => document.getElementById(id);
const MAX_SIDE = 2048; // photos are shrunk to this before upload: faster, and enough for the model
let current = null; // the check on screen
const PROJECT = new URLSearchParams(location.search).get("project"); // set when the check belongs to a project

// ---- The schedule ------------------------------------------------------------------------------------------------
// The format is live/schedule.schema.json. The server checks it again (lib/schedule.js); RULES mirrors its limits so
// the form can say what is wrong before the photo is sent. Keep the two in step if the schema changes.
const BAR_SIZES = [6, 8, 10, 12, 14, 16, 20, 25, 28, 32, 40];
const TIE_SIZES = [5, 6, 8, 10, 12, 14, 16];
const RULES = {
  column_b: [150, 2000, "Width b"], column_h: [150, 2000, "Depth h"], cover_mm: [10, 100, "Cover"],
  clear_height_mm: [500, 20000, "Clear height"], bar_count: [2, 20, "Bars on this face"],
  bar_spacing_mm: [30, 600, "Bar spacing"], tie_end: [30, 400, "Tie spacing in the end zone"],
  tie_middle: [30, 600, "Tie spacing in the middle"], hook_tail_factor: [3, 20, "Hook tail"],
};
const PRESETS = {
  c1: { // the app's example: the common Ø12 column bar, EC8 DCM end zone at most 8 × 12 = 96 mm
    element: "Column C1", column_mm: [400, 400], cover_mm: 30, clear_height_mm: 3000, ductility: "DCM",
    bar_diameter_mm: 12, bar_count: 3, bar_spacing_mm: 155, tie_diameter_mm: 8, tie_spacing_mm: { end: 90, middle: 180 },
    spacing_tol_mm: 25, diameter_tol_mm: 5, hook_angle: 135, hook_tail_factor: 10,
  },
  mockup: { // MC1, the cage Diego built (mockup/cage_mockup.py): 300 x 300, 3 x Ø6 per face at 111 mm, ties Ø6
    element: "MC1", column_mm: [300, 300], cover_mm: 30, clear_height_mm: 1200, ductility: "DCM",
    bar_diameter_mm: 6, bar_count: 3, bar_spacing_mm: 111, tie_diameter_mm: 6, tie_spacing_mm: { end: 45, middle: 90 },
    spacing_tol_mm: 25, diameter_tol_mm: 5, hook_angle: 135, hook_tail_factor: 10,
  },
};

const F = {
  element: $("s-element"), b: $("s-b"), h: $("s-h"), cover: $("s-cover"), height: $("s-height"), city: $("s-city"),
  count: $("s-count"), spacing: $("s-spacing"), tieEnd: $("s-tie-end"), tieMid: $("s-tie-mid"), tail: $("s-tail"),
  tolSpacing: $("s-tol-spacing"), tolDia: $("s-tol-dia"), tolTie: $("s-tol-tie"),
};
let cityCountry = null; // set when a town is picked from the list
let spacingAuto = true; // bar spacing follows the section until someone types their own

function chips(el, sizes, onPick) {
  el.replaceChildren(...sizes.map((s) => {
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("role", "radio"); b.dataset.v = s; b.textContent = `Ø${s}`;
    b.setAttribute("aria-checked", "false");
    b.addEventListener("click", () => { setChip(el, s); onPick?.(); });
    return b;
  }));
}
function setChip(el, v) { for (const b of el.children) b.setAttribute("aria-checked", String(Number(b.dataset.v) === Number(v))); }
function chipValue(el) { const b = el.querySelector("[aria-checked=true]"); return b ? Number(b.dataset.v) : null; }
const radio = (name) => document.querySelector(`input[name=${name}]:checked`)?.value ?? null;
const setRadio = (name, v) => { const r = document.querySelector(`input[name=${name}][value="${v}"]`); if (r) r.checked = true; };
const num = (el) => (el.value.trim() === "" ? null : Number(el.value));

chips($("s-bar"), BAR_SIZES, changed);
chips($("s-tie"), TIE_SIZES, changed);

// Bar sizes we have measured over the ribs with a caliper (mm). The scale from the bar width uses this, the
// Eurocode limits keep the nominal size. Ø6 of the mock-up: 6.5 mm (Diego, 9 Dec 2026).
const OUTER_MM = { 6: 6.5 };

// Form → schedule object (empty fields are left out, as the schema allows)
function readForm() {
  const s = {};
  const put = (k, v) => { if (v !== null && v !== "" && !(typeof v === "number" && Number.isNaN(v))) s[k] = v; };
  put("element", F.element.value.trim());
  const b = num(F.b), h = num(F.h);
  if (b !== null || h !== null) s.column_mm = [b ?? h, h ?? b];
  put("cover_mm", num(F.cover));
  put("clear_height_mm", num(F.height));
  if (F.city.value.trim()) { s.city = F.city.value.trim(); if (cityCountry) s.country = cityCountry; }
  put("ductility", radio("ductility"));
  put("bar_diameter_mm", chipValue($("s-bar")));
  put("bar_outer_mm", OUTER_MM[s.bar_diameter_mm] ?? null); // the width the photo shows: over the ribs
  put("bar_count", num(F.count));
  put("bar_spacing_mm", num(F.spacing));
  put("tie_diameter_mm", chipValue($("s-tie")));
  const te = num(F.tieEnd), tm = num(F.tieMid);
  if (te !== null || tm !== null) s.tie_spacing_mm = { end: te, middle: tm };
  put("hook_angle", radio("hook") === null ? null : Number(radio("hook")));
  put("hook_tail_factor", num(F.tail));
  put("spacing_tol_mm", num(F.tolSpacing));
  put("diameter_tol_mm", num(F.tolDia));
  put("tie_tol_mm", num(F.tolTie));
  return s;
}

// Schedule object → form (from a preset, the last one used, or pasted JSON)
function fillForm(s) {
  const v = (el, x) => { el.value = x ?? ""; };
  v(F.element, s.element);
  v(F.b, s.column_mm?.[0]); v(F.h, s.column_mm?.[1]);
  v(F.cover, s.cover_mm); v(F.height, s.clear_height_mm);
  v(F.city, s.city); cityCountry = s.city ? (s.country || null) : null;
  setRadio("ductility", s.ductility || "DCM");
  setChip($("s-bar"), s.bar_diameter_mm ?? 12);
  v(F.count, s.bar_count);
  v(F.spacing, s.bar_spacing_mm);
  setChip($("s-tie"), s.tie_diameter_mm ?? 8);
  v(F.tieEnd, s.tie_spacing_mm?.end); v(F.tieMid, s.tie_spacing_mm?.middle);
  setRadio("hook", s.hook_angle ?? 135);
  v(F.tail, s.hook_tail_factor);
  v(F.tolSpacing, s.spacing_tol_mm); v(F.tolDia, s.diameter_tol_mm); v(F.tolTie, s.tie_tol_mm);
  // a spacing from the drawing is kept as it is; with none, it follows the section
  spacingAuto = s.bar_spacing_mm == null;
  changed();
}

// Centre-to-centre spacing of the bars along one face, from the section: (b − 2 cover − 2 Ø tie − Ø bar) / (n − 1)
function autoSpacing(s) {
  const b = s.column_mm?.[0], c = s.cover_mm, t = s.tie_diameter_mm, d = s.bar_diameter_mm, n = s.bar_count;
  if (!b || c == null || !t || !d || !n || n < 2) return null;
  const x = (b - 2 * c - 2 * t - d) / (n - 1);
  return x > 0 ? Math.round(x) : null;
}

// Plain-language problems, the same limits the server uses. Each one names the field to mark.
function problems(s) {
  const out = [];
  const range = (key, value, el) => {
    if (value == null) return;
    const [lo, hi, name] = RULES[key];
    if (!Number.isFinite(value) || value < lo || value > hi) out.push({ el, text: `${name} must be between ${lo} and ${hi}.` });
  };
  if (!s.bar_diameter_mm) out.push({ el: $("s-bar"), text: "Pick the main bar size." });
  if (PROJECT && !s.element) out.push({ el: F.element, text: "Give the column its mark from the drawing, e.g. C1." });
  range("column_b", s.column_mm?.[0], F.b); range("column_h", s.column_mm?.[1], F.h);
  range("cover_mm", s.cover_mm, F.cover); range("clear_height_mm", s.clear_height_mm, F.height);
  if (s.bar_count != null && !Number.isInteger(s.bar_count)) out.push({ el: F.count, text: "Bars on this face must be a whole number." });
  range("bar_count", s.bar_count, F.count); range("bar_spacing_mm", s.bar_spacing_mm, F.spacing);
  if (s.tie_spacing_mm) {
    if (s.tie_spacing_mm.end == null) out.push({ el: F.tieEnd, text: "Give the tie spacing in the end zone too." });
    if (s.tie_spacing_mm.middle == null) out.push({ el: F.tieMid, text: "Give the tie spacing in the middle too." });
    range("tie_end", s.tie_spacing_mm.end, F.tieEnd); range("tie_middle", s.tie_spacing_mm.middle, F.tieMid);
  }
  range("hook_tail_factor", s.hook_tail_factor, F.tail);
  for (const [k, el] of [["spacing_tol_mm", F.tolSpacing], ["diameter_tol_mm", F.tolDia], ["tie_tol_mm", F.tolTie]]) {
    if (s[k] != null && s[k] < 0) out.push({ el, text: "Tolerances can't be negative." });
  }
  return out;
}

function summaryText(s) {
  const parts = [s.element || "Column"];
  if (s.column_mm) parts.push(`${s.column_mm[0]} × ${s.column_mm[1]}`);
  if (s.bar_diameter_mm) parts.push(`${s.bar_count ? `${s.bar_count} × ` : ""}Ø${s.bar_diameter_mm} per face${s.bar_spacing_mm ? ` at ${s.bar_spacing_mm}` : ""}`);
  if (s.tie_diameter_mm) parts.push(`Ø${s.tie_diameter_mm} ties${s.tie_spacing_mm ? ` at ${s.tie_spacing_mm.end ?? "?"} / ${s.tie_spacing_mm.middle ?? "?"}` : ""}`);
  if (s.hook_angle) parts.push(`${s.hook_angle}° hooks`);
  parts.push(s.city ? s.city : "site from photo GPS");
  const zone = radio("zone") === "middle" ? "middle zone" : "end zone";
  return `${parts.join(" · ")}. Face ${radio("face")}, ${zone}.`;
}

// Eurocode hints: rough limits so the person sees them while typing. The server's check is the one that counts.
function hints(s) {
  const d = s.ductility, dbL = s.bar_diameter_mm, dbw = s.tie_diameter_mm;
  const min = s.column_mm ? Math.min(...s.column_mm) : null;
  const b0 = min != null && s.cover_mm != null && dbw ? min - 2 * s.cover_mm - dbw : null;
  $("ductility-hint").textContent = d === "DCM" || d === "DCH"
    ? "Eurocode 2 and Eurocode 8: the seismic rules apply on top." : "Eurocode 2 only: no seismic detailing rules.";
  const tie = $("tie-hint");
  const lines = [];
  if ((d === "DCM" || d === "DCH") && dbL) {
    const lim = d === "DCH" ? Math.min(b0 ? b0 / 3 : Infinity, 125, 6 * dbL) : Math.min(b0 ? b0 / 2 : Infinity, 175, 8 * dbL);
    const over = s.tie_spacing_mm?.end != null && s.tie_spacing_mm.end > lim;
    lines.push(`${over ? "Over the" : "Eurocode 8"} ${d} end-zone limit${over ? "" : " is"} about <b>${Math.floor(lim)} mm</b>${over ? `: ${s.tie_spacing_mm.end} mm is too wide` : ""}.`);
    tie.classList.toggle("warn", over);
  } else tie.classList.remove("warn");
  if (dbL && min) {
    const lim = Math.min(20 * dbL, min, 400);
    lines.push(`Eurocode 2 limit elsewhere about <b>${lim} mm</b>.`);
  }
  tie.innerHTML = lines.join(" ");
  $("tail-hint").textContent = s.hook_tail_factor && dbw ? `${Math.round(s.hook_tail_factor * dbw)} mm with Ø${dbw} ties.` : "";
  const auto = autoSpacing(s);
  const far = auto != null && s.bar_spacing_mm != null && Math.abs(auto - s.bar_spacing_mm) > 5;
  $("spacing-hint").innerHTML = auto == null ? "" : spacingAuto
    ? `From the section: (b − 2 cover − 2 Ø tie − Ø bar) ÷ (bars − 1).`
    : far ? `The section gives about <b>${auto} mm</b>. <button type="button" class="tag-btn" id="use-auto">Use it</button>`
      : `Matches the section (about ${auto} mm).`;
  $("use-auto")?.addEventListener("click", () => { spacingAuto = true; changed(); });
}

function changed() {
  let s = readForm();
  $("spacing-auto").setAttribute("aria-pressed", String(spacingAuto));
  if (spacingAuto) {
    const a = autoSpacing(s);
    if (a != null && a >= 30 && a <= 600) { F.spacing.value = a; s = readForm(); }
  }
  hints(s);
  const list = problems(s);
  for (const el of Object.values(F)) el.removeAttribute("aria-invalid");
  for (const p of list) if (p.el.tagName === "INPUT") p.el.setAttribute("aria-invalid", "true");
  $("schedule-problems").replaceChildren(...list.map((p) => Object.assign(document.createElement("li"), { textContent: p.text })));
  $("schedule-problems").hidden = !list.length;
  $("schedule-summary").textContent = summaryText(s);
  if (document.activeElement !== $("schedule")) $("schedule").value = JSON.stringify(s, null, 2);
  railState();
  return { s, list };
}

document.querySelectorAll("#schedule-step input, input[name=zone], input[name=face]").forEach((el) => {
  if (el.id === "schedule" || el.id === "s-spacing") return;
  el.addEventListener("input", changed);
  el.addEventListener("change", changed);
});
F.spacing.addEventListener("input", () => { spacingAuto = false; changed(); });
$("spacing-auto").addEventListener("click", () => { spacingAuto = !spacingAuto; changed(); });
document.querySelectorAll("[data-step-for]").forEach((b) => b.addEventListener("click", () => {
  const el = $(b.dataset.stepFor);
  const v = (num(el) ?? 2) + Number(b.dataset.delta);
  el.value = Math.min(Number(el.max), Math.max(Number(el.min), v));
  changed();
}));

// Presets and the last schedule used
let lastUsed = null;
try { lastUsed = JSON.parse(localStorage.getItem("ce-schedule") || "null"); } catch { /* private window */ }
$("preset-last").hidden = !lastUsed;
document.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => {
  const p = b.dataset.preset === "last" ? lastUsed : PRESETS[b.dataset.preset];
  if (!p) return;
  fillForm(p);
  document.querySelectorAll("[data-preset]").forEach((x) => x.classList.toggle("on", x === b));
}));

// JSON: copy it out, or paste one in to fill the form
$("json-apply").addEventListener("click", () => {
  try {
    const s = JSON.parse($("schedule").value);
    if (!s || typeof s !== "object" || Array.isArray(s)) throw new Error();
    fillForm(s);
    $("json-status").textContent = "Form filled from the JSON.";
  } catch {
    $("json-status").textContent = "That isn't valid JSON. Check the brackets and commas.";
  }
});
$("json-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(JSON.stringify(readForm(), null, 2)); $("json-status").textContent = "Copied."; }
  catch { $("schedule").select(); $("json-status").textContent = "Select all and copy."; }
});

// Site city: suggestions from /api/cities (GeoNames)
let cityTimer = null, cityOptions = [], cityActive = -1;
function closeCities() { $("city-list").hidden = true; F.city.setAttribute("aria-expanded", "false"); cityActive = -1; }
function renderCities() {
  $("city-list").replaceChildren(...cityOptions.map((c, i) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option"); li.id = `city-${i}`;
    li.setAttribute("aria-selected", String(i === cityActive));
    li.append(document.createTextNode(c.name), Object.assign(document.createElement("span"), { textContent: c.country }));
    li.addEventListener("mousedown", (e) => { e.preventDefault(); pickCity(c); });
    return li;
  }));
  $("city-list").hidden = !cityOptions.length;
  F.city.setAttribute("aria-expanded", String(!!cityOptions.length));
  if (cityActive >= 0) F.city.setAttribute("aria-activedescendant", `city-${cityActive}`);
  else F.city.removeAttribute("aria-activedescendant");
}
function pickCity(c) {
  F.city.value = c.name; cityCountry = c.country;
  $("city-hint").textContent = `${c.name}, ${c.country}. The rules for this country and its seismic zone apply.`;
  closeCities(); changed();
}
F.city.addEventListener("input", () => {
  cityCountry = null;
  $("city-hint").textContent = "Picks the country and seismic zone. Empty: taken from the photo's GPS if it has one.";
  clearTimeout(cityTimer);
  const q = F.city.value.trim();
  if (q.length < 2) { cityOptions = []; return closeCities(); }
  cityTimer = setTimeout(async () => {
    try {
      const res = await fetch(`/api/cities?q=${encodeURIComponent(q)}`);
      if (res.status === 401) { location.href = "/login"; return; }
      cityOptions = res.ok ? await res.json() : [];
    } catch { cityOptions = []; }
    cityActive = -1; renderCities();
  }, 180);
});
F.city.addEventListener("keydown", (e) => {
  if ($("city-list").hidden) return;
  if (e.key === "ArrowDown") { e.preventDefault(); cityActive = Math.min(cityOptions.length - 1, cityActive + 1); renderCities(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); cityActive = Math.max(0, cityActive - 1); renderCities(); }
  else if (e.key === "Enter" && cityActive >= 0) { e.preventDefault(); pickCity(cityOptions[cityActive]); }
  else if (e.key === "Escape") closeCities();
});
F.city.addEventListener("blur", () => setTimeout(closeCities, 100));

// ---- The photo ---------------------------------------------------------------------------------------------------
function showPhoto(f) {
  if (!f) { $("preview").hidden = true; $("drop-empty").hidden = false; $("drop-change").hidden = true; return; }
  $("preview").src = URL.createObjectURL(f);
  $("preview").hidden = false; $("drop-empty").hidden = true; $("drop-change").hidden = false;
  railState();
}
$("photo").addEventListener("change", () => showPhoto($("photo").files[0]));
const drop = $("drop");
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files?.[0];
  if (!f || !/^image\/(jpeg|png)$/.test(f.type)) return;
  const dt = new DataTransfer(); dt.items.add(f); $("photo").files = dt.files;
  showPhoto(f);
});

async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * s);
  canvas.height = Math.round(bmp.height * s);
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((ok) => canvas.toBlob(ok, "image/jpeg", 0.9));
}

// Where the photo was taken, from its EXIF GPS, rounded to about 1 km: enough to pick the town and the seismic
// rules, not to point at the site. Used only for this check (the app never stores the coordinates). null if none.
async function photoGps(file) {
  try {
    const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (v.getUint16(0) !== 0xffd8) return null; // not a JPEG
    for (let p = 2; p + 4 < v.byteLength;) {
      const marker = v.getUint16(p), size = v.getUint16(p + 2);
      if (marker === 0xffe1 && v.getUint32(p + 4) === 0x45786966) return readGps(v, p + 10); // "Exif"
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
      p += 2 + size;
    }
  } catch { /* unreadable EXIF: no GPS */ }
  return null;
}
function readGps(v, tiff) {
  const le = v.getUint16(tiff) === 0x4949;
  const u16 = (o) => v.getUint16(tiff + o, le), u32 = (o) => v.getUint32(tiff + o, le);
  const tags = (ifd) => {
    const out = {};
    for (let i = 0, n = u16(ifd); i < n; i++) { const e = ifd + 2 + i * 12; out[u16(e)] = e; }
    return out;
  };
  const gpsAt = tags(u32(4))[0x8825];
  if (!gpsAt) return null;
  const g = tags(u32(gpsAt + 8));
  const deg = (e) => { const o = u32(e + 8); let d = 0; for (let k = 0; k < 3; k++) d += u32(o + 8 * k) / (u32(o + 8 * k + 4) || 1) / 60 ** k; return d; };
  const ref = (e) => String.fromCharCode(v.getUint8(tiff + e + 8));
  if (!g[2] || !g[4]) return null;
  const lat = deg(g[2]) * (g[1] && ref(g[1]) === "S" ? -1 : 1), lon = deg(g[4]) * (g[3] && ref(g[3]) === "W" ? -1 : 1);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
}

// ---- Sending the check -------------------------------------------------------------------------------------------
function say(el, text, kind = "") {
  el.textContent = text;
  el.className = `status ${kind}`;
  el.hidden = !text;
}

// The six steps from the website, lit one by one while the model works (Detect, Measure, Compare happen on the server)
let progressTimer = null;
function progress(at) {
  const steps = [...$("progress").children];
  steps.forEach((li, i) => { li.classList.toggle("done", i < at); li.classList.toggle("now", i === at); });
}
function startProgress() {
  $("progress").hidden = false;
  let at = 1; progress(at);
  clearInterval(progressTimer);
  progressTimer = setInterval(() => { if (at < 4) progress(++at); }, 1400);
}
function stopProgress(done) {
  clearInterval(progressTimer);
  if (done) { progress(5); setTimeout(() => { $("progress").hidden = true; }, 900); } else $("progress").hidden = true;
}

$("check-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const file = $("photo").files[0];
  if (!file) {
    say($("status"), "Take or choose a photo of the column face first.", "error");
    return $("photo-step").scrollIntoView({ block: "start" });
  }
  const { s, list } = changed();
  if (list.length) return say($("status"), "The schedule needs fixing first: see the list above.", "error");
  const schedule = { ...s };
  if (!schedule.city && schedule.lat == null) {
    const gps = await photoGps(file); // the shrunk upload has no EXIF, so read it from the original here
    if (gps) Object.assign(schedule, gps);
  }
  try { localStorage.setItem("ce-schedule", JSON.stringify(s)); } catch { /* fine */ }
  $("submit").disabled = true;
  const body = new FormData();
  body.append("photo", await shrink(file), file.name.replace(/\.\w+$/, "") + ".jpg");
  body.append("schedule", JSON.stringify(schedule));
  if (file.lastModified) body.append("taken", new Date(file.lastModified).toISOString()); // before shrink() re-dates it
  body.append("zone", radio("zone"));
  body.append("face", radio("face"));
  if (PROJECT) { body.append("project", PROJECT); body.append("column", (s.element || "").replace(/^column\s+/i, "")); }

  const started = Date.now();
  startProgress();
  let ok = false;
  try {
    for (let attempt = 1; ; attempt++) {
      say($("status"), attempt === 1 ? "Checking the photo…" : "The model is waking up, about one minute. Still trying…", "busy");
      const res = await fetch("/api/check", { method: "POST", body });
      if (res.status === 401) { location.href = "/login"; return; }
      let data = {};
      try { data = await res.json(); } catch { /* an error page, not JSON */ }
      if (res.status === 503 && data.waking && Date.now() - started < 180000) {
        await new Promise((r) => setTimeout(r, 10000));
        continue;
      }
      if (!res.ok) { say($("status"), data.error || `Something went wrong (error ${res.status}). Try again.`, "error"); return; }
      say($("status"), "");
      ok = true;
      await openCheck(data.id);
      loadHistory();
      return;
    }
  } catch {
    say($("status"), "No connection to the app. Check your internet and try again.", "error");
  } finally {
    stopProgress(ok);
    $("submit").disabled = false;
  }
});

// ---- The result --------------------------------------------------------------------------------------------------
const STATUS_LABEL = { pending: "Waiting for review", reviewed: "Reviewed", signed_off: "Signed off" };
const CHECK_LABEL = {
  bar_count: "Number of bars", bar_size: "Bar size", bar_spacing: "Bar spacing", tie_spacing: "Tie spacing",
  hooks: "Hooks", schedule_vs_code: "Schedule against Eurocode", ties: "Ties",
};
const label = (name) => CHECK_LABEL[name] || String(name).replace(/_/g, " ");
const two = (n) => String(n).padStart(2, "0");
const OLD_PHOTO_MIN = 30; // a photo file older than this is not a check of the cage as it is now
const ago = (min) => min < 120 ? `${min} minutes ago` : min < 2880 ? `${Math.round(min / 60)} hours ago` : `${Math.round(min / 1440)} days ago`;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

async function openCheck(id) {
  let next;
  try {
    const res = await fetch(`/api/checks/${id}`);
    if (res.status === 401) { location.href = "/login"; return; }
    if (!res.ok) throw new Error(String(res.status));
    next = await res.json();
  } catch {
    return say($("status"), "Couldn't open that check. Check your connection and try again.", "error");
  }
  current = next;
  const c = current.check || {};
  $("result").hidden = false;
  $("sign-step").hidden = false;

  const signed = current.review_status === "signed_off";
  const nFaults = Number(current.faults || 0);
  $("result-where").textContent = `${current.element || "Column"} · face ${current.face || "?"} · ${current.zone} zone`;
  // What only the engineer can decide: readings too close to the limit to call, and a photo that wasn't taken now
  const engineer = [];
  const close = (c.checks || []).filter((x) => x.near_limit).length;
  if (close) engineer.push(`${close} reading${close === 1 ? " is" : "s are"} too close to the limit to call from a photo`);
  if (c.photo?.age_min > OLD_PHOTO_MIN) engineer.push(`the photo is dated ${ago(c.photo.age_min)}, not taken just now`);
  const verdict = $("verdict");
  verdict.dataset.state = signed ? "signed_off" : nFaults ? "fail" : engineer.length ? "review" : "pass";
  verdict.textContent = signed ? "Signed off" : nFaults ? "Not ready" : engineer.length ? "Engineer" : "Ready";
  const also = engineer.length ? ` The engineer decides: ${engineer.join("; ")}.` : "";
  $("headline").textContent = signed ? `Ready for the pour. Signed by ${current.signed_off_by || "a reviewer"}.`
    : nFaults ? `${nFaults} ${nFaults === 1 ? "thing" : "things"} to fix before the pour.${also}`
      : engineer.length ? `Nothing to fix for sure.${also}` : "All checks pass. The engineer still signs before the pour.";
  const when = new Date(current.created_at).toLocaleString();
  const scale = c.scale?.source === "markers" ? "measured with the markers"
    : c.scale?.source ? "scale from the bar size (no markers seen)" : "no scale";
  $("result-meta").textContent = `${when} · ${current.pieces} pieces found · ${scale} · ${STATUS_LABEL[current.review_status] || current.review_status}`;
  $("result-photo").src = current.photo_url;
  showPieces(current);

  $("fixes").replaceChildren(...(c.fixes?.length
    ? c.fixes.map((t, i) => el("li", {}, el("span", { className: "num", textContent: two(i + 1) }), el("span", { textContent: t })))
    : [el("li", { className: "none", textContent: "No faults found." })]));

  $("all-checks").replaceChildren(...(c.checks || []).map((x) => {
    const li = el("li", {}, el("span", { textContent: label(x.check) }), el("span", { className: "res", textContent: x.near_limit ? "engineer" : x.status }));
    li.dataset.state = x.status;
    if (x.detail) li.append(el("span", { className: "detail", textContent: x.detail }));
    return li;
  }));

  // Review: one confirm / reject per fault
  const latest = new Map((current.reviews || []).map((r) => [r.fault_index, r]));
  const faults = (c.checks || []).map((x, i) => ({ ...x, i })).filter((x) => x.status === "fail");
  $("faults").replaceChildren(...faults.map((f, n) => {
    const seg = el("div", { className: "seg" });
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", `Decision on ${label(f.check)}`);
    for (const d of ["confirm", "reject"]) {
      const id = `f${f.i}-${d}`;
      const input = el("input", { type: "radio", name: `f${f.i}`, value: d, id, disabled: signed });
      input.checked = latest.get(f.i)?.decision === d;
      input.addEventListener("change", decidedCount);
      seg.append(input, el("label", { htmlFor: id, textContent: d === "confirm" ? "Confirm · wrong on site" : "Reject · the app is wrong" }));
    }
    const note = el("input", { type: "text", placeholder: "Note (optional)", maxLength: 500, className: "note", disabled: signed });
    note.dataset.fault = f.i;
    note.value = latest.get(f.i)?.note || "";
    note.setAttribute("aria-label", `Note on ${label(f.check)}`);
    const by = latest.get(f.i);
    return el("li", {}, el("span", { className: "num", textContent: two(n + 1) }), el("strong", { textContent: label(f.check) }),
      el("p", { textContent: f.detail || "" }), seg, note,
      el("p", { className: "by", textContent: by ? `Last decision: ${by.decision} by ${by.reviewer}` : "" }));
  }));
  if (!faults.length) $("faults").replaceChildren(el("li", { className: "empty", textContent: "No faults to review. The face can be signed off." }));
  $("save-review").hidden = signed || !faults.length;
  $("sign-off").hidden = signed;
  decidedCount();
  say($("review-status"), signed ? `Signed off by ${current.signed_off_by}.` : "", signed ? "ok" : "");
  railState();
  $("result").scrollIntoView({ behavior: "smooth", block: "start" });
}

function decidedCount() {
  const total = document.querySelectorAll("#faults .seg").length;
  const done = document.querySelectorAll("#faults input[type=radio]:checked").length;
  $("decided").textContent = total ? `${done} of ${total} decided` : "";
  $("sign-off").disabled = done < total;
  $("sign-off").title = done < total ? "Decide every fault first" : "";
}

// ---- Pieces: colour by angle, and measurements --------------------------------------------------------------------
// Angles are measured against the main bar direction (the photo may be tilted), from 0 (along) to 90 (across).
const BANDS = [
  { key: "along", label: "Along the main bars", range: "0–15°", colour: "#5aa9e6" },
  { key: "across", label: "Across, like ties", range: "75–90°", colour: "#f2d034" },
  { key: "diagonal", label: "Diagonal: a bend, a hook or a tilted bar", range: "15–75°", colour: "#e0569b" },
  { key: "unknown", label: "No direction (outline too small)", range: "", colour: "#9a9a95" },
];
const BAND = Object.fromEntries(BANDS.map((b) => [b.key, b]));
const SIZES = [6, 8, 10, 12, 14, 16, 20, 25, 28, 32, 40];
const PIECE_LABEL = { bar: "Bar", tie: "Tie", stirrup: "Tie", hook_90: "Hook 90°", hook_135: "Hook 135°" };
const SVG = "http://www.w3.org/2000/svg";

// The main direction: the average of the bars' angles, on the doubled angle so 179° and 1° agree
function mainAngle(dets) {
  const bars = dets.filter((d) => d.class === "bar" && d.angle_deg != null);
  if (!bars.length) return 90; // no bars: assume an upright column photo
  let x = 0, y = 0;
  for (const b of bars) { const r = (b.angle_deg * Math.PI) / 90; x += Math.cos(r); y += Math.sin(r); }
  return ((Math.atan2(y, x) * 90) / Math.PI + 180) % 180;
}
const gap = (a, b) => { const g = Math.abs(a - b) % 180; return Math.min(g, 180 - g); };
function band(d, main) {
  // a blob about as wide as it is long has no meaningful direction
  if (d.angle_deg == null || !d.length_px || d.length_px < 1.5 * (d.width_px || 0)) return "unknown";
  const g = gap(d.angle_deg, main);
  return g <= 15 ? "along" : g >= 75 ? "across" : "diagonal";
}
const attrs = (node, a) => { for (const [k, v] of Object.entries(a)) node.setAttribute(k, v); return node; };

function showPieces(c) {
  const dets = c.detections || [];
  const mm = c.mm_per_px || c.check?.scale?.mm_per_px || null; // without markers the scale is only in check.scale
  const main = mainAngle(dets);
  const s = c.schedule || {};
  const tol = Number(s.diameter_tol_mm || 4);
  const rows = dets.map((d) => ({ ...d, band: band(d, main), rel: d.angle_deg == null ? null : gap(d.angle_deg, main) }));

  // Overlay: one outline per piece, filled in its band's colour, drawn in the photo's own pixels
  const layer = $("angle-layer");
  const img = $("result-photo");
  const draw = () => {
    layer.setAttribute("viewBox", `0 0 ${img.naturalWidth || 1} ${img.naturalHeight || 1}`);
    layer.replaceChildren(...rows.flatMap((d) => {
      const colour = BAND[d.band].colour;
      const shapes = [];
      if (d.polygon?.length > 2) {
        shapes.push(attrs(document.createElementNS(SVG, "polygon"), {
          points: d.polygon.map(([x, y]) => `${x},${y}`).join(" "), fill: colour, "fill-opacity": "0.45",
          stroke: colour, "stroke-width": "3", "vector-effect": "non-scaling-stroke" }));
        if (d.axis_px?.length > 1) { // the axis polyline, corners dotted: where the bar bends
          shapes.push(attrs(document.createElementNS(SVG, "polyline"), {
            points: d.axis_px.map(([x, y]) => `${x},${y}`).join(" "), fill: "none", stroke: "#ffffff",
            "stroke-width": 2, "vector-effect": "non-scaling-stroke" }));
          for (const [x, y] of d.axis_px.slice(1, -1)) {
            shapes.push(attrs(document.createElementNS(SVG, "circle"), { cx: x, cy: y, r: Math.max(4, (d.thickness_px || 8) / 2), fill: "#ffffff" }));
          }
        }
      } else if (d.centre_px && d.size_px) {
        const [cx, cy] = d.centre_px, [w, h] = d.size_px;
        shapes.push(attrs(document.createElementNS(SVG, "rect"), { x: cx - w / 2, y: cy - h / 2, width: w, height: h, fill: "none",
          stroke: colour, "stroke-width": 3, "vector-effect": "non-scaling-stroke" }));
      }
      return shapes;
    }));
  };
  if (img.complete && img.naturalWidth) draw(); else img.addEventListener("load", draw, { once: true });

  const counts = Object.fromEntries(BANDS.map((b) => [b.key, rows.filter((r) => r.band === b.key).length]));
  $("angle-legend").replaceChildren(...BANDS.filter((b) => counts[b.key]).map((b) => {
    const sw = el("span", { className: "swatch" }); sw.style.background = b.colour;
    return el("li", {}, sw, el("span", { textContent: `${b.label}${b.range ? ` (${b.range})` : ""}` }),
      el("span", { className: "muted", textContent: ` · ${counts[b.key]}` }));
  }));
  setView(currentView);

  // Measurements: length and width in mm, and each width against the schedule's size
  const markers = c.check?.scale?.source === "markers";
  $("measure-note").textContent = !dets.length ? "No pieces found in this photo."
    : !mm ? "No scale in this photo, so lengths are in pixels."
      : markers ? `Scale from the markers: ${mm.toFixed(3)} mm per pixel. Widths are a real measurement of each bar's size.`
        : `No markers seen: the scale (${mm.toFixed(3)} mm per pixel) comes from the bar size, so widths only show which bars differ from the others.`;
  const fmt = (px) => (px == null ? "—" : mm ? `${Math.round(px * mm)} mm` : `${Math.round(px)} px`);
  $("measure-rows").replaceChildren(...rows.map((d) => {
    const isTie = d.class === "tie" || d.class === "stirrup";
    const isHook = String(d.class).startsWith("hook");
    const want = isTie ? Number(s.tie_diameter_mm || 8) : Number(s.bar_diameter_mm || 12);
    let verdict = "—", state = "";
    const thick = d.thickness_px ?? d.width_px; // measured across the axis when there is one
    if (mm && thick && !isHook) {
      const w = thick * mm;
      const nearest = SIZES.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
      if (Math.abs(w - want) <= tol) { verdict = `Matches Ø${want}`; state = "ok"; }
      else { verdict = `Looks like Ø${nearest}, not Ø${want}`; state = "bad"; }
    }
    const sw = el("span", { className: "swatch" }); sw.style.background = BAND[d.band].colour;
    const v = el("td", { textContent: verdict }); v.dataset.state = state;
    return el("tr", {},
      el("td", { textContent: d.id ?? "" }),
      el("td", { textContent: PIECE_LABEL[d.class] || d.class }),
      el("td", {}, sw, BAND[d.band].label.split(":")[0]),
      el("td", { className: "num", textContent: d.rel == null ? "—" : `${Math.round(d.rel)}°` }),
      el("td", { className: "num", textContent: fmt(d.axis_length_px ?? d.length_px) }),
      el("td", { className: "num", textContent: isHook ? "—" : fmt(d.thickness_px ?? d.width_px) }),
      el("td", { textContent: d.segments_px?.length ? d.segments_px.map((p) => fmt(p).replace(/ (mm|px)$/, "")).join(" + ") + (mm ? " mm" : " px") : "—" }),
      el("td", { className: "num", textContent: d.bends_deg?.length ? d.bends_deg.map((b) => `${Math.round(b)}°`).join(", ") : "—" }),
      v);
  }));
}

let currentView = "faults";
function setView(view) {
  currentView = view;
  const angles = view === "angles";
  $("angle-layer").toggleAttribute("hidden", !angles); // an <svg> has no .hidden property
  $("angle-legend").hidden = !angles;
  $("view-faults").setAttribute("aria-pressed", String(!angles));
  $("view-angles").setAttribute("aria-pressed", String(angles));
}
$("view-faults").addEventListener("click", () => setView("faults"));
$("view-angles").addEventListener("click", () => setView("angles"));

// ---- Review and sign-off -----------------------------------------------------------------------------------------
try { $("reviewer").value = localStorage.getItem("ce-reviewer") || ""; } catch { /* private window */ }

async function sendReview(signOff) {
  if (!current) return;
  const reviewer = $("reviewer").value.trim();
  if (!reviewer) { $("reviewer").focus(); return say($("review-status"), "Write your name first.", "error"); }
  try { localStorage.setItem("ce-reviewer", reviewer); } catch { /* fine */ }
  const decisions = [...document.querySelectorAll("#faults input[type=radio]:checked")].map((r) => {
    const i = Number(r.name.slice(1));
    return { fault_index: i, decision: r.value, note: document.querySelector(`#faults .note[data-fault="${i}"]`)?.value || "" };
  });
  let res, data = {};
  try {
    res = await fetch(`/api/reviews/${current.id}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reviewer, decisions, sign_off: signOff }),
    });
  } catch {
    return say($("review-status"), "Not saved: no connection. Check the signal and try again.", "error");
  }
  try { data = await res.json(); } catch { /* an error page, not JSON */ }
  if (res.status === 401) return say($("review-status"), "Not saved: you were signed out. Sign in again, then save.", "error");
  if (!res.ok) return say($("review-status"), data.error || `Not saved (error ${res.status}). Try again.`, "error");
  await openCheck(current.id);
  say($("review-status"), signOff ? `Signed off by ${reviewer}.` : `Saved. ${STATUS_LABEL[data.review_status] || ""}`, "ok");
  if (!signOff) $("sign-step").scrollIntoView({ block: "start" });
  loadHistory();
}
$("save-review").addEventListener("click", () => sendReview(false));
$("sign-off").addEventListener("click", () => sendReview(true));

// ---- Record ------------------------------------------------------------------------------------------------------
async function loadHistory() {
  let rows = [];
  try {
    const res = await fetch(PROJECT ? `/api/checks?project=${encodeURIComponent(PROJECT)}` : "/api/checks");
    if (res.status === 401) { location.href = "/login"; return; }
    if (!res.ok) return;
    rows = await res.json();
  } catch { return; }
  if (!rows.length) {
    $("history-list").replaceChildren(el("li", { className: "empty", textContent: "No checks yet. Check your first photo above." }));
    return;
  }
  $("history-list").replaceChildren(...rows.map((r) => {
    const badge = el("span", { className: "badge", textContent: STATUS_LABEL[r.review_status] || r.review_status });
    badge.dataset.state = r.review_status;
    const b = el("button", { type: "button", className: "history-item" },
      el("span", { className: "t", textContent: `${r.element || "Column"} · face ${r.face || "?"} · ${r.zone}` }),
      badge,
      el("span", { className: "m", textContent: `${new Date(r.created_at).toLocaleString()} · ${r.faults} ${Number(r.faults) === 1 ? "fault" : "faults"}` }));
    b.addEventListener("click", () => openCheck(r.id));
    return el("li", {}, b);
  }));
}

// ---- Step rail: what's done, and where you are -------------------------------------------------------------------
function railState() {
  const links = Object.fromEntries([...document.querySelectorAll(".rail a")].map((a) => [a.dataset.step, a]));
  if (!links.photo) return; // the step tabs were removed from the page
  links.photo.classList.toggle("done", !!$("photo").files?.length);
  links.schedule.classList.toggle("done", !$("schedule-problems").children.length && !!chipValue($("s-bar")));
  links.result.classList.toggle("done", !!current);
  links.result.setAttribute("aria-disabled", String(!current));
  links.sign.classList.toggle("done", current?.review_status === "signed_off");
  links.sign.setAttribute("aria-disabled", String(!current));
}
const seen = new Map();
const io = new IntersectionObserver((entries) => {
  for (const e of entries) seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
  const best = [...seen.entries()].sort((a, b) => b[1] - a[1])[0];
  document.querySelectorAll(".rail a").forEach((a) => a.classList.toggle("here", a.getAttribute("href") === `#${best?.[0]}`));
}, { threshold: [0, 0.2, 0.5, 0.8] });
["photo-step", "schedule-step", "result", "sign-step", "history"].forEach((id) => io.observe($(id)));

// ---- In a project: its name on top, and each column's saved schedule as a starting point ----
async function loadProject() {
  if (!PROJECT) return null;
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(PROJECT)}`);
    if (res.status === 401) { location.href = "/login"; return null; }
    if (!res.ok) throw new Error(String(res.status));
    const p = await res.json();
    $("project-bar").hidden = false;
    $("project-name").textContent = p.name + (p.city ? ` · ${p.city}` : "");
    document.title = `${p.name} · Concrete Evidence`;
    if (p.city && !F.city.value) { F.city.value = p.city; cityCountry = p.country || null; }
    const cols = p.columns.filter((c) => c.schedule);
    if (cols.length) {
      $("presets-label").textContent = "This project's columns";
      document.querySelectorAll("[data-preset]").forEach((b) => { b.hidden = true; });
      const chipsHere = cols.map((c) => {
        const b = el("button", { type: "button", className: "chip", textContent: c.mark });
        b.addEventListener("click", () => {
          fillForm({ ...c.schedule, element: c.schedule.element || c.mark, city: c.schedule.city || p.city, country: c.schedule.country || p.country });
          document.querySelectorAll(".presets .chip").forEach((x) => x.classList.toggle("on", x === b));
        });
        return b;
      });
      const newCol = el("button", { type: "button", className: "chip", textContent: "+ New column" });
      newCol.addEventListener("click", () => {
        fillForm({ ...PRESETS.c1, element: "", city: p.city, country: p.country });
        document.querySelectorAll(".presets .chip").forEach((x) => x.classList.toggle("on", x === newCol));
        F.element.focus();
      });
      $("presets-label").after(...chipsHere, newCol);
      chipsHere[0].click();
    } else if (p.city) {
      fillForm({ ...readForm(), element: "", city: p.city, country: p.country });
    }
    return p;
  } catch {
    say($("status"), "Couldn't open this project. Check your connection, then reload.", "error");
    return null;
  }
}

// ---- The guided walk-around (/capture): same schedule, same project, no photo needed here ----
$("walk").addEventListener("click", () => {
  const { s, list } = changed();
  if (list.length) return say($("status"), "The schedule needs fixing first: see the list above.", "error");
  const hand = { schedule: s, zone: radio("zone"), face: radio("face"), project: PROJECT,
    column: (s.element || "").replace(/^column\s+/i, "") };
  try { sessionStorage.setItem("ce-walk", JSON.stringify(hand)); } catch { /* private mode: capture uses its presets */ }
  location.href = "/capture";
});

// ---- Start -------------------------------------------------------------------------------------------------------
fillForm(lastUsed || PRESETS.c1);
document.querySelector(`[data-preset="${lastUsed ? "last" : "c1"}"]`)?.classList.add("on");
loadProject();
const opened = new URLSearchParams(location.search).get("check");
if (opened) openCheck(opened);
loadHistory();
