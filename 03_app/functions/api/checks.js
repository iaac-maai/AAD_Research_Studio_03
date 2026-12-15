// GET /api/checks: the 30 most recent checks, newest first, read from D1. ?project=<id> keeps only that project's.
export async function onRequestGet({ request, env, data }) {
  const project = new URL(request.url).searchParams.get("project");
  const where = project ? "JOIN project_checks pc ON pc.check_id = checks.id WHERE pc.project_id = ? AND" : "WHERE";
  const stmt = env.DB.prepare(
    `SELECT checks.id, created_at, element, face, zone, pieces, faults, scale_source, review_status, signed_off_by
     FROM checks ${where} COALESCE(checks.owner, 'team') = ? ORDER BY created_at DESC LIMIT 30`,
  );
  const { results } = await (project ? stmt.bind(project, data.owner) : stmt.bind(data.owner)).all();
  return Response.json(results);
}
