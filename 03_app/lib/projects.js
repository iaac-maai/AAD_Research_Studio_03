// Projects and their columns, shared by the /api/projects routes and /api/check.

const MAX_NAME = 80;
export const cleanText = (v, max = MAX_NAME) => (v == null ? "" : String(v).trim().slice(0, max));

// A column's mark from what the page sent, else from the schedule's element ("Column C1" → "C1")
export function columnMark(mark, schedule) {
  const m = cleanText(mark, 40) || cleanText(schedule?.element, 40).replace(/^column\s+/i, "");
  return m || null;
}

// Find the column with this mark in the project, or make it; save the schedule on it. Returns the column id.
export async function saveColumn(env, projectId, mark, schedule) {
  const now = new Date().toISOString();
  const json = schedule ? JSON.stringify(schedule) : null;
  const found = await env.DB.prepare("SELECT id FROM columns WHERE project_id = ? AND mark = ?").bind(projectId, mark).first();
  if (found) {
    if (json) await env.DB.prepare("UPDATE columns SET schedule_json = ?, updated_at = ? WHERE id = ?").bind(json, now, found.id).run();
    return found.id;
  }
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO columns (id, project_id, mark, schedule_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, projectId, mark, json, now, now).run();
  return id;
}

// Only a project of this owner (an account's user id, or "team") counts
export async function projectExists(env, id, owner) {
  return !!(id && (await env.DB.prepare("SELECT 1 AS ok FROM projects WHERE id = ? AND COALESCE(owner, 'team') = ?")
    .bind(id, owner).first()));
}

// Counts for one project or all: columns, checks, open faults, faces checked and faces signed off, last activity.
// A face = one column + one face letter. It counts as signed off when its latest check is signed off.
// Open faults = the faults of checks still waiting for a decision (review_status 'pending').
export const STATS_SQL = `
  SELECT p.id, p.name, p.city, p.country, p.created_by, p.created_at,
    (SELECT COUNT(*) FROM columns c WHERE c.project_id = p.id) AS columns,
    (SELECT COUNT(*) FROM project_checks pc WHERE pc.project_id = p.id) AS checks,
    (SELECT COALESCE(SUM(k.faults), 0) FROM project_checks pc JOIN checks k ON k.id = pc.check_id
       WHERE pc.project_id = p.id AND k.review_status = 'pending') AS open_faults,
    (SELECT COUNT(*) FROM (SELECT DISTINCT pc.column_id, k.face FROM project_checks pc JOIN checks k ON k.id = pc.check_id
       WHERE pc.project_id = p.id)) AS faces_checked,
    (SELECT COUNT(*) FROM (
       SELECT pc.column_id, k.face, k.review_status,
         ROW_NUMBER() OVER (PARTITION BY pc.column_id, k.face ORDER BY k.created_at DESC) AS rn
       FROM project_checks pc JOIN checks k ON k.id = pc.check_id WHERE pc.project_id = p.id)
       WHERE rn = 1 AND review_status = 'signed_off') AS faces_signed,
    COALESCE((SELECT MAX(k.created_at) FROM project_checks pc JOIN checks k ON k.id = pc.check_id
       WHERE pc.project_id = p.id), p.created_at) AS updated_at,
    (SELECT pc.check_id FROM project_checks pc JOIN checks k ON k.id = pc.check_id
       WHERE pc.project_id = p.id ORDER BY k.created_at DESC LIMIT 1) AS last_check_id
  FROM projects p`;

export const withPhoto = (row) => ({ ...row, last_photo: row.last_check_id ? `/api/photos/${row.last_check_id}` : null });
