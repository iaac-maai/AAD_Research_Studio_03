// Projects screen. Reads /api/projects; until the server has projects (see the plan with Akshat), it shows the
// sample projects below, so the screen can be designed and demoed now.

const $ = (id) => document.getElementById(id);

const SAMPLE = [
  { id: "p-ce", name: "IAAC studio mock\u2011up", city: "Barcelona", created_by: "Akanksha", columns: 1, checks: 6,
    faces_signed: 3, faces_checked: 4, open_faults: 2, updated_at: "2026-12-02T15:20:00Z", last_photo: null },
  { id: "p-pob", name: "Project 1", city: "Barcelona", created_by: "Diego", columns: 12, checks: 9,
    faces_signed: 9, faces_checked: 9, open_faults: 0, updated_at: "2026-12-01T10:05:00Z", last_photo: null },
  { id: "p-gir", name: "Project 2", city: "Barcelona", created_by: "Akshat", columns: 8, checks: 0,
    faces_signed: 0, faces_checked: 0, open_faults: 0, updated_at: "2026-11-28T09:00:00Z", last_photo: null },
];

let projects = [];
let filter = "all";

// Name for the greeting: the reviewer name the check screen remembers
try { const n = localStorage.getItem("ce-reviewer"); if (n) $("who").textContent = n.split(" ")[0]; } catch { /* private window */ }

function state(p) {
  if (p.open_faults > 0) return "open";
  if (p.faces_checked && p.faces_signed >= p.faces_checked) return "signed";
  if (!p.checks) return "new";
  return "ongoing";
}
const LABEL = { open: "Faults open", signed: "Signed off", new: "New", ongoing: "Ongoing" };
const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24); return d === 1 ? "yesterday" : `${d} days ago`;
};
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const svg = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; };

const TUNE = '<svg viewBox="0 0 24 24"><path d="M4 8h9 M17 8h3 M15 6v4 M4 16h3 M11 16h9 M9 14v4"/></svg>';

function tile(p) {
  const st = state(p);
  const a = el("a", { className: `tile ${st}${st === "open" ? " dark" : ""}`, href: `/check.html?project=${encodeURIComponent(p.id)}` });
  a.setAttribute("aria-label", `${p.name}, ${LABEL[st]}, ${p.city}`);
  const sub = st === "open" ? `${p.open_faults} ${p.open_faults === 1 ? "fault" : "faults"} to review`
    : st === "new" ? "No checks yet"
      : `${p.columns} col · ${p.checks} ${p.checks === 1 ? "check" : "checks"}`;
  const ic = el("span", { className: "ic" }, svg(TUNE));
  if (st === "open") ic.append(el("span", { className: "flag", textContent: "Not ready" }));
  if (st === "signed") ic.append(el("span", { className: "flag", textContent: "Signed off", style: "color:var(--sub)" }));
  const front = el("div", { className: "front" }, ic, el("span", { className: "tname", textContent: p.name }),
    el("span", { className: "tsub", textContent: sub }));
  a.append(el("span", { className: "back" }), front);
  if (p.created_by) a.append(el("span", { className: "who", textContent: p.created_by[0].toUpperCase(), title: `Created by ${p.created_by}` }));
  return el("li", {}, a);
}

function addTile() {
  const a = el("a", { className: "tile add", href: "/project-new.html" });
  a.append(el("div", { className: "front" }, el("span", { className: "plus", textContent: "+", ariaHidden: "true" }),
    el("span", { className: "tname", textContent: "New project" }), el("span", { className: "tsub", textContent: "Site, city, columns" })));
  return el("li", {}, a);
}

function render() {
  const open = projects.filter((p) => state(p) === "open");
  const faults = open.reduce((n, p) => n + p.open_faults, 0);
  const checked = projects.reduce((n, p) => n + (p.faces_checked || 0), 0);
  const signed = projects.reduce((n, p) => n + (p.faces_signed || 0), 0);

  $("stat-signed").textContent = checked ? Math.round((100 * signed) / checked) : 0;
  $("stat-signed-sub").textContent = checked ? `${signed} of ${checked} faces` : "No faces checked yet";
  $("stat-open").textContent = faults;
  $("stat-open").classList.toggle("hot", faults > 0);
  $("stat-open-sub").textContent = faults ? `In ${open.map((p) => p.name).join(", ")}` : "Nothing to review";
  $("bell-dot").hidden = !faults;
  $("dot-review").hidden = !faults;

  const shown = projects.filter((p) => filter === "all" || state(p) === filter)
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  $("grid-title").textContent = filter === "all" ? `All projects · ${projects.length}` : filter === "open" ? "With faults open" : "Signed off";
  $("show-all").hidden = filter === "all";
  $("projects").replaceChildren(...shown.map(tile), ...(filter === "all" ? [addTile()] : []));

  const next = open.sort((a, b) => b.open_faults - a.open_faults)[0];
  $("next").innerHTML = "";
  if (next) $("next").append("Next up is ", el("b", { textContent: `${next.open_faults} ${next.open_faults === 1 ? "fault" : "faults"}` }),
    " to review in ", el("b", { textContent: next.name }), ".");
  else if (projects.some((p) => state(p) === "new")) {
    const n = projects.find((p) => state(p) === "new");
    $("next").append("Next up is the first check in ", el("b", { textContent: n.name }), ".");
  } else $("next").textContent = "Everything checked is signed off.";
}

function setFilter(f) {
  filter = f;
  document.querySelectorAll("[data-filter]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.filter === f)));
  render();
}
document.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => setFilter(filter === b.dataset.filter ? "all" : b.dataset.filter)));
$("show-all").addEventListener("click", () => setFilter("all"));

async function load() {
  try {
    const res = await fetch("/api/projects");
    if (res.status === 401) { location.href = "/login"; return; }
    if (res.status === 404) { projects = SAMPLE; render(); return; } // server without projects yet: show the samples
    if (!res.ok) throw new Error(String(res.status));
    projects = await res.json();
  } catch {
    projects = [];
    render();
    $("next").textContent = "Couldn't load the projects. Check your connection and reload.";
    return;
  }
  render();
}

// Splash: once per visit (tap to skip), then the projects slide in underneath
const splash = $("splash");
let seen = false;
try { seen = sessionStorage.getItem("ce-splash") === "1"; } catch { /* fine */ }
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
function hideSplash() {
  splash.classList.add("out");
  setTimeout(() => splash.classList.add("gone"), 850);
  try { sessionStorage.setItem("ce-splash", "1"); } catch { /* fine */ }
}
if (seen || new URLSearchParams(location.search).has("nosplash")) splash.classList.add("gone");
else { splash.addEventListener("click", hideSplash); setTimeout(hideSplash, reduce ? 600 : 2600); }

load();
