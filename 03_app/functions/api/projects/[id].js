// GET /api/projects/<id>: the project with its counts, its columns (each with its saved schedule and the state of
// each face), and its checks, newest first.
import { STATS_SQL, withPhoto } from "../../../lib/projects.js";

export async function onRequestGet({ params, env, data }) {
  const project = await env.DB.prepare(`${STATS_SQL} WHERE p.id = ? AND COALESCE(p.owner, 'team') = ?`).bind(params.id, data.owner).first();
  if (!project) return Response.json({ error: "No project with that id." }, { status: 404 });

  const { results: cols } = await env.DB.prepare(
    "SELECT id, mark, schedule_json, updated_at FROM columns WHERE project_id = ? ORDER BY mark",
  ).bind(params.id).all();
  const { results: checks } = await env.DB.prepare(
    `SELECT k.id, k.created_at, k.element, k.face, k.zone, k.pieces, k.faults, k.review_status, k.signed_off_by,
       pc.column_id
     FROM project_checks pc JOIN checks k ON k.id = pc.check_id
     WHERE pc.project_id = ? ORDER BY k.created_at DESC`,
  ).bind(params.id).all();

  // each face's state comes from its latest check
  const columns = cols.map(({ schedule_json, ...c }) => {
    const faces = {};
    for (const k of checks) {
      if (k.column_id !== c.id || !k.face || faces[k.face]) continue;
      faces[k.face] = { status: k.review_status, faults: k.faults, check_id: k.id };
    }
    return { ...c, schedule: schedule_json ? JSON.parse(schedule_json) : null, faces };
  });
  return Response.json({ ...withPhoto(project), columns, checks: checks.map((k) => ({ ...k, photo_url: `/api/photos/${k.id}` })) });
}
