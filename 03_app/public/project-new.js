// New project: a name, and the site town (from the phone's location, or typed). Then straight into the project.
const $ = (id) => document.getElementById(id);
let country = null, options = [], active = -1, timer = null;

async function cities(q, extra = "") {
  const res = await fetch(`/api/cities?q=${encodeURIComponent(q)}${extra}`);
  if (res.status === 401) { location.href = "/login"; return []; }
  return res.ok ? res.json() : [];
}
function show() {
  const list = $("p-city-list");
  list.replaceChildren(...options.map((c, i) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option"); li.id = `pc-${i}`; li.setAttribute("aria-selected", String(i === active));
    li.append(c.name, Object.assign(document.createElement("span"), { textContent: c.country }));
    li.addEventListener("mousedown", (e) => { e.preventDefault(); pick(c); });
    return li;
  }));
  list.hidden = !options.length;
  $("p-city").setAttribute("aria-expanded", String(!!options.length));
}
function pick(c) { $("p-city").value = c.name; country = c.country; options = []; show(); }
$("p-city").addEventListener("input", () => {
  country = null; clearTimeout(timer);
  const q = $("p-city").value.trim();
  if (q.length < 2) { options = []; return show(); }
  timer = setTimeout(async () => { try { options = await cities(q); } catch { options = []; } active = -1; show(); }, 180);
});
$("p-city").addEventListener("keydown", (e) => {
  if ($("p-city-list").hidden) return;
  if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(options.length - 1, active + 1); show(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); show(); }
  else if (e.key === "Enter" && active >= 0) { e.preventDefault(); pick(options[active]); }
  else if (e.key === "Escape") { options = []; show(); }
});
$("p-city").addEventListener("blur", () => setTimeout(() => { options = []; show(); }, 100));

// The phone's location → the nearest town in the list (the coordinates are not sent anywhere else or stored)
function locate() {
  const field = $("p-city");
  if (!navigator.geolocation) { field.placeholder = "Start typing a town"; return; }
  navigator.geolocation.getCurrentPosition(async (pos) => {
    try {
      const near = await cities("", `&lat=${pos.coords.latitude.toFixed(2)}&lon=${pos.coords.longitude.toFixed(2)}`);
      if (near[0] && !field.value) pick(near[0]);
    } catch { /* fine: they type it */ }
    field.placeholder = "Start typing a town";
  }, () => { field.placeholder = "Start typing a town"; }, { timeout: 8000, maximumAge: 600000 });
}
locate();

$("new-project").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("p-name").value.trim();
  const err = $("error");
  if (!name) { err.textContent = "Give the project a name."; err.hidden = false; return $("p-name").focus(); }
  let who = null;
  try { who = localStorage.getItem("ce-reviewer"); } catch { /* private window */ }
  $("create").disabled = true;
  try {
    const res = await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, city: $("p-city").value.trim() || null, country, created_by: who }) });
    if (res.status === 401) { location.href = "/login"; return; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Not created (error ${res.status}).`);
    location.href = `/check.html?project=${encodeURIComponent(data.id)}`;
  } catch (x) {
    err.textContent = x.message || "Not created. Check your connection and try again."; err.hidden = false;
    $("create").disabled = false;
  }
});
