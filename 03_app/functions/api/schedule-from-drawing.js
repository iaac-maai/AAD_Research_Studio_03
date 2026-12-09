// POST /api/schedule-from-drawing, multipart: `drawing` (a photo of the drawing, JPEG or PNG, at most 8 MB).
// Answers { columns: [{ values, source_text, missing }], note } (team/akanksha/SCHEDULE_FROM_PDF.md).
// The drawing is the client's: it is read and dropped, never stored. Only the values the person confirms are kept,
// with the check, as today.

import { toBase64 } from "../../lib/model.js";
import { DRAWING_MODEL, PROMPT, readColumns } from "../../lib/drawing.js";

const MAX_BYTES = 8 * 1024 * 1024;
const NOTE = "Read automatically. Check every value against the drawing.";

export async function onRequestPost({ request, env }) {
  if (!env.AI) return Response.json({ columns: [], note: "Reading drawings isn't set up on this server." }, { status: 501 });
  const form = await request.formData();
  const file = form.get("drawing");
  if (!file || typeof file === "string") return Response.json({ error: "Take a photo of the drawing first." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "That photo is larger than 8 MB." }, { status: 413 });
  const type = /png$/i.test(file.type) ? "image/png" : "image/jpeg";
  const url = `data:${type};base64,${toBase64(new Uint8Array(await file.arrayBuffer()))}`;
  let out;
  try {
    out = await env.AI.run(DRAWING_MODEL, {
      messages: [{ role: "system", content: PROMPT },
        { role: "user", content: [{ type: "text", text: "Read this drawing." }, { type: "image_url", image_url: { url } }] }],
      max_tokens: 1200, temperature: 0,
    });
  } catch (err) {
    return Response.json({ columns: [], note: "The drawing couldn't be read just now. Pick the column instead.", detail: String(err) },
      { status: 502 });
  }
  const columns = readColumns(out?.response ?? out);
  return Response.json({ columns, note: columns.length ? NOTE : "No column schedule found on this photo." });
}
