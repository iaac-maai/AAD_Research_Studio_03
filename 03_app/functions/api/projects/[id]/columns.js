// POST /api/projects/<id>/columns: {mark, schedule} saves a column's schedule (makes the column if it is new).
// The schedule is checked against live/schedule.schema.json, like /api/check does.
import { validateSchedule } from "../../../../lib/schedule.js";
import { columnMark, projectExists, saveColumn } from "../../../../lib/projects.js";

export async function onRequestPost({ params, request, env, data }) {
  if (!(await projectExists(env, params.id, data.owner))) return Response.json({ error: "No project with that id." }, { status: 404 });
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: "Send the column as JSON." }, { status: 400 }); }
  const schedule = body.schedule || null;
  if (schedule) {
    const problems = validateSchedule(schedule);
    if (problems.length) return Response.json({ error: `The schedule needs fixing: ${problems.slice(0, 3).join("; ")}.`, problems }, { status: 400 });
  }
  const mark = columnMark(body.mark, schedule);
  if (!mark) return Response.json({ error: "Give the column its mark from the drawing, e.g. C1." }, { status: 400 });
  const id = await saveColumn(env, params.id, mark, schedule);
  return Response.json({ id, mark });
}
