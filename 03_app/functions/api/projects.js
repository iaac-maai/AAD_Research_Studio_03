// GET /api/projects: every project with its counts, latest activity first.
// POST /api/projects: {name, city, country, created_by} → {id}. A new project starts with no columns.
import { STATS_SQL, cleanText, withPhoto } from "../../lib/projects.js";

export async function onRequestGet({ env, data }) {
  const { results } = await env.DB.prepare(`${STATS_SQL} WHERE COALESCE(p.owner, 'team') = ? ORDER BY updated_at DESC`).bind(data.owner).all();
  return Response.json(results.map(withPhoto));
}

export async function onRequestPost({ request, env, data }) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: "Send the project as JSON." }, { status: 400 }); }
  const name = cleanText(body.name);
  if (!name) return Response.json({ error: "Give the project a name." }, { status: 400 });
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO projects (id, created_at, name, city, country, created_by, owner) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(id, new Date().toISOString(), name, cleanText(body.city) || null, cleanText(body.country, 2).toUpperCase() || null,
      cleanText(body.created_by) || null, data.owner).run();
  return Response.json({ id }, { status: 201 });
}
