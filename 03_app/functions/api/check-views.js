// POST /api/check-views: one cage from a guided walk-around (front, two side views, a corner close-up).
// Form fields: frame0..frameN (JPEG, taken live in the app), meta (JSON list, one per frame: view, heading,
// dhash, sharpness, client_time), schedule (JSON), zone, face.
// 1. the model checks every frame (the front one is measured; side views add what they see),
// 2. the views are merged: traffic light, up to 3 actions, retake hints, integrity flags (lib/views.js),
// 3. every frame is kept as evidence: its SHA-256, the server's time and a chain hash that links it to the frame
//    stored before it (change or delete one row and the chain after it no longer adds up),
// 4. one row in `checks` (so reviews and the list work as before) and one row per frame in `frames`.

import { callModel, fromBase64, sha256Hex, toBase64 } from "../../lib/model.js";
import { validateSchedule } from "../../lib/schedule.js";
import { putFile } from "../../lib/storage.js";
import { actions, integrity, light, route } from "../../lib/views.js";
import { columnMark, projectExists, saveColumn } from "../../lib/projects.js";

const MAX_FRAMES = 5;
const MAX_BYTES = 4 * 1024 * 1024;
const ZONES = ["end", "middle"];
const VIEWS = ["front", "left", "right", "corner", "extra"];

export async function onRequestPost({ request, env, data }) {
  const startedAt = Date.now();
  const form = await request.formData();
  let meta, schedule;
  try {
    meta = JSON.parse(String(form.get("meta") || "[]"));
    schedule = JSON.parse(String(form.get("schedule") || ""));
  } catch {
    return Response.json({ error: "The schedule or the frame list isn't valid JSON." }, { status: 400 });
  }
  const problems = validateSchedule(schedule);
  if (problems.length) {
    return Response.json({ error: `The bar bending schedule needs fixing: ${problems.slice(0, 3).join("; ")}.` },
      { status: 400 });
  }
  const projectId = String(form.get("project") || "") || null;
  if (projectId && !(await projectExists(env, projectId, data.owner))) {
    return Response.json({ error: "That project no longer exists. Go back to the projects and pick it again." }, { status: 404 });
  }
  const frames = [];
  for (let i = 0; i < Math.min(meta.length, MAX_FRAMES); i++) {
    const f = form.get(`frame${i}`);
    if (!f || typeof f === "string") continue;
    if (f.size > MAX_BYTES) return Response.json({ error: `View ${i + 1} is larger than 4 MB.` }, { status: 413 });
    const m = meta[i] || {};
    frames.push({
      bytes: new Uint8Array(await f.arrayBuffer()),
      view: VIEWS.includes(m.view) ? m.view : VIEWS[i],
      heading: Number.isFinite(m.heading) ? m.heading : null,
      dhash: /^[0-9a-f]{16}$/.test(m.dhash || "") ? m.dhash : null,
      sharpness: Number.isFinite(m.sharpness) ? m.sharpness : null,
      clientTime: String(m.client_time || "").slice(0, 40) || null,
      uploaded: m.source === "upload",
    });
  }
  if (!frames.length) return Response.json({ error: "Take at least the front view first." }, { status: 400 });
  const { lat: _lat, lon: _lon, ...storedSchedule } = schedule;
  const zone = ZONES.includes(form.get("zone")) ? form.get("zone") : "end";
  const face = String(form.get("face") || "").slice(0, 20);
  const frontIndex = Math.max(0, frames.findIndex((f) => f.view === "front"));

  // 1. The model, front first: if the server is asleep we answer "waking" before storing anything
  const results = new Array(frames.length);
  try {
    results[frontIndex] = await callModel(env, [toBase64(frames[frontIndex].bytes), JSON.stringify(schedule), zone, face]);
  } catch (err) {
    return Response.json({ waking: true, error: "The model is waking up. This takes about a minute.", detail: String(err) },
      { status: 503 });
  }
  if (results[frontIndex].error) {
    return Response.json({ error: `The model server could not check the front view: ${results[frontIndex].error}` },
      { status: 400 });
  }
  for (let i = 0; i < frames.length; i++) {
    if (i === frontIndex) continue;
    try {
      results[i] = await callModel(env, [toBase64(frames[i].bytes), JSON.stringify(schedule), zone, face]);
    } catch (err) {
      results[i] = { error: String(err) };
    }
  }

  // 2. Merge the views
  const earlier = await earlierFingerprints(env, data.owner);
  const views = frames.map((f, i) => {
    const counts = results[i]?.counts || {};
    const retake = [];
    if (results[i]?.error) retake.push("the model could not read it: take it again");
    else if ((counts.bar || 0) + (counts.tie || 0) + (counts.stirrup || 0) < 2) retake.push("no cage found: step back");
    return { view: f.view, heading: f.heading, dhash: f.dhash, sharpness: f.sharpness, counts, retake };
  });
  const integ = integrity(views, earlier);
  // The bar size is the ruler without markers: it comes from the drawing, not from the person holding the phone
  const drawn = Number(form.get("drawn_bar"));
  if (drawn && Number(schedule.bar_diameter_mm) !== drawn) {
    integ.flags.unshift(`the bar size was changed from the drawing (Ø${drawn} → Ø${schedule.bar_diameter_mm}): ` +
      "every length is scaled from the size chosen");
    integ.ok = false;
  }
  if (frames.some((f) => f.uploaded)) {
    integ.flags.unshift("the views were picked from the phone's gallery, not taken live in the app");
    integ.ok = false;
  }
  const retake = views.flatMap((v) => v.retake.map((r) => `${v.view}: ${r}`));
  const front = results[frontIndex];
  const check = front.check || {};
  const routed = route(front, results.filter((_, i) => i !== frontIndex));
  const engineer = [...integ.flags, ...routed.unsure.map((u) => `not sure: ${u.detail} (${u.why})`),
    ...(check.checks || []).filter((c) => c.near_limit).map((c) => c.detail)];
  const merged = { light: light(check, retake, engineer, routed), actions: actions(check, 20, routed), retake,
    integrity: { ...integ, flags: engineer }, routing: routed, views,
    timing: { ms: Date.now() - startedAt, model: front.model?.weights || null } };

  // 3. Store: the checked front photo, every original frame, the full result
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const photoKey = `checks/${id}/checked.jpg`;
  const resultKey = `checks/${id}/result.json`;
  const annotated = fromBase64(front.annotated_jpg_base64 || "");
  for (const r of results) if (r) delete r.annotated_jpg_base64;
  await putFile(env, photoKey, annotated, "image/jpeg");
  await putFile(env, resultKey, new TextEncoder().encode(JSON.stringify({ ...merged, front, sides: results })),
    "application/json");

  await env.DB.prepare(
    `INSERT INTO checks (id, created_at, element, face, zone, file_name, photo_key, result_key, model, pieces, faults,
       scale_source, schedule_json, check_json, owner)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, createdAt, check.element || schedule.element || null, face || null, zone, `walk-around, ${frames.length} views`,
    photoKey, resultKey, front.model?.weights || null, (front.detections || []).length, Number(check.faults || 0),
    check.scale?.source || null, JSON.stringify(storedSchedule), JSON.stringify(check), data.owner,
  ).run();

  // In a project: keep this schedule on its column, and tie the check to the project and column (as /api/check does)
  if (projectId) {
    const mark = columnMark(form.get("column"), schedule);
    const columnId = mark ? await saveColumn(env, projectId, mark, storedSchedule) : null;
    await env.DB.prepare("INSERT INTO project_checks (check_id, project_id, column_id) VALUES (?, ?, ?)")
      .bind(id, projectId, columnId).run();
  }

  let chain = (await env.DB.prepare("SELECT chain FROM frames ORDER BY server_time DESC, idx DESC LIMIT 1").first()
    .catch(() => null))?.chain || "genesis";
  const evidence = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const sha = await sha256Hex(f.bytes);
    const serverTime = new Date().toISOString();
    chain = await sha256Hex(`${chain}|${id}|${i}|${sha}|${serverTime}`);
    const fileKey = `checks/${id}/frame-${i}.jpg`;
    await putFile(env, fileKey, f.bytes, "image/jpeg");
    await env.DB.prepare(
      `INSERT INTO frames (check_id, idx, view, heading, sha256, dhash, sharpness, client_time, server_time, file_key, chain)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, i, f.view, f.heading, sha, f.dhash, f.sharpness, f.clientTime, serverTime, fileKey, chain).run();
    evidence.push({ view: f.view, sha256: sha, server_time: serverTime });
  }

  // 4. Answer the page: the merged answer, and the front detections so it can draw the numbered markers
  return Response.json({
    id, created_at: createdAt, photo_url: `/api/photos/${id}`, ...merged, check, counts: front.counts,
    detections: (front.detections || []).map((d) => ({ track_id: d.track_id, class: d.class, centre_px: d.centre_px })),
    evidence, model: front.model, review_status: "pending",
  });
}

async function earlierFingerprints(env, owner) {
  try {
    const { results } = await env.DB.prepare(
      `SELECT f.dhash, f.check_id, f.server_time AS created_at, c.element FROM frames f
       JOIN checks c ON c.id = f.check_id WHERE f.dhash IS NOT NULL AND COALESCE(c.owner, 'team') = ?
       ORDER BY f.server_time DESC LIMIT 2000`,
    ).bind(owner).all();
    return results || [];
  } catch {
    return []; // the frames table isn't there yet
  }
}
