// POST /api/schedule-from-drawing, multipart: `drawing`, a photo of the drawing (JPEG or PNG) or the drawing's PDF.
// Answers { columns: [{ kind, values, source_text, missing }], note } (team/akanksha/SCHEDULE_FROM_PDF.md).
// A photo is read by the vision model. A PDF is turned into text first (Workers AI toMarkdown, free for PDFs), then
// the same model reads that text: drawings exported from CAD keep their text; a scan has none, so it asks for a photo.
// The drawing is the client's: it is read and dropped, never stored. Only the values the person confirms are kept.

import { toBase64 } from "../../lib/model.js";
import { DRAWING_MODEL, PROMPT, isPdf, pdfText, readColumns } from "../../lib/drawing.js";

const MAX_BYTES = 10 * 1024 * 1024;
const READ_TIMEOUT_MS = 30000;
const NOTE = "Read automatically. Check every value against the drawing.";

const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);

export async function onRequestPost({ request, env }) {
  if (!env.AI) return Response.json({ columns: [], note: "Reading drawings isn't set up on this server." }, { status: 501 });
  const form = await request.formData();
  const file = form.get("drawing");
  if (!file || typeof file === "string") return Response.json({ error: "Take a photo of the drawing first." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "That file is larger than 10 MB." }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = isPdf(bytes, file.type, file.name);
  const started = Date.now();
  let content;
  try {
    if (pdf) {
      const text = await within(pdfText(env.AI, bytes, file.name), READ_TIMEOUT_MS);
      if (!text) {
        return Response.json({ columns: [], note: "This PDF has no text in it (a scan?). Take a photo of it instead." });
      }
      content = `Read this drawing. It is a PDF, given as the text inside it:\n\n${text}`;
    } else {
      const type = /png$/i.test(file.type) ? "image/png" : "image/jpeg";
      content = [{ type: "text", text: "Read this drawing." },
        { type: "image_url", image_url: { url: `data:${type};base64,${toBase64(bytes)}` } }];
    }
    // never hang the page: after READ_TIMEOUT_MS the person is told, and picks a saved drawing instead
    const out = await within(env.AI.run(DRAWING_MODEL, {
      messages: [{ role: "system", content: PROMPT }, { role: "user", content }], max_tokens: 1500, temperature: 0,
    }), READ_TIMEOUT_MS);
    const columns = readColumns(out?.response ?? out);
    const raw = String(typeof (out?.response ?? out) === "string" ? (out?.response ?? out) : JSON.stringify(out?.response ?? out));
    if (!columns.length) console.log(JSON.stringify({ drawing_read: "empty", chars: raw.length, head: raw.slice(0, 300), tail: raw.slice(-200) }));
    console.log(JSON.stringify({ drawing_read: "ok", pdf, ms: Date.now() - started, columns: columns.length, bytes: file.size }));
    return Response.json({ columns, note: columns.length ? NOTE : `No column or mat schedule found in this ${pdf ? "PDF" : "photo"}.` });
  } catch (err) {
    console.log(JSON.stringify({ drawing_read: "failed", pdf, ms: Date.now() - started, error: String(err) }));
    return Response.json({ columns: [], note: "The drawing couldn't be read just now. Pick the column instead.", detail: String(err) },
      { status: 502 });
  }
}
